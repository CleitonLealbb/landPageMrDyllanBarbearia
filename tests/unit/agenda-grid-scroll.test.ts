import { expect, it, vi } from "vitest"
import { AgendaGrid } from "@/features/agenda/components/agenda-grid"
import { AgendaController } from "@/features/agenda/controller"
import { agendaBootstrap, appointment } from "../setup/agenda-interface"
const hooks = vi.hoisted(() => ({ index: 0, refs: [] as { current: unknown }[], effects: [] as (() => void)[] }))
vi.mock("react", async original => ({ ...await original<typeof import("react")>(), useRef: (initial: unknown) => { const index = hooks.index++; return hooks.refs[index] ?? (hooks.refs[index] = { current: initial }) }, useEffect: (effect: () => void) => { hooks.effects.push(effect) } }))
it("same-day refreshes and changing bounds never reapply initial scroll or touch horizontal scroll", () => {
  hooks.index = 0; hooks.refs = []; hooks.effects = []
  const day = agendaBootstrap(), c = new AgendaController(undefined, day)
  const render = () => { hooks.index = 0; hooks.effects = []; AgendaGrid({ day, state: c.getSnapshot(), controller: c, now: Date.parse("2026-11-02T10:00Z") }) }
  render()
  const scrollTo = vi.fn(), viewport = { scrollTo, scrollTop: 500, scrollLeft: 150 }
  hooks.refs[0].current = viewport; hooks.effects[0]()
  expect(scrollTo).toHaveBeenCalledOnce()
  day.appointments.items.push(appointment({ id: "external", entries: [{ ...appointment().entries[0], startsAt: "2026-11-02T06:00:00Z", endsAt: "2026-11-02T06:30:00Z" }] }))
  render(); hooks.effects[0]()
  expect(scrollTo).toHaveBeenCalledOnce()
  expect(viewport.scrollTop).toBe(500); expect(viewport.scrollLeft).toBe(150)
})
