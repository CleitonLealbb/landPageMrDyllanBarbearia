import { randomUUID, createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import type { Prisma, PrismaClient } from "@prisma/client"
import type { Context } from "@/lib/agenda/authorization"
import type { OverlapInfo } from "@/lib/agenda/overlap"

vi.mock("@/lib/prisma", () => { throw new Error("Production singleton forbidden") })
const enabled = process.env.AGENDA_OVERLAP_POSTGRES_CONFIRM === "DISPOSABLE_NEON"
const runtime = enabled ? describe : describe.skip
const HOST = "ep-blue-wildflower-ac2glkfr.sa-east-1.aws.neon.tech"
const rollback = new Error("OVERLAP_ROLLBACK")
type Tx = Prisma.TransactionClient
type Factory = typeof import("@/lib/agenda/factory")["createAgendaServices"]
function editDiagnostic() {
  let phase = "prerequisite", operation = "prerequisite", isolation: string | null = null, firstFailure = false
  const messages = new Map<string, Set<string>>(), objects = new Set<string>(), functions = new Set<string>()
  for (const directory of readdirSync("prisma/migrations", { withFileTypes: true }).filter(d => d.isDirectory())) {
    const sql = readFileSync(`prisma/migrations/${directory.name}/migration.sql`, "utf8")
    for (const match of sql.matchAll(/(?:CONSTRAINT|INDEX) "([A-Za-z0-9_]+)"/g)) objects.add(match[1])
    for (const match of sql.matchAll(/CREATE(?: OR REPLACE)? FUNCTION "([A-Za-z0-9_]+)"[\s\S]*?AS \$\$([\s\S]*?)\$\$;/g)) {
      functions.add(match[1])
      for (const raised of match[2].matchAll(/RAISE EXCEPTION '([^']+)'/g)) {
        if (raised[1].includes("%")) continue
        const names = messages.get(raised[1]) ?? new Set<string>(); names.add(match[1]); messages.set(raised[1], names)
      }
    }
  }
  const safeValue = (value: unknown) => value === null || typeof value === "boolean" || typeof value === "number" ? value : `[omitted:${typeof value}]`
  const capture = async (error: unknown, failedOperation = operation) => {
    if (firstFailure) return
    firstFailure = true
    const record = error && typeof error === "object" ? error as Record<string, unknown> : {}
    const meta = record.meta && typeof record.meta === "object" ? record.meta as Record<string, unknown> : {}
    const raw = [record.message, meta.database_error, meta.message].filter((value): value is string => typeof value === "string").join("\n")
    const kind = typeof record.name === "string" && /^(?:PrismaClient(?:KnownRequest|UnknownRequest|Validation|Initialization|RustPanic)Error|AssertionError|CheckoutError|OverlapConflictError|ZodError|Error)$/.test(record.name) ? record.name : "UnknownError"
    const prismaCode = typeof record.code === "string" && /^P\d{4}$/.test(record.code) ? record.code : null
    const metaCode = typeof meta.code === "string" && /^[0-9A-Z]{5}$/.test(meta.code) ? meta.code : null
    const { sqlstate } = await import("@/lib/agenda/errors")
    const state = sqlstate(error) ?? metaCode ?? null
    const knownMessage = [...messages.keys()].find(message => raw.includes(message))
    const contextFunction = [...raw.matchAll(/PL\/pgSQL function "?([A-Za-z0-9_]+)"?\(/g)].map(m => m[1]).find(name => functions.has(name))
    const responsible = contextFunction ?? (knownMessage && messages.get(knownMessage)?.size === 1 ? [...messages.get(knownMessage)!][0] : null)
    const constraint = [...raw.matchAll(/(?:constraint(?: name)?[: ]+(?:Some\()?|constraint )\\?"([A-Za-z0-9_]+)\\?"/gi)].map(m => m[1]).find(name => objects.has(name)) ?? null
    const issues = Array.isArray(record.issues) ? record.issues as { code?: unknown; path?: unknown; keys?: unknown }[] : []
    const fields = issues.flatMap(issue => [...(Array.isArray(issue.path) ? issue.path : []), ...(Array.isArray(issue.keys) ? issue.keys : [])]).filter((v): v is string => typeof v === "string" && /^(?:mode|appointmentId|expectedVersion|professionalId|date|time|customer|items|reason|origin|allowOverlap|overlapToken|overlapReason|notes|adjustment|offsetMinutes)$/.test(v))
    const expressions: Record<string, string> = { edit_assert_conflict: "expect(!!info).toBe(true)", post_rollback_inventory: "expect(retained).toBe(0)" }
    console.log("[agenda-overlap-diagnostic] " + JSON.stringify({ firstFailure: true, phase, operation: failedOperation, kind, prismaCode, sqlstate: state, metaCode,
      message: knownMessage ?? (kind === "ZodError" ? "Invalid test payload" : kind === "AssertionError" ? "Test assertion failed" : "Unexpected failure; unrecognized message omitted"),
      fields: [...new Set(fields)], objectOrGuard: responsible ?? constraint,
      objectSource: contextFunction ? "postgres_context" : responsible ? "known_raise_literal" : constraint ? "known_constraint" : null,
      serializable: isolation === "serializable", isolation, commitAttempted: false,
      ...(kind === "AssertionError" ? { assertion: expressions[phase] ?? "Assertion inside scenario", expected: safeValue(record.expected), actual: safeValue(record.actual) } : {}) }))
  }
  const trace = (tx: Tx): Tx => new Proxy(tx, { get(target, property) {
    const value = Reflect.get(target, property)
    if (typeof property !== "string") return value
    if (property.startsWith("$") && typeof value === "function") return async (...args: unknown[]) => {
      operation = property === "$executeRawUnsafe" && typeof args[0] === "string" && args[0].startsWith("SET CONSTRAINTS") ? "deferred_guard_checkpoint" : property
      try { return await Reflect.apply(value, target, args) } catch (error) { await capture(error); throw error }
    }
    if (!value || typeof value !== "object" || !/^[a-z][A-Za-z]+$/.test(property)) return value
    return new Proxy(value, { get(delegate, method) {
      const work = Reflect.get(delegate, method)
      if (typeof method !== "string" || typeof work !== "function") return work
      return async (...args: unknown[]) => {
        operation = `${property}.${method}`
        try { return await Reflect.apply(work, delegate, args) } catch (error) { await capture(error); throw error }
      }
    } })
  } })
  return { capture, trace, mark: (value: string) => { phase = value; operation = value }, isolation: (value: string) => { isolation = value } }
}

async function assertRolledBack(db: PrismaClient, prefix: string, confirmed: boolean) {
  const tables = ["BarbershopUser", "Professional", "Service", "ProfessionalService", "ScheduleCalendar", "ScheduleWeeklyWindow", "ScheduleDateException", "ScheduleExceptionWindow", "Appointment", "AppointmentItem", "AppointmentServiceComponent", "ScheduleEntry", "CheckoutActor", "CheckoutAuditEvent", "CheckoutIdempotency"]
  const query = [`SELECT 'Barbershop'::text AS entity, count(*)::bigint AS count FROM "Barbershop" WHERE "id"=$1`, `SELECT 'User'::text AS entity, count(*)::bigint AS count FROM "User" WHERE "id"=$2`, ...tables.map(table => `SELECT '${table}'::text AS entity, count(*)::bigint AS count FROM "${table}" WHERE "barbershopId"=$1`)].join(" UNION ALL ")
  const rows = await db.$queryRawUnsafe<{ entity: string; count: bigint }[]>(query, `${prefix}:tenant`, `${prefix}:owner`)
  const counts = Object.fromEntries(rows.map(row => [row.entity, Number(row.count)])), retained = Object.values(counts).reduce((a, b) => a + b, 0)
  console.log("[agenda-overlap-rollback] " + JSON.stringify({ rollbackConfirmed: confirmed, counts, retained }))
  expect(retained).toBe(0)
}
function explicitUrl() {
  const value = process.env.AGENDA_OVERLAP_POSTGRES_URL
  if (!enabled || !value) throw new Error("Disposable opt-in and explicit URL required")
  let url: URL
  try { url = new URL(value) } catch { throw new Error("Invalid URL") }
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== HOST || url.port && url.port !== "5432" || !url.pathname || url.pathname === "/" || url.hash) throw new Error("Unauthorized target")
  for (const [key, parameter] of url.searchParams) if (!["sslmode", "channel_binding", "connection_limit", "connect_timeout", "pool_timeout", "pgbouncer", "schema"].includes(key) || key === "schema" && parameter !== "public") throw new Error("Unsupported connection option")
  return value
}
async function clients() {
  const url = explicitUrl() // No runtime Prisma/factory import before guard.
  const { PrismaClient } = await import("@prisma/client")
  const { createAgendaServices } = await import("@/lib/agenda/factory")
  const make = () => new PrismaClient({ datasources: { db: { url } }, errorFormat: "minimal", __internal: { configOverride: (c: Record<string, unknown>) => ({ ...c, relativeEnvPaths: {}, injectableEdgeEnv: undefined }) } } as ConstructorParameters<typeof PrismaClient>[0])
  return { a: make(), b: make(), factory: createAgendaServices }
}
async function prerequisite(db: PrismaClient) {
  const rows = await db.$queryRaw<{ checksum: string }[]>`SELECT checksum FROM _prisma_migrations WHERE migration_name='20261112120000_agenda_authorized_overlap' AND finished_at IS NOT NULL AND rolled_back_at IS NULL`
  expect(rows).toHaveLength(1)
  expect(rows[0]?.checksum === createHash("sha256").update(readFileSync("prisma/migrations/20261112120000_agenda_authorized_overlap/migration.sql")).digest("hex")).toBe(true)
}
async function fixture(tx: Tx, factory: Factory, prefix = `AGENDA_OVERLAP_TEST_${randomUUID()}`) {
  const tenant = `${prefix}:tenant`, user = `${prefix}:owner`
  await tx.barbershop.create({ data: { id: tenant, name: prefix, slug: prefix.toLowerCase(), status: "ACTIVE", timezone: "UTC" } })
  await tx.user.create({ data: { id: user, name: prefix, email: `${prefix}@example.invalid`, password: "!disabled", role: "BARBERSHOP_OWNER" } })
  await tx.barbershopUser.create({ data: { barbershopId: tenant, userId: user, role: "BARBERSHOP_OWNER" } })
  const pro = await tx.professional.create({ data: { barbershopId: tenant, name: prefix, role: "Test", permissionLevel: "BARBER", commission: 40, specialties: [], status: "ACTIVE" } })
  const service = await tx.service.create({ data: { barbershopId: tenant, name: prefix, durationMinutes: 30, priceCents: 1000, status: "ACTIVE" } })
  await tx.professionalService.create({ data: { barbershopId: tenant, professionalId: pro.id, serviceId: service.id } })
  const ctx: Context = { barbershopId: tenant, session: { type: "USER", userId: user, barbershopId: tenant, tenantRole: "BARBERSHOP_OWNER", globalRole: null, sessionVersion: 0 } }
  const api = factory(tx)
  const calendar = await api.createCalendar(ctx, `${prefix}:calendar`, { scope: "SHOP", date: "2020-01-01", time: "00:00", reason: prefix, week: Array.from({ length: 7 }, (_, weekday) => ({ weekday, windows: [{ startMinute: 480, endMinute: 720 }, { startMinute: 780, endMinute: 1200 }] })), exceptions: [] })
  await api.publishCalendar(ctx, `${prefix}:publish`, (calendar.body as { id: string }).id, { expectedRevision: 0, reason: prefix, acknowledgeImpact: true })
  const input = { professionalId: pro.id, date: "2090-01-02", time: "10:00", customer: { kind: "WALK_IN" as const, name: prefix }, items: [{ kind: "SERVICE" as const, catalogId: service.id, quantity: 1 }], origin: "ADMIN" as const, expectedVersion: 0 as const }
  await api.createAppointment(ctx, `${prefix}:first`, input)
  await checkpoint(tx)
  return { prefix, tenant, user, ctx, input }
}
async function checkpoint(tx: Tx) { await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE"); await tx.$executeRawUnsafe("SET CONSTRAINTS ALL DEFERRED") }
async function negative(tx: Tx, work: () => Promise<unknown>, expected: 403 | 409 | "ROLLBACK" = 409) {
  await tx.$executeRawUnsafe("SAVEPOINT overlap_negative")
  let matched = false
  try { await work(); await checkpoint(tx) } catch (error) {
    if (expected === "ROLLBACK") matched = error === rollback
    else {
      const { agendaErrorResponse } = await import("@/lib/agenda/errors")
      matched = agendaErrorResponse(error).status === expected
    }
  }
  finally { await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT overlap_negative"); await tx.$executeRawUnsafe("RELEASE SAVEPOINT overlap_negative") }
  expect(matched).toBe(true)
}
async function proposal(api: ReturnType<Factory>, f: Awaited<ReturnType<typeof fixture>>, time = "10:15") {
  let info: OverlapInfo | undefined
  const { origin: _origin, expectedVersion: _version, ...selection } = f.input; void _origin; void _version
  try { await api.previewAppointment(f.ctx, { ...selection, mode: "CREATE", time }) } catch (error) { info = (error as { overlap?: OverlapInfo }).overlap; if (!info) throw error }
  expect(!!info).toBe(true)
  return { ...f.input, time, allowOverlap: true as const, overlapToken: info!.token, overlapReason: f.prefix }
}
// Deliberately bypass ONLY the application's availability check in negative
// cases to prove the complementary database guard, not just service validation.
async function rawMove(tx: Tx, factory: Factory, f: Awaited<ReturnType<typeof fixture>>, time: string, authorized: boolean) {
  const separate = await factory(tx).createAppointment(f.ctx, `${f.prefix}:raw-source`, { ...f.input, time: "11:00" })
  const parent = await tx.appointment.findUniqueOrThrow({ where: { id: (separate.body as { id: string }).id } })
  const old = await tx.scheduleEntry.findFirstOrThrow({ where: { barbershopId: f.tenant, appointmentId: parent.id, releasedAt: null } })
  const { releaseEntry } = await import("@/lib/agenda/appointments")
  await releaseEntry(tx, f.ctx, parent.createdById, old, f.prefix)
  const startsAt = new Date(`${f.input.date}T${time}:00Z`), endsAt = new Date(startsAt.getTime() + 30 * 60000)
  const conflicts = await tx.scheduleEntry.findMany({ where: { barbershopId: f.tenant, professionalId: f.input.professionalId, releasedAt: null, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } }, include: { appointment: { select: { version: true } } } })
  const approval = { schemaVersion: 1, actorId: parent.createdById, authorizedAt: new Date().toISOString(), reason: f.prefix, targetVersion: parent.version, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), conflicts: conflicts.map(e => ({ entryId: e.id, appointmentId: e.appointmentId, entryVersion: e.version, appointmentVersion: e.appointment?.version, startsAt: e.startsAt.toISOString(), endsAt: e.endsAt.toISOString(), overlapMinutes: Math.ceil((Math.min(endsAt.getTime(), e.endsAt.getTime()) - Math.max(startsAt.getTime(), e.startsAt.getTime())) / 60000) })) }
  // This must fail before an audit can make the invalid occupation durable.
  await tx.scheduleEntry.create({ data: { barbershopId: f.tenant, professionalId: f.input.professionalId, appointmentId: parent.id, createdById: parent.createdById, kind: "APPOINTMENT", startsAt, endsAt, ...(authorized ? { overlapAuthorization: approval } : {}) } })
  throw new Error("Database guard did not reject invalid occupation")
}

const cases = ["normal", "owner", "assistant", "barber", "outside", "block", "third", "common_vs_overlap", "stale", "immutable", "audit", "idempotency", "rollback", "edit"] as const
runtime("Agenda overlap PostgreSQL: explicit disposable host, no DDL, no migrations", () => {
  it.each(cases)("%s rolls back every fixture", async scenario => {
    const { a, b, factory } = await clients(); let failed = false, rolledBack = false
    const diagnostic = scenario === "edit" ? editDiagnostic() : null
    const executionPrefix = `AGENDA_OVERLAP_TEST_${randomUUID()}`
    let firstException: unknown
    try {
      await prerequisite(a)
      await a.$transaction(async tx => {
        await tx.$executeRawUnsafe("SET LOCAL statement_timeout='12000ms'"); await tx.$executeRawUnsafe("SET LOCAL lock_timeout='5000ms'")
        if (diagnostic) {
          const [{ transaction_isolation }] = await tx.$queryRawUnsafe<{ transaction_isolation: string }[]>("SHOW transaction_isolation")
          diagnostic.isolation(transaction_isolation)
        }
        const observedTx = diagnostic ? diagnostic.trace(tx) : tx
        try {
          diagnostic?.mark("fixture")
          const f = await fixture(observedTx, factory, executionPrefix), api = factory(observedTx)
          const before = await tx.appointment.count({ where: { barbershopId: f.tenant } })
          diagnostic?.mark("initial_conflict_preview")
          const input = await proposal(api, f)
          if (scenario === "normal") await negative(tx, () => api.createAppointment(f.ctx, `${f.prefix}:normal`, { ...f.input, time: "10:15" }))
          else if (["assistant", "barber"].includes(scenario)) await negative(tx, () => api.createAppointment({ ...f.ctx, session: { ...f.ctx.session, tenantRole: scenario === "barber" ? "BARBER" : "ASSISTANT" } }, `${f.prefix}:denied`, input), 403)
          else if (scenario === "outside") await negative(tx, () => api.createAppointment(f.ctx, `${f.prefix}:outside`, { ...input, time: "12:15" }))
          else if (scenario === "block") {
            await api.createBlock(f.ctx, `${f.prefix}:block`, { professionalId: f.input.professionalId, date: f.input.date, time: "10:30", endDate: f.input.date, endTime: "10:45", blockReason: "MANUAL", reason: f.prefix, expectedVersion: 0 })
            await negative(tx, () => api.createAppointment(f.ctx, `${f.prefix}:blocked`, input))
          } else if (scenario === "stale") {
            const first = await tx.appointment.findFirstOrThrow({ where: { barbershopId: f.tenant } })
            await api.transition(f.ctx, `${f.prefix}:confirm`, first.id, "confirm", { expectedVersion: 0 })
            await negative(tx, () => api.createAppointment(f.ctx, `${f.prefix}:stale`, input))
          } else if (scenario === "audit") {
            const noEntryAudit = new Proxy(tx, { get(target, key) {
              if (key !== "checkoutAuditEvent") return Reflect.get(target, key)
              return new Proxy(target.checkoutAuditEvent, { get(delegate, operation) {
                if (operation !== "create") return Reflect.get(delegate, operation)
                return async (args: Prisma.CheckoutAuditEventCreateArgs) => args.data.entity === "ScheduleEntry" ? {} : delegate.create(args)
              } })
            } })
            await negative(tx, () => factory(noEntryAudit).createAppointment(f.ctx, `${f.prefix}:noaudit`, input))
          } else if (scenario === "rollback") {
            await negative(tx, async () => { await api.createAppointment(f.ctx, `${f.prefix}:rollback`, input); await checkpoint(tx); throw rollback }, "ROLLBACK")
          } else if (scenario === "edit") {
            diagnostic?.mark("edit_create_separate")
            const created = await api.createAppointment(f.ctx, `${f.prefix}:separate`, { ...f.input, time: "11:00" })
            diagnostic?.mark("edit_creation_checkpoint")
            await checkpoint(observedTx)
            const id = (created.body as { id: string }).id
            const { origin: _origin, ...editInput } = input; void _origin
            const { customer, items, professionalId, date } = f.input
            let info: OverlapInfo | undefined
            diagnostic?.mark("edit_preview")
            try { await api.previewAppointment(f.ctx, { mode: "EDIT", appointmentId: id, expectedVersion: 0, customer, items, professionalId, date, time: "10:15" }) } catch (error) {
              info = (error as { overlap?: OverlapInfo }).overlap
              if (!info) { await diagnostic?.capture(error, "previewAppointment"); throw error }
            }
            diagnostic?.mark("edit_assert_conflict")
            expect(!!info).toBe(true)
            diagnostic?.mark("edit_service")
            await api.editAppointment(f.ctx, `${f.prefix}:edit`, id, { ...editInput, reason: f.prefix, overlapToken: info!.token })
            diagnostic?.mark("edit_checkpoint")
            await checkpoint(observedTx)
          } else {
            const created = await api.createAppointment(f.ctx, `${f.prefix}:overlap`, input); await checkpoint(tx)
            const id = (created.body as { id: string }).id
            if (scenario === "third") { const third = await proposal(api, f, "10:20"); await negative(tx, () => api.createAppointment(f.ctx, `${f.prefix}:third`, third)); await negative(tx, () => rawMove(tx, factory, f, "10:20", true)) }
            if (scenario === "common_vs_overlap") { await negative(tx, () => api.createAppointment(f.ctx, `${f.prefix}:common`, { ...f.input, time: "10:35" })); await negative(tx, () => rawMove(tx, factory, f, "10:35", false)) }
            if (scenario === "immutable") {
              const entry = await tx.scheduleEntry.findFirstOrThrow({ where: { barbershopId: f.tenant, appointmentId: id, releasedAt: null } })
              await negative(tx, () => tx.scheduleEntry.update({ where: { id: entry.id }, data: { overlapAuthorization: { forged: true } } }))
            }
            if (scenario === "idempotency") {
              expect(await api.createAppointment(f.ctx, `${f.prefix}:overlap`, input)).toEqual(created)
              await negative(tx, () => api.createAppointment(f.ctx, `${f.prefix}:overlap`, { ...input, overlapReason: "different" }))
            }
            expect(await tx.appointment.count({ where: { barbershopId: f.tenant } })).toBe(before + 1)
          }
          diagnostic?.mark("final_deferred_checkpoint")
          await checkpoint(observedTx)
        } catch (error) { failed = true; firstException = error; await diagnostic?.capture(error) }
        throw rollback
      }, { isolationLevel: "Serializable", timeout: 60000, maxWait: 5000 }).catch(async error => {
        if (error !== rollback) { await diagnostic?.capture(error, "transaction_rollback"); throw new Error("Sanitized transaction failure; see diagnostic") }
        rolledBack = true
      })
      if (diagnostic) {
        diagnostic.mark("post_rollback_inventory")
        await assertRolledBack(a, executionPrefix, rolledBack)
        console.log("[agenda-overlap-diagnostic-summary] " + JSON.stringify({ originalFailurePreserved: firstException !== undefined, failed, rolledBack, commitAttempted: false }))
      }
      expect(rolledBack).toBe(true); expect(failed).toBe(false)
    } finally { await Promise.allSettled([a.$disconnect(), b.$disconnect()]) }
  }, 90000)
  it("two independent clients: only one confirmation wins; inventory of exclusive retained tenant", async () => {
    const { a, b, factory } = await clients(); let f: Awaited<ReturnType<typeof fixture>> | undefined
    try {
      await prerequisite(a)
      f = await a.$transaction(tx => fixture(tx, factory), { isolationLevel: "Serializable", timeout: 60000, maxWait: 5000 })
      const input = await proposal(factory(a), f)
      const outcomes = await Promise.allSettled([factory(a).createAppointment(f.ctx, `${f.prefix}:a`, input), factory(b).createAppointment(f.ctx, `${f.prefix}:b`, input)])
      expect(outcomes.filter(o => o.status === "fulfilled")).toHaveLength(1)
      expect(outcomes.filter(o => o.status === "rejected").every(o => o.status === "rejected" && o.reason?.status === 409)).toBe(true)
      expect(await a.appointment.count({ where: { barbershopId: f.tenant } })).toBe(2)
      expect(await a.scheduleEntry.count({ where: { barbershopId: f.tenant, releasedAt: null } })).toBe(2)
    } finally {
      try {
        if (f) {
          const where = { barbershopId: f.tenant }, ids = { id: true } as const
          const inventory = { tenant: f.tenant, user: f.user, memberships: await a.barbershopUser.findMany({ where, select: ids }), professionals: await a.professional.findMany({ where, select: ids }), services: await a.service.findMany({ where, select: ids }), professionalServices: await a.professionalService.findMany({ where, select: { professionalId: true, serviceId: true } }), calendars: await a.scheduleCalendar.findMany({ where, select: ids }), windows: await a.scheduleWeeklyWindow.findMany({ where, select: ids }), appointments: await a.appointment.findMany({ where, select: ids }), items: await a.appointmentItem.findMany({ where, select: ids }), components: await a.appointmentServiceComponent.findMany({ where, select: ids }), entries: await a.scheduleEntry.findMany({ where, select: ids }), actors: await a.checkoutActor.findMany({ where, select: ids }), audits: await a.checkoutAuditEvent.findMany({ where, select: ids }), idempotency: await a.checkoutIdempotency.findMany({ where, select: ids }) }
          console.log(JSON.stringify({ prefix: f.prefix, inventory, disposal: "Exclusive fixtures retained; discard with disposable branch. No cleanup bypass." }))
        }
      } finally { await Promise.allSettled([a.$disconnect(), b.$disconnect()]) }
    }
  }, 120000)
})
