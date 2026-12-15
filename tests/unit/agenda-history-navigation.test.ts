import { createElement, type ReactNode } from "react"
import { renderToStaticMarkup as html } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { OperatingHoursController } from "@/features/agenda/calendars/operating-controller"
import { OperatingHoursScreen } from "@/features/agenda/calendars/operating-hours-screen"
import { OperatingHistory } from "@/features/agenda/calendars/operating-history"
import { AgendaHttp } from "@/features/agenda/http"
import SettingsPage from "@/app/dashboard/configuracoes/horarios-agenda/page"
import { getSession } from "@/lib/auth/session"
import { hoursData, hoursDetail, hoursDraft, hoursNow, hoursRow } from "../setup/operating-hours"
vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn() }))
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`REDIRECT:${path}`) } }))
vi.mock("@/components/ui/sidebar", () => ({ SidebarTrigger: () => createElement("button", {}, "Menu") }))
// Render portal content inline to inspect the open/closed view without a browser.
vi.mock("@/components/ui/sheet", () => ({
  Sheet: ({ open, children }: { open: boolean; children: ReactNode }) => open ? children : null,
  SheetContent: ({ children }: { children: ReactNode }) => createElement("aside", { "aria-label": "Painel de auditoria" }, children),
  SheetHeader: ({ children }: { children: ReactNode }) => createElement("header", {}, children),
  SheetTitle: ({ children }: { children: ReactNode }) => createElement("h2", {}, children),
  SheetDescription: ({ children }: { children: ReactNode }) => createElement("p", {}, children),
}))
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: ReactNode }) => children,
  DropdownMenuTrigger: ({ children }: { children: ReactNode }) => children,
  DropdownMenuContent: ({ children }: { children: ReactNode }) => createElement("menu", {}, children),
  DropdownMenuItem: ({ children, onSelect }: { children: ReactNode; onSelect: () => void }) => createElement("button", { onClick: onSelect }, children),
}))
function setup(data = hoursData([hoursRow(), hoursDraft()])) {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async path => Response.json(hoursDetail(data.items.find(row => String(path).endsWith(row.id)) ?? hoursRow())))
  const controller = new OperatingHoursController(new AgendaHttp(fetcher), data, hoursNow, vi.fn(), { read: () => ({ activeId: null, publishedId: null }), write: vi.fn() })
  return { c: controller, fetcher }
}
const screen = (c: OperatingHoursController) => html(createElement(OperatingHoursScreen, { controller: c }))
const history = (c: OperatingHoursController) => html(createElement(OperatingHistory, { controller: c, state: c.getSnapshot(), now: hoursNow() }))

describe("Secondary operating-hours audit navigation", () => {
  it("keeps only three main tabs; history is an explicit secondary action and hides the summary while open", () => {
    const { c, fetcher } = setup()
    const initial = screen(c)
    expect(initial.match(/role="tab"/g)).toHaveLength(3)
    expect(initial).toContain("Mais opções"); expect(initial).toContain("Histórico e auditoria")
    expect(initial).not.toContain("Painel de auditoria")
    expect(initial).toContain("Resumo dos horários")
    c.tab("history")
    expect(screen(c)).toContain("Painel de auditoria"); expect(screen(c)).not.toContain("Resumo dos horários")
    c.closeHistory(); expect(screen(c)).toContain("Resumo dos horários")
    expect(fetcher).not.toHaveBeenCalled()
  })
  it("defaults to published configurations with author, publication time, scope and validity; drafts remain collapsed", () => {
    const { c } = setup(), rendered = history(c)
    const mainList = rendered.slice(rendered.indexOf('aria-label="Configurações publicadas"'), rendered.indexOf("<details"))
    expect(mainList).toContain("Horário publicado em 01/01/2020")
    for (const text of ["Publicado por: Proprietário histórico", "Vigência", "Horário geral"]) expect(mainList).toContain(text)
    expect(mainList).not.toContain("Revisão"); expect(mainList).not.toContain("Rascunho")
    expect(rendered).toContain("Rascunhos antigos (1)"); expect(rendered).not.toMatch(/<details[^>]*\bopen\b/)
    expect(c.getSnapshot().historyDetail).toBeNull()
  })
  it("opens an old publication as a new local alteration without changing history or writing", async () => {
    const old = hoursRow({ id: "old", revision: 1, effectiveUntil: "2026-11-01T00:00:00Z" })
    const current = hoursRow({ id: "current", revision: 2, effectiveFrom: "2026-11-01T00:00:00Z" })
    const { c, fetcher } = setup(hoursData([old, current])), before = JSON.stringify(c.getSnapshot().records)
    await c.history("old")
    expect(history(c)).toContain("Criar nova alteração baseada nesta configuração")
    expect(history(c)).toContain("Revisão 1")
    c.useHistory()
    expect(c.getSnapshot()).toMatchObject({ dirty: true, savedDraftId: null, tab: "general", editor: { sourceCalendarId: "old" } })
    expect(JSON.stringify(c.getSnapshot().records)).toBe(before)
    expect(fetcher).toHaveBeenCalledOnce(); expect(fetcher.mock.calls[0][1]?.method).toBe("GET")
  })
  it("protects unsaved local edits before adopting a historical publication", async () => {
    const { c } = setup(); c.edit({ reason: "Trabalho local" }); const before = JSON.stringify(c.getSnapshot().editor)
    await c.history("general"); c.useHistory()
    expect(c.getSnapshot().historySwitch?.id).toBe("general"); expect(JSON.stringify(c.getSnapshot().editor)).toBe(before)
    c.cancelHistorySwitch(); expect(JSON.stringify(c.getSnapshot().editor)).toBe(before)
    c.useHistory(); c.confirmHistorySwitch()
    expect(c.getSnapshot()).toMatchObject({ dirty: true, savedDraftId: null, historySwitch: null, tab: "general" })
  })
  it("reopening history does not automatically reopen a previously consulted draft", async () => {
    const { c } = setup(); await c.history("draft")
    expect(c.getSnapshot().historyDetail?.state).toBe("DRAFT")
    c.closeHistory(); c.tab("history")
    expect(c.getSnapshot().historyDetail).toBeNull()
    expect(history(c)).not.toContain('aria-label="Detalhes históricos"')
  })
  it("paginates only publications even when drafts occupy most of the collection", () => {
    const publications = Array.from({ length: 13 }, (_, i) => hoursRow({ id: `pub-${i}`, revision: i + 1, publishedAt: `2026-10-${String(i + 1).padStart(2, "0")}T12:00Z` }))
    const { c } = setup(hoursData([...Array.from({ length: 20 }, (_, i) => hoursDraft({ id: `draft-${i}` })), ...publications]))
    expect(history(c).match(/Horário publicado em/g)).toHaveLength(12)
    c.historyPage(2); expect(history(c).match(/Horário publicado em/g)).toHaveLength(1)
  })
  it("owner can open settings; assistant and barber never receive the audit UI", async () => {
    for (const tenantRole of ["ASSISTANT", "BARBER"] as const) {
      vi.mocked(getSession).mockResolvedValue({ tenantRole, globalRole: null, barbershopId: "shop" } as Awaited<ReturnType<typeof getSession>>)
      await expect(SettingsPage()).rejects.toThrow("REDIRECT:/dashboard")
    }
    vi.mocked(getSession).mockResolvedValue({ tenantRole: "BARBERSHOP_OWNER", globalRole: null, barbershopId: "shop" } as Awaited<ReturnType<typeof getSession>>)
    expect(await SettingsPage()).toBeTruthy()
  })
  it("removes the secondary action and its content after a forbidden server response", async () => {
    const { c, fetcher } = setup(); fetcher.mockResolvedValue(Response.json({ error: "Acesso negado." }, { status: 403 }))
    await c.load()
    expect(screen(c)).not.toContain("Mais opções"); expect(screen(c)).not.toContain("Histórico e auditoria")
  })
})
