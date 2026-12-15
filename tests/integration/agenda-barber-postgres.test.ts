import { randomUUID } from "node:crypto"
import type { Appointment, Prisma } from "@prisma/client"
import { describe, expect, it } from "vitest"

// Disabled unless explicitly opted into an ALREADY MIGRATED disposable LOCAL
// database. Never use DATABASE_URL, migrate, load dotenv, or clean around guards.
// Every scenario rolls back, including successful creation and deferred checks.
const enabled = process.env.AGENDA_BARBER_POSTGRES_CONFIRM === "LOCAL_DISPOSABLE"
const runtime = enabled ? describe : describe.skip
const rollback = new Error("AGENDA_BARBER_TEST_ROLLBACK")
type Tx = Prisma.TransactionClient
type Case = "own" | "other" | "revoked" | "inactiveProfessional" | "inactiveTenant" | "historicalActor" | "unlinked" | "orphan" | "reschedule" | "changeProfessional" | "duration" | "missingAudit" | "wrongDuration" | "block" | "pastBlock" | "otherBlock" | "releaseBlock" | "owner" | "assistant"

function explicitUrl() {
  const value = process.env.AGENDA_BARBER_POSTGRES_URL
  if (!value || !enabled) throw new Error("Explicit disposable-local opt-in required")
  const url = new URL(value)
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !["localhost", "127.0.0.1"].includes(url.hostname) || !url.pathname || url.pathname === "/" || url.hash || url.search) throw new Error("Only explicit disposable-local PostgreSQL allowed")
  url.searchParams.set("connection_limit", "1")
  url.searchParams.set("connect_timeout", "5")
  url.searchParams.set("pool_timeout", "5")
  return url.toString()
}
async function fixture(tx: Tx, scenario: Case) {
  const prefix = `AGENDA_BARBER_TEST_${randomUUID()}`, tenant = `${prefix}:tenant`, user = `${prefix}:user`, pro = `${prefix}:pro`, other = `${prefix}:other`, actor = `${prefix}:actor`, service = `${prefix}:service`
  const role = scenario === "owner" ? "BARBERSHOP_OWNER" : scenario === "assistant" ? "ASSISTANT" : "BARBER"
  await tx.barbershop.create({ data: { id: tenant, name: prefix, slug: prefix.toLowerCase(), status: "ACTIVE", timezone: "UTC" } })
  await tx.user.create({ data: { id: user, name: prefix, email: `${prefix}@example.invalid`, password: "!disabled", role } })
  await tx.barbershopUser.create({ data: { id: `${prefix}:member`, barbershopId: tenant, userId: user, role } })
  for (const id of [pro, other]) await tx.professional.create({ data: { id, barbershopId: tenant, userId: id === pro && scenario !== "unlinked" ? user : null, name: id, role: "Fixture", permissionLevel: "BARBER", commission: 40, specialties: [], status: "ACTIVE" } })
  await tx.checkoutActor.create({ data: { id: actor, barbershopId: tenant, identityType: "USER", userId: user, roleSnapshot: role, nameSnapshot: prefix } })
  await tx.service.create({ data: { id: service, barbershopId: tenant, name: service, priceCents: 1000, durationMinutes: 25, status: "ACTIVE" } })
  for (const professionalId of [pro, other]) await tx.professionalService.create({ data: { barbershopId: tenant, professionalId, serviceId: service } })
  if (scenario === "revoked" || scenario === "historicalActor") await tx.barbershopUser.update({ where: { barbershopId_userId: { barbershopId: tenant, userId: user } }, data: { role: "ASSISTANT" } })
  if (scenario === "inactiveProfessional") await tx.professional.update({ where: { id: pro }, data: { status: "INACTIVE" } })
  if (scenario === "inactiveTenant") await tx.barbershop.update({ where: { id: tenant }, data: { status: "INACTIVE" } })
  const audit = (entity: string, row: { id: string }, before: unknown = null, version = 0) => tx.checkoutAuditEvent.create({ data: { id: `${prefix}:audit:${randomUUID()}`, barbershopId: tenant, actorId: actor, action: "agenda.barber_test", entity, entityId: row.id, metadata: JSON.parse(JSON.stringify({ before, after: row, version, reason: prefix })) as Prisma.InputJsonObject } })
  return { prefix, tenant, actor, pro, other, service, audit }
}
async function graph(tx: Tx, scenario: Case) {
  const f = await fixture(tx, scenario), { prefix, tenant, actor, pro, other, service, audit } = f
  const professionalId = scenario === "other" || scenario === "otherBlock" ? other : pro
  const startsAt = new Date(Date.now() + (scenario === "pastBlock" ? -86400000 : 86400000))
  const endsAt = new Date(startsAt.getTime() + 25 * 60000)
  let parent: Appointment | undefined
  const isBlock = ["block", "pastBlock", "otherBlock", "releaseBlock"].includes(scenario)
  if (!isBlock && scenario !== "orphan") {
    parent = await tx.appointment.create({ data: { id: `${prefix}:appointment`, barbershopId: tenant, professionalId, customerNameSnapshot: "Walk-in", professionalNameSnapshot: professionalId, timezoneSnapshot: "UTC", origin: "WALK_IN", plannedDurationMinutes: 25, createdById: actor, updatedById: actor } })
    const item = await tx.appointmentItem.create({ data: { id: `${prefix}:item`, barbershopId: tenant, appointmentId: parent.id, professionalId, serviceId: service, kind: "SERVICE", nameSnapshot: service, professionalNameSnapshot: professionalId, priceCentsSnapshot: 1000, durationMinutesSnapshot: 25, quantity: 1, ordinal: 1, componentCountSnapshot: 1, createdById: actor } })
    const component = await tx.appointmentServiceComponent.create({ data: { id: `${prefix}:component`, barbershopId: tenant, appointmentItemId: item.id, professionalId, serviceId: service, serviceNameSnapshot: service, professionalNameSnapshot: professionalId, priceCentsSnapshot: 1000, durationMinutesSnapshot: 25, ordinal: 1 } })
    if (scenario !== "missingAudit") { await audit("Appointment", parent); await audit("AppointmentItem", item); await audit("AppointmentServiceComponent", component) }
  }
  const entry = await tx.scheduleEntry.create({ data: { id: `${prefix}:entry`, barbershopId: tenant, professionalId, appointmentId: isBlock ? null : parent?.id ?? `${prefix}:nonexistent`, kind: isBlock ? "BLOCK" : "APPOINTMENT", blockReason: isBlock ? "MANUAL" : null, reason: isBlock ? prefix : null, startsAt, endsAt: scenario === "wrongDuration" ? new Date(endsAt.getTime() + 60000) : endsAt, createdById: actor } })
  await audit("ScheduleEntry", entry)
  await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE")
  await tx.$executeRawUnsafe("SET CONSTRAINTS ALL DEFERRED")
  if (scenario === "reschedule" || scenario === "releaseBlock") {
    const released = await tx.scheduleEntry.update({ where: { id: entry.id }, data: { version: 1, releasedAt: new Date(), releasedById: actor, releaseReason: prefix } })
    await audit("ScheduleEntry", released, entry, 1)
  }
  if (scenario === "changeProfessional" && parent) await tx.appointment.update({ where: { id: parent.id }, data: { professionalId: other, version: 1, updatedById: actor } })
  if (scenario === "duration" && parent) await tx.appointment.update({ where: { id: parent.id }, data: { adjustedDurationMinutes: 30, durationAdjustmentReason: prefix, durationAdjustedById: actor, version: 1, updatedById: actor } })
  await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE")
  if (["own", "owner", "assistant"].includes(scenario)) {
    expect(await tx.appointment.count({ where: { barbershopId: tenant } })).toBe(1)
    expect(await tx.appointmentItem.count({ where: { barbershopId: tenant } })).toBe(1)
    expect(await tx.appointmentServiceComponent.count({ where: { barbershopId: tenant } })).toBe(1)
    expect(await tx.checkoutAuditEvent.count({ where: { barbershopId: tenant } })).toBe(4)
  }
  return prefix
}

runtime("Agenda BARBER: PostgreSQL local opt-in, sempre rollback", () => {
  const success: Case[] = ["own", "block", "releaseBlock", "owner", "assistant"]
  const cases: Case[] = [...success, "other", "revoked", "inactiveProfessional", "inactiveTenant", "historicalActor", "unlinked", "orphan", "reschedule", "changeProfessional", "duration", "missingAudit", "wrongDuration", "pastBlock", "otherBlock"]
  it.each(cases)("%s", async scenario => {
    const url = explicitUrl() // Before the first runtime Prisma import.
    const { PrismaClient } = await import("@prisma/client")
    const client = new PrismaClient({ datasources: { db: { url } }, errorFormat: "minimal", __internal: { configOverride: (config: Record<string, unknown>) => ({ ...config, relativeEnvPaths: {} }) } } as ConstructorParameters<typeof PrismaClient>[0])
    let completed = false, failure: unknown, rolledBack = false
    try {
      await client.$transaction(async tx => {
        await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '10000ms'")
        await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '5000ms'")
        try { await graph(tx, scenario); completed = true } catch (error) { failure = error }
        throw rollback
      }, { isolationLevel: "Serializable", timeout: 30000, maxWait: 5000 }).catch(error => { if (error !== rollback) throw new Error("Unexpected local transaction failure"); rolledBack = true })
      expect(rolledBack).toBe(true)
      expect(completed).toBe(success.includes(scenario))
      if (!success.includes(scenario)) {
        // No connector message, SQL, URL or stack in assertion diagnostics.
        const error = failure as { name?: string; code?: string; meta?: { code?: string }; message?: string }
        expect(["PrismaClientUnknownRequestError", "PrismaClientKnownRequestError"]).toContain(error?.name)
        const state = error.code === "P2003" ? "23503" : error.code === "P2004" ? "23514" : error.meta?.code ?? error.message?.match(/PostgresError \{ code: (?:"(23514|23503)"|SqlState\(E(23514|23503)\))/)?.slice(1).find(Boolean)
        expect(["23514", "23503"]).toContain(state)
      }
    } finally { await client.$disconnect() }
  }, 40000)
})
