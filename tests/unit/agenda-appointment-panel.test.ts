import { customerSearch } from "@/lib/customers/profile"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { AgendaController } from "@/features/agenda/controller"
import { AgendaHttp } from "@/features/agenda/http"
import { AppointmentForm } from "@/features/agenda/components/appointment-form"
import { AgendaDetails } from "@/features/agenda/components/details"
import { AppointmentCard } from "@/features/agenda/components/appointment-card"
import { createSchema } from "@/lib/agenda/validation"
import { createAgendaServices } from "@/lib/agenda/factory"
import { maskedPhone } from "@/lib/agenda/queries"
import { agendaBootstrap, appointment } from "../setup/agenda-interface"
import { db, client, setupAgenda, owner, input } from "../setup/agenda"
import type { Preview } from "@/features/agenda/types"

const official: Preview = { mode: "CREATE", professionalId: "pro", professionalName: "Profissional", timezone: "UTC", startsAt: "2026-11-02T09:00:00Z", endsAt: "2026-11-02T10:20:00Z", durationMinutes: 80, subtotalCents: 11500, totalCents: 11500, available: true, items: [] }
function setup(scope: "TENANT" | "OWN" = "TENANT") {
  const data = agendaBootstrap(scope); data.appointments.items = []
  if (scope === "TENANT") data.professionals.push({ id: "other", name: "Outro profissional" })
  data.services[0].category = { id: "hair", name: "Cabelo" }
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async path => Response.json(String(path).includes("bootstrap") ? data : String(path).endsWith("preview") ? official : appointment()))
  const c = new AgendaController(new AgendaHttp(fetcher), data)
  c.openCreate("pro", data.date, "09:00"); c.draft({ name: "Cliente teste" }); c.addItem("SERVICE", "cut")
  return { c, data, fetcher }
}
const render = (c: AgendaController) => renderToStaticMarkup(createElement(AppointmentForm, { state: c.getSnapshot(), controller: c }))
const confirmButton = (c: AgendaController) => render(c).match(/<button[^>]*>Confirmar atendimento<\/button>/)?.[0]

describe("Agenda: painel de criação/edição", () => {
  it("shows compact categorized catalog, inclusion, search, customer modes and fixed confirmation footer", () => {
    const { c } = setup(), html = render(c)
    for (const label of ["Buscar serviços e combos", "Categorias do catálogo", "Cabelo", "Incluído", "Adicionar Combo", "Cliente cadastrado", "Cliente sem cadastro", "Telefone (opcional)", "Registrar como encaixe presencial", "Confirmação do atendimento", "min-h-0 flex-1", "overflow-y-auto", "sticky bottom-0"]) expect(html).toContain(label)
    expect(html).not.toContain('label="Origem"'); expect(confirmButton(c)).not.toContain('disabled=""')
  })
  it("preview is read-only, official and automatically triggered by selection changes in the form", async () => {
    const { c, fetcher } = setup(); await c.preview()
    expect(fetcher).toHaveBeenCalledOnce(); expect(fetcher.mock.calls[0][0]).toBe("/api/agenda/appointments/preview")
    const html = render(c); expect(html).toContain("80 min"); expect(html).toContain("Término: 10:20"); expect(html).toContain("115,00"); expect(confirmButton(c)).not.toContain('disabled=""')
    const source = readFileSync("src/features/agenda/components/appointment-form.tsx", "utf8")
    expect(source).toContain("setTimeout(() => { void c.preview() }, 350)")
    expect(source).toContain("[c, signature, s.days]")
  })
  it.each([{ name: "" }, { customerKind: "REGISTERED" as const, customerId: "" }, { professionalId: "missing" }, { items: [] }])("invalid selection cannot preview or confirm: %j", async change => {
    const { c, fetcher } = setup(); c.draft(change); await c.preview(); await c.save()
    expect(fetcher).not.toHaveBeenCalled(); expect(confirmButton(c)).toContain('disabled=""')
  })
  it("professional change preserves incompatible selection and blocks confirmation", async () => {
    const { c, fetcher } = setup(); await c.preview(); c.draft({ professionalId: "other" })
    expect(c.getSnapshot().draft.items).toHaveLength(1); expect(c.getSnapshot().preview).toBeNull(); expect(render(c)).toContain("Item incompatível com o profissional")
    await c.preview(); await c.save(); expect(fetcher).toHaveBeenCalledOnce()
  })
  it("barber cannot change professional by calling the controller directly", () => {
    const { c } = setup("OWN"); c.draft({ professionalId: "other" }); expect(c.getSnapshot().draft.professionalId).toBe("pro"); expect(c.getSnapshot().httpStatus).toBe(403)
    c.close(); c.openCreate("other", "2026-11-02", "09:00"); expect(c.getSnapshot().panel).toBeNull()
  })
  it("editing remains possible during preview; late success and late failure cannot validate a newer selection", async () => {
    const { c, fetcher } = setup(); let resolve!: (r: Response) => void
    fetcher.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const pending = c.preview(); expect(c.getSnapshot().previewing).toBe(true); expect(c.locked()).toBe(false)
    c.draft({ time: "11:00" }); resolve(Response.json(official)); await pending
    expect(c.getSnapshot().preview).toBeNull(); expect(confirmButton(c)).not.toContain('disabled=""')
    let reject!: (error: Error) => void
    fetcher.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail }))
    const failing = c.preview(); c.draft({ time: "13:00" }); reject(new Error("late")); await failing
    expect(c.getSnapshot().error).toBeNull()
  })
  it("walk-in phone uses the supported snapshot payload; origin is a legitimate encaixe intent, not author", async () => {
    const { c, fetcher } = setup(); c.draft({ phone: "11999990000", origin: "WALK_IN" }); await c.preview(); await c.save()
    const write = fetcher.mock.calls.find(([p]) => p === "/api/agenda/appointments")!
    expect(JSON.parse(String(write[1]?.body))).toMatchObject({ origin: "WALK_IN", customer: { name: "Cliente teste", phone: "11999990000" } })
    expect(createSchema.safeParse({ ...input, createdById: "fake" }).success).toBe(false)
    expect(createSchema.safeParse({ ...input, origin: "MOBILE" }).success).toBe(false)
  })
  it("author and origin stay in details; compact grid card shows duration without author", async () => {
    const { c } = setup(); await c.openAppointment("appointment")
    const detail = renderToStaticMarkup(createElement(AgendaDetails, { state: c.getSnapshot(), controller: c, now: new Date() }))
    for (const text of ["Criado por Autor histórico — Proprietário", "Canal de origem: Painel administrativo", "Criado em", "Última atualização"]) expect(detail).toContain(text)
    const card = renderToStaticMarkup(createElement(AppointmentCard, { appointment: appointment(), timezone: "UTC", onClick: vi.fn() }))
    expect(card).toContain("30 min"); expect(card).not.toContain("Autor histórico")
    c.edit(); c.draft({ name: "Outro cliente", reason: "Correção" }); expect(c.getSnapshot().detail?.createdBy?.name).toBe("Autor histórico")
  })
  it("exposes bounded tenant-safe phone search and only a masked result", async () => {
    setupAgenda(); db.professional.findMany.mockResolvedValue([]); db.service.findMany.mockResolvedValue([]); db.servicePackage.findMany.mockResolvedValue([]); db.scheduleEntry.findMany.mockResolvedValue([])
    db.barbershopCustomer.findMany.mockResolvedValue([{ id: "customer", customerAccount: { name: "Cliente teste", phone: "11987654321" } }])
    const result = await createAgendaServices(client).bootstrap(owner, "2026-11-02", "9876")
    expect(db.barbershopCustomer.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ barbershopId: "shop", status: "ACTIVE", ...customerSearch("9876", true) }), take: 20 }))
    expect(result.body.customers[0]).toEqual({ id: "customer", name: "Cliente teste", phoneMasked: "•••• 4321" })
    expect(JSON.stringify(result.body.customers)).not.toContain("11987654321"); expect(maskedPhone(null)).toBeNull()
  })
  it("version conflict clears the old preview and prevents another write until revalidation", async () => {
    const { c, fetcher } = setup(); await c.preview()
    fetcher.mockResolvedValueOnce(Response.json({ message: "Versão alterada. Atualize o atendimento." }, { status: 409 }))
    await c.save(); const count = fetcher.mock.calls.length
    expect(c.getSnapshot().preview).toBeNull(); expect(c.getSnapshot().httpStatus).toBe(409)
    expect(confirmButton(c)).not.toContain('disabled=""'); await c.save(); expect(fetcher).toHaveBeenCalledTimes(count)
  })
  it("editing preserves original author and supported contact snapshots while sending expectedVersion", async () => {
    const { c, fetcher } = setup()
    fetcher.mockResolvedValueOnce(Response.json(appointment({ contact: "11999990000 · fixture@example.test", version: 4 })))
    await c.openAppointment("appointment"); c.edit(); c.draft({ reason: "Atualizar composição" }); await c.preview(); await c.save()
    const patch = fetcher.mock.calls.find(([, init]) => init?.method === "PATCH")!
    expect(JSON.parse(String(patch[1]?.body))).toMatchObject({ expectedVersion: 4, customer: { kind: "WALK_IN", phone: "11999990000", email: "fixture@example.test" } })
    expect(JSON.parse(String(patch[1]?.body))).not.toHaveProperty("createdBy")
  })
})


describe("Agenda: edit submission regression", () => {
  async function editing() {
    const fixture = setup()
    await fixture.c.openAppointment("appointment")
    fixture.c.edit()
    return fixture
  }
  const saveButton = (c: AgendaController) => render(c).match(/<button[^>]*>Salvar alterações<\/button>/)?.[0]
  it("no changes disables Save; a new time enables owner Save without showing a manual reason", async () => {
    const { c } = await editing()
    expect(saveButton(c)).toContain('disabled=""')
    c.draft({ time: "14:00", offset: "" })
    expect(saveButton(c)).not.toContain('disabled=""')
    expect(render(c)).not.toContain("Motivo da alteração")
    c.draft({ reason: "Audit only" }); expect(c.hasAppointmentChanges()).toBe(true)
  })
  it("reason alone does not change the appointment and reverting the time disables Save", async () => {
    const { c } = await editing(); c.draft({ reason: "Audit only" })
    expect(c.hasAppointmentChanges()).toBe(false)
    c.draft({ time: "14:00" }); c.draft({ time: "10:00" })
    expect(c.hasAppointmentChanges()).toBe(false)
  })
  it("submit explicitly targets its form so relocating the footer does not detach submission", async () => {
    const { c } = await editing(); c.draft({ time: "14:00" })
    const html = render(c), id = html.match(/<form id="([^"]+)"/)?.[1]
    expect(id).toBeTruthy()
    expect(saveButton(c)).toContain(`form="${id}"`)
    expect(saveButton(c)).toContain('type="submit"')
  })
  it("missing audit reason is reported instead of silently returning and does not write", async () => {
    const { c, fetcher, data } = await editing(); data.permissions.editReasonRequired = true; c.draft({ time: "14:00", reason: "   " })
    expect(saveButton(c)).toContain('disabled=""')
    expect(render(c).split('<footer')[1]).toContain("Motivo da alteração")
    await c.confirmAppointment()
    expect(c.getSnapshot().error).toBe("Informe o motivo da alteração para salvar as alterações.")
    expect(fetcher.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false)
    expect(render(c)).toContain(c.getSnapshot().error!)
  })
  it("fresh edit preview carries id/version and only one PATCH runs; confirmed success closes and refreshes", async () => {
    const { c, fetcher } = await editing(); c.draft({ time: "14:00" })
    let resolve!: (response: Response) => void
    fetcher.mockResolvedValueOnce(Response.json({ ...official, mode: "EDIT" })).mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const pending = c.confirmAppointment()
    await vi.waitFor(() => expect(c.getSnapshot().busy).toBe(true))
    expect(render(c)).toContain("Salvando...")
    await c.confirmAppointment()
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(1)
    const preview = fetcher.mock.calls.find(([url]) => String(url).endsWith("preview"))!
    expect(JSON.parse(String(preview[1]?.body))).toMatchObject({ mode: "EDIT", appointmentId: "appointment", expectedVersion: 0, time: "14:00" })
    const patch = fetcher.mock.calls.find(([, init]) => init?.method === "PATCH")!
    expect(JSON.parse(String(patch[1]?.body))).not.toHaveProperty("reason")
    expect(patch[0]).toBe("/api/agenda/appointments/appointment")
    expect(JSON.parse(String(patch[1]?.body))).toMatchObject({ expectedVersion: 0, time: "14:00" })
    resolve(Response.json(appointment({ version: 1 }))); await pending
    expect(c.getSnapshot()).toMatchObject({ panel: null, notice: "Atendimento atualizado com sucesso." })
    expect(fetcher.mock.calls.some(([url]) => String(url).includes("bootstrap"))).toBe(true)
  })
  it("API failure keeps changed fields and displays its specific message once", async () => {
    const { c, fetcher, data } = await editing(); data.permissions.editReasonRequired = true; c.draft({ time: "14:00", reason: "Corrigir horário" })
    fetcher.mockResolvedValueOnce(Response.json(official)).mockResolvedValueOnce(Response.json({ message: "Versão divergente. Confira novamente." }, { status: 409 }))
    await c.confirmAppointment()
    expect(c.getSnapshot()).toMatchObject({ panel: "edit", draft: { time: "14:00", reason: "Corrigir horário" }, notice: null })
    expect(render(c).split("Versão divergente. Confira novamente.")).toHaveLength(2)
  })
  it("eligible owner edit opens overlap confirmation and Back preserves the edited draft", async () => {
    const { c, fetcher, data } = await editing(); data.permissions.authorizeOverlap = true
    c.draft({ time: "14:00" })
    fetcher.mockResolvedValueOnce(Response.json({ message: "Conflito", code: "AGENDA_OVERLAP", overlap: { token: "a".repeat(64), eligible: true, professionalId: "pro", startsAt: "2026-11-02T14:00:00Z", endsAt: "2026-11-02T14:30:00Z", conflicts: [{ entryId: "other-entry", appointmentId: "other", entryVersion: 0, appointmentVersion: 0, startsAt: "2026-11-02T14:15:00Z", endsAt: "2026-11-02T14:45:00Z", overlapMinutes: 15, customerName: "Fixture" }] } }, { status: 409 }))
    await c.confirmAppointment(); expect(c.getSnapshot().overlapConfirmation).toBe(true)
    const draft = c.getSnapshot().draft; c.cancelOverlap()
    expect(c.getSnapshot()).toMatchObject({ panel: "edit", overlapConfirmation: false, draft })
    expect(fetcher.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false)
  })
})
