import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { AgendaController } from "@/features/agenda/controller"
import { AgendaHttp } from "@/features/agenda/http"
import { daySlots, slotAvailable, appointmentActions, civil } from "@/features/agenda/helpers"
import { AgendaScreen } from "@/features/agenda/components/agenda-screen"
import { AgendaGrid } from "@/features/agenda/components/agenda-grid"
import { AppointmentForm } from "@/features/agenda/components/appointment-form"
import { AgendaDetails } from "@/features/agenda/components/details"
import { BlockForm } from "@/features/agenda/components/block-form"
import { AgendaFeedback } from "@/features/agenda/components/feedback"
import { agendaBootstrap, appointment } from "../setup/agenda-interface"
import type { Preview } from "@/features/agenda/types"
vi.mock("@/components/ui/sidebar", () => ({ SidebarTrigger: () => createElement("button", { "aria-label": "Abrir navegação" }, "Menu") }))
const preview: Preview = { mode: "CREATE", professionalId: "pro", professionalName: "Professional", timezone: "UTC", startsAt: "2026-11-02T10:00:00.000Z", endsAt: "2026-11-02T10:30:00.000Z", durationMinutes: 30, subtotalCents: 4500, totalCents: 4500, available: true, items: [{ kind: "SERVICE", catalogId: "cut", name: "Corte", quantity: 1, unitPriceCents: 4500, durationMinutes: 30, subtotalCents: 4500, components: [{ serviceId: "cut", name: "Corte", professionalId: "pro", priceCents: 4500, durationMinutes: 30, ordinal: 1 }] }] }
function setup(data = agendaBootstrap()) {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    const path = String(url)
    if (path.includes("bootstrap")) return Response.json({ ...data, date: new URL(path, "http://localhost").searchParams.get("date") })
    if (path.endsWith("preview")) return Response.json(preview)
    if (path.endsWith("checkout")) return Response.json({ id: "sale", professionalId: "pro", sale: { status: "PENDING" } })
    return Response.json(appointment({ status: init?.method === "POST" ? "CONFIRMED" : "SCHEDULED", version: init?.method === "PATCH" ? 1 : 0 }))
  })
  return { fetcher, controller: new AgendaController(new AgendaHttp(fetcher), data) }
}
function fill(controller: AgendaController) { controller.openCreate("pro", "2026-11-02", "09:00"); controller.draft({ name: "Walk-in" }); controller.addItem("SERVICE", "cut") }
const markup = renderToStaticMarkup

describe("Agenda: browser controller uses real endpoint contracts", () => {
  it("queries are GET only and fully paginate the server bootstrap", async () => {
    const { controller, fetcher } = setup(), data = agendaBootstrap()
    fetcher.mockResolvedValueOnce(Response.json({ ...data, appointments: { ...data.appointments, hasMore: true } })).mockResolvedValueOnce(Response.json({ items: [appointment({ id: "second" })], page: 2, pageSize: 100, hasMore: false }))
    await controller.load()
    expect(controller.getSnapshot().days[0].appointments.items).toHaveLength(2)
    expect(fetcher.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true)
    expect(fetcher.mock.calls[1][0]).toContain("page=2&pageSize=100")
  })
  it("week loads seven real days; day and list are distinct selectable modes", async () => {
    const { controller, fetcher } = setup()
    await controller.load("2026-11-02", "week")
    expect(controller.getSnapshot().days.map(d => d.date)).toEqual(["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08"])
    expect(fetcher).toHaveBeenCalledTimes(7)
    expect(markup(createElement(AgendaScreen, { controller }))).toContain('aria-label="Agenda semanal"')
    await controller.load("2026-11-02", "list"); expect(controller.getSnapshot().mode).toBe("list")
    expect(markup(createElement(AgendaScreen, { controller }))).not.toContain('aria-label="Grade diária de 15 minutos"')
  })
  it("create previews first, labels the server summary, then sends only accepted creation fields", async () => {
    const { controller, fetcher } = setup(); fill(controller)
    await controller.save(); expect(fetcher).not.toHaveBeenCalled()
    await controller.preview()
    const [url, init] = fetcher.mock.calls.find(([path]) => String(path).endsWith("/preview"))!
    expect(url).toBe("/api/agenda/appointments/preview"); expect(init?.headers).not.toHaveProperty("Idempotency-Key")
    expect(JSON.parse(String(init?.body))).toEqual({ mode: "CREATE", professionalId: "pro", date: "2026-11-02", time: "09:00", customer: { kind: "WALK_IN", name: "Walk-in" }, items: [{ kind: "SERVICE", catalogId: "cut", quantity: 1 }] })
    const html = markup(createElement(AppointmentForm, { state: controller.getSnapshot(), controller }))
    expect(html).toContain("Resumo da seleção"); expect(html).toContain("Disponibilidade e valores serão revalidados ao salvar")
    await controller.save()
    const write = fetcher.mock.calls.find(([path]) => path === "/api/agenda/appointments")!
    const payload = JSON.parse(String(write[1]?.body))
    expect(payload).toMatchObject({ expectedVersion: 0, origin: "ADMIN" }); expect(payload).not.toHaveProperty("mode"); expect(payload).not.toHaveProperty("totalCents"); expect(payload).not.toHaveProperty("tenantId")
    expect(controller.getSnapshot().notice).toBe("Atendimento criado com sucesso.")
  })
  it("edits with exact version, re-previews on composition changes, sends PATCH and mandatory reason", async () => {
    const data = agendaBootstrap(); data.permissions.editReasonRequired = true
    const { controller, fetcher } = setup(data)
    await controller.openAppointment("appointment"); controller.edit(); controller.draft({ reason: "Customer requested", customerKind: "REGISTERED", customerId: "customer" }); controller.addItem("PACKAGE", "combo")
    await controller.preview()
    expect(JSON.parse(String(fetcher.mock.calls.at(-1)![1]?.body))).toMatchObject({ mode: "EDIT", appointmentId: "appointment", expectedVersion: 0, customer: { kind: "REGISTERED", id: "customer" } })
    controller.draft({ time: "13:00" }); expect(controller.getSnapshot().preview).toBeNull()
    await controller.preview(); await controller.save()
    const patch = fetcher.mock.calls.find(([, init]) => init?.method === "PATCH")!
    expect(JSON.parse(String(patch[1]?.body))).toMatchObject({ expectedVersion: 0, reason: "Customer requested", time: "13:00" }); expect(patch[0]).toBe("/api/agenda/appointments/appointment")
    expect(controller.getSnapshot().detail?.version).toBe(1)
  })
  it("network uncertainty freezes input, retries identical body/key and prevents double submission", async () => {
    const { controller, fetcher } = setup(); fill(controller); await controller.preview()
    fetcher.mockRejectedValueOnce(new TypeError("network failure"))
    await controller.save()
    expect(controller.getSnapshot().uncertain).toBe(true)
    const original = fetcher.mock.calls.at(-1)!
    controller.draft({ time: "12:00" }); controller.openCreate(); controller.close()
    expect(controller.getSnapshot().draft.time).toBe("09:00"); expect(controller.getSnapshot().panel).toBe("create")
    await controller.retry()
    const repeated = fetcher.mock.calls.findLast(([path, init]) => path === original[0] && init?.method === "POST")!
    expect(repeated[1]?.body).toBe(original[1]?.body); expect(repeated[1]?.headers).toEqual(original[1]?.headers)
    expect(controller.getSnapshot().uncertain).toBe(false)
    fill(controller); await controller.preview()
    let finish!: (value: Response) => void
    fetcher.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const first = controller.save(), count = fetcher.mock.calls.length
    await controller.save(); expect(fetcher).toHaveBeenCalledTimes(count)
    finish(Response.json(appointment())); await first
  })
  it.each([400, 401, 403, 404, 409, 500])("handles HTTP %s without showing private server content or optimistic success", async status => {
    const { controller, fetcher } = setup(); fill(controller)
    fetcher.mockResolvedValueOnce(Response.json({ message: "private SQL" }, { status }))
    await controller.preview(); const state = controller.getSnapshot()
    expect(state.preview).toBeNull(); expect(state.httpStatus).toBe(status); expect(state.error).not.toContain("private SQL")
    const html = markup(createElement(AgendaFeedback, { state, controller })); expect(html).toContain('role="alert"'); expect(html).toContain(status === 401 ? "Entrar novamente" : status === 409 ? "Atualizar agenda" : "Tentar novamente")
  })
  it.each(["confirm", "start", "cancel", "no-show"] as const)("%s uses version and required reason only for closing operations", async action => {
    const { controller, fetcher } = setup()
    if (action === "no-show") fetcher.mockResolvedValueOnce(Response.json(appointment({ entries: [{ ...appointment().entries[0], startsAt: "2020-01-01T10:00:00Z", endsAt: "2020-01-01T10:30:00Z" }] })))
    await controller.openAppointment("appointment"); await controller.act(action, "Required reason")
    const write = fetcher.mock.calls.find(([path]) => String(path).endsWith(`/${action}`))!
    expect(write).toBeDefined(); expect(JSON.parse(String(write[1]?.body))).toEqual({ expectedVersion: 0, ...(["cancel", "no-show"].includes(action) ? { reason: "Required reason" } : {}) })
  })
  it("barber cannot edit/cancel another operation through controller actions", async () => {
    const { controller, fetcher } = setup(agendaBootstrap("OWN")); await controller.openAppointment("appointment"); const count = fetcher.mock.calls.length
    controller.edit(); await controller.act("cancel", "reason"); await controller.act("no-show", "reason")
    expect(controller.getSnapshot().panel).toBe("details"); expect(fetcher).toHaveBeenCalledTimes(count)
  })
  it("creates and logically releases blocks using actual enum, version and key", async () => {
    const { controller, fetcher } = setup()
    controller.openBlock("pro"); controller.blockDraft({ blockReason: "LUNCH", reason: "Lunch", time: "12:00", endTime: "13:00" }); await controller.saveBlock()
    const create = fetcher.mock.calls.find(([path]) => path === "/api/agenda/blocks")!
    expect(JSON.parse(String(create[1]?.body))).toMatchObject({ expectedVersion: 0, blockReason: "LUNCH", reason: "Lunch" })
    controller.showBlock({ id: "block", professionalId: "pro", startsAt: "2026-11-02T12:00:00Z", endsAt: "2026-11-02T13:00:00Z", blockReason: "LUNCH", reason: "Lunch", version: 4 })
    await controller.release("Released")
    expect(JSON.parse(String(fetcher.mock.calls.find(([path]) => path === "/api/agenda/blocks/block/release")![1]?.body))).toEqual({ expectedVersion: 4, reason: "Released" })
  })
  it("checkout creates/reuses the returned Sale and never marks the appointment completed locally", async () => {
    const { controller, fetcher } = setup(); fetcher.mockResolvedValueOnce(Response.json(appointment({ status: "IN_PROGRESS", version: 2 })))
    await controller.openAppointment("appointment")
    fetcher.mockResolvedValueOnce(Response.json({ id: "sale", professionalId: "pro", sale: { status: "PENDING" } })).mockResolvedValueOnce(Response.json(appointment({ status: "IN_PROGRESS", version: 2, sales: [{ id: "sale", status: "PENDING" }] })))
    await controller.act("checkout")
    const write = fetcher.mock.calls.find(([path]) => String(path).endsWith("/checkout"))!
    expect(JSON.parse(String(write[1]?.body))).toEqual({ expectedVersion: 2, extras: [] })
    expect(controller.getSnapshot().linkedSale).toEqual({ id: "sale", status: "PENDING" }); expect(controller.getSnapshot().detail?.status).not.toBe("COMPLETED")
    const html = markup(createElement(AgendaDetails, { state: controller.getSnapshot(), controller, now: new Date() }))
    expect(html).toContain("view=checkout&amp;saleId=sale"); expect(html).toContain("Abrir no Checkout")
  })
  it("customer search requires three characters and never mutates", async () => {
    const { controller, fetcher } = setup(); await controller.searchCustomers(" a "); expect(fetcher).not.toHaveBeenCalled()
    await controller.searchCustomers("  Customer  "); expect(fetcher.mock.calls[0][0]).toContain("customerQuery=Customer"); expect(fetcher.mock.calls[0][1]?.method).toBe("GET")
  })
  it("ignores late navigation responses and late customer searches", async () => {
    const { controller, fetcher } = setup()
    let finish!: (response: Response) => void
    fetcher.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const old = controller.load("2026-11-01")
    await controller.load("2026-11-03"); finish(Response.json({ ...agendaBootstrap(), date: "2026-11-01" })); await old
    expect(controller.getSnapshot().date).toBe("2026-11-03"); expect(controller.getSnapshot().days[0].date).toBe("2026-11-03")
    fetcher.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const search = controller.searchCustomers("Customer"); await controller.searchCustomers("a")
    finish(Response.json({ ...agendaBootstrap(), customers: [{ id: "stale", name: "Stale" }] })); await search
    expect(controller.getSnapshot().customers).toEqual([])
  })
  it("barber cannot release another professional or past block", async () => {
    const { controller, fetcher } = setup(agendaBootstrap("OWN"))
    const block = { id: "block", professionalId: "other", startsAt: "2090-01-01T10:00Z", endsAt: "2090-01-01T10:30Z", blockReason: "MANUAL" as const, version: 0 }
    controller.showBlock(block); await controller.release("Reason"); expect(fetcher).not.toHaveBeenCalled()
    controller.showBlock({ ...block, professionalId: "pro", startsAt: "2020-01-01T10:00Z" }); await controller.release("Reason"); expect(fetcher).not.toHaveBeenCalled()
  })
})

describe("Agenda: responsive accessible presentation and real time", () => {
  it("15 minute rows, fixed headers/time column, current-time line and mobile list", () => {
    const { controller } = setup(), data = agendaBootstrap()
    const html = markup(createElement(AgendaGrid, { day: data, state: controller.getSnapshot(), controller, now: new Date("2026-11-02T10:15Z") }))
    expect(daySlots(data.date, data.timezone)).toHaveLength(48)
    expect(html).toContain("sticky left-0 top-0"); expect(html).toContain("sticky top-0"); expect(html).toContain("Coluna fixa de horários"); expect(html).toContain("Horário atual: 10:15"); expect(html).toContain("10:15")
    const screen = markup(createElement(AgendaScreen, { controller }))
    expect(screen).toContain("md:hidden"); expect(screen).toContain("hidden md:block"); expect(screen).toContain("Abrir navegação")
    for (const unsupported of ["WhatsApp", "Enviar notificação", "Cashback", "Agenda pública"]) expect(screen).not.toContain(unsupported)
  })
  it("DST slots omit gaps, retain both fold occurrences and use barbershop timezone", () => {
    const gap = daySlots("2026-03-08", "America/New_York", 0, 1440), fold = daySlots("2026-11-01", "America/New_York", 0, 1440)
    expect(gap).toHaveLength(92); expect(gap.some(s => s.time.startsWith("02:"))).toBe(false)
    expect(fold).toHaveLength(100); expect(fold.filter(s => s.time === "01:30").map(s => s.offset)).toEqual([-240, -300]); expect(fold.filter(s => s.time === "01:30").every(s => s.label.includes("UTC"))).toBe(true)
    expect(civil("2026-11-02T01:00Z", "America/Sao_Paulo").date).toBe("2026-11-01")
  })
  it("missing calendar, lunch, appointment and block never become available slots", () => {
    const data = agendaBootstrap(), slots = daySlots(data.date, "UTC")
    expect(slotAvailable(data, "pro", slots.find(s => s.time === "09:00")!)).toBe(true)
    expect(slotAvailable(data, "pro", slots.find(s => s.time === "10:00")!)).toBe(false)
    expect(slotAvailable(data, "pro", slots.find(s => s.time === "12:00")!)).toBe(false)
    expect(slotAvailable(data, "pro", slots.find(s => s.time === "10:30")!)).toBe(true)
    data.blocks = [{ id: "block", professionalId: "pro", startsAt: "2026-11-02T09:00:00Z", endsAt: "2026-11-02T09:30:00Z", blockReason: "MANUAL", reason: "Block", version: 0 }]
    expect(slotAvailable(data, "pro", slots.find(s => s.time === "09:00")!)).toBe(false)
    expect(slotAvailable(data, "pro", slots.find(s => s.time === "09:30")!)).toBe(true)
    data.availability = []; expect(slotAvailable(data, "pro", slots[0])).toBe(false)
  })
  it("final states have no actions; paid Sale forbids operational cancellation", () => {
    const p = agendaBootstrap().permissions
    for (const status of ["COMPLETED", "CANCELED", "NO_SHOW"] as const) expect(appointmentActions(appointment({ status }), p)).toEqual([])
    expect(appointmentActions(appointment({ status: "IN_PROGRESS", sales: [{ id: "sale", status: "PAID" }] }), p)).not.toContain("cancel")
  })
  it("block reasons and composition controls use real contracts", () => {
    const { controller } = setup(); controller.openBlock()
    const html = markup(createElement(BlockForm, { state: controller.getSnapshot(), controller }))
    for (const label of ["Almoço", "Ausência", "Pessoal", "Manutenção", "Manual", "Outro", "Motivo / observação"]) expect(html).toContain(label)
    fill(controller); const form = markup(createElement(AppointmentForm, { state: controller.getSnapshot(), controller }))
    expect(form).toContain("Cliente sem cadastro"); expect(form).toContain("Cliente cadastrado"); expect(form).toContain("Incluído"); expect(form).toContain("Remover Corte"); expect(form).toContain("Adicionar Combo")
  })
  it("empty, loading and error states are explicit", async () => {
    const data = agendaBootstrap(); data.professionals = []; data.appointments.items = []
    const { controller } = setup(data)
    expect(markup(createElement(AgendaScreen, { controller }))).toContain("Nenhum profissional ativo")
    const fresh = new AgendaController(); expect(markup(createElement(AgendaScreen, { controller: fresh }))).toContain("Carregando agenda")
  })
})
