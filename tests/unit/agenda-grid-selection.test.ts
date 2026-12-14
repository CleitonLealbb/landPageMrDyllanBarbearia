import { Children, isValidElement, type ReactNode, type ReactElement, type MouseEvent } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { AgendaGrid } from "@/features/agenda/components/agenda-grid"
import { AgendaController } from "@/features/agenda/controller"
import { GRID_END_SNAP_PX, GRID_PX_PER_MINUTE, gridClickInstant, gridTop, gridHeight } from "@/features/agenda/grid-geometry"
import { daySlots, selectionIssue, slotAvailable } from "@/features/agenda/helpers"
import { agendaBootstrap, appointment } from "../setup/agenda-interface"
import { createSchema } from "@/lib/agenda/validation"
import { input } from "../setup/agenda"

vi.mock("react", async importOriginal => ({ ...await importOriginal<typeof import("react")>(), useRef: () => ({ current: null }), useEffect: () => {} }))
const at = (time: string) => Date.parse(`2026-11-02T${time}:00Z`)
function fixture(count = 1) {
  const day = agendaBootstrap(); day.timezone = "America/Sao_Paulo"
  day.professionals = Array.from({ length: count }, (_, i) => ({ id: i ? `pro-${i}` : "pro", name: `Professional ${i}` }))
  day.availability = day.professionals.map(p => ({ ...day.availability[0], professionalId: p.id }))
  day.appointments.items = [appointment({ plannedDurationMinutes: 25, entries: [{ id: "entry", version: 0, startsAt: new Date(at("17:00")).toISOString(), endsAt: new Date(at("17:25")).toISOString(), releasedAt: null }] })]
  return day
}
function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  return Children.toArray(node).flatMap(child => isValidElement<Record<string, unknown>>(child) ? [child, ...elements(child.props.children as ReactNode)] : [])
}
describe("Agenda: shared five-minute geometry", () => {
  it("a click directly below 14:25 prefers the exact end, not 14:30", () => {
    const start = at("11:00"), end = at("23:00"), bottom = gridTop(at("17:25"), start)
    expect(gridClickInstant(100 + bottom + 1, 100, start, end, [at("17:25")])).toBe(at("17:25"))
  })
  it("14:25-14:50: clicks past the old 6px attraction still choose 14:50, never 14:55", () => {
    const start = at("11:00"), end = at("23:00"), bottom = gridTop(at("17:50"), start)
    for (const pixels of [0, 1, 8.1, 10, GRID_END_SNAP_PX]) expect(gridClickInstant(bottom + pixels, 0, start, end, [at("17:50")])).toBe(at("17:50"))
    expect(gridClickInstant(bottom - 1, 0, start, end, [at("17:50")])).toBe(at("17:45"))
    expect(gridClickInstant(bottom + GRID_END_SNAP_PX + 1, 0, start, end, [at("17:50")])).toBe(at("17:55"))
  })
  it.each(["day", "week"] as const)("%s exact 14:25-14:50 regression after scroll only uses active ends of the clicked professional/date", mode => {
    const day = fixture(2)
    day.appointments.items[0].entries[0].startsAt = new Date(at("17:25")).toISOString()
    day.appointments.items[0].entries[0].endsAt = new Date(at("17:50")).toISOString()
    // A different professional's later end must not attract clicks in pro's column.
    day.appointments.items.push(appointment({ id: "other", professionalId: "pro-1", entries: [{ ...day.appointments.items[0].entries[0], id: "other-entry", endsAt: new Date(at("17:55")).toISOString() }] }))
    const c = new AgendaController(undefined, day)
    const tree = AgendaGrid({ day, state: { ...c.getSnapshot(), mode }, controller: c, now: at("17:50") })
    const button = elements(tree).find(e => e.type === "button" && String(e.props["aria-label"]).includes("Professional 0 · 14:50"))!
    expect(button.props.disabled).toBe(false)
    for (const columnTop of [100, -800, -1200]) {
      const y = columnTop + gridTop(at("17:50"), at("11:00")) + 10
      ;(button.props.onClick as (event: MouseEvent<HTMLButtonElement>) => void)({ detail: 1, clientY: y, currentTarget: { parentElement: { getBoundingClientRect: () => ({ top: columnTop, left: -500 }) } } } as unknown as MouseEvent<HTMLButtonElement>)
      expect(c.getSnapshot()).toMatchObject({ panel: "create", draft: { professionalId: "pro", time: "14:50" } })
      expect(c.getSnapshot().overlapConfirmation).not.toBe(true)
      c.close()
    }
    expect(selectionIssue(day, "pro", new Date(at("17:50")), 25)).toBeNull()
    expect(selectionIssue(day, "pro", new Date(at("17:45")), 25)).toBe("Horário ocupado por outro atendimento.")
    // This click is clearly farther below pro's card. Another pro ends at 14:55,
    // but cannot pull this click back from the normally rounded 15:00.
    const later = elements(tree).find(e => e.type === "button" && String(e.props["aria-label"]).includes("Professional 0 · 14:55"))!
    ;(later.props.onClick as (event: MouseEvent<HTMLButtonElement>) => void)({ detail: 1, clientY: gridTop(at("17:55"), at("11:00")) + 10, currentTarget: { parentElement: { getBoundingClientRect: () => ({ top: 0 }) } } } as unknown as MouseEvent<HTMLButtonElement>)
    expect(c.getSnapshot().draft.time).toBe("15:00")
  })
  it.each([[1, "14:00"], [4, "14:05"], [9, "14:10"], [14, "14:15"], [19, "14:20"], [24, "14:25"], [28, "14:30"]])("rounds minute %s to nearest five-minute start %s", (minutes, time) => {
    expect(gridClickInstant(Number(minutes) * GRID_PX_PER_MINUTE, 0, at("14:00"), at("20:00"))).toBe(at(String(time)))
  })
  it("scrolling changes viewport coordinates, never the selected real instant", () => {
    const start = at("11:00"), y = gridTop(at("17:25"), start)
    for (const columnTop of [200, -600, -1000]) expect(gridClickInstant(columnTop + y + 1, columnTop, start, at("23:00"), [at("17:25")])).toBe(at("17:25"))
  })
  it("clamps clicks at the beginning and end to valid starts", () => {
    expect(gridClickInstant(-5, 0, at("14:00"), at("15:00"))).toBe(at("14:00"))
    expect(gridClickInstant(99999, 0, at("14:00"), at("15:00"))).toBe(at("14:55"))
  })
  it("adjacency is [start,end): 14:25 is free, 14:20 remains occupied", () => {
    const day = fixture()
    expect(selectionIssue(day, "pro", new Date(at("17:25")), 25)).toBeNull()
    expect(selectionIssue(day, "pro", new Date(at("17:20")), 25)).toBe("Horário ocupado por outro atendimento.")
    const slots = daySlots(day.date, day.timezone, 480, 1200, 5)
    expect(slotAvailable(day, "pro", slots.find(s => s.time === "14:25")!)).toBe(true)
    expect(slotAvailable(day, "pro", slots.find(s => s.time === "14:20")!)).toBe(false)
    expect(createSchema.safeParse({ ...input, time: "14:25" }).success).toBe(true)
  })
  it.each(["day", "week"] as const)("%s uses exact click geometry with one/many columns and both scroll directions", mode => {
    for (const count of [1, 4]) {
      const day = fixture(count), c = new AgendaController(undefined, day)
      const tree = AgendaGrid({ day, state: { ...c.getSnapshot(), mode }, controller: c, now: at("17:25") })
      const button = elements(tree).find(e => e.type === "button" && String(e.props["aria-label"]).includes("Professional 0 · 14:25"))!
      expect(button.props.disabled).toBe(false)
      for (const columnTop of [100, -800]) {
        const clientY = columnTop + gridTop(at("17:25"), at("11:00")) + 1
        ;(button.props.onClick as (event: MouseEvent<HTMLButtonElement>) => void)({ detail: 1, clientY, currentTarget: { parentElement: { getBoundingClientRect: () => ({ top: columnTop, left: -500 }) } } } as unknown as MouseEvent<HTMLButtonElement>)
        expect(c.getSnapshot()).toMatchObject({ panel: "create", draft: { professionalId: "pro", date: day.date, time: "14:25" } })
        expect(c.getSnapshot().overlapConfirmation).not.toBe(true)
        c.close()
      }
      const card = elements(tree).find(e => e.props["data-appointment-lane"] === 0)!
      expect(card.props.style).toMatchObject({ top: gridTop(at("17:00"), at("11:00")), height: 25 * GRID_PX_PER_MINUTE })
      const line = elements(tree).find(e => e.props["data-current-time-line"])!
      expect(line.props.style).toMatchObject({ top: gridTop(at("17:25"), at("11:00")) })
    }
  })
  it("short cards cannot inflate their temporal hitbox and labels stay on fifteen-minute rows", () => {
    const day = fixture(), c = new AgendaController(undefined, day)
    day.appointments.items[0].plannedDurationMinutes = 5
    day.appointments.items[0].entries[0].endsAt = new Date(at("17:05")).toISOString()
    const tree = AgendaGrid({ day, state: c.getSnapshot(), controller: c, now: at("17:25") })
    const card = elements(tree).find(e => e.props["data-appointment-lane"] === 0)!
    expect(card.props.style).toMatchObject({ height: gridHeight(at("17:00"), at("17:05")) })
    expect(card.props.className).toContain("overflow-hidden")
    const html = renderToStaticMarkup(tree)
    expect(html).toContain("height:16px")
    expect(html).not.toMatch(/min-height:/)
    expect(html).toContain('14:15</span>')
    const gutter = html.split('aria-label="Coluna fixa de horários"')[1].split("data-professional-column")[0]
    expect(gutter).not.toContain('14:25</span>')
  })
})
