import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { SidebarProvider } from "@/components/ui/sidebar"
import { NavMain } from "@/components/layout/nav-main"
import { NavSecondary } from "@/components/layout/nav-secondary"
import type { ViewKey } from "@/types/view"

function render(activeView: ViewKey) {
  return renderToStaticMarkup(createElement(SidebarProvider, {},
    createElement(NavMain, { activeView, onViewChange: () => {}, items: [{ title: "Agenda", view: "agenda" }, { title: "Marketing", view: "marketing" }, { title: "Checkout", view: "checkout" }] }),
    createElement(NavSecondary, { activeView, onViewChange: () => {}, items: [{ title: "Configurações", view: "config" }] }),
  ))
}
describe("Sidebar: selection is distinct from pointer hover", () => {
  it.each([["agenda", "Agenda"], ["marketing", "Marketing"], ["checkout", "Checkout"], ["config", "Configurações"]] as const)("only marks %s as the current section", (view, title) => {
    const html = render(view)
    expect(html.match(/data-active="true"/g)).toHaveLength(1)
    expect(html.match(/aria-current="page"/g)).toHaveLength(1)
    expect(html).toMatch(new RegExp(`<button[^>]*data-active="true"[^>]*aria-current="page"[^>]*>[\\s\\S]*?<span class="truncate">${title}</span></button>`))
    expect(html.match(/data-active="false"/g)).toHaveLength(3)
  })
  it("keeps inactive hover and pressed backgrounds neutral instead of the active sidebar accent", () => {
    const html = render("agenda")
    const marketing = html.match(/<button[^>]*data-active="false"[^>]*><span class="truncate">Marketing<\/span><\/button>/)![0]
    expect(marketing).not.toContain("aria-current")
    expect(marketing).toContain("data-[active=false]:hover:bg-muted")
    expect(marketing).toContain("data-[active=false]:active:bg-muted")
    expect(marketing).toContain("focus-visible:ring-2")
  })
})
