import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { AgendaToolbar } from "@/features/agenda/components/toolbar"
import { AgendaController } from "@/features/agenda/controller"
import { agendaBootstrap } from "../setup/agenda-interface"

vi.mock("@/components/ui/sidebar", () => ({ SidebarTrigger: () => null }))

describe("Agenda view selector", () => {
  it.each(["day", "week", "list"] as const)("highlights only %s using theme tokens", mode => {
    const controller = new AgendaController(undefined, agendaBootstrap())
    const state = { ...controller.getSnapshot(), mode }
    const html = renderToStaticMarkup(createElement(AgendaToolbar, {
      state, controller, now: Date.parse("2026-11-02T10:00:00Z"),
    }))
    const group = html.match(/role="group" aria-label="[^"]+"[^>]*>([\s\S]*?)<\/div>/)![1]
    const buttons = [...group.matchAll(/<button([^>]*)>(Dia|Semana|Lista)<\/button>/g)]
    expect(buttons).toHaveLength(3)
    expect(buttons.filter(([, attrs]) => attrs.includes('aria-pressed="true"'))).toHaveLength(1)
    for (const [index, [, attrs]] of buttons.entries()) {
      const active = ["day", "week", "list"][index] === mode
      expect(attrs).toContain(`aria-pressed="${active}"`)
      expect(attrs.includes("bg-primary text-primary-foreground")).toBe(active)
      expect(attrs).toContain(active ? "hover:bg-primary/90" : "hover:bg-accent")
      expect(attrs).toContain("focus-visible:ring-ring")
    }
  })
})
