import { Prisma, type Appointment } from "@prisma/client"
import { db, owner, setupCheckout } from "./checkout"
import type { AgendaClient, AgendaDatabase } from "@/lib/agenda/client"
export { db, owner }
export const input = { professionalId: "pro", date: "2026-11-02", time: "10:00", customer: { kind: "WALK_IN" as const, name: "Cliente avulso" }, items: [{ kind: "SERVICE" as const, catalogId: "service", quantity: 1 }], origin: "ADMIN" as const, expectedVersion: 0 as const }
export function app(overrides: Partial<Appointment> = {}): Appointment {
  return { id: "appointment", barbershopId: "shop", professionalId: "pro", customerId: null, customerNameSnapshot: "Cliente avulso", customerContactSnapshot: null, professionalNameSnapshot: "Profissional", timezoneSnapshot: "UTC", origin: "ADMIN", status: "SCHEDULED", version: 0, plannedDurationMinutes: 30, adjustedDurationMinutes: null, durationAdjustmentReason: null, durationAdjustedById: null, internalNotes: null, createdById: "actor", updatedById: "actor", startedById: null, createdAt: new Date("2026-10-01T10:00Z"), updatedAt: new Date("2026-10-01T10:00Z"), startedAt: null, completedAt: null, canceledAt: null, cancellationReason: null, cancellationOrigin: null, noShowAt: null, noShowReason: null, ...overrides }
}
export function entry(overrides = {}) { return { id: "entry", barbershopId: "shop", professionalId: "pro", appointmentId: "appointment", kind: "APPOINTMENT", blockReason: null, reason: null, startsAt: new Date("2026-11-02T10:00Z"), endsAt: new Date("2026-11-02T10:30Z"), overlapAuthorization: null, createdBy: { nameSnapshot: "Owner" }, createdById: "actor", createdAt: new Date("2026-10-01T00:00Z"), releasedAt: null, releasedById: null, releaseReason: null, version: 0, ...overrides } }
export const client = db as unknown as AgendaClient
export const tx = () => new Proxy(db, { get: (target, key) => key === "$transaction" ? undefined : Reflect.get(target, key) }) as unknown as AgendaDatabase
export function setupAgenda() {
  setupCheckout()
  db.checkoutAuditEvent.findFirst.mockResolvedValue(null)
  db.$transaction.mockImplementation(async (...args: unknown[]) => (args[0] as (db: AgendaDatabase) => Promise<unknown>)(tx()))
  db.barbershop.findFirst.mockResolvedValue({ timezone: "UTC" })
  db.professional.findFirst.mockResolvedValue({ id: "pro", name: "Profissional", commission: 40, services: [{ serviceId: "service" }, { serviceId: "service2" }] })
  db.servicePackage.findMany.mockResolvedValue([])
  db.scheduleCalendar.findMany.mockResolvedValue([{ id: "calendar", scope: "SHOP", professionalId: null, timezoneSnapshot: "UTC", effectiveFrom: new Date("2026-01-01T00:00Z"), effectiveUntil: null, weeklyWindows: [0, 1, 2, 3, 4, 5, 6].map(weekday => ({ weekday, startMinute: 480, endMinute: 1080, validFrom: new Date("2026-01-01"), validUntil: null })), dateExceptions: [] }])
  db.scheduleEntry.findMany.mockResolvedValue([])
  db.scheduleEntry.findFirst.mockResolvedValue(null)
  db.scheduleEntry.create.mockImplementation(async (...args: unknown[]) => ({ ...entry(), ...(args[0] as { data: object }).data }))
  db.scheduleEntry.update.mockImplementation(async (...args: unknown[]) => ({ ...entry(), ...(args[0] as { data: object }).data, version: 1 }))
  db.appointmentItem.findMany.mockResolvedValue([])
  db.appointmentItem.create.mockImplementation(async (...args: unknown[]) => ({ id: "appointment-item", createdAt: new Date(), ...(args[0] as { data: object }).data }))
  db.appointmentServiceComponent.create.mockImplementation(async (...args: unknown[]) => ({ id: "appointment-component", createdAt: new Date(), ...(args[0] as { data: object }).data }))
  db.saleServiceComponent.create.mockResolvedValue({ id: "sale-component" })
  db.appointment.create.mockImplementation(async (...args: unknown[]) => ({ ...app(), ...(args[0] as { data: object }).data }))
  db.appointment.update.mockImplementation(async (...args: unknown[]) => ({ ...app(), ...(args[0] as { data: object }).data, version: 1 }))
  db.appointment.findFirst.mockImplementation(async (...args: unknown[]) => {
    const select = (args[0] as { select?: { entries?: unknown } }).select
    return select?.entries ? { ...app(), createdBy: { nameSnapshot: "Autor histórico", roleSnapshot: "BARBERSHOP_OWNER" }, entries: [entry()], items: [], sales: [] } : app()
  })
  db.appointment.findMany.mockResolvedValue([])
  db.$executeRaw.mockResolvedValue(0)
}
export function postgres(code: string) { return new Prisma.PrismaClientKnownRequestError("private SQL and constraint", { code: "P2010", clientVersion: "6.6.0", meta: { code } }) }
export { owner as context }
