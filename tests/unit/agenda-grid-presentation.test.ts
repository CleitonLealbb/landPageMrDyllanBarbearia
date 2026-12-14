import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AgendaGrid } from "@/features/agenda/components/agenda-grid"
import { AgendaController } from "@/features/agenda/controller"
import { agendaBootstrap, appointment } from "../setup/agenda-interface"

const css = readFileSync("src/features/agenda/components/agenda.module.css", "utf8")
function fixture(count = 2) {
  const day = agendaBootstrap()
  day.timezone = "America/Sao_Paulo"
  day.appointments.items = []
  day.professionals = Array.from({ length: count }, (_, i) => ({ id: i ? `pro-${i}` : "pro", name: i ? `Profissional ${i} com nome completo extenso` : "Professional" }))
  day.availability = day.professionals.map(p => ({ ...day.availability[0], professionalId: p.id }))
  return day
}
function render(day = fixture()) {
  const controller = new AgendaController(undefined, day)
  return renderToStaticMarkup(createElement(AgendaGrid, { day, state: controller.getSnapshot(), controller, now: Date.now() }))
}
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-02T11:36:45Z")) })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe("Agenda: continuous current marker, visual hatch and shared grid tracks", () => {
  it("aligns one continuous line, the exact local HH:mm and the elapsed shading edge", () => {
    const html = render()
    const lineTop = Number(html.match(/data-current-time-line[^>]*style="top:([\d.]+)px"/)![1])
    const labelTop = Number(html.match(/aria-label="Horário atual: 08:36"[^>]*style="top:([\d.]+)px"/)![1])
    expect(lineTop).toBeCloseTo(115.2, 8)
    expect(labelTop).toBe(lineTop)
    expect(html.match(/data-current-time-line/g)).toHaveLength(1)
    const heights = [...html.matchAll(/data-past-shading[^>]*style="height:([\d.]+)px[;"]/g)]
    expect(heights).toHaveLength(2)
    expect(heights.map(match => Number(match[1]))).toEqual([lineTop, lineTop])
    expect(css).toMatch(/\.clockLine\s*\{[^}]*left: var\(--time-gutter\); right: 0;[^}]*z-index: 20/)
    expect(css).toMatch(/\.clockGutter\s*\{[^}]*position: sticky; left: 0/)
  })
  it.each([1, 4, 12])("clips the gutter connector after the badge and spans only professional tracks with %s columns", count => {
    const html = render(fixture(count))
    const marker = html.match(/data-current-time-gutter[^>]*><span[^>]*>08:36<\/span><span[^>]*data-current-time-connector[^>]*><\/span><\/div>/)
    expect(marker).not.toBeNull() // connector follows the badge; no stroke precedes it
    expect(html.match(/data-current-time-connector/g)).toHaveLength(1)
    expect(html.match(/data-current-time-line/g)).toHaveLength(1)
    expect(html.match(/data-professional-column/g)).toHaveLength(count)
    expect(css).toMatch(/\.clockLine\s*\{[^}]*left: var\(--time-gutter\); right: 0/)
    expect(css).toMatch(/\.clockGutter\s*\{[^}]*width: var\(--time-gutter\);[^}]*overflow-x: clip; overflow-y: visible/)
    expect(css).toMatch(/\.clockConnector\s*\{ flex: 1; min-width: 0; height: 0; border-top:/)
    expect(css).toMatch(/\.clockBadge\s*\{ flex: none;/)
  })
  it("keeps the main stroke masked beneath the fixed gutter when content scrolls horizontally", () => {
    const html = render(fixture(12))
    expect(html).toContain("max-w-full overflow-auto")
    expect(html).toContain('sticky left-0 z-30 border-r border-border bg-background')
    expect(css).toMatch(/\.clockLine\s*\{[^}]*z-index: 20;/) // above cards (10), below opaque gutter (30)
    expect(css).toMatch(/\.clockGutter\s*\{ position: sticky; left: 0;/)
    expect(css).toMatch(/\.clockLabel\s*\{[^}]*left: 0; right: 0;[^}]*z-index: 40;/)
    expect(css).toMatch(/\.clockGutter\s*\{[^}]*overflow-x: clip; overflow-y: visible;/)
    expect(css).not.toMatch(/\.clockLine\s*\{[^}]*left: 0;/)
  })
  it("keeps hatching below opaque appointment/block surfaces and below the marker", () => {
    const day = fixture(1)
    day.appointments.items = [appointment({ entries: [{ id: "entry", version: 0, startsAt: "2026-11-02T11:00:00Z", endsAt: "2026-11-02T11:30:00Z", releasedAt: null }] })]
    day.blocks = [{ id: "block", professionalId: "pro", startsAt: "2026-11-02T11:30:00Z", endsAt: "2026-11-02T11:45:00Z", blockReason: "MANUAL", version: 0 }]
    const html = render(day)
    expect(html).toContain("Walk-in")
    expect(html).toContain("Bloqueado")
    expect(html.match(/class="absolute inset-x-1 z-10 overflow-auto rounded-lg bg-background"/g)).toHaveLength(1)
    expect(html.match(/class="absolute inset-x-1 z-10 overflow-hidden rounded-lg bg-background"/g)).toHaveLength(1)
    expect(css).toMatch(/\.past\s*\{[^}]*z-index: 1; pointer-events: none/)
    expect(css).toMatch(/\.past\s*\{[^}]*var\(--muted-foreground\) \/ \.06/)
    expect(css).toMatch(/\.closed\s*\{[^}]*var\(--muted-foreground\) \/ \.16/)
  })
  it("does not change slot availability or click permissions when visually shading the past", () => {
    const past = render()
    expect(past).toMatch(/<button[^>]*aria-label="Professional · 08:15 · Disponível"[^>]*>/)
    const button = past.match(/<button[^>]*aria-label="Professional · 08:15 · Disponível"[^>]*>/)![0]
    expect(button).not.toContain("disabled")
    expect(past).toMatch(/disabled=""[^>]*aria-label="Professional · 12:15 · Fechado ou ocupado"/)
    const unavailableCount = (past.match(/data-slot-availability="unavailable"/g) ?? []).length
    vi.setSystemTime(new Date("2026-11-02T10:30:00Z"))
    expect((render().match(/data-slot-availability="unavailable"/g) ?? []).length).toBe(unavailableCount)
  })
  it("clips short appointment cards to their actual interval instead of inflating the grid occupation", () => {
    const day = fixture(1)
    day.appointments.items = [appointment({ plannedDurationMinutes: 5, entries: [{ id: "entry", version: 0, startsAt: "2026-11-02T11:00:00Z", endsAt: "2026-11-02T11:05:00Z", releasedAt: null }] })]
    const html = render(day)
    const position = html.match(/overflow-hidden rounded-lg bg-background" style="top:([\d.]+)(?:px)?;height:([\d.]+)px[;"]/)!
    expect(Number(position[1])).toBe(0)
    expect(Number(position[2])).toBeCloseTo(16)
    expect(html).toContain("+1 serviços")
  })
  it.each([
    ["2026-11-01T15:00:00Z", false, false],
    ["2026-11-02T10:59:00Z", false, false],
    ["2026-11-02T11:00:00Z", true, false],
    ["2026-11-02T23:00:00Z", false, true],
    ["2026-11-03T15:00:00Z", false, true],
  ])("shades only elapsed slots at %s without showing an out-of-grid marker", (now, marker, wholeGrid) => {
    vi.setSystemTime(new Date(now))
    const html = render()
    expect(html.includes("data-current-time-line")).toBe(marker)
    if (wholeGrid) expect(html.match(/data-past-shading[^>]*style="height:2304px"/g)).toHaveLength(2)
    else expect(html).not.toContain("data-past-shading")
  })
  it.each([1, 2, 12])("uses equal shared tracks with a minimum width and scrolling for %s professionals", count => {
    const html = render(fixture(count))
    expect(html).toContain(`--professionals:${count};--slot-height:48px`)
    expect(html.match(/data-professional-column/g)).toHaveLength(count)
    expect(html).toContain("max-w-full overflow-auto")
    expect(css).toContain("--professional-min: 240px")
    expect(css).toContain("repeat(var(--professionals), minmax(0, 1fr))")
    expect(css.match(/grid-template-columns: var\(--tracks\)/g)).toHaveLength(2)
    expect(css).toContain("width: 100%; min-width: calc(var(--time-gutter) + var(--professionals) * var(--professional-min))")
    expect(css).not.toContain("min-width: max-content")
    expect(css).toMatch(/\.slot\s*\{ height: var\(--slot-height\)/)
  })
  it("keeps headers above the marker, pins the time gutter and exposes full professional names", () => {
    const html = render()
    expect(html).toContain("sticky left-0 top-0 z-50 flex h-14 min-w-0 items-center")
    // The corner (50) must cover horizontally scrolling professional headers
    // (45), which cover the badge (40), time gutter (30) and main line (20).
    expect(html.match(/<h2 class="sticky top-0 z-\[45\] flex h-14 min-w-0 items-center/g)).toHaveLength(2)
    expect(html).toContain('class="min-w-0 truncate" title="Profissional 1 com nome completo extenso">Profissional 1 com nome completo extenso</span>')
    expect(html).toContain('sticky left-0 z-30 border-r border-border bg-background')
    expect(css).toContain("isolation: isolate")
    expect(css).toMatch(/\.clockLabel\s*\{[^}]*pointer-events: none/)
    expect(css).toMatch(/\.clockLine\s*\{[^}]*pointer-events: none/)
  })
})
