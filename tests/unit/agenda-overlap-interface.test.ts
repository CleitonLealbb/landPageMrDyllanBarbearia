import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { AgendaController } from "@/features/agenda/controller"
import { AgendaHttp } from "@/features/agenda/http"
import { appointmentLanes } from "@/features/agenda/appointment-lanes"
import { OverlapConfirmation } from "@/features/agenda/components/overlap-confirmation"
import { AgendaFeedback } from "@/features/agenda/components/feedback"
import { AgendaGrid } from "@/features/agenda/components/agenda-grid"
import { DayList } from "@/features/agenda/components/agenda-list"
import { agendaBootstrap, appointment } from "../setup/agenda-interface"
import type { OverlapInfo } from "@/lib/agenda/overlap"

const info: OverlapInfo = { eligible: true, token: "a".repeat(64), professionalId: "pro", startsAt: "2026-11-02T10:00:00Z", endsAt: "2026-11-02T10:30:00Z", conflicts: [{ entryId: "entry", appointmentId: "prior", entryVersion: 0, appointmentVersion: 1, customerName: "Cliente avisado", startsAt: "2026-11-02T10:15:00Z", endsAt: "2026-11-02T10:45:00Z", overlapMinutes: 15 }] }
const official = { mode: "CREATE", professionalId: "pro", professionalName: "Professional", timezone: "UTC", startsAt: info.startsAt, endsAt: info.endsAt, durationMinutes: 30, subtotalCents: 4500, totalCents: 4500, available: true, items: [] }
const conflictResponse = () => Response.json({ message: "Este horário se sobrepõe a outro atendimento.", code: "AGENDA_OVERLAP", overlap: info }, { status: 409 })
function setup(owner = true) {
  const data = agendaBootstrap(owner ? "TENANT" : "OWN")
  if (owner) Object.assign(data.permissions, { authorizeOverlap: true })
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => conflictResponse())
  const controller = new AgendaController(new AgendaHttp(fetcher), data)
  controller.openCreate("pro", data.date, "09:00"); controller.draft({ name: "Cliente", items: [{ kind: "SERVICE", catalogId: "cut", quantity: 1 }] })
  return { data, controller, fetcher }
}

describe("Agenda overlap interface and feedback", () => {
  it("opens a second confirmation only for the owner after the main submit", async () => {
    for (const owner of [true, false]) {
      const { controller } = setup(owner); await controller.preview()
      expect(controller.getSnapshot().overlapConfirmation).not.toBe(true)
      await controller.confirmAppointment()
      expect(!!controller.getSnapshot().overlapConfirmation).toBe(owner)
      const html = renderToStaticMarkup(createElement(OverlapConfirmation, { state: controller.getSnapshot(), controller, returnFocus: { current: null } }))
      expect(html).not.toContain("Criar encaixe mesmo assim")
      expect(html).not.toContain("Atualizar agenda")
    }
  })
  it("does not send an unauthorized override or bypass explicit confirmation", async () => {
    const own = setup(false); await own.controller.preview(); await own.controller.saveOverlap()
    expect(own.fetcher).toHaveBeenCalledOnce()
    const owner = setup(); await owner.controller.preview(); await owner.controller.saveOverlap()
    expect(owner.fetcher).toHaveBeenCalledOnce()
  })
  it("confirms through fresh preview then versioned/idempotent write and closes the form only after success", async () => {
    const { controller, fetcher, data } = setup(); await controller.confirmAppointment()
    fetcher.mockResolvedValueOnce(Response.json(official)).mockResolvedValueOnce(Response.json(appointment())).mockResolvedValueOnce(Response.json(data))
    await controller.saveOverlap()
    const write = fetcher.mock.calls.find(([url]) => url === "/api/agenda/appointments")!
    expect(JSON.parse(String(write[1]?.body))).toMatchObject({ allowOverlap: true, overlapToken: info.token, expectedVersion: 0 })
    expect(write[1]?.headers).toHaveProperty("Idempotency-Key")
    expect(controller.getSnapshot()).toMatchObject({ panel: null, error: null, notice: "Encaixe criado com sucesso." })
    controller.openCreate("pro", data.date, "09:00")
    expect(controller.getSnapshot().notice).toBeNull()
  })
  it("changed conflict does not write or show optimistic success", async () => {
    const { controller, fetcher } = setup(); await controller.confirmAppointment()
    fetcher.mockResolvedValueOnce(Response.json({ message: "O conflito mudou desde a conferência." }, { status: 409 }))
    await controller.saveOverlap()
    expect(fetcher.mock.calls.some(([url]) => url === "/api/agenda/appointments")).toBe(false)
    expect(controller.getSnapshot()).toMatchObject({ notice: null, httpStatus: 409, preview: null })
  })
  it("never renders an old success alongside an error; conflict refresh does not retry unchanged submission", () => {
    const { controller } = setup()
    const state = { ...controller.getSnapshot(), error: "Horário ocupado", notice: "Atendimento criado com sucesso.", httpStatus: 409 }
    const html = renderToStaticMarkup(createElement(AgendaFeedback, { state, controller }))
    expect(html).not.toContain("Atendimento criado com sucesso.")
    expect(html).toContain("Atualizar agenda")
    expect(html).not.toContain("Tentar novamente")
  })
  it("network uncertainty replays the exact authorized intention/key without duplicating clicks", async () => {
    const { controller, fetcher, data } = setup(); await controller.confirmAppointment()
    fetcher.mockResolvedValueOnce(Response.json(official)).mockRejectedValueOnce(new TypeError("Network"))
    await controller.saveOverlap()
    const original = fetcher.mock.calls.find(([url]) => url === "/api/agenda/appointments")!
    expect(controller.getSnapshot().uncertain).toBe(true)
    fetcher.mockResolvedValueOnce(Response.json(appointment())).mockResolvedValueOnce(Response.json(data))
    await controller.retry()
    const replay = fetcher.mock.calls.filter(([url]) => url === "/api/agenda/appointments")[1]
    expect(replay[1]?.body).toBe(original[1]?.body)
    expect(replay[1]?.headers).toEqual(original[1]?.headers)
  })
})

describe("Overlap cards in Day, Week and List", () => {
  const first = appointment()
  const second = appointment({ id: "second", entries: [{ ...first.entries[0], id: "second-entry", startsAt: "2026-11-02T10:15:00Z", endsAt: "2026-11-02T10:45:00Z", overlap: { authorizedBy: "Owner", authorizedAt: "2026-11-01T12:00:00Z", reason: "Motivo" } }] })
  it.each(["day", "week", "list"] as const)("%s keeps both appointments visible and identifies authorized overlap", mode => {
    const data = agendaBootstrap(); data.appointments.items = [first, second]
    const controller = new AgendaController(undefined, data), state = { ...controller.getSnapshot(), mode }
    const props = { day: data, state, controller, now: Date.parse("2026-11-02T10:20:00Z") }
    const html = mode === "list" ? renderToStaticMarkup(createElement(DayList, props)) : renderToStaticMarkup(createElement(AgendaGrid, props))
    expect(html.match(/Abrir atendimento de/g)).toHaveLength(2)
    expect(html).toContain("Encaixe autorizado — atendimentos simultâneos")
    if (mode !== "list") {
      expect(html).toContain('data-appointment-lane="0" data-appointment-columns="2"')
      expect(html).toContain('data-appointment-lane="1" data-appointment-columns="2"')
      expect(html.match(/width:calc\(50% - 8px\)/g)).toHaveLength(2)
    }
  })
  it("adjacent intervals and different professionals never consume the same overlap lanes", () => {
    const adjacent = appointment({ id: "adjacent", entries: [{ ...first.entries[0], startsAt: "2026-11-02T10:30:00Z", endsAt: "2026-11-02T11:00:00Z" }] })
    const lanes = appointmentLanes([first, adjacent, { ...second, professionalId: "other" }])
    expect([...lanes.values()].every(value => value.columns === 1)).toBe(true)
  })
})
