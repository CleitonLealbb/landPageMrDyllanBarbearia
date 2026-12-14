import { createElement } from "react"
import { readFileSync } from "node:fs"
import { renderToStaticMarkup as html } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { currentTimePosition, barbershopClock, observeAgendaClock } from "@/features/agenda/current-time"
import { AgendaGrid } from "@/features/agenda/components/agenda-grid"
import { AgendaScreen } from "@/features/agenda/components/agenda-screen"
import { AgendaController } from "@/features/agenda/controller"
import { AgendaHttp } from "@/features/agenda/http"
import { agendaBootstrap } from "../setup/agenda-interface"
vi.mock("@/components/ui/sidebar", () => ({ SidebarTrigger: () => createElement("button", {}, "Menu") }))
const frozen = "2026-11-05T14:15:00Z"
const position = (date = "2026-11-05", timezone = "America/Cuiaba", start = 480, end = 1200) => currentTimePosition(Date.now(), timezone, date, start, end)
function data(date = "2026-11-05", timezone = "America/Cuiaba") {
  return { ...agendaBootstrap(), date, timezone, appointments: { items: [], page: 1, pageSize: 100, hasMore: false }, blocks: [] }
}
function setup(date = "2026-11-05", timezone = "America/Cuiaba") {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async path => Response.json(data(new URL(String(path), "http://localhost").searchParams.get("date") ?? date, timezone)))
  return { fetcher, controller: new AgendaController(new AgendaHttp(fetcher), data(date, timezone)) }
}
function grid(date = "2026-11-05", timezone = "America/Cuiaba") {
  const { controller } = setup(date, timezone)
  return html(createElement(AgendaGrid, { day: data(date, timezone), state: controller.getSnapshot(), controller, now: Date.now() }))
}
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] }); vi.setSystemTime(new Date(frozen)) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks() })
describe("Tenant-local current-time position", () => {
  it("converts the epoch to Cuiaba once and returns local elapsed minutes", () => {
    const convert = vi.spyOn(Intl.DateTimeFormat.prototype, "formatToParts")
    expect(position()).toEqual({ visible: true, elapsedMinutes: 135, today: "2026-11-05", time: "10:15" })
    expect(convert).toHaveBeenCalledOnce()
  })
  it("ignores a browser simulated in another timezone and never calls local offset/hour getters", () => {
    vi.stubEnv("TZ", "Asia/Tokyo")
    vi.spyOn(Date.prototype, "getHours").mockImplementation(() => { throw new Error("Browser local hours forbidden") })
    vi.spyOn(Date.prototype, "getTimezoneOffset").mockImplementation(() => { throw new Error("Browser offset forbidden") })
    expect(position()).toMatchObject({ visible: true, time: "10:15", elapsedMinutes: 135 })
  })
  it("a server running in UTC produces the same tenant-local position", () => {
    vi.stubEnv("TZ", "UTC")
    expect(position()).toMatchObject({ today: "2026-11-05", time: "10:15", elapsedMinutes: 135 })
  })
  it.each(["2026-11-04", "2026-11-06"])("no current line for another opened date %s", date => {
    expect(position(date).visible).toBe(false)
    expect(grid(date)).not.toContain("Horário atual:")
  })
  it("midnight belongs to the new tenant date even while UTC is already on the next day", () => {
    vi.setSystemTime(new Date("2026-11-06T03:59Z"))
    expect(position("2026-11-05", "America/Cuiaba", 0, 1440)).toMatchObject({ visible: true, time: "23:59", elapsedMinutes: 1439 })
    vi.setSystemTime(new Date("2026-11-06T04:00Z"))
    expect(position("2026-11-05", "America/Cuiaba", 0, 1440).visible).toBe(false)
    expect(position("2026-11-06", "America/Cuiaba", 0, 1440)).toMatchObject({ visible: true, today: "2026-11-06", time: "00:00", elapsedMinutes: 0 })
  })
  it.each([
    ["2026-11-05T11:59Z", false, -1],
    ["2026-11-05T12:00Z", true, 0],
    ["2026-11-05T16:30Z", true, 270],
    ["2026-11-06T00:00Z", false, 720],
    ["2026-11-06T01:00Z", false, 780],
  ])("grid [08:00,20:00) at %s visible=%s", (at, visible, elapsedMinutes) => {
    vi.setSystemTime(new Date(at))
    expect(position()).toMatchObject({ visible, elapsedMinutes })
  })
  it("updates from Date.now at least each minute and stops on cleanup", () => {
    const positions: ReturnType<typeof position>[] = []
    const stop = observeAgendaClock(instant => positions.push(currentTimePosition(instant, "America/Cuiaba", "2026-11-05", 480, 1200)))
    vi.advanceTimersByTime(60000)
    expect(positions).toHaveLength(2)
    expect(positions.at(-1)).toMatchObject({ time: "10:16", elapsedMinutes: 136, visible: true })
    stop(); vi.advanceTimersByTime(60000); expect(positions).toHaveLength(2)
  })
  it("never reapplies the tenant offset after formatToParts", () => {
    const result = position()
    expect(result.time).toBe("10:15")
    expect(result.time).not.toBe("06:15"); expect(result.time).not.toBe("14:15")
    expect(result.elapsedMinutes).toBe(2 * 60 + 15)
  })
  it("grid uses bootstrap timezone, one 48px row per 15 minutes and recomputes after a timezone change", () => {
    expect(grid()).toMatch(/aria-label="Horário atual: 10:15"[^>]*style="top:432px"/)
    expect(grid("2026-11-05", "America/Sao_Paulo")).toMatch(/aria-label="Horário atual: 11:15"[^>]*style="top:624px"/)
  })
  it("places a visible sticky HH:mm badge over the fixed gutter and one continuous line across all professionals", () => {
    const d = data(), { controller } = setup()
    d.professionals.push({ ...d.professionals[0], id: "second-professional", name: "Second professional" })
    const rendered = html(createElement(AgendaGrid, { day: d, state: controller.getSnapshot(), controller, now: Date.now() }))
    expect(rendered).toMatch(/aria-label="Horário atual: 10:15"[^>]*data-current-time-marker[^>]*style="top:432px"><div[^>]*data-current-time-gutter[^>]*><span[^>]*>10:15<\/span>/)
    expect(rendered.match(/data-current-time-line/g)).toHaveLength(1)
    expect(rendered.match(/aria-label="Horário atual:/g)).toHaveLength(1)
    expect(rendered).toContain('--professionals:2')
    // The nearby regular gutter label stays in layout, but does not overlap the badge.
    expect(rendered).toContain('class="invisible">10:15</span>')
  })
  it("updates both the displayed badge and its position after one minute", () => {
    let rendered = grid()
    const stop = observeAgendaClock(() => { rendered = grid() })
    expect(rendered).toMatch(/aria-label="Horário atual: 10:15"[^>]*style="top:432px"/)
    vi.advanceTimersByTime(60000)
    expect(rendered).toMatch(/aria-label="Horário atual: 10:16"[^>]*style="top:435.2px"/)
    expect(rendered).toMatch(/>10:16<\/span>/)
    stop()
  })
  it("keeps the main line below the fixed gutter but above cards/dividers, with a clipped sticky badge and theme colors", () => {
    const css = readFileSync("src/features/agenda/components/agenda.module.css", "utf8")
    expect(grid()).toContain('sticky left-0 z-30 border-r border-border bg-background')
    expect(css).toMatch(/\.clockLabel\s*\{[^}]*pointer-events: none/)
    expect(css).toMatch(/\.clockLine\s*\{[^}]*left: var\(--time-gutter\); right: 0;[^}]*z-index: 20;[^}]*pointer-events: none/)
    expect(css).toMatch(/\.clockLabel\s*\{[^}]*z-index: 40/)
    expect(css).toMatch(/\.clockGutter\s*\{[^}]*position: sticky; left: 0;[^}]*overflow-x: clip; overflow-y: visible/)
    expect(css).toMatch(/\.clockBadge\s*\{[^}]*var\(--primary\)[^}]*var\(--primary-foreground\)/)
  })
  it("shows one marker on the current week day, all professional columns in day mode, and none in list mode", async () => {
    const { controller } = setup()
    await controller.load("2026-11-05", "day")
    expect(html(createElement(AgendaScreen, { controller })).match(/data-current-time-line/g)).toHaveLength(1)
    await controller.load("2026-11-02", "week")
    const week = html(createElement(AgendaScreen, { controller }))
    expect(week.match(/data-current-time-line/g)).toHaveLength(1)
    expect(week.match(/aria-label="Horário atual: 10:15"/g)).toHaveLength(1)
    expect(week.match(/aria-label="Grade diária de 15 minutos"/g)).toHaveLength(7)
    await controller.load("2026-11-05", "list")
    expect(html(createElement(AgendaScreen, { controller }))).not.toContain("Horário atual:")
    await controller.load("2026-11-09", "week")
    expect(html(createElement(AgendaScreen, { controller }))).not.toContain("Horário atual:")
  })
  it("midnight hides the previous date line; before and after grid never renders it", () => {
    for (const at of ["2026-11-05T11:59Z", "2026-11-06T00:00Z", "2026-11-06T04:00Z"]) {
      vi.setSystemTime(new Date(at)); expect(grid()).not.toContain("Horário atual:")
    }
  })
  it("two real DST occurrences keep the line in the corresponding real slot", () => {
    // Bounds start at midnight because the publication explicitly spans the day.
    const d = data("2026-11-01", "America/New_York")
    d.availability[0].windows = [{ startMinute: 0, endMinute: 1440 }]
    const { controller } = setup(d.date, d.timezone)
    const render = () => html(createElement(AgendaGrid, { day: d, state: controller.getSnapshot(), controller, now: Date.now() }))
    vi.setSystemTime(new Date("2026-11-01T05:30Z"))
    expect(render()).toMatch(/aria-label="Horário atual: 01:30"[^>]*style="top:288px"/)
    vi.setSystemTime(new Date("2026-11-01T06:30Z"))
    expect(render()).toMatch(/aria-label="Horário atual: 01:30"[^>]*style="top:480px"/)
  })
  it("day, week and list share today from the same tenant-local clock", async () => {
    vi.setSystemTime(new Date("2026-11-06T02:00Z")) // Nov 5, 22:00 in Cuiaba.
    const { controller } = setup()
    for (const mode of ["day", "list", "week"] as const) {
      await controller.load("2026-11-05", mode)
      const rendered = html(createElement(AgendaScreen, { controller }))
      expect(barbershopClock(Date.now(), "America/Cuiaba").date).toBe("2026-11-05")
      expect(rendered).toContain('header data-today="true"')
      expect(rendered.match(/section data-today="true"/g)).toHaveLength(1)
    }
  })
  it("initial navigation uses tenant today instead of the server UTC date", async () => {
    vi.setSystemTime(new Date("2026-11-06T02:00Z"))
    const { controller, fetcher } = setup("2026-11-06")
    await controller.load(undefined, undefined, true)
    expect(controller.getSnapshot().date).toBe("2026-11-05")
    expect(fetcher.mock.calls.map(([path]) => String(path))).toEqual(["/api/agenda/bootstrap?date=2026-11-06", "/api/agenda/bootstrap?date=2026-11-05"])
  })
})
