import { beforeEach, describe, expect, it, vi } from "vitest"
import { createAgendaServices } from "@/lib/agenda/factory"
import { agendaErrorResponse } from "@/lib/agenda/errors"
import { db, owner, app, input, entry, client, setupAgenda } from "../setup/agenda"
import { role } from "../setup/checkout"
vi.mock("@/lib/prisma", () => { throw new Error("No production singleton") })
beforeEach(setupAgenda)
const selection = () => ({ mode: "CREATE" as const, professionalId: input.professionalId, date: input.date, time: input.time, customer: input.customer, items: input.items })
const edit = () => ({ ...selection(), mode: "EDIT" as const, appointmentId: "appointment", expectedVersion: 0 })
const api = () => createAgendaServices(client)
function noWrites() {
  for (const [name, delegate] of Object.entries(db)) {
    if (name.startsWith("$")) { expect(delegate, name).not.toHaveBeenCalled(); continue }
    for (const [operation, mock] of Object.entries(delegate)) if (/^(create|update|upsert|delete)/.test(operation)) expect(mock, `${name}.${operation}`).not.toHaveBeenCalled()
  }
}
function allDay(timezone: string) {
  db.barbershop.findFirst.mockResolvedValue({ timezone })
  db.scheduleCalendar.findMany.mockResolvedValue([{ id: "calendar", scope: "SHOP", professionalId: null, timezoneSnapshot: timezone, effectiveFrom: new Date("2020-01-01Z"), effectiveUntil: null, weeklyWindows: [0, 1, 2, 3, 4, 5, 6].map(weekday => ({ weekday, startMinute: 0, endMinute: 1440, validFrom: new Date("2020-01-01"), validUntil: null })), dateExceptions: [] }])
}
describe("Agenda: read-only server preview", () => {
  it.each([owner, role("ASSISTANT"), role("BARBER")])("service preview uses real rules and does not write for %s", async ctx => {
    const response = await api().previewAppointment(ctx, selection())
    expect(response).toMatchObject({ status: 200, body: { mode: "CREATE", available: true, professionalId: "pro", professionalName: "Profissional", durationMinutes: 30, totalCents: 1000, subtotalCents: 1000, startsAt: "2026-11-02T10:00:00.000Z", endsAt: "2026-11-02T10:30:00.000Z" } })
    expect(response.body.items[0]).toMatchObject({ quantity: 1, unitPriceCents: 1000, components: [{ serviceId: "service", professionalId: "pro" }] })
    expect(response.body).not.toHaveProperty("appointmentId"); noWrites()
  })
  it("normalizes combos, components and multiple quantities using integer cents", async () => {
    db.professional.findFirst.mockResolvedValue({ id: "pro", name: "Professional", services: [{ serviceId: "service" }, { serviceId: "beard" }] })
    db.servicePackage.findMany.mockResolvedValue([{ id: "pack", name: "Combo", priceCents: 1001, durationMinutes: 50, items: [{ service: { id: "service", name: "Corte", priceCents: 1000, durationMinutes: 30, status: "ACTIVE" } }, { service: { id: "beard", name: "Barba", priceCents: 500, durationMinutes: 20, status: "ACTIVE" } }] }])
    const result = await api().previewAppointment(owner, { ...selection(), items: [...input.items, { kind: "PACKAGE", catalogId: "pack", quantity: 2 }] })
    expect(result.body).toMatchObject({ durationMinutes: 130, totalCents: 3002 })
    expect(result.body.items[1].components).toHaveLength(2); expect(result.body.items[1].subtotalCents).toBe(2002); noWrites()
  })
  it.each(["APPOINTMENT", "BLOCK"])("conflict with %s remains 409", async kind => {
    db.scheduleEntry.findFirst.mockResolvedValue(entry({ kind }))
    await expect(api().previewAppointment(owner, selection())).rejects.toMatchObject({ status: 409 }); noWrites()
  })
  it.each(["outside", "absent"])("does not invent availability: %s", async kind => {
    if (kind === "absent") db.scheduleCalendar.findMany.mockResolvedValue([])
    await expect(api().previewAppointment(owner, { ...selection(), time: kind === "outside" ? "07:00" : "10:00" })).rejects.toMatchObject({ status: 409 }); noWrites()
  })
  it("editing excludes only the own active entry, still checks tenant, version and third-party conflict", async () => {
    db.scheduleEntry.findFirst.mockResolvedValueOnce(entry()).mockResolvedValueOnce(null)
    expect((await api().previewAppointment(owner, edit())).body).toMatchObject({ mode: "EDIT", appointmentId: "appointment", expectedVersion: 0 })
    expect(db.appointment.findFirst).toHaveBeenCalledWith({ where: { barbershopId: "shop", id: "appointment" } })
    expect(db.scheduleEntry.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({ barbershopId: "shop", releasedAt: null, OR: [{ appointmentId: null }, { appointmentId: { not: "appointment" } }] }) }))
    db.scheduleEntry.findFirst.mockResolvedValue(entry({ appointmentId: "third-party" }))
    await expect(api().previewAppointment(owner, edit())).rejects.toMatchObject({ status: 409 }); noWrites()
  })
  it.each(["COMPLETED", "CANCELED", "NO_SHOW", "IN_PROGRESS", "version", "missing", "reservation"])("rejects editing %s safely", async kind => {
    if (kind === "missing") db.appointment.findFirst.mockResolvedValue(null)
    else if (kind !== "reservation") db.appointment.findFirst.mockResolvedValue(app({ ...(kind === "version" ? { version: 1 } : { status: kind as "COMPLETED" }) }))
    await expect(api().previewAppointment(owner, edit())).rejects.toMatchObject({ status: kind === "missing" ? 404 : 409 }); noWrites()
  })
  it("barber cannot preview another professional or an edit", async () => {
    await expect(api().previewAppointment(role("BARBER"), { ...selection(), professionalId: "other" })).rejects.toMatchObject({ status: 403 })
    await expect(api().previewAppointment(role("BARBER"), edit())).rejects.toMatchObject({ status: 403 }); noWrites()
  })
  it("rejects tenant mismatch, inactive/unqualified professional and foreign customer", async () => {
    await expect(api().previewAppointment({ ...owner, barbershopId: "foreign" }, selection())).rejects.toMatchObject({ status: 403 })
    db.professional.findFirst.mockResolvedValue(null)
    await expect(api().previewAppointment(owner, selection())).rejects.toMatchObject({ status: 409 })
    db.professional.findFirst.mockResolvedValue({ id: "pro", name: "Pro", services: [] })
    await expect(api().previewAppointment(owner, selection())).rejects.toMatchObject({ status: 409 })
    db.professional.findFirst.mockResolvedValue({ id: "pro", name: "Pro", services: [{ serviceId: "service" }] }); db.barbershopCustomer.findFirst.mockResolvedValue(null)
    await expect(api().previewAppointment(owner, { ...selection(), customer: { kind: "REGISTERED", id: "foreign" } })).rejects.toMatchObject({ status: 400 }); noWrites()
  })
  it("supports registered customers without exposing their contact", async () => {
    db.barbershopCustomer.findFirst.mockResolvedValue({ id: "customer", customerAccount: { name: "Customer", phone: "private-contact" } })
    const result = await api().previewAppointment(owner, { ...selection(), customer: { kind: "REGISTERED", id: "customer" } })
    expect(JSON.stringify(result)).not.toMatch(/private-contact|customerAccount|commission|email|phone|createdBy/); noWrites()
  })
  it("converts timezone and rejects DST gap/fold without explicit disambiguation", async () => {
    allDay("America/New_York")
    expect((await api().previewAppointment(owner, selection())).body.startsAt).toBe("2026-11-02T15:00:00.000Z")
    for (const value of [{ date: "2026-03-08", time: "02:30" }, { date: "2026-11-01", time: "01:30" }]) await expect(api().previewAppointment(owner, { ...selection(), ...value })).rejects.toMatchObject({ status: 400 })
    const first = await api().previewAppointment(owner, { ...selection(), date: "2026-11-01", time: "01:30", offsetMinutes: -240 })
    const second = await api().previewAppointment(owner, { ...selection(), date: "2026-11-01", time: "01:30", offsetMinutes: -300 })
    expect(first.body.startsAt).toBe("2026-11-01T05:30:00.000Z"); expect(second.body.startsAt).toBe("2026-11-01T06:30:00.000Z"); noWrites()
  })
  it("creation revalidates availability and catalog after a successful preview", async () => {
    await api().previewAppointment(owner, selection()); noWrites()
    db.scheduleEntry.findFirst.mockResolvedValue(entry())
    await expect(api().createAppointment(owner, "new-key", input)).rejects.toMatchObject({ status: 409 })
    expect(db.appointment.create).not.toHaveBeenCalled()
    db.scheduleEntry.findFirst.mockResolvedValue(null); db.service.findMany.mockResolvedValue([])
    await expect(api().createAppointment(owner, "other-key", input)).rejects.toMatchObject({ status: 400 })
    expect(db.appointment.create).not.toHaveBeenCalled()
  })
  it("definitive creation reads changed prices/duration instead of trusting preview", async () => {
    expect((await api().previewAppointment(owner, selection())).body.totalCents).toBe(1000)
    db.service.findMany.mockResolvedValue([{ id: "service", name: "Updated catalog", priceCents: 9000, durationMinutes: 45 }])
    await api().createAppointment(owner, "changed-catalog", input)
    expect(db.appointmentItem.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ priceCentsSnapshot: 9000, durationMinutesSnapshot: 45 }) }))
  })
  it("definitive edit rejects version changes after preview without updating snapshots", async () => {
    db.scheduleEntry.findFirst.mockResolvedValueOnce(entry()).mockResolvedValueOnce(null)
    await api().previewAppointment(owner, edit())
    db.appointment.findFirst.mockResolvedValue(app({ version: 1 }))
    const { origin: _origin, ...proposal } = input; void _origin
    await expect(api().editAppointment(owner, "stale-edit", "appointment", { ...proposal, reason: "Edit" })).rejects.toMatchObject({ status: 409 })
    expect(db.appointment.update).not.toHaveBeenCalled(); expect(db.appointmentItem.create).not.toHaveBeenCalled()
  })
  it.each(["priceCents", "durationMinutes", "barbershopId", "operatorId", "adjustment"])("refuses client field %s", async field => {
    await expect(api().previewAppointment(owner, { ...selection(), [field]: 1 })).rejects.toThrow(); noWrites()
  })
  it("unknown errors remain generic", async () => {
    db.service.findMany.mockRejectedValue(new Error("private SQL"))
    try { await api().previewAppointment(owner, selection()); expect.fail() } catch (error) { expect(await agendaErrorResponse(error).json()).toEqual({ message: "Erro interno do servidor." }) }
    noWrites()
  })
})
