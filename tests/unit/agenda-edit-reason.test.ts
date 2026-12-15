import { beforeEach, describe, expect, it } from "vitest"
import { createAgendaServices } from "@/lib/agenda/factory"
import { appointmentEditReason } from "@/lib/agenda/authorization"
import { client, db, entry, input, owner, setupAgenda } from "../setup/agenda"
import { role } from "../setup/checkout"

beforeEach(setupAgenda)
const { origin: ignored, ...edit } = input; void ignored
const automatic = "Alteração realizada pelo proprietário"
describe("Agenda: authenticated edit reason", () => {
  it.each([undefined, "   ", "Frontend cannot supply the audit reason"])("owner audit uses server reason regardless of client reason: %s", async reason => {
    db.scheduleEntry.findFirst.mockResolvedValueOnce(null).mockResolvedValue(entry())
    await createAgendaServices(client).editAppointment(owner, "owner-edit", "appointment", { ...edit, reason })
    expect(db.appointment.update).toHaveBeenCalledOnce()
    const event = db.checkoutAuditEvent.create.mock.calls.map(([arg]) => arg as { data: { entity: string; actorId: string; metadata: { before: { version: number }; after: { version: number }; version: number; reason: string } } }).find(row => row.data.entity === "Appointment")!
    expect(event.data).toMatchObject({ actorId: "actor", metadata: { before: { version: 0 }, after: { version: 1 }, version: 1, reason: automatic } })
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable" }))
  })
  it.each([undefined, "", "   "])("assistant cannot omit a nonblank reason: %s", async reason => {
    expect(() => createAgendaServices(client).editAppointment(role("ASSISTANT"), "assistant-edit", "appointment", { ...edit, reason })).toThrow("Informe o motivo")
    expect(db.appointment.update).not.toHaveBeenCalled()
    expect(db.checkoutActor.create).not.toHaveBeenCalled()
  })
  it("assistant reason is trimmed and retained in audit", async () => {
    db.scheduleEntry.findFirst.mockResolvedValueOnce(null).mockResolvedValue(entry())
    await createAgendaServices(client).editAppointment(role("ASSISTANT"), "assistant-edit", "appointment", { ...edit, reason: "  Corrigir horário  " })
    expect(db.checkoutAuditEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ entity: "Appointment", metadata: expect.objectContaining({ reason: "Corrigir horário" }) }) }))
  })
  it("role in payload is rejected and cannot remove assistant reason requirement", () => {
    expect(() => createAgendaServices(client).editAppointment(role("ASSISTANT"), "forged", "appointment", { ...edit, role: "BARBERSHOP_OWNER" } as typeof edit)).toThrow()
    expect(db.$transaction).not.toHaveBeenCalled()
    expect(() => appointmentEditReason("BARBER")).toThrow()
  })
})
