import { createElement, type MouseEvent } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { AppointmentCard, ServiceAction } from "@/features/agenda/components/appointment-card"
import { AgendaController } from "@/features/agenda/controller"
import { AgendaHttp } from "@/features/agenda/http"
import { agendaBootstrap, appointment } from "../setup/agenda-interface"

function fixture() {
  return appointment({ customerName: "Pedro", professionalName: "Professional column only", plannedDurationMinutes: 70,
    items: [appointment().items[0], { ...appointment().items[0], id: "second", serviceId: "beard", name: "Barba", ordinal: 2 }],
    entries: [{ ...appointment().entries[0], startsAt: "2026-11-02T11:45:00Z", endsAt: "2026-11-02T12:55:00Z" }] })
}
function setup(scope: "TENANT" | "OWN" = "TENANT") {
  const data = agendaBootstrap(scope), row = fixture()
  data.appointments.items = [row]
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(row))
  const controller = new AgendaController(new AgendaHttp(fetcher), data)
  return { data, row, fetcher, controller }
}

describe("Agenda compact appointment card", () => {
  it("prioritizes customer, then clock and official duration; omits professional and unproven favorite", () => {
    const html = renderToStaticMarkup(createElement(AppointmentCard, { appointment: fixture(), timezone: "America/Sao_Paulo", onClick: vi.fn() }))
    expect(html).toContain('title="Pedro">Pedro</h3>')
    expect(html).not.toContain("Professional column only")
    expect(html).not.toContain("favorito")
    expect(html).not.toContain("heart")
    expect(html).toContain("lucide-clock")
    expect(html).toContain("08:45–09:55")
    expect(html).toContain("70 min")
    expect(html.indexOf("Pedro</h3>")).toBeLessThan(html.indexOf("08:45–09:55"))
    const lines = [...html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map(match => match[1])
    expect(lines).toHaveLength(2)
    expect(lines[0]).toContain("Corte")
    expect(lines[1]).toContain("Barba")
    expect(html).toContain("Agendado")
  })
  it("bounds services without stretching a grid card; details remain accessible", () => {
    const html = renderToStaticMarkup(createElement(AppointmentCard, { appointment: fixture(), timezone: "UTC", onClick: vi.fn(), constrained: true, maxServices: 1 }))
    expect(html).toContain("h-full overflow-hidden")
    expect(html.match(/<li /g)).toHaveLength(1)
    expect(html).toContain("+1 serviços")
    expect(html).toContain("Abrir atendimento de Pedro")
    const tiny = renderToStaticMarkup(createElement(AppointmentCard, { appointment: fixture(), timezone: "UTC", onClick: vi.fn(), constrained: true, maxServices: 0 }))
    expect(tiny).toContain("+2 serviços")
    expect(tiny).not.toContain("<li ")
  })
  it("exposes tooltips and labels, disables last-item removal and omits forbidden actions", () => {
    const row = appointment()
    const props = { appointment: row, timezone: "UTC", onClick: vi.fn(), onEditItem: vi.fn() }
    expect(renderToStaticMarkup(createElement(AppointmentCard, props))).not.toContain("Editar serviço no agendamento")
    const html = renderToStaticMarkup(createElement(AppointmentCard, { ...props, canEdit: true }))
    expect(html).toContain('title="Editar serviço no agendamento" aria-label="Editar serviço no agendamento"')
    expect(html).toMatch(/aria-label="Remover serviço do agendamento"[^>]*disabled=""/)
    expect(html).toContain("focus-visible:ring-ring")
    for (const button of html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)) expect(button[1]).not.toContain("<button")
  })
  it("action click stops propagation; disabled action never runs", () => {
    const stopPropagation = vi.fn(), onAction = vi.fn()
    const event = { stopPropagation } as unknown as MouseEvent<HTMLButtonElement>
    ServiceAction({ label: "Editar", onAction, children: null }).props.onClick(event)
    expect(stopPropagation).toHaveBeenCalledOnce()
    expect(onAction).toHaveBeenCalledOnce()
    ServiceAction({ label: "Remover", disabled: true, onAction, children: null }).props.onClick(event)
    expect(onAction).toHaveBeenCalledOnce()
  })
  it("uses server duration even when it differs from the displayed interval", () => {
    const html = renderToStaticMarkup(createElement(AppointmentCard, { appointment: { ...fixture(), adjustedDurationMinutes: 65 }, timezone: "UTC", onClick: vi.fn() }))
    expect(html).toContain("65 min")
    expect(html).not.toContain("70 min")
  })
})

describe("Appointment card editing uses existing versioned flow", () => {
  it("loads the existing appointment, highlights selected item and performs no write", async () => {
    const { controller, fetcher } = setup()
    await controller.editItem("appointment", "second")
    expect(controller.getSnapshot()).toMatchObject({ panel: "edit", selectedItemId: "second", detail: { version: 0 } })
    expect(controller.getSnapshot().draft.items).toHaveLength(2)
    expect(fetcher).toHaveBeenCalledOnce()
    expect(fetcher.mock.calls[0][1]?.method).toBe("GET")
  })
  it("prepares removal and official preview without optimistic card changes or writes", async () => {
    const { controller, row, fetcher } = setup()
    fetcher.mockResolvedValueOnce(Response.json(row)).mockResolvedValueOnce(Response.json({ available: true, durationMinutes: 30 }))
    await controller.editItem(row.id, "second", true)
    expect(controller.getSnapshot().draft.items).toHaveLength(1)
    expect(controller.getSnapshot().days[0].appointments.items[0]).toEqual(row)
    expect(fetcher.mock.calls[1][0]).toContain("appointments/preview")
    expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toMatchObject({ mode: "EDIT", appointmentId: row.id, expectedVersion: 0 })
    expect(fetcher.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false)
  })
  it.each([403, 409])("keeps the card unchanged on HTTP %s and preserves the API message", async status => {
    const { controller, row, fetcher } = setup()
    fetcher.mockResolvedValueOnce(Response.json(row)).mockResolvedValueOnce(Response.json({ message: "Horário indisponível para esta seleção." }, { status }))
    await controller.editItem(row.id, "second", true)
    expect(controller.getSnapshot()).toMatchObject({ httpStatus: status, error: "Horário indisponível para esta seleção.", preview: null })
    expect(controller.getSnapshot().days[0].appointments.items[0]).toEqual(row)
    expect(controller.getSnapshot().notice).toBeNull()
  })
  it("refuses changed versions before preparing a removal", async () => {
    const { controller, row, fetcher } = setup()
    fetcher.mockResolvedValueOnce(Response.json({ ...row, version: 1 }))
    await controller.editItem(row.id, "second", true)
    expect(controller.getSnapshot()).toMatchObject({ panel: "details", httpStatus: 409 })
    expect(fetcher).toHaveBeenCalledOnce()
  })
  it("sends version and reason on confirmed save, retaining the original card on conflict", async () => {
    const { controller, row, fetcher, data } = setup(); data.permissions.editReasonRequired = true
    await controller.editItem(row.id, "second")
    controller.draft({ reason: "Cliente solicitou remoção", items: [controller.getSnapshot().draft.items[0]] })
    fetcher.mockResolvedValueOnce(Response.json({ mode: "EDIT", appointmentId: row.id, expectedVersion: row.version, professionalId: row.professionalId, professionalName: row.professionalName, timezone: row.timezone, startsAt: row.entries[0].startsAt, endsAt: row.entries[0].endsAt, available: true, durationMinutes: 30, subtotalCents: 4500, totalCents: 4500, items: [] }))
    await controller.preview()
    fetcher.mockResolvedValueOnce(Response.json({ message: "A versão do atendimento mudou." }, { status: 409 }))
    await controller.save()
    const patch = fetcher.mock.calls.find(([, init]) => init?.method === "PATCH")!
    expect(JSON.parse(String(patch[1]?.body))).toMatchObject({ expectedVersion: 0, reason: "Cliente solicitou remoção", items: [{ kind: "SERVICE", catalogId: "cut", quantity: 1 }] })
    expect(controller.getSnapshot()).toMatchObject({ httpStatus: 409, error: "A versão do atendimento mudou.", notice: null })
    expect(controller.getSnapshot().days[0].appointments.items[0]).toEqual(row)
  })
  it("refuses the last service and respects permissions and final states", async () => {
    const data = agendaBootstrap(), fetcher = vi.fn<typeof fetch>()
    const controller = new AgendaController(new AgendaHttp(fetcher), data)
    await controller.editItem("appointment", "item", true)
    expect(fetcher).not.toHaveBeenCalled()
    expect(controller.canEditItems(appointment({ status: "COMPLETED" }))).toBe(false)
    const own = setup("OWN")
    await own.controller.editItem("appointment", "item")
    expect(own.fetcher).not.toHaveBeenCalled()
  })
})
