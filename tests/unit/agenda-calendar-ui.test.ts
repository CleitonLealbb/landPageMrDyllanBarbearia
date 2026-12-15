import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { WeekEditor, WeekPreview } from "@/features/agenda/calendars/week-editor"
import { ExceptionsEditor } from "@/features/agenda/calendars/exceptions-editor"
import { AgendaScreen } from "@/features/agenda/components/agenda-screen"
import { AgendaController } from "@/features/agenda/controller"
import { AgendaHttp } from "@/features/agenda/http"
import { selectionIssue } from "@/features/agenda/helpers"
import { agendaBootstrap } from "../setup/agenda-interface"
vi.mock("@/components/ui/sidebar", () => ({ SidebarTrigger: () => createElement("button", null, "Menu") }))
const week = Array.from({ length: 7 }, (_, weekday) => ({ weekday, windows: weekday === 1 ? [{ startMinute: 480, endMinute: 720 }, { startMinute: 810, endMinute: 1200 }] : [] }))
describe("Calendar editor and operational availability", () => {
  it("weekly editor labels seven days, closed days, multiple windows and copying", () => { const html = renderToStaticMarkup(createElement(WeekEditor, { week, onChange: vi.fn() })); for (const label of ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado", "Dia fechado", "Copiar horários", "Adicionar janela", "Fechar dia"]) expect(html).toContain(label) })
  it("weekly summary and explicit date exception forms", () => { const html = renderToStaticMarkup(createElement(WeekPreview, { week })); expect(html).toContain("08:00–12:00 · 13:30–20:00"); const editor = renderToStaticMarkup(createElement(ExceptionsEditor, { exceptions: [{ date: "2090-01-01", kind: "REPLACE_WINDOWS", reason: "Special day", windows: [] }], onChange: vi.fn() })); for (const text of ["Motivo obrigatório", "Fechar dia", "Substituir todas as janelas", "Adicionar exceção"]) expect(editor).toContain(text) })
  it.each([true, false])("configuration CTA only owner=%s", owner => { const data = agendaBootstrap(owner ? "TENANT" : "OWN"); data.availability = data.availability.map(a => ({ ...a, published: false, windows: [], segments: [] })); const controller = new AgendaController(new AgendaHttp(vi.fn()), data); const html = renderToStaticMarkup(createElement(AgendaScreen, { controller })); expect(html).toContain("Sem calendário publicado"); expect(html.includes("Configurar horários")).toBe(owner) })
  it("rejects opening outside published window or in occupied period", () => { const c = new AgendaController(new AgendaHttp(vi.fn()), agendaBootstrap()); c.openCreate("pro", "2026-11-02", "07:00"); expect(c.getSnapshot().panel).toBeNull(); expect(c.getSnapshot().error).toContain("fora da jornada"); c.openCreate("pro", "2026-11-02", "10:00"); expect(c.getSnapshot().panel).toBeNull(); expect(c.getSnapshot().error).toContain("ocupado"); c.openCreate("pro", "2026-11-02", "09:00"); expect(c.getSnapshot().panel).toBe("create") })
  it("rejects duration crossing lunch or the end of a window", () => { const data = agendaBootstrap(); expect(selectionIssue(data, "pro", new Date("2026-11-02T11:45Z"), 30)).toContain("ultrapassa"); expect(selectionIssue(data, "pro", new Date("2026-11-02T19:45Z"), 30)).toContain("ultrapassa"); expect(selectionIssue(data, "pro", new Date("2026-11-02T11:30Z"), 30)).toBeNull() })
  it("safe API message preserved, no editing-version text on creation conflict", async () => {
    const http = new AgendaHttp(vi.fn().mockResolvedValue(Response.json({ message: "Horário fora da disponibilidade publicada." }, { status: 409 })))
    await expect(http.preview({})).rejects.toMatchObject({ status: 409, message: "Horário fora da disponibilidade publicada." })
  })
  it("a future segment never supplies availability before its start", () => { const data = agendaBootstrap(); data.availability[0].segments = [{ startsAt: "2026-11-02T12:00Z", endsAt: "2026-11-03T00:00Z", published: true, windows: [{ startMinute: 0, endMinute: 1440 }] }, { startsAt: "2026-11-02T00:00Z", endsAt: "2026-11-02T12:00Z", published: false, windows: [] }]; expect(selectionIssue(data, "pro", new Date("2026-11-02T09:00Z"), 30)).toContain("Sem calendário"); expect(selectionIssue(data, "pro", new Date("2026-11-02T13:00Z"), 30)).toBeNull() })
})
