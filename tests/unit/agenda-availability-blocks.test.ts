import { beforeEach, describe, expect, it } from "vitest"
import { createAgendaServices } from "@/lib/agenda/factory"
import { assertAvailable } from "@/lib/agenda/availability"
import { agendaEditSnapshots } from "@/lib/checkout/agenda-edit"
import { principal } from "@/lib/agenda/authorization"
import { period } from "@/lib/agenda/dates"
import { present, detailSelect } from "@/lib/agenda/presentation"
import { Prisma } from "@prisma/client"
import { app } from "../setup/agenda"
import { db, owner, entry, client, tx, setupAgenda } from "../setup/agenda"
import { role, serviceComponent } from "../setup/checkout"
beforeEach(setupAgenda)
const start = new Date("2026-11-02T10:00Z"), end = new Date("2026-11-02T10:30Z")
const future = () => new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10)
const blockInput = () => ({ professionalId: "pro", date: future(), time: "10:00", endDate: future(), endTime: "10:30", reason: "Almoço", blockReason: "LUNCH" as const, expectedVersion: 0 as const })
const calendar = (kind: "CLOSED" | "REPLACE_WINDOWS") => [{ id: "calendar", scope: "SHOP", professionalId: null, timezoneSnapshot: "UTC", effectiveFrom: new Date("2026-01-01Z"), effectiveUntil: null, weeklyWindows: [], dateExceptions: [{ date: new Date("2026-11-02"), kind, windows: kind === "CLOSED" ? [] : [{ startMinute: 600, endMinute: 660 }] }] }]
describe("Agenda: calendário publicado, exceções e limites", () => {
  it("consulta de data civil inclui a primeira meia-noite quando há repetição DST", () => {
    const range = period("2020-11-01", "2020-11-02", "America/Havana")
    expect(range.startsAt.toISOString()).toBe("2020-11-01T04:00:00.000Z")
    expect(range.endsAt.getTime() - range.startsAt.getTime()).toBe(25 * 3600000)
  })
  it("calendário incompatível com o fuso atual não é reinterpretado silenciosamente", async () => {
    db.scheduleCalendar.findMany.mockResolvedValue([{ ...calendar("CLOSED")[0], timezoneSnapshot: "America/Cuiaba" }])
    await expect(assertAvailable(tx(), "shop", "pro", start, end, "UTC")).rejects.toMatchObject({ status: 409 })
  })
  it("histórico aninhado é limitado e sinaliza continuação", () => {
    const row = { ...app(), createdBy: { nameSnapshot: "Autor", roleSnapshot: "BARBERSHOP_OWNER" as const }, items: [], entries: Array.from({ length: 101 }, () => entry()), sales: Array.from({ length: 11 }, () => ({ id: "sale", status: "VOIDED" as const })) } satisfies Prisma.AppointmentGetPayload<{ select: typeof detailSelect }>
    const result = present(row, false)
    expect(result.entries).toHaveLength(100); expect(result.entriesHasMore).toBe(true)
    expect(result.sales).toHaveLength(10); expect(result.salesHasMore).toBe(true)
  })
  it("CLOSED prevalece mesmo sobre janelas semanais", async () => {
    db.scheduleCalendar.findMany.mockResolvedValue(calendar("CLOSED"))
    await expect(assertAvailable(tx(), "shop", "pro", start, end, "UTC")).rejects.toMatchObject({ status: 409 })
  })
  it("REPLACE_WINDOWS substitui a jornada", async () => {
    db.scheduleCalendar.findMany.mockResolvedValue(calendar("REPLACE_WINDOWS"))
    await expect(assertAvailable(tx(), "shop", "pro", start, end, "UTC")).resolves.toBeUndefined()
    await expect(assertAvailable(tx(), "shop", "pro", new Date("2026-11-02T09:00Z"), start, "UTC")).rejects.toMatchObject({ status: 409 })
  })
  it("não atravessa intervalo de almoço", async () => {
    const rows = calendar("REPLACE_WINDOWS")
    rows[0].dateExceptions[0].windows = [{ startMinute: 480, endMinute: 720 }, { startMinute: 780, endMinute: 1080 }]
    db.scheduleCalendar.findMany.mockResolvedValue(rows)
    await expect(assertAvailable(tx(), "shop", "pro", new Date("2026-11-02T11:50Z"), new Date("2026-11-02T13:10Z"), "UTC")).rejects.toMatchObject({ status: 409 })
  })
  it("valida instantes na repetição de hora DST sem confundir relógio local", async () => {
    db.scheduleCalendar.findMany.mockResolvedValue([{ id: "calendar", scope: "SHOP", professionalId: null, timezoneSnapshot: "America/New_York", effectiveFrom: new Date("2026-01-01Z"), effectiveUntil: null, weeklyWindows: [{ weekday: 0, startMinute: 60, endMinute: 180, validFrom: new Date("2026-01-01"), validUntil: null }], dateExceptions: [] }])
    await expect(assertAvailable(tx(), "shop", "pro", new Date("2026-11-01T05:45Z"), new Date("2026-11-01T06:15Z"), "America/New_York")).resolves.toBeUndefined()
  })
  it("consulta paginada inclui histórico de reservas liberadas e limita take", async () => {
    await createAgendaServices(client).listAppointments(owner, { from: "2026-11-02", to: "2026-11-03", page: 2, pageSize: 20 })
    const options = db.appointment.findMany.mock.calls[0][0]
    expect(options).toMatchObject({ skip: 20, take: 21, where: { barbershopId: "shop" } })
    expect(options).not.toHaveProperty("where.entries.some.releasedAt")
  })
  it("bootstrap não lê a base de clientes sem termo válido e nunca escreve", async () => {
    db.scheduleEntry.findMany.mockResolvedValue([])
    await createAgendaServices(client).bootstrap(owner, "2026-11-02", " a ")
    expect(db.barbershopCustomer.findMany).not.toHaveBeenCalled()
    expect(db.checkoutActor.create).not.toHaveBeenCalled(); expect(db.checkoutAuditEvent.create).not.toHaveBeenCalled()
  })
  it("bootstrap restringe barbeiro, catálogo habilitado e busca a 20 clientes", async () => {
    db.scheduleEntry.findMany.mockResolvedValue([])
    db.barbershopCustomer.findMany.mockResolvedValue([{ id: "customer", customerAccount: { name: "Cliente" } }])
    const result = await createAgendaServices(client).bootstrap(role("BARBER"), "2026-11-02", "  Cliente  ")
    expect(result.body.customers).toEqual([{ id: "customer", name: "Cliente", phoneMasked: null }])
    expect(result.body.permissions).toMatchObject({ scope: "OWN", edit: false, cancel: false, adjustDuration: false })
    expect(db.barbershopCustomer.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 20, where: expect.objectContaining({ barbershopId: "shop", status: "ACTIVE" }) }))
    expect(db.professional.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { barbershopId: "shop", status: "ACTIVE", id: "pro" } }))
    expect(JSON.stringify(result.body)).not.toMatch(/password|commission|email|internalNotes/)
  })
})
describe("Agenda: bloqueios próprios, futuros e auditados", () => {
  it("observação opcional usa o motivo enum real como snapshot quando omitida", async () => {
    const { reason: _reason, ...value } = blockInput(); void _reason
    await createAgendaServices(client).createBlock(owner, "key", value)
    expect(db.scheduleEntry.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ blockReason: "LUNCH", reason: "LUNCH" }) }))
  })
  it.each([owner, role("ASSISTANT"), role("BARBER")])("cria bloqueio permitido sem movimentação financeira", async ctx => {
    const result = await createAgendaServices(client).createBlock(ctx, "key", blockInput())
    expect(result.status).toBe(201); expect(db.checkoutAuditEvent.create).toHaveBeenCalledOnce()
    expect(db.payment.create).not.toHaveBeenCalled(); expect(db.sale.create).not.toHaveBeenCalled()
  })
  it("barbeiro não bloqueia outro profissional", async () => {
    await expect(createAgendaServices(client).createBlock(role("BARBER"), "key", { ...blockInput(), professionalId: "other" })).rejects.toMatchObject({ status: 403 })
  })
  it("barbeiro não bloqueia passado ou libera bloqueio passado", async () => {
    await expect(createAgendaServices(client).createBlock(role("BARBER"), "key", { ...blockInput(), date: "2020-01-01", endDate: "2020-01-01" })).rejects.toMatchObject({ status: 403 })
    db.scheduleEntry.findFirst.mockResolvedValue(entry({ kind: "BLOCK", startsAt: new Date("2020-01-01") }))
    await expect(createAgendaServices(client).releaseBlock(role("BARBER"), "key2", "entry", { expectedVersion: 0, reason: "Fim" })).rejects.toMatchObject({ status: 403 })
  })
  it("sobreposição retorna 409 antes da gravação", async () => {
    db.scheduleEntry.findFirst.mockResolvedValue(entry())
    await expect(createAgendaServices(client).createBlock(owner, "key", blockInput())).rejects.toMatchObject({ status: 409 })
    expect(db.scheduleEntry.create).not.toHaveBeenCalled()
  })
  it("liberação é lógica e exige versão", async () => {
    db.scheduleEntry.findFirst.mockResolvedValue(entry({ kind: "BLOCK" })); db.scheduleEntry.findFirstOrThrow.mockResolvedValue(entry({ kind: "BLOCK", releasedAt: new Date(), version: 1 }))
    await createAgendaServices(client).releaseBlock(owner, "key", "entry", { expectedVersion: 0, reason: "Liberado" })
    expect(db.scheduleEntry.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ version: { increment: 1 }, releasedById: "actor" }) }))
    db.scheduleEntry.findFirst.mockResolvedValue(entry({ kind: "BLOCK", releasedAt: new Date(), version: 1 }))
    await expect(createAgendaServices(client).releaseBlock(owner, "new-intent", "entry", { expectedVersion: 1, reason: "De novo" })).rejects.toMatchObject({ status: 409 })
  })
})
describe("Agenda: edição financeira preserva reservas e permite extras/descontos/gorjetas", () => {
  function ready() {
    db.sale.findFirst.mockResolvedValue({ appointmentId: "appointment" })
    db.appointment.findFirst.mockResolvedValue({ customerId: null, status: "IN_PROGRESS", items: [{ id: "reserved" }] })
    db.saleItem.findMany.mockResolvedValue([{ id: "sale-item", appointmentItemId: "reserved", kind: "SERVICE", serviceId: "service", packageId: null, productId: null, nameSnapshot: "Preço reservado", durationMinutesSnapshot: 30, unitPriceCents: 1000, originalUnitPriceCents: 1000, quantity: 1, subtotalCents: 1000, saleServiceComponent_saleItem: [serviceComponent()] }])
  }
  const payload = () => ({ expectedVersion: 0, items: [{ kind: "SERVICE" as const, catalogId: "service", professionalId: "pro", quantity: 1 }, { kind: "PRODUCT" as const, catalogId: "product", quantity: 1 }], tips: [{ professionalId: "pro", amountCents: 100 }], discount: { kind: "FIXED" as const, amountCents: 200 } })
  it("mantém vínculo e snapshot original com rateio do desconto, produto e gorjeta", async () => {
    const who = await principal(tx(), owner); ready()
    const result = await agendaEditSnapshots(tx(), owner, who, "sale", payload())
    expect(result.items[0]).toMatchObject({ appointmentItemId: "reserved", nameSnapshot: "Preço reservado", unitPriceCents: 1000 })
    expect(result.totalCents).toBe(1900); expect(result.discountCents).toBe(200); expect(result.tipCents).toBe(100)
    expect(result.items[0].components[0]).toMatchObject({ commissionBaseCents: 900, commissionCents: 360 })
  })
  it("não permite retirar item reservado ou trocar cliente", async () => {
    const who = await principal(tx(), owner); ready()
    await expect(agendaEditSnapshots(tx(), owner, who, "sale", { ...payload(), items: [{ kind: "PRODUCT", catalogId: "product", quantity: 1 }] })).rejects.toMatchObject({ status: 409 })
    await expect(agendaEditSnapshots(tx(), owner, who, "sale", { ...payload(), customerId: "different" })).rejects.toMatchObject({ status: 409 })
  })
})
