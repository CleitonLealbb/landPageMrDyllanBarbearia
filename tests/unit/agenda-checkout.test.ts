import { beforeEach, describe, expect, it } from "vitest"
import { createAgendaServices } from "@/lib/agenda/factory"
import { createCheckoutServices } from "@/lib/checkout/factory"
import { completePaidAppointment } from "@/lib/agenda/completion"
import { db, owner, app, entry, input, client, setupAgenda, tx, postgres } from "../setup/agenda"
import { sale, serviceComponent, role } from "../setup/checkout"
beforeEach(setupAgenda)
function running() { return { ...app({ status: "IN_PROGRESS", startedAt: new Date("2026-10-01T10:01Z"), startedById: "actor", version: 2 }), entries: [], items: [], sales: [] } }
function reserved() { return { id: "reserved", barbershopId: "shop", appointmentId: "appointment", professionalId: "pro", serviceId: "service", packageId: null, kind: "SERVICE", nameSnapshot: "Nome reservado", professionalNameSnapshot: "Profissional reservado", priceCentsSnapshot: 1500, durationMinutesSnapshot: 25, quantity: 1, ordinal: 1, componentCountSnapshot: 1, createdById: "actor", removedAt: null, removedById: null, removedReason: null, components: [{ id: "reserved-component", professionalId: "pro", serviceId: "service", serviceNameSnapshot: "Nome reservado", professionalNameSnapshot: "Profissional reservado", priceCentsSnapshot: 1500, durationMinutesSnapshot: 25, ordinal: 1 }] } }
describe("Agenda: comanda reservada e operações coordenadas reais", () => {
  it("cria Sale AGENDA e vínculos copiando os snapshots, sem reler preço atual", async () => {
    db.appointment.findFirst.mockResolvedValue(running())
    db.appointmentItem.findMany.mockResolvedValue([reserved()])
    db.sale.findFirst.mockResolvedValue(null)
    await createAgendaServices(client).appointmentCheckout(owner, "key", "appointment", { expectedVersion: 2, extras: [] })
    expect(db.sale.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ origin: "AGENDA", appointmentId: "appointment", totalCents: 1500 }) }))
    expect(db.saleItem.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ appointmentItemId: "reserved", nameSnapshot: "Nome reservado", unitPriceCents: 1500, durationMinutesSnapshot: 25 }) }))
    expect(db.service.findMany).not.toHaveBeenCalled()
  })
  it("recupera a única comanda existente sem duplicar itens", async () => {
    db.appointment.findFirst.mockResolvedValue(running())
    const result = await createAgendaServices(client).appointmentCheckout(owner, "key", "appointment", { expectedVersion: 2, extras: [] })
    expect(result.status).toBe(200); expect(db.sale.create).not.toHaveBeenCalled()
  })
  it("descartada anterior permite nova intenção explícita", async () => {
    db.appointment.findFirst.mockResolvedValue(running()); db.sale.findFirst.mockResolvedValue(null)
    db.appointmentItem.findMany.mockResolvedValue([reserved()])
    await createAgendaServices(client).appointmentCheckout(owner, "new-intent", "appointment", { expectedVersion: 2, extras: [] })
    expect(db.sale.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: { in: ["PENDING", "PAID"] } }) }))
    expect(db.sale.create).toHaveBeenCalledOnce()
  })
  it("permite produto extra com baixa reservada somente na finalização", async () => {
    db.appointment.findFirst.mockResolvedValue(running()); db.sale.findFirst.mockResolvedValue(null); db.appointmentItem.findMany.mockResolvedValue([reserved()])
    await createAgendaServices(client).appointmentCheckout(role("BARBER"), "key", "appointment", { expectedVersion: 2, extras: [{ kind: "PRODUCT", catalogId: "product", quantity: 1 }] })
    expect(db.saleItem.create).toHaveBeenCalledTimes(2)
    expect(db.inventoryBalance.updateMany).not.toHaveBeenCalled()
    expect(db.payment.create).not.toHaveBeenCalled()
  })
  it.each(["SCHEDULED", "COMPLETED", "CANCELED", "NO_SHOW"] as const)("%s não cria comanda", async status => {
    db.appointment.findFirst.mockResolvedValue(app({ status }))
    await expect(createAgendaServices(client).appointmentCheckout(owner, "key", "appointment", { expectedVersion: 0, extras: [] })).rejects.toMatchObject({ status: 409 })
  })
  it("cancelamento IN_PROGRESS descarta PENDING e libera reserva no mesmo tx", async () => {
    db.appointment.findFirst.mockResolvedValue(running()); db.scheduleEntry.findFirst.mockResolvedValue(entry())
    await createAgendaServices(client).transition(owner, "key", "appointment", "cancel", { expectedVersion: 2, reason: "Cliente desistiu" })
    expect(db.$transaction).toHaveBeenCalledOnce()
    expect(db.sale.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "VOIDED" }) }))
    expect(db.appointment.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "CANCELED" }) }))
    expect(db.scheduleEntry.update).toHaveBeenCalledOnce()
    expect(db.payment.update).not.toHaveBeenCalled(); expect(db.inventoryMovement.create).not.toHaveBeenCalled()
  })
  it("PAID impede cancelamento operacional sem estorno automático", async () => {
    db.appointment.findFirst.mockResolvedValue(running()); db.scheduleEntry.findFirst.mockResolvedValue(entry()); db.sale.findFirst.mockResolvedValue(sale({ status: "PAID" }))
    await expect(createAgendaServices(client).transition(owner, "key", "appointment", "cancel", { expectedVersion: 2, reason: "Disputa" })).rejects.toMatchObject({ status: 409 })
    expect(db.appointment.update).not.toHaveBeenCalled(); expect(db.sale.updateMany).not.toHaveBeenCalled()
  })
  it("cancelamento sem comanda não executa operação financeira", async () => {
    db.appointment.findFirst.mockResolvedValue(running()); db.scheduleEntry.findFirst.mockResolvedValue(entry()); db.sale.findFirst.mockResolvedValue(null)
    await createAgendaServices(client).transition(owner, "key", "appointment", "cancel", { expectedVersion: 2, reason: "Sem consumo" })
    expect(db.sale.updateMany).not.toHaveBeenCalled(); expect(db.scheduleEntry.update).toHaveBeenCalledOnce()
  })
  it("edição retira logicamente os snapshots e preserva ordens históricas", async () => {
    db.appointmentItem.findMany.mockResolvedValue([reserved()]); db.scheduleEntry.findFirst.mockResolvedValueOnce(null).mockResolvedValue(entry())
    db.appointmentItem.update.mockResolvedValue({ ...reserved(), removedAt: new Date(), removedById: "actor", removedReason: "Revisão" })
    const { origin: _origin, ...edit } = input; void _origin
    await createAgendaServices(client).editAppointment(owner, "key", "appointment", { ...edit, reason: "Revisão" })
    expect(db.appointmentItem.update).toHaveBeenCalledOnce()
    expect(db.appointmentItem.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ ordinal: 2 }) }))
    expect(db.scheduleEntry.update).toHaveBeenCalledOnce(); expect(db.payment.create).not.toHaveBeenCalled()
  })
})

describe("Agenda: conclusão dentro da finalização real do Checkout", () => {
  function ready() {
    db.sale.findFirst.mockImplementation(async (...args: unknown[]) => (args[0] as { select?: { appointmentId?: boolean } }).select?.appointmentId ? { id: "sale", appointmentId: "appointment", customerId: null, status: "PAID", finalizedAt: new Date("2026-10-02T10:00Z") } : sale({ origin: "AGENDA", saleItem_sale: [{ ...sale().saleItem_sale[0], saleServiceComponent_saleItem: [serviceComponent()] }] }))
    db.appointment.findFirst.mockResolvedValue({ ...running(), items: [{ id: "reserved" }] })
    db.saleItem.findMany.mockResolvedValue([{ appointmentItemId: "reserved" }])
    db.appointment.update.mockImplementation(async (...args: unknown[]) => ({ ...app(), ...(args[0] as { data: object }).data, version: 3 }))
  }
  it("finalização PAID conclui e audita Appointment usando o mesmo tx", async () => {
    ready()
    await createCheckoutServices(client).finalizeSale(owner, "key", "sale", { expectedVersion: 0, cashSessionId: "cash", payments: [{ method: "PIX", appliedCents: 1000, confirmed: true }] })
    expect(db.$transaction).toHaveBeenCalledOnce()
    expect(db.appointment.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "COMPLETED", updatedById: "actor", version: { increment: 1 } }) }))
    const metadata = db.checkoutAuditEvent.create.mock.calls.map(call => (call[0] as { data: { action: string; metadata: object } }).data).find(data => data.action === "agenda.complete")?.metadata
    expect(metadata).toMatchObject({ version: 3, before: { status: "IN_PROGRESS" } })
    expect(metadata).not.toHaveProperty("before.items")
  })
  it.each(["customer", "coverage", "state", "audit"])("falha em %s rejeita a finalização inteira", async kind => {
    ready()
    if (kind === "customer") db.appointment.findFirst.mockResolvedValue({ ...running(), customerId: "different", items: [{ id: "reserved" }] })
    if (kind === "coverage") db.saleItem.findMany.mockResolvedValue([])
    if (kind === "state") db.appointment.findFirst.mockResolvedValue({ ...app({ status: "CANCELED" }), items: [{ id: "reserved" }] })
    if (kind === "audit") db.checkoutAuditEvent.create.mockRejectedValue(new Error("audit failure"))
    await expect(createCheckoutServices(client).finalizeSale(owner, "key", "sale", { expectedVersion: 0, cashSessionId: "cash", payments: [{ method: "PIX", appliedCents: 1000, confirmed: true }] })).rejects.toThrow()
    expect(db.checkoutIdempotency.create).not.toHaveBeenCalled()
  })
  it("unlinked AGENDA histórica permanece válida sem conclusão inventada", async () => {
    db.sale.findFirst.mockResolvedValue({ appointmentId: null })
    await completePaidAppointment(tx(), owner, "actor", "sale")
    expect(db.appointment.update).not.toHaveBeenCalled()
  })
  it.each(["40001", "40P01"])("%s repete a finalização Agenda inteira com a mesma intenção", async state => {
    ready()
    db.appointment.update.mockRejectedValueOnce(postgres(state))
    await createCheckoutServices(client).finalizeSale(owner, "same-key", "sale", { expectedVersion: 0, cashSessionId: "cash", payments: [{ method: "PIX", appliedCents: 1000, confirmed: true }] })
    expect(db.appointment.update).toHaveBeenCalledTimes(2)
    expect(db.payment.create).toHaveBeenCalledTimes(2) // First attempt rolls back in PostgreSQL.
    expect(db.checkoutIdempotency.create).toHaveBeenCalledOnce()
    expect(db.checkoutIdempotency.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ key: "same-key" }) }))
  })
  it("falha transitória persistente da conclusão não excede três tentativas", async () => {
    ready(); db.appointment.update.mockRejectedValue(postgres("40001"))
    await expect(createCheckoutServices(client).finalizeSale(owner, "key", "sale", { expectedVersion: 0, cashSessionId: "cash", payments: [{ method: "PIX", appliedCents: 1000, confirmed: true }] })).rejects.toThrow()
    expect(db.appointment.update).toHaveBeenCalledTimes(3)
    expect(db.checkoutIdempotency.create).not.toHaveBeenCalled()
  })
  it("23P01 não é repetido pela finalização Agenda", async () => {
    ready(); db.appointment.update.mockRejectedValue(postgres("23P01"))
    await expect(createCheckoutServices(client).finalizeSale(owner, "key", "sale", { expectedVersion: 0, cashSessionId: "cash", payments: [{ method: "PIX", appliedCents: 1000, confirmed: true }] })).rejects.toThrow()
    expect(db.appointment.update).toHaveBeenCalledOnce()
  })
})
