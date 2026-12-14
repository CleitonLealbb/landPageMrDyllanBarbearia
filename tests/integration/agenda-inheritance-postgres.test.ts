import { randomUUID, createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import type { Prisma, PrismaClient } from "@prisma/client"
import type { Context } from "@/lib/agenda/authorization"
import type { CalendarInput } from "@/lib/agenda/calendar-validation"
vi.mock("@/lib/prisma", () => { throw new Error("Production singleton forbidden") })
const enabled = process.env.AGENDA_INHERITANCE_POSTGRES_CONFIRM === "DISPOSABLE_NEON"
const runtime = enabled ? describe : describe.skip
const HOST = "ep-crimson-frost-acs98hkz.sa-east-1.aws.neon.tech"
const migration = "20261104120000_agenda_professional_calendar_inheritance"
type Tx = Prisma.TransactionClient
type Factory = typeof import("@/lib/agenda/factory")["createAgendaServices"]
const rollback = new Error("INHERITANCE_ROLLBACK")
function explicitUrl() {
  const value = process.env.AGENDA_INHERITANCE_POSTGRES_URL
  if (!enabled || !value) throw new Error("Explicit disposable target required")
  let parsed: URL
  try { parsed = new URL(value) } catch { throw new Error("Invalid disposable target") }
  if (!["postgres:", "postgresql:"].includes(parsed.protocol) || parsed.hostname !== HOST || parsed.port && parsed.port !== "5432" || parsed.pathname === "/" || !parsed.pathname || parsed.hash) throw new Error("Unauthorized disposable target")
  for (const [key, value] of parsed.searchParams) if (!["sslmode", "channel_binding", "connection_limit", "connect_timeout", "pool_timeout", "pgbouncer", "schema"].includes(key) || key === "schema" && value !== "public") throw new Error("Unsupported connection option")
  return value
}
async function clients() {
  const url = explicitUrl() // BEFORE dynamic runtime imports; no dotenv or singleton.
  const { PrismaClient } = await import("@prisma/client")
  const { createAgendaServices } = await import("@/lib/agenda/factory")
  const make = () => new PrismaClient({ datasources: { db: { url } }, errorFormat: "minimal", __internal: { configOverride: (config: Record<string, unknown>) => ({ ...config, relativeEnvPaths: {}, injectableEdgeEnv: undefined }) } } as ConstructorParameters<typeof PrismaClient>[0])
  return { a: make(), b: make(), services: createAgendaServices }
}
async function prerequisite(db: PrismaClient) {
  const rows = await db.$queryRaw<{ checksum: string }[]>`SELECT checksum FROM _prisma_migrations WHERE migration_name=${migration} AND finished_at IS NOT NULL AND rolled_back_at IS NULL`
  expect(rows).toHaveLength(1)
  expect(rows[0].checksum === createHash("sha256").update(readFileSync(`prisma/migrations/${migration}/migration.sql`)).digest("hex")).toBe(true)
}
async function fixture(tx: Tx) {
  const prefix = `AGENDA_INHERITANCE_TEST_${randomUUID()}`, tenant = `${prefix}:tenant`, user = `${prefix}:owner`, pro = `${prefix}:pro`
  await tx.barbershop.create({ data: { id: tenant, name: prefix, slug: prefix.toLowerCase(), status: "ACTIVE", timezone: "UTC" } })
  await tx.user.create({ data: { id: user, name: prefix, email: `${prefix}@example.invalid`, password: "!disabled", role: "BARBERSHOP_OWNER" } })
  await tx.barbershopUser.create({ data: { id: `${prefix}:membership`, barbershopId: tenant, userId: user, role: "BARBERSHOP_OWNER" } })
  await tx.professional.create({ data: { id: pro, barbershopId: tenant, name: prefix, role: "Test", permissionLevel: "BARBER", commission: 40, specialties: [], status: "ACTIVE" } })
  const ctx: Context = { barbershopId: tenant, session: { type: "USER", userId: user, barbershopId: tenant, tenantRole: "BARBERSHOP_OWNER", globalRole: null, sessionVersion: 0 } }
  const input = (individual = false, future = false): CalendarInput => ({ scope: individual ? "PROFESSIONAL" : "SHOP", professionalId: individual ? pro : null, date: future ? "2090-01-01" : "2020-01-01", time: "00:00", reason: prefix, week: Array.from({ length: 7 }, (_, weekday) => ({ weekday, windows: [{ startMinute: 480, endMinute: individual ? 720 : 1200 }] })), exceptions: [] })
  return { prefix, tenant, user, pro, ctx, input }
}
type Fixture = Awaited<ReturnType<typeof fixture>>
function field(result: { body: unknown }, key: string): string { const body = result.body; if (!body || typeof body !== "object" || !(key in body) || typeof Reflect.get(body, key) !== "string") throw new Error("Invalid response field"); return Reflect.get(body, key) as string }
async function publish(db: Tx | PrismaClient, services: Factory, f: Fixture, individual = false, future = false, expectedRevision = 0) {
  const api = services(db), draft = await api.createCalendar(f.ctx, `${f.prefix}:draft:${individual}:${future}`, f.input(individual, future))
  await api.publishCalendar(f.ctx, `${f.prefix}:publish:${individual}:${future}`, field(draft, "id"), { expectedRevision, acknowledgeImpact: true, reason: f.prefix })
  return field(draft, "id")
}
async function checkpoint(tx: Tx) { await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE"); await tx.$executeRawUnsafe("SET CONSTRAINTS ALL DEFERRED") }
async function counts(tx: Tx, tenant: string) { return Promise.all([tx.checkoutActor.count({ where: { barbershopId: tenant } }), tx.checkoutAuditEvent.count({ where: { barbershopId: tenant } }), tx.checkoutIdempotency.count({ where: { barbershopId: tenant } }), tx.scheduleCalendar.count({ where: { barbershopId: tenant } })]) }
const cases = ["inherit", "future_no_writes", "no_personalization", "replay_and_divergent", "version", "missing_audit", "rollback"] as const
runtime("Inheritance PostgreSQL opt-in: no DDL, exclusive fixtures", () => {
  it.each(cases)("%s rolls back all fixtures", async scenario => {
    const { a, b, services } = await clients(); let tenant: string | undefined, completed = false
    try {
      await prerequisite(a)
      await a.$transaction(async tx => {
        await tx.$executeRawUnsafe("SET LOCAL statement_timeout='12000ms'"); await tx.$executeRawUnsafe("SET LOCAL lock_timeout='5000ms'")
        const f = await fixture(tx); tenant = f.tenant; const api = services(tx)
        await publish(tx, services, f); const id = scenario === "no_personalization" ? null : await publish(tx, services, f, true); await checkpoint(tx)
        if (scenario === "future_no_writes") { await publish(tx, services, f, true, true, 1); await checkpoint(tx) }
        const input = { expectedRevision: id ? 1 : 0, expectedShopRevision: 1, reason: f.prefix }, before = await counts(tx, f.tenant)
        if (scenario === "future_no_writes" || scenario === "version") {
          await expect(api.inheritCalendar(f.ctx, `${f.prefix}:inherit`, f.pro, scenario === "version" ? { ...input, expectedRevision: 99 } : input)).rejects.toMatchObject({ status: 409 })
          expect(await counts(tx, f.tenant)).toEqual(before)
        } else if (scenario === "missing_audit") {
          await tx.$executeRawUnsafe("SAVEPOINT negative_inheritance")
          let refused = false
          try { const actor = await tx.checkoutActor.findFirstOrThrow({ where: { barbershopId: f.tenant } }); await tx.scheduleCalendar.update({ where: { id: id! }, data: { effectiveUntil: new Date(), supersededById: actor.id } }); await checkpoint(tx) } catch { refused = true }
          await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT negative_inheritance"); await tx.$executeRawUnsafe("RELEASE SAVEPOINT negative_inheritance"); expect(refused).toBe(true)
        } else if (scenario === "rollback") {
          const injected = new Error("INHERITANCE_INJECTED_AFTER_UPDATE")
          const calendar = new Proxy(tx.scheduleCalendar, { get: (target, property) => property === "update" ? async (args: Parameters<Tx["scheduleCalendar"]["update"]>[0]) => { await target.update(args); throw injected } : Reflect.get(target, property) })
          const failing = new Proxy(tx, { get: (target, property) => property === "scheduleCalendar" ? calendar : Reflect.get(target, property) })
          await expect(services(failing).inheritCalendar(f.ctx, `${f.prefix}:inherit`, f.pro, input)).rejects.toBe(injected)
          completed = true; throw rollback
        } else {
          const original = id ? await tx.scheduleWeeklyWindow.findMany({ where: { barbershopId: f.tenant, calendarId: id }, orderBy: { id: "asc" } }) : []
          const result = await api.inheritCalendar(f.ctx, `${f.prefix}:inherit`, f.pro, input); await checkpoint(tx)
          expect(result.body.inherited).toBe(true); expect(result.body.changed).toBe(id !== null)
          if (id) expect(await tx.scheduleWeeklyWindow.findMany({ where: { barbershopId: f.tenant, calendarId: id }, orderBy: { id: "asc" } })).toEqual(original)
          const available = await (await import("@/lib/agenda/availability")).dayAvailability(tx, f.tenant, f.pro, new Date(field(result, "effectiveAt")), "UTC")
          expect(available.windows).toEqual([{ startMinute: 480, endMinute: 1200 }])
          expect(await tx.scheduleCalendar.count({ where: { barbershopId: f.tenant } })).toBe(before[3])
          if (scenario === "replay_and_divergent") {
            const after = await counts(tx, f.tenant)
            expect(await api.inheritCalendar(f.ctx, `${f.prefix}:inherit`, f.pro, input)).toEqual(result)
            await expect(api.inheritCalendar(f.ctx, `${f.prefix}:inherit`, f.pro, { ...input, reason: "Different" })).rejects.toMatchObject({ status: 409 })
            expect(await counts(tx, f.tenant)).toEqual(after)
          }
        }
        completed = true; throw rollback
      }, { isolationLevel: "Serializable", maxWait: 5000, timeout: 60000 }).catch(error => { if (error !== rollback) throw new Error("Sanitized PostgreSQL test failure") })
      expect(completed).toBe(true); expect(await a.barbershop.count({ where: { id: tenant } })).toBe(0)
    } catch { throw new Error(`Sanitized inheritance scenario failed: ${scenario}`) } finally { await Promise.allSettled([a.$disconnect(), b.$disconnect()]) }
  }, 90000)
  it("publication versus inheritance: only one winner, inventory retained for disposable branch", async () => {
    const { a, b, services } = await clients(); let f: Fixture | undefined
    try {
      await prerequisite(a); f = await a.$transaction(tx => fixture(tx)); const current = f
      await publish(a, services, current); await publish(a, services, current, true)
      const future = await services(a).createCalendar(current.ctx, `${current.prefix}:race-draft`, current.input(true, true))
      const outcomes = await Promise.allSettled([services(a).inheritCalendar(current.ctx, `${current.prefix}:race-inherit`, current.pro, { expectedRevision: 1, expectedShopRevision: 1, reason: current.prefix }), services(b).publishCalendar(current.ctx, `${current.prefix}:race-publish`, field(future, "id"), { expectedRevision: 1, acknowledgeImpact: true, reason: current.prefix })])
      expect(outcomes.filter(r => r.status === "fulfilled")).toHaveLength(1)
      const inherited = await a.checkoutAuditEvent.count({ where: { barbershopId: current.tenant, action: "agenda.calendar.inherit" } })
      const futureCount = await a.scheduleCalendar.count({ where: { barbershopId: current.tenant, scope: "PROFESSIONAL", publishedAt: { not: null }, effectiveFrom: { gt: new Date() } } })
      expect(inherited + futureCount).toBe(1)
    } catch { throw new Error("Sanitized inheritance concurrency failure") } finally {
      try { if (f) console.log(JSON.stringify({ prefix: f.prefix, disposal: "Discard with the entire temporary branch; no history cleanup or bypass.", inventory: { tenant: f.tenant, user: f.user, professionals: await a.professional.findMany({ where: { barbershopId: f.tenant }, select: { id: true } }), memberships: await a.barbershopUser.findMany({ where: { barbershopId: f.tenant }, select: { id: true } }), calendars: await a.scheduleCalendar.findMany({ where: { barbershopId: f.tenant }, select: { id: true } }), weeklyWindows: await a.scheduleWeeklyWindow.findMany({ where: { barbershopId: f.tenant }, select: { id: true } }), actors: await a.checkoutActor.findMany({ where: { barbershopId: f.tenant }, select: { id: true } }), audit: await a.checkoutAuditEvent.findMany({ where: { barbershopId: f.tenant }, select: { id: true } }), idempotency: await a.checkoutIdempotency.findMany({ where: { barbershopId: f.tenant }, select: { id: true } }) } })) } catch { console.log("INVENTORY_INCOMPLETE: retain and discard the exclusive prefix tenant with branch") } finally { await Promise.allSettled([a.$disconnect(), b.$disconnect()]) }
    }
  }, 120000)
})
