import { createElement } from "react"
import { renderToStaticMarkup as html } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { CivilTimeOptions } from "@/features/agenda/components/civil-time-choice"
import { AppointmentForm } from "@/features/agenda/components/appointment-form"
import { BlockForm } from "@/features/agenda/components/block-form"
import { AgendaDetails } from "@/features/agenda/components/details"
import { AgendaController } from "@/features/agenda/controller"
import { AgendaHttp } from "@/features/agenda/http"
import { OperatingHoursScreen } from "@/features/agenda/calendars/operating-hours-screen"
import { OperatingHoursController } from "@/features/agenda/calendars/operating-controller"
import { agendaBootstrap, appointment } from "../setup/agenda-interface"
import { hoursData, hoursNow } from "../setup/operating-hours"
vi.mock("@/components/ui/sidebar", () => ({ SidebarTrigger: () => createElement("button", {}, "Menu") }))
describe("Timezone UX uses tenant configuration", () => {
  it("one real occurrence has no technical selector; two real occurrences ask only the occurrence", () => {
    const result = { occurrences: [{ occurrence: 1, instant: "2026-11-01T05:30Z", offsetMinutes: -240 }] }
    const props = { result, value: "", onChange: vi.fn(), label: "Escolha a ocorrência" }
    expect(html(createElement(CivilTimeOptions, props))).toBe("")
    const rendered = html(createElement(CivilTimeOptions, { ...props, result: { occurrences: [...result.occurrences, { occurrence: 2, instant: "2026-11-01T06:30Z", offsetMinutes: -300 }] } }))
    expect(rendered).toContain("Primeira ocorrência"); expect(rendered).toContain("Segunda ocorrência")
    expect(rendered).not.toMatch(/type="number"|UTC|offset|horário de verão/i)
  })
  it("nonexistent civil hour requests a different hour", () => {
    expect(html(createElement(CivilTimeOptions, { result: { occurrences: [] }, value: "", onChange: vi.fn(), label: "Horário" }))).toContain("Este horário não existe")
  })
  it("appointment and block forms expose no manual UTC fields or technical DST section", async () => {
    const data = agendaBootstrap(), c = new AgendaController(new AgendaHttp(vi.fn<typeof fetch>().mockResolvedValue(Response.json(data))))
    await c.load(data.date); c.openCreate()
    const appointmentHtml = html(createElement(AppointmentForm, { state: c.getSnapshot(), controller: c }))
    c.close(); c.openBlock()
    const blockHtml = html(createElement(BlockForm, { state: c.getSnapshot(), controller: c }))
    for (const rendered of [appointmentHtml, blockHtml]) expect(rendered).not.toMatch(/Deslocamento UTC|UTC inicial|UTC final|Horário de verão|deslocamentos UTC/i)
  })
  it("operating settings show only tenant city indication and no UTC input", () => {
    const c = new OperatingHoursController(undefined, hoursData(), hoursNow)
    const rendered = html(createElement(OperatingHoursScreen, { controller: c }))
    expect(rendered).toContain("Horários conforme o funcionamento da barbearia — Cuiabá")
    expect(rendered).not.toMatch(/Deslocamento UTC|Horário repetido pelo horário de verão|type="number"/)
  })
  it("historical appointment detail keeps snapshot clock after tenant changes", async () => {
    const historic = appointment({ timezone: "America/Cuiaba" }), data = { ...agendaBootstrap(), timezone: "America/Sao_Paulo" }
    const c = new AgendaController(new AgendaHttp(vi.fn<typeof fetch>().mockImplementation(async path => Response.json(String(path).includes("bootstrap") ? data : historic))))
    await c.load(data.date); await c.openAppointment(historic.id)
    const rendered = html(createElement(AgendaDetails, { state: c.getSnapshot(), controller: c, now: new Date("2026-11-04T15:00Z") }))
    expect(rendered).toContain("06:00"); expect(rendered).not.toContain("07:00")
    expect(rendered).toContain("Cuiabá"); expect(rendered).not.toContain("America/Cuiaba")
  })
  it("ordinary UI never infers tenant timezone from browser preferences or asks for an arbitrary offset", () => {
    const source = readFileSync("src/features/agenda/components/civil-time-choice.tsx", "utf8")
    expect(source).toContain('"/api/agenda/local-time"')
    expect(source).not.toMatch(/resolvedOptions|type="number"|getTimezoneOffset/)
    expect(readFileSync("src/features/checkout/components/cash-panel.tsx", "utf8")).toContain("timeZone: state.data!.timezone")
    expect(readFileSync("src/features/checkout/components/receipt.tsx", "utf8")).toContain("timeZone: data.timezone")
  })
})
