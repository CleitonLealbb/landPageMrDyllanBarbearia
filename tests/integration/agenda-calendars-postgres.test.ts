import { randomUUID, createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import type { Prisma, PrismaClient } from "@prisma/client"
import type { Context } from "@/lib/agenda/authorization"
import type { CalendarInput } from "@/lib/agenda/calendar-validation"

// Opt-in only. Already migrated disposable database; NEVER executes DDL or
// migrations. Unit setup's DATABASE_URL is deliberately NOT the data source.
// Common cases roll back. The race keeps ONLY its exclusive prefix tenant.
vi.mock("@/lib/prisma", () => { throw new Error("Forbidden production singleton") })
const enabled = process.env.AGENDA_C1_POSTGRES_CONFIRM === "DISPOSABLE_NEON"
const runtime = enabled ? describe : describe.skip
const HOST = "ep-crimson-frost-acs98hkz.sa-east-1.aws.neon.tech"
const rollback = new Error("C1_ROLLBACK")
type Tx = Prisma.TransactionClient
type Services = typeof import("@/lib/agenda/factory")["createAgendaServices"]
function explicitUrl() {
  const value = process.env.AGENDA_C1_POSTGRES_URL
  if (!enabled || !value) throw new Error("Explicit disposable opt-in and URL required")
  let url: URL
  try { url = new URL(value) } catch { throw new Error("Invalid PostgreSQL URL") }
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== HOST || url.port && url.port !== "5432" || !url.pathname || url.pathname === "/" || url.hash) throw new Error("Unauthorized PostgreSQL target")
  for (const [key, parameter] of url.searchParams) if (!["sslmode", "channel_binding", "connection_limit", "connect_timeout", "pool_timeout", "pgbouncer", "schema"].includes(key) || key === "schema" && parameter !== "public") throw new Error("Unsupported PostgreSQL connection option")
  return value
}
async function clients() {
  const url = explicitUrl() // BEFORE any runtime client/factory import.
  const { PrismaClient } = await import("@prisma/client")
  const { createAgendaServices } = await import("@/lib/agenda/factory")
  const create = () => new PrismaClient({ datasources: { db: { url } }, errorFormat: "minimal", __internal: { configOverride: (c: Record<string, unknown>) => ({ ...c, relativeEnvPaths: {}, injectableEdgeEnv: undefined }) } } as ConstructorParameters<typeof PrismaClient>[0])
  return { a: create(), b: create(), services: createAgendaServices }
}
async function prerequisite(db: PrismaClient) {
  const rows = await db.$queryRaw<{ checksum: string }[]>`SELECT checksum FROM _prisma_migrations WHERE migration_name='20261103120000_agenda_calendar_publication' AND finished_at IS NOT NULL AND rolled_back_at IS NULL`
  expect(rows.length).toBe(1)
  expect(rows[0]?.checksum === createHash("sha256").update(readFileSync("prisma/migrations/20261103120000_agenda_calendar_publication/migration.sql")).digest("hex")).toBe(true)
}
async function fixture(tx: Tx) {
  const prefix = `AGENDA_C1_RUNTIME_TEST_${randomUUID()}`, tenant = `${prefix}:tenant`, user = `${prefix}:owner`, pro = `${prefix}:professional`
  await tx.barbershop.create({ data: { id: tenant, name: prefix, slug: prefix.toLowerCase(), status: "ACTIVE", timezone: "UTC" } })
  await tx.user.create({ data: { id: user, name: prefix, email: `${prefix}@example.invalid`, password: "!disabled", role: "BARBERSHOP_OWNER" } })
  await tx.barbershopUser.create({ data: { id: `${prefix}:membership`, barbershopId: tenant, userId: user, role: "BARBERSHOP_OWNER" } })
  await tx.professional.create({ data: { id: pro, barbershopId: tenant, name: prefix, role: "Test", permissionLevel: "BARBER", commission: 40, specialties: [], status: "ACTIVE" } })
  const ctx: Context = { barbershopId: tenant, session: { type: "USER", userId: user, barbershopId: tenant, tenantRole: "BARBERSHOP_OWNER", globalRole: null, sessionVersion: 0 } }
  const input = (date = "2020-01-01"): CalendarInput => ({ scope: "SHOP", date, time: "00:00", reason: prefix, week: Array.from({ length: 7 }, (_, weekday) => ({ weekday, windows: [{ startMinute: 480, endMinute: 720 }, { startMinute: 810, endMinute: 1200 }] })), exceptions: [{ date: "2095-12-25", kind: "CLOSED", reason: prefix, windows: [] }, { date: "2095-12-24", kind: "REPLACE_WINDOWS", reason: prefix, windows: [{ startMinute: 480, endMinute: 600 }] }] })
  return { prefix, tenant, pro, user, ctx, input }
}
function entity(result: { body: unknown }) { const body = result.body as { id: string }; expect(typeof body.id).toBe("string"); return body.id }
async function checkpoint(tx: Tx) { await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE"); await tx.$executeRawUnsafe("SET CONSTRAINTS ALL DEFERRED") }
async function reject(tx: Tx, work: () => Promise<unknown>) {
  await tx.$executeRawUnsafe("SAVEPOINT c1_negative")
  let failed = false
  try { await work(); await checkpoint(tx) } catch { failed = true } finally { await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT c1_negative"); await tx.$executeRawUnsafe("RELEASE SAVEPOINT c1_negative") }
  expect(failed).toBe(true)
}
const cases = ["draft", "multiple_drafts", "revision", "future", "supersession", "professional", "assistant", "barber", "tenant", "missing_audit", "wrong_audit", "immutable_child", "append_child", "no_delete", "stale", "invalid_exception", "appointment_preserved"] as const
async function graph(tx: Tx, services: Services, scenario: typeof cases[number]) {
  const f = await fixture(tx), api = services(tx)
  if (["assistant", "barber", "tenant"].includes(scenario)) {
    const ctx = scenario === "tenant" ? { ...f.ctx, barbershopId: "foreign" } : { ...f.ctx, session: { ...f.ctx.session, tenantRole: scenario === "barber" ? "BARBER" as const : "ASSISTANT" as const } }
    await expect(api.createCalendar(ctx, `${f.prefix}:key`, f.input())).rejects.toMatchObject({ status: 403 }); return
  }
  if (["missing_audit", "wrong_audit", "invalid_exception"].includes(scenario)) {
    const actor = await tx.checkoutActor.create({ data: { barbershopId: f.tenant, identityType: "USER", userId: f.user, roleSnapshot: "BARBERSHOP_OWNER", nameSnapshot: f.prefix } })
    await reject(tx, async () => {
      const row = await tx.scheduleCalendar.create({ data: { barbershopId: f.tenant, timezoneSnapshot: "UTC", scope: "SHOP", version: 1, changeReason: f.prefix, createdById: actor.id, effectiveFrom: new Date("2020-01-01Z") } })
      if (scenario === "invalid_exception") await tx.scheduleDateException.create({ data: { barbershopId: f.tenant, calendarId: row.id, date: new Date("2090-01-01Z"), kind: "REPLACE_WINDOWS", reason: f.prefix } })
      if (scenario !== "missing_audit") {
        const [{ content }] = await tx.$queryRawUnsafe<{ content: Prisma.JsonValue }[]>('SELECT agenda_calendar_content($1::text,$2::text) AS content', f.tenant, row.id)
        await tx.checkoutAuditEvent.create({ data: { barbershopId: f.tenant, actorId: actor.id, entity: "ScheduleCalendar", entityId: row.id, action: "agenda.calendar.draft", metadata: JSON.parse(JSON.stringify({ before: null, after: scenario === "wrong_audit" ? { ...row, changeReason: "wrong" } : row, reason: f.prefix, version: 1, calendarContent: content })) } })
      }
    }); return
  }
  const first = entity(await api.createCalendar(f.ctx, `${f.prefix}:first`, f.input())); await checkpoint(tx)
  const initial = await tx.scheduleCalendar.findUniqueOrThrow({ where: { barbershopId_id: { barbershopId: f.tenant, id: first } }, include: { weeklyWindows: true, dateExceptions: { include: { windows: true } } } })
  if (scenario === "draft") { expect(initial.publishedAt).toBeNull(); expect(initial.weeklyWindows.length).toBe(14); expect(initial.dateExceptions.length).toBe(2); return }
  if (scenario === "immutable_child") { await reject(tx, () => tx.scheduleWeeklyWindow.update({ where: { id: initial.weeklyWindows[0].id }, data: { startMinute: 300 } })); return }
  if (scenario === "append_child") { await reject(tx, () => tx.scheduleWeeklyWindow.create({ data: { barbershopId: f.tenant, calendarId: first, weekday: 1, startMinute: 1260, endMinute: 1320, validFrom: new Date("2020-01-01Z") } })); return }
  if (scenario === "no_delete") { await reject(tx, () => tx.scheduleCalendar.delete({ where: { id: first } })); return }
  await api.publishCalendar(f.ctx, `${f.prefix}:publish`, first, { expectedRevision: 0, acknowledgeImpact: true, reason: f.prefix }); await checkpoint(tx)
  let appointmentId: string | undefined, appointmentBefore: string | undefined
  if (scenario === "appointment_preserved") {
    const service = await tx.service.create({ data: { barbershopId: f.tenant, name: f.prefix, priceCents: 1000, durationMinutes: 30, status: "ACTIVE" } })
    await tx.professionalService.create({ data: { barbershopId: f.tenant, professionalId: f.pro, serviceId: service.id } })
    appointmentId = entity(await api.createAppointment(f.ctx, `${f.prefix}:appointment`, { professionalId: f.pro, date: "2090-01-02", time: "09:00", customer: { kind: "WALK_IN", name: f.prefix }, items: [{ kind: "SERVICE", catalogId: service.id, quantity: 1 }], origin: "ADMIN", expectedVersion: 0 })); await checkpoint(tx)
    appointmentBefore = JSON.stringify(await tx.appointment.findUniqueOrThrow({ where: { id: appointmentId }, include: { items: { include: { components: true } }, entries: true } }))
  }
  const before = JSON.stringify(await tx.scheduleCalendar.findUniqueOrThrow({ where: { id: first }, include: { weeklyWindows: true, dateExceptions: { include: { windows: true } } } }))
  const nextInput: CalendarInput = { ...f.input("2090-01-01"), sourceCalendarId: first }
  if (scenario === "appointment_preserved") nextInput.week.forEach(d => { d.windows = [] })
  if (scenario === "professional") { nextInput.scope = "PROFESSIONAL"; nextInput.professionalId = f.pro; delete nextInput.sourceCalendarId }
  const second = entity(await api.createCalendar(f.ctx, `${f.prefix}:second`, nextInput)); await checkpoint(tx)
  expect(JSON.stringify(await tx.scheduleCalendar.findUniqueOrThrow({ where: { id: first }, include: { weeklyWindows: true, dateExceptions: { include: { windows: true } } } }))).toBe(before)
  if (scenario === "multiple_drafts") { await api.createCalendar(f.ctx, `${f.prefix}:third`, nextInput); await checkpoint(tx); expect(await tx.scheduleCalendar.count({ where: { barbershopId: f.tenant, publishedAt: null } })).toBe(2); return }
  if (scenario === "revision") return
  if (scenario === "professional") { await api.publishCalendar(f.ctx, `${f.prefix}:professional-publish`, second, { expectedRevision: 0, acknowledgeImpact: true, reason: f.prefix }); await checkpoint(tx); expect(await tx.scheduleCalendar.count({ where: { barbershopId: f.tenant, publishedAt: { not: null }, effectiveUntil: null } })).toBe(2); return }
  if (scenario === "stale") { await expect(api.publishCalendar(f.ctx, `${f.prefix}:stale`, second, { expectedRevision: 0, acknowledgeImpact: true, reason: f.prefix })).rejects.toMatchObject({ status: 409 }); return }
  if (scenario === "appointment_preserved") await reject(tx, () => api.publishCalendar(f.ctx, `${f.prefix}:without-ack`, second, { expectedRevision: 1, acknowledgeImpact: false, reason: f.prefix }))
  await api.publishCalendar(f.ctx, `${f.prefix}:publish2`, second, { expectedRevision: 1, acknowledgeImpact: true, reason: f.prefix }); await checkpoint(tx)
  const old = await tx.scheduleCalendar.findUniqueOrThrow({ where: { id: first } }), next = await tx.scheduleCalendar.findUniqueOrThrow({ where: { id: second } })
  expect(old.effectiveUntil?.toISOString()).toBe(next.effectiveFrom.toISOString()); expect(old.supersededById).not.toBeNull(); expect(next.publishedAt! < next.effectiveFrom).toBe(true)
  if (appointmentId) expect(JSON.stringify(await tx.appointment.findUniqueOrThrow({ where: { id: appointmentId }, include: { items: { include: { components: true } }, entries: true } }))).toBe(appointmentBefore)
  expect(await tx.scheduleCalendar.count({ where: { barbershopId: f.tenant, publishedAt: { not: null }, effectiveFrom: { lte: new Date("2080-01-01Z") }, OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: new Date("2080-01-01Z") } }] } })).toBe(1)
}
runtime("C1 PostgreSQL guarded opt-in, no DDL", () => {
  it.each(cases)("%s", async scenario => {
    const { a, b, services } = await clients(); let failure = false, rolledBack = false
    try { await prerequisite(a); await a.$transaction(async tx => { await tx.$executeRawUnsafe("SET LOCAL statement_timeout='12000ms'"); await tx.$executeRawUnsafe("SET LOCAL lock_timeout='5000ms'"); try { await graph(tx, services, scenario); await checkpoint(tx) } catch { failure = true } throw rollback }, { isolationLevel: "Serializable", timeout: 60000, maxWait: 5000 }).catch(error => { if (error !== rollback) throw new Error("Sanitized PostgreSQL transaction failure"); rolledBack = true }); expect(rolledBack).toBe(true); expect(failure).toBe(false) } finally { await Promise.allSettled([a.$disconnect(), b.$disconnect()]) }
  }, 90000)
  it("two clients publish against one expectedRevision: one winner, retained exclusive fixtures", async () => {
    const { a, b, services } = await clients(); let tenant: string | undefined, prefix: string | undefined
    try {
      await prerequisite(a)
      const f = await a.$transaction(tx => fixture(tx)); tenant = f.tenant; prefix = f.prefix
      const first = entity(await services(a).createCalendar(f.ctx, `${f.prefix}:first`, f.input()))
      await services(a).publishCalendar(f.ctx, `${f.prefix}:pub`, first, { expectedRevision: 0, acknowledgeImpact: true, reason: f.prefix })
      const draftA = entity(await services(a).createCalendar(f.ctx, `${f.prefix}:a`, { ...f.input("2090-01-01"), sourceCalendarId: first })), draftB = entity(await services(a).createCalendar(f.ctx, `${f.prefix}:b`, { ...f.input("2090-01-02"), sourceCalendarId: first }))
      const outcomes = await Promise.allSettled([services(a).publishCalendar(f.ctx, `${f.prefix}:race-a`, draftA, { expectedRevision: 1, acknowledgeImpact: true, reason: f.prefix }), services(b).publishCalendar(f.ctx, `${f.prefix}:race-b`, draftB, { expectedRevision: 1, acknowledgeImpact: true, reason: f.prefix })])
      expect(outcomes.filter(o => o.status === "fulfilled").length).toBe(1)
      expect(await a.scheduleCalendar.count({ where: { barbershopId: tenant, publishedAt: { not: null }, effectiveUntil: null } })).toBe(1)
      expect(await a.scheduleCalendar.count({ where: { barbershopId: tenant, publishedAt: null } })).toBe(1)
    } finally {
      try { if (tenant) { const ids = await a.scheduleCalendar.findMany({ where: { barbershopId: tenant }, select: { id: true, version: true } }); console.log(JSON.stringify({ prefix, retained: { tenant, calendars: ids, actors: await a.checkoutActor.count({ where: { barbershopId: tenant } }), audit: await a.checkoutAuditEvent.count({ where: { barbershopId: tenant } }), idempotency: await a.checkoutIdempotency.count({ where: { barbershopId: tenant } }) }, disposal: "Descartar junto com a branch temporária; sem bypass ou limpeza de histórico." })) } } finally { await Promise.allSettled([a.$disconnect(), b.$disconnect()]) }
    }
  }, 120000)
})
