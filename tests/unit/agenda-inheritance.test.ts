import { beforeEach, describe, expect, it } from "vitest"
import { createAgendaServices } from "@/lib/agenda/factory"
import { FUTURE_CALENDAR_CONFLICT } from "@/lib/agenda/calendars"
import { dayAvailability } from "@/lib/agenda/availability"
import { db, client, owner, setupAgenda } from "../setup/agenda"
import { role } from "../setup/checkout"
const now = new Date("2026-11-04T12:00:00Z")
function row(scope = "PROFESSIONAL", overrides = {}) { return { id: scope === "SHOP" ? "general" : "individual", barbershopId: "shop", professionalId: scope === "SHOP" ? null : "pro", scope, timezoneSnapshot: "UTC", version: 1, changeReason: "Hours", createdById: "historical", supersededById: null, effectiveFrom: new Date("2020-01-01Z"), effectiveUntil: null, publishedAt: new Date("2020-01-01Z"), weeklyWindows: [{ weekday: 3, startMinute: 480, endMinute: scope === "SHOP" ? 1200 : 720, validFrom: new Date("2020-01-01Z"), validUntil: null }], dateExceptions: [], ...overrides } }
const payload = { expectedRevision: 1, expectedShopRevision: 1, reason: "Usar jornada geral" }
const api = () => createAgendaServices(client)
let individual: ReturnType<typeof row> | null
let future: boolean
beforeEach(() => {
  setupAgenda(); individual = row(); future = false
  db.$queryRaw.mockResolvedValue([{ now }])
  db.scheduleCalendar.update.mockResolvedValue(row())
  db.scheduleCalendar.findFirst.mockImplementation(async (...args: unknown[]) => {
    const where = (args[0] as { where: { scope: string; effectiveFrom?: { gt?: Date; lte?: Date } } }).where
    if (where.scope === "SHOP") return row("SHOP")
    if (where.effectiveFrom?.gt) return future ? { id: "future" } : null
    return individual
  })
})
describe("Agenda: retorno auditado à herança", () => {
  it("closes only an active open publication, preserving content and audit before update", async () => {
    const before = JSON.stringify(individual), result = await api().inheritCalendar(owner, "key", "pro", payload)
    expect(result.body).toMatchObject({ inherited: true, changed: true, effectiveAt: now.toISOString(), calendar: { id: "individual", effectiveUntil: now.toISOString(), revision: 1 } })
    expect(db.scheduleCalendar.update).toHaveBeenCalledWith({ where: { barbershopId_id: { barbershopId: "shop", id: "individual" } }, data: { effectiveUntil: now, supersededById: "actor" } })
    expect(db.checkoutAuditEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "agenda.calendar.inherit", metadata: expect.objectContaining({ expectedRevision: 1, before: expect.objectContaining({ effectiveUntil: null }), after: expect.objectContaining({ effectiveUntil: now.toISOString() }), calendarContent: expect.any(Object) }) }) }))
    expect(db.checkoutAuditEvent.create.mock.invocationCallOrder[0]).toBeLessThan(db.scheduleCalendar.update.mock.invocationCallOrder[0])
    expect(JSON.stringify(individual)).toBe(before)
    expect(db.$transaction.mock.calls[0][1]).toMatchObject({ isolationLevel: "Serializable", timeout: 30000 })
    for (const table of [db.scheduleCalendar, db.scheduleWeeklyWindow, db.scheduleDateException, db.scheduleExceptionWindow]) expect(table.create).not.toHaveBeenCalled()
  })
  it("future publication fails before ANY write, under the same transaction and scope lock", async () => {
    future = true
    await expect(api().inheritCalendar(owner, "key", "pro", payload)).rejects.toMatchObject({ status: 409, message: FUTURE_CALENDAR_CONFLICT })
    for (const delegate of [db.checkoutActor, db.checkoutAuditEvent, db.checkoutIdempotency, db.scheduleCalendar]) { expect(delegate.create).not.toHaveBeenCalled(); expect(delegate.update).not.toHaveBeenCalled() }
    const futureRead = db.scheduleCalendar.findFirst.mock.invocationCallOrder[0]
    expect(db.$queryRaw.mock.invocationCallOrder[1]).toBeLessThan(futureRead)
    const locks = db.$queryRaw.mock.calls.slice(0, 2).map(call => (call[0] as { values: unknown[] }).values[0])
    expect(locks).toEqual(["shop\u001fSHOP\u001f", "shop\u001fPROFESSIONAL\u001fpro"])
  })
  it("bounded active publication is a conflict without writes", async () => {
    individual = row("PROFESSIONAL", { effectiveUntil: new Date("2090-01-01Z") })
    await expect(api().inheritCalendar(owner, "key", "pro", payload)).rejects.toMatchObject({ status: 409 })
    expect(db.checkoutActor.create).not.toHaveBeenCalled(); expect(db.scheduleCalendar.update).not.toHaveBeenCalled()
  })
  it("no personalization has a coherent repeatable no-op; no calendar or fake Sale created", async () => {
    individual = null
    const input = { ...payload, expectedRevision: 0 }, first = await api().inheritCalendar(owner, "key", "pro", input)
    expect(first.body).toMatchObject({ inherited: true, changed: false, calendar: null })
    const data = (db.checkoutIdempotency.create.mock.calls[0][0] as { data: object }).data
    db.checkoutIdempotency.findUnique.mockResolvedValue(data)
    expect(await api().inheritCalendar(owner, "key", "pro", input)).toEqual(first)
    expect(db.scheduleCalendar.update).not.toHaveBeenCalled(); expect(db.checkoutAuditEvent.create).not.toHaveBeenCalled()
    expect(data).toHaveProperty("saleId", null)
  })
  it("same intention replays identically even after another future publication; divergent payload conflicts", async () => {
    const first = await api().inheritCalendar(owner, "same", "pro", payload)
    const data = (db.checkoutIdempotency.create.mock.calls[0][0] as { data: object }).data
    db.checkoutIdempotency.findUnique.mockResolvedValue(data); future = true
    expect(await api().inheritCalendar(owner, "same", "pro", payload)).toEqual(first)
    await expect(api().inheritCalendar(owner, "same", "pro", { ...payload, reason: "Different" })).rejects.toMatchObject({ status: 409 })
    expect(db.scheduleCalendar.update).toHaveBeenCalledOnce(); expect(db.checkoutIdempotency.create).toHaveBeenCalledOnce()
  })
  it.each(["ASSISTANT", "BARBER"] as const)("%s cannot mutate even with valid payload", async r => {
    await expect(api().inheritCalendar(role(r), "key", "pro", payload)).rejects.toMatchObject({ status: 403 })
    expect(db.$transaction).not.toHaveBeenCalled(); expect(db.checkoutActor.create).not.toHaveBeenCalled()
  })
  it("tenant mismatch and unavailable professional fail without writes", async () => {
    await expect(api().inheritCalendar({ ...owner, barbershopId: "foreign" }, "key", "pro", payload)).rejects.toMatchObject({ status: 403 })
    db.professional.findFirst.mockResolvedValue(null)
    await expect(api().inheritCalendar(owner, "key", "foreign-pro", payload)).rejects.toMatchObject({ status: 409 })
    expect(db.checkoutActor.create).not.toHaveBeenCalled()
  })
  it.each([{ expectedRevision: 2 }, { expectedShopRevision: 2 }])("version mismatch %j fails before writes", async change => {
    await expect(api().inheritCalendar(owner, "key", "pro", { ...payload, ...change })).rejects.toMatchObject({ status: 409 })
    expect(db.checkoutActor.create).not.toHaveBeenCalled()
  })
  it("failed audit or update rejects the whole transaction and never stores a successful response", async () => {
    db.checkoutAuditEvent.create.mockRejectedValueOnce(new Error("audit"))
    await expect(api().inheritCalendar(owner, "key", "pro", payload)).rejects.toThrow("audit")
    expect(db.scheduleCalendar.update).not.toHaveBeenCalled(); expect(db.checkoutIdempotency.create).not.toHaveBeenCalled()
    db.scheduleCalendar.update.mockRejectedValueOnce(new Error("update"))
    await expect(api().inheritCalendar(owner, "key-2", "pro", payload)).rejects.toThrow("update")
    expect(db.checkoutIdempotency.create).not.toHaveBeenCalled()
  })
  it("published general alone governs availability at the closed boundary", async () => {
    const result = await api().inheritCalendar(owner, "key", "pro", payload)
    db.scheduleCalendar.findMany.mockResolvedValue([row("SHOP"), row("PROFESSIONAL", { effectiveUntil: new Date(String(result.body.effectiveAt)) })])
    const availability = await dayAvailability(client, "shop", "pro", now, "UTC")
    expect(availability.windows).toEqual([{ startMinute: 480, endMinute: 1200 }])
  })
})
