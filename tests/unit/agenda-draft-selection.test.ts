import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { OperatingHoursController } from "@/features/agenda/calendars/operating-controller"
import { OperatingHoursScreen } from "@/features/agenda/calendars/operating-hours-screen"
import { OperatingHistory } from "@/features/agenda/calendars/operating-history"
import { pendingDrafts } from "@/features/agenda/calendars/operating-helpers"
import { AgendaHttp } from "@/features/agenda/http"
import type { DraftSession, DraftSessionState } from "@/features/agenda/calendars/draft-session"
import { hoursData, hoursDetail, hoursDraft, hoursNow, hoursRow } from "../setup/operating-hours"
vi.mock("@/components/ui/sidebar", () => ({ SidebarTrigger: () => createElement("button", {}, "Menu") }))
function memory(initial: DraftSessionState = { activeId: null, publishedId: null }): DraftSession {
  let state = initial
  return { read: () => state, write: value => { state = value } }
}
function setup(data = hoursData(), session = memory()) {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(data))
  return { c: new OperatingHoursController(new AgendaHttp(fetcher), data, hoursNow, vi.fn(), session), fetcher, session }
}
describe("Deterministic hours draft selection", () => {
  it("no draft loads the exact publication and does not start a new edit or request", () => {
    const { c, fetcher } = setup()
    expect(c.getSnapshot()).toMatchObject({ savedDraftId: null, dirty: false, editor: { date: "2020-01-01", time: "00:00", sourceCalendarId: "general" } })
    expect(fetcher).not.toHaveBeenCalled()
  })
  it("one compatible draft loads discreetly, with only discard/history actions", () => {
    const { c } = setup(hoursData([hoursRow(), hoursDraft()]))
    expect(c.getSnapshot().savedDraftId).toBe("draft")
    const html = renderToStaticMarkup(createElement(OperatingHoursScreen, { controller: c }))
    expect(html).toContain("Continuando alterações salvas"); expect(html).toContain("Ver histórico"); expect(html).toContain("Descartar alterações locais")
    expect(html).not.toContain("Qual alteração deseja continuar?"); expect(html).not.toContain("Escolher alterações")
    expect(readFileSync("src/features/agenda/calendars/operating-dialogs.tsx", "utf8")).not.toContain("Qual alteração deseja continuar?")
  })
  it("several compatible drafts pick highest revision, independent of application dates", () => {
    const oldestApplication = hoursDraft({ id: "latest", revision: 5, effectiveFrom: "2025-01-01T00:00:00Z", createdAt: "2026-11-03T09:00:00Z" })
    const { c } = setup(hoursData([hoursRow(), hoursDraft({ id: "far-future", effectiveFrom: "2099-01-01T00:00:00Z" }), oldestApplication]))
    expect(c.getSnapshot().savedDraftId).toBe("latest")
  })
  it("active compatible draft in the same session has priority over a newer candidate on reload", async () => {
    const session = memory({ activeId: "draft", publishedId: null })
    const data = hoursData([hoursRow(), hoursDraft(), hoursDraft({ id: "newer", revision: 3 })]), { c } = setup(data, session)
    expect(c.getSnapshot().savedDraftId).toBe("draft"); await c.load(); expect(c.getSnapshot().savedDraftId).toBe("draft")
    expect(setup(data, session).c.getSnapshot().savedDraftId).toBe("draft")
  })
  it("superseded bases, unknown provenance and invalid session IDs are historical, never auto-selected", () => {
    const published = hoursRow({ id: "current", revision: 3 }), old = hoursDraft({ revision: 4, basePublicationId: "general" })
    const data = hoursData([published, old, hoursDraft({ id: "unknown", revision: 5, draftCompatible: false })]), { c } = setup(data, memory({ activeId: old.id, publishedId: "foreign-tenant-publication" }))
    expect(c.getSnapshot().savedDraftId).toBeNull(); expect(c.getSnapshot().records).toHaveLength(3); expect(c.getSnapshot().editor?.sourceCalendarId).toBe("current")
  })
  it("a remembered publication that was replaced never overrides the current publication", () => {
    const old = hoursRow({ id: "old", effectiveUntil: "2026-11-02T00:00:00Z" }), current = hoursRow({ id: "current", revision: 3, effectiveFrom: "2026-11-02T00:00:00Z" })
    const session = memory({ activeId: null, publishedId: "old" }), { c } = setup(hoursData([old, current]), session)
    expect(c.getSnapshot().editor?.sourceCalendarId).toBe("current"); expect(session.read().publishedId).toBeNull()
  })
  it("stable ties use creation timestamp, then ascending ID, never response ordering", () => {
    const a = hoursDraft({ id: "a", revision: 2, createdAt: "2026-11-03T10:00:00Z" }), b = hoursDraft({ ...a, id: "b" }), older = hoursDraft({ id: "z", revision: 2, createdAt: "2026-11-02T10:00:00Z" })
    for (const rows of [[b, older, a], [a, b, older]]) expect(pendingDrafts([hoursRow(), ...rows]).map(row => row.id)).toEqual(["a", "b", "z"])
  })
  it("after publication old drafts stay historical across controller recreation; editing starts only on input", () => {
    const official = hoursRow({ id: "confirmed", revision: 3, effectiveFrom: "2026-11-04T04:00:00Z", publishedAt: "2026-11-03T10:00:00Z" })
    const olderOtherScope = hoursDraft({ id: "other", scope: "PROFESSIONAL", professionalId: "pro", revision: 9, basePublicationId: null, createdAt: "2026-11-03T09:00:00Z" })
    const session = memory({ activeId: null, publishedId: "confirmed" }), { c, fetcher } = setup(hoursData([official, olderOtherScope]), session)
    expect(c.getSnapshot()).toMatchObject({ savedDraftId: null, dirty: false, editor: { date: "2026-11-04", sourceCalendarId: "confirmed" } })
    c.week(c.getSnapshot().editor!.week.map(day => day.weekday === 1 ? { ...day, windows: [] } : day))
    expect(c.getSnapshot().dirty).toBe(true); expect(fetcher).not.toHaveBeenCalled()
  })
  it("real save/publish flow remembers the confirmed publication and never resumes a leftover draft on return", async () => {
    const session = memory(), initial = hoursData(), { c, fetcher } = setup(initial, session)
    const official = hoursRow({ id: "draft", revision: 2, effectiveFrom: "2026-11-04T04:00:00Z", publishedAt: "2026-11-03T10:00:00Z" })
    const leftovers = hoursDraft({ id: "leftover", revision: 3, draftCompatible: false })
    const confirmed = hoursData([official, leftovers])
    let published = false
    fetcher.mockImplementation(async (path, init) => {
      if (String(path).endsWith("/publish")) { published = true; return Response.json(official) }
      if (String(path).includes("calendars?")) return Response.json(published ? confirmed : initial)
      return Response.json(init?.method === "POST" ? hoursDraft() : hoursDetail(published ? official : hoursDraft()))
    })
    c.edit({ reason: "Ajustar expediente" }); await c.beginSave(); c.reason("Ajustar expediente"); await c.preparePublication(); c.acknowledge(true); await c.confirmPublication()
    expect(session.read()).toEqual({ activeId: null, publishedId: "draft" })
    expect(c.getSnapshot()).toMatchObject({ dirty: false, savedDraftId: null, editor: { date: "2026-11-04", sourceCalendarId: "draft" } })
    const returned = setup(confirmed, session).c; await returned.load()
    expect(returned.getSnapshot()).toMatchObject({ dirty: false, savedDraftId: null, editor: { sourceCalendarId: "draft", date: "2026-11-04" } })
    expect(fetcher.mock.calls.filter(([p, init]) => p === "/api/agenda/calendars" && init?.method === "POST")).toHaveLength(1)
  })
  it("explicit history continuation resumes compatible draft; historical revision becomes new local copy", async () => {
    const { c, fetcher } = setup()
    fetcher.mockResolvedValueOnce(Response.json(hoursDetail(hoursDraft())))
    await c.history("draft"); c.useHistory(); expect(c.getSnapshot()).toMatchObject({ savedDraftId: "draft", dirty: false })
    fetcher.mockResolvedValueOnce(Response.json(hoursDetail(hoursRow())))
    await c.history("general")
    expect(renderToStaticMarkup(createElement(OperatingHistory, { state: c.getSnapshot(), controller: c, now: hoursNow() }))).toContain("Criar nova alteração baseada nesta configuração")
    c.useHistory(); expect(c.getSnapshot()).toMatchObject({ savedDraftId: null, dirty: true, editor: { sourceCalendarId: "general" } })
    expect(fetcher.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true)
  })
  it("manual history switch confirms unsaved local edits; cancel preserves every value and confirm never deletes records", async () => {
    const { c, fetcher } = setup(hoursData([hoursRow(), hoursDraft()]))
    c.edit({ reason: "Local changes" }); const before = JSON.stringify(c.getSnapshot().editor)
    fetcher.mockResolvedValue(Response.json(hoursDetail(hoursRow())))
    await c.history("general"); c.useHistory()
    expect(c.getSnapshot().historySwitch?.id).toBe("general"); expect(JSON.stringify(c.getSnapshot().editor)).toBe(before)
    c.cancelHistorySwitch(); expect(JSON.stringify(c.getSnapshot().editor)).toBe(before)
    c.useHistory(); c.confirmHistorySwitch(); expect(c.getSnapshot().historySwitch).toBeNull(); expect(c.getSnapshot().records).toHaveLength(2)
    expect(c.getSnapshot().editor?.sourceCalendarId).toBe("general"); expect(fetcher).toHaveBeenCalledOnce()
  })
})
