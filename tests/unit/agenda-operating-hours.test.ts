import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { AgendaHttp } from "@/features/agenda/http"
import { AgendaController } from "@/features/agenda/controller"
import { OperatingHoursController } from "@/features/agenda/calendars/operating-controller"
import { OperatingHoursScreen } from "@/features/agenda/calendars/operating-hours-screen"
import { CompactWeek } from "@/features/agenda/calendars/compact-week"
import { ProfessionalHours } from "@/features/agenda/calendars/professional-hours"
import { OperatingHistory } from "@/features/agenda/calendars/operating-history"
import { OperatingSummary } from "@/features/agenda/calendars/operating-summary"
import { OperatingDialogs } from "@/features/agenda/calendars/operating-dialogs"
import { activePublication, copyDays, pendingDrafts, withBreaks } from "@/features/agenda/calendars/operating-helpers"
import { agendaBootstrap } from "../setup/agenda-interface"
import { hoursData, hoursDetail, hoursDraft, hoursNow, hoursRow } from "../setup/operating-hours"
import { availableWindows, type CalendarRevision } from "@/lib/agenda/foundation"
vi.mock("@/components/ui/sidebar", () => ({ SidebarTrigger: () => createElement("button", { "aria-label": "Abrir navegação" }, "Menu") }))
function setup(data = hoursData()) {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async path => Response.json(String(path).includes("calendars?") ? data : hoursDetail()))
  const notify = vi.fn(), c = new OperatingHoursController(new AgendaHttp(fetcher), data, hoursNow, notify)
  return { c, fetcher, notify }
}
async function prepare(c: OperatingHoursController) { c.edit({ reason: "Ajuste de funcionamento" }); await c.beginSave(); c.reason("Ajuste de funcionamento"); await c.preparePublication() }
const html = renderToStaticMarkup
const fullWeek = () => Array.from({ length: 7 }, (_, weekday) => ({ weekday, windows: [{ startMinute: 0, endMinute: 1440 }] }))

describe("C.2 presentation and editor transformations", () => {
  it("published general layout uses project tokens, compact rows, tabs, header actions and mobile summary", () => {
    const { c } = setup(), rendered = html(createElement(OperatingHoursScreen, { controller: c }))
    for (const label of ["Horários de funcionamento", "Configure os dias de abertura, intervalos e exceções da agenda.", "Configuração publicada", "Horários conforme o funcionamento da barbearia — Cuiabá", "Descartar alterações", "Salvar e publicar", "Horário geral", "Horários dos profissionais", "Feriados e exceções", "Mais opções", "Resumo dos horários", "lg:grid-cols-"]) expect(rendered).toContain(label)
    for (const label of ["Intervalo de Higienização", "Antecedência mínima", "Cancelamento livre", "Janela máxima futura", "15m", "30m", "Salvar nova revisão como rascunho"]) expect(rendered).not.toContain(label)
    expect(rendered.indexOf("Segunda-feira")).toBeLessThan(rendered.indexOf("Domingo"))
    expect(rendered).toContain("bg-primary"); expect(rendered).not.toMatch(/#[0-9a-fA-F]{6}|bg-yellow|text-yellow/)
  })
  it("visual interval becomes two actual immutable aggregate windows", () => {
    const windows = withBreaks(480, 1200, [{ startMinute: 720, endMinute: 810 }])
    expect(windows).toEqual([{ startMinute: 480, endMinute: 720 }, { startMinute: 810, endMinute: 1200 }])
    expect(() => withBreaks(480, 1200, [{ startMinute: 720, endMinute: 810 }, { startMinute: 780, endMinute: 840 }])).toThrow()
    const { c } = setup(); c.week(c.getSnapshot().editor!.week.map(d => d.weekday === 1 ? { ...d, windows } : d))
    expect(c.getSnapshot().editor!.week[1].windows).toEqual(windows)
  })
  it("closed day is empty windows; replication affects only explicitly confirmed targets and clones snapshots", () => {
    const week = hoursRow().week, before = JSON.stringify(week), copied = copyDays(week, 1, [2, 4])
    expect(copied[0].windows).toEqual([]); expect(copied[2].windows).toEqual(week[1].windows); expect(copied[4].windows).toEqual(week[1].windows)
    expect(copied[3]).toBe(week[3]); expect(copied[2].windows).not.toBe(week[1].windows); expect(copied[2].windows[0]).not.toBe(week[1].windows[0]); expect(JSON.stringify(week)).toBe(before)
    expect(html(createElement(CompactWeek, { week, onChange: vi.fn() }))).toContain("Replicar para outros dias")
  })
  it("only absence of an individual calendar inherits; empty windows mean unavailable and restoration has a real explicit action", () => {
    const shop: CalendarRevision = { effectiveFrom: new Date("2020-01-01Z"), effectiveUntil: null, weekly: [{ weekday: 2, startMinute: 480, endMinute: 1200, validFrom: "2020-01-01", validUntil: null }], exceptions: [] }
    expect(availableWindows(shop, null, "2026-11-03")).toEqual([{ startMinute: 480, endMinute: 1200 }])
    expect(availableWindows(shop, { ...shop, weekly: [] }, "2026-11-03")).toEqual([])
    const custom = hoursRow({ id: "personal", scope: "PROFESSIONAL", professionalId: "pro" }), { c, fetcher } = setup(hoursData([hoursRow(), custom]))
    const rendered = html(createElement(ProfessionalHours, { state: c.getSnapshot(), controller: c, now: hoursNow() }))
    expect(rendered).toContain("Segue o horário geral"); expect(rendered).toContain("Horário personalizado"); expect(rendered).toContain("Voltar a usar o horário geral</button>")
    expect(rendered).toContain("não restaura a herança")
    c.personalize("pro"); expect(c.getSnapshot().editor?.week).toEqual(custom.week); expect(fetcher).not.toHaveBeenCalled()
  })
  it("both date exception types stay in the complete server payload", async () => {
    const { c, fetcher } = setup()
    const exceptions = [{ date: "2026-11-15", kind: "CLOSED" as const, reason: "Feriado", windows: [] }, { date: "2026-12-24", kind: "REPLACE_WINDOWS" as const, reason: "Horário especial", windows: [{ startMinute: 540, endMinute: 780 }] }]
    c.edit({ exceptions }); await prepare(c)
    const call = fetcher.mock.calls.find(([p]) => p === "/api/agenda/calendars")!
    expect(JSON.parse(String(call[1]?.body)).exceptions).toEqual(exceptions)
  })
  it("one current saved draft loads unpublished; obsolete drafts remain historical and never win selection", () => {
    const oldDraft = hoursDraft({ id: "obsolete", revision: 1 }), draft = hoursDraft(), { c } = setup(hoursData([hoursRow(), oldDraft, draft]))
    expect(c.getSnapshot().savedDraftId).toBe("draft"); expect(c.getSnapshot().candidates.map(d => d.id)).toEqual(["draft"])
    expect(html(createElement(OperatingHoursScreen, { controller: c }))).toContain("Alterações não publicadas")
    expect(pendingDrafts([hoursRow({ revision: 3 }), draft])).toEqual([])
  })
  it("multiple compatible drafts select the highest revision without opening a picker", async () => {
    const data = hoursData([hoursRow(), hoursDraft(), hoursDraft({ id: "other-draft", revision: 3 })]), { c, fetcher } = setup(data)
    expect(c.getSnapshot().savedDraftId).toBe("other-draft"); expect(c.getSnapshot().candidates).toHaveLength(2)
    fetcher.mockResolvedValueOnce(Response.json(hoursDetail(data.items[2])))
    await c.continueDraft("other-draft")
    expect(c.getSnapshot().savedDraftId).toBe("other-draft")
  })
  it("discard abandons only local edits, restores official published schedule and never deletes persisted drafts", () => {
    const data = hoursData([hoursRow(), hoursDraft()]), before = JSON.stringify(data), { c, fetcher } = setup(data)
    c.edit({ week: fullWeek() }); c.discardRequest(); expect(c.getSnapshot().discardOpen).toBe(true)
    c.discard()
    expect(c.getSnapshot().editor!.week).toEqual(hoursRow().week); expect(c.getSnapshot().savedDraftId).toBeNull(); expect(c.getSnapshot().dirty).toBe(false)
    expect(c.getSnapshot().records).toHaveLength(2); expect(fetcher).not.toHaveBeenCalled(); expect(JSON.stringify(data)).toBe(before)
  })
  it("technical history stays read-only and explicitly resumes a compatible draft", async () => {
    const { c, fetcher } = setup(); await c.history("general")
    expect(fetcher.mock.calls[0][1]?.method).toBe("GET")
    expect(html(createElement(OperatingHistory, { state: c.getSnapshot(), controller: c, now: hoursNow() }))).toContain("Revisão")
    c.useHistory(); expect(c.getSnapshot().dirty).toBe(false); expect(c.getSnapshot().savedDraftId).toBe("draft"); expect(c.getSnapshot().editor?.sourceCalendarId).toBe("draft"); expect(fetcher).toHaveBeenCalledOnce()
  })
  it("no configuration, loading, safe API error and correct Settings sidebar path", async () => {
    const { c } = setup(hoursData([])); expect(html(createElement(OperatingHoursScreen, { controller: c }))).toContain("Sem configuração")
    expect(html(createElement(OperatingHoursScreen, { controller: new OperatingHoursController() }))).toContain("Carregando horários")
    const sidebar = readFileSync("src/components/layout/app-sidebar.tsx", "utf8"); expect(sidebar).toContain('pathname.startsWith("/dashboard/configuracoes") ? "config"')
    expect(html(createElement(OperatingSummary, { state: c.getSnapshot() }))).toContain("0 de 7")
  })
})

describe("C.2 save, impact and authoritative publication", () => {
  it("validates locally without creating an incomplete configuration", async () => {
    const { c, fetcher } = setup(); c.week([{ weekday: 0, windows: [] }]); await c.beginSave()
    expect(c.getSnapshot().reasonOpen).toBe(false); expect(c.getSnapshot().error).toContain("Confira"); expect(fetcher).not.toHaveBeenCalled()
  })
  it("creates complete draft, reads real impact and requires explicit confirmation before publish", async () => {
    const { c, fetcher, notify } = setup(); fetcher.mockImplementation(async (path, init) => Response.json(init?.method === "POST" ? hoursDraft() : hoursDetail(hoursDraft(), 2)))
    await prepare(c)
    expect(fetcher.mock.calls.map(([p]) => p)).toEqual(["/api/agenda/calendars", "/api/agenda/calendars/draft"])
    expect(c.getSnapshot().approval?.impact.outsideWindows).toBe(2); expect(c.getSnapshot().notice).toBeNull(); expect(notify).not.toHaveBeenCalled()
    await c.confirmPublication(); expect(fetcher).toHaveBeenCalledTimes(2)
    const first = JSON.parse(String(fetcher.mock.calls[0][1]?.body))
    expect(first.week).toHaveLength(7); expect(first).not.toHaveProperty("barbershopId"); expect(first).not.toHaveProperty("timezone")
  })
  it("published success occurs only after official response and triggers Agenda reload", async () => {
    const { c, fetcher, notify } = setup(); await prepare(c); c.acknowledge(true)
    const official = hoursRow({ id: "draft", revision: 2, effectiveFrom: "2026-11-04T04:00:00.000Z", publishedAt: hoursNow().toISOString() })
    fetcher.mockImplementation(async (path, init) => Response.json(String(path).includes("calendars?") ? hoursData([official]) : init?.method === "POST" ? official : hoursDetail(official)))
    await c.confirmPublication()
    expect(c.getSnapshot().notice).toContain("Horários publicados"); expect(c.getSnapshot().approval).toBeNull(); expect(notify).toHaveBeenCalledOnce()
    const publish = fetcher.mock.calls.find(([p]) => String(p).endsWith("/publish"))!
    expect(JSON.parse(String(publish[1]?.body))).toEqual({ expectedRevision: 1, acknowledgeImpact: true, reason: "Ajuste de funcionamento" })
    expect(activePublication(c.getSnapshot().records, null, hoursNow())).toBeNull()
  })
  it("uncertain draft response freezes edit/discard and retries exact POST body/key without duplicates", async () => {
    const { c, fetcher } = setup(); c.edit({ reason: "Hours" }); await c.beginSave(); c.reason("Hours"); fetcher.mockRejectedValueOnce(new TypeError("Network"))
    await c.preparePublication(); expect(c.getSnapshot().uncertain).toBe(true)
    const request = fetcher.mock.calls[0][1], original = JSON.stringify(c.getSnapshot().editor)
    c.edit({ time: "12:00" }); c.discard(); expect(JSON.stringify(c.getSnapshot().editor)).toBe(original)
    await c.retry(); expect(fetcher.mock.calls[1][1]?.body).toBe(request?.body); expect(fetcher.mock.calls[1][1]?.headers).toEqual(request?.headers)
    expect(c.getSnapshot().uncertain).toBe(false); expect(c.getSnapshot().approval?.id).toBe("draft")
  })
  it("uncertain publication repeats the same version/body/key and never creates another draft", async () => {
    const { c, fetcher, notify } = setup(); await prepare(c); c.acknowledge(true); fetcher.mockRejectedValueOnce(new TypeError("Network"))
    await c.confirmPublication(); expect(c.getSnapshot().uncertain).toBe(true); expect(notify).not.toHaveBeenCalled()
    const original = fetcher.mock.calls.at(-1)!, official = hoursRow({ id: "draft", revision: 2 })
    fetcher.mockImplementation(async path => Response.json(String(path).includes("calendars?") ? hoursData([official]) : String(path).endsWith("/publish") ? official : hoursDetail(official)))
    await c.retry(); const repeats = fetcher.mock.calls.filter(([p]) => String(p).endsWith("/publish"))
    expect(repeats).toHaveLength(2); expect(repeats[1][1]?.body).toBe(original[1]?.body); expect(repeats[1][1]?.headers).toEqual(original[1]?.headers)
    expect(fetcher.mock.calls.filter(([p]) => p === "/api/agenda/calendars")).toHaveLength(1); expect(notify).toHaveBeenCalledOnce()
  })
  it("double submission blocked; version conflict preserves edits and safe server message", async () => {
    const { c, fetcher } = setup(); await prepare(c); c.acknowledge(true)
    let resolve!: (response: Response) => void
    fetcher.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const first = c.confirmPublication(), count = fetcher.mock.calls.length
    await c.confirmPublication(); expect(fetcher).toHaveBeenCalledTimes(count)
    resolve(Response.json({ message: "Revisão alterada. Atualize antes de publicar." }, { status: 409 })); await first
    expect(c.getSnapshot().error).toBe("Revisão alterada. Atualize antes de publicar."); expect(c.getSnapshot().savedDraftId).toBe("draft"); expect(c.getSnapshot().dirty).toBe(false); expect(c.getSnapshot().editor!.week).toHaveLength(7)
  })
  it.each([401, 403])("authorization %s clears administrative controls and private state", async status => {
    const { c, fetcher } = setup(); fetcher.mockResolvedValueOnce(Response.json({ message: "Acesso negado." }, { status })); await c.load()
    expect(c.getSnapshot().data).toBeNull(); const rendered = html(createElement(OperatingHoursScreen, { controller: c })); expect(rendered).not.toContain("Salvar e publicar"); expect(rendered).not.toContain("Editor semanal")
  })
  it("all pages are loaded before deciding which saved drafts exist", async () => {
    const { c, fetcher } = setup(); fetcher.mockResolvedValueOnce(Response.json({ ...hoursData(), hasMore: true })).mockResolvedValueOnce(Response.json({ ...hoursData([hoursDraft()]), page: 2 }))
    await c.load(); expect(c.getSnapshot().records).toHaveLength(2); expect(c.getSnapshot().savedDraftId).toBe("draft"); expect(fetcher.mock.calls[1][0]).toContain("page=2")
  })
  it("hours invalidation re-reads real bootstrap and clears advisory preview", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(agendaBootstrap())), c = new AgendaController(new AgendaHttp(fetcher), agendaBootstrap())
    c.hoursChanged(); await vi.waitFor(() => expect(c.getSnapshot().loading).toBe(false)); expect(fetcher.mock.calls[0][0]).toContain("/api/agenda/bootstrap?")
    expect(c.getSnapshot().preview).toBeNull()
  })
  it("pending publication exposes real impact and responsive dialogs without cancellation controls", async () => {
    const { c } = setup(); await prepare(c)
    const rendered = html(createElement(OperatingSummary, { state: c.getSnapshot() })); expect(rendered).toContain("atendimentos"); expect(rendered).not.toContain("Cancelar")
    expect(createElement(OperatingDialogs, { state: c.getSnapshot(), controller: c }).props.state.approval?.id).toBe("draft")
  })
})


describe("C.2 persisted draft recovery without misleading success", () => {
  it("preserves the created ID if impact GET fails, retry only re-reads that same revision", async () => {
    const { c, fetcher, notify } = setup()
    fetcher.mockResolvedValueOnce(Response.json(hoursDraft())).mockRejectedValueOnce(new TypeError("Network"))
    await prepare(c)
    expect(c.getSnapshot().savedDraftId).toBe("draft"); expect(c.getSnapshot().dirty).toBe(false); expect(c.getSnapshot().notice).toBeNull(); expect(notify).not.toHaveBeenCalled()
    await c.retry()
    expect(fetcher.mock.calls.filter(([p]) => p === "/api/agenda/calendars")).toHaveLength(1)
    expect(c.getSnapshot().approval?.id).toBe("draft")
  })
  it("publication rejection retains persisted draft and resumes publication without creating another revision", async () => {
    const { c, fetcher, notify } = setup(); await prepare(c); c.acknowledge(true)
    fetcher.mockResolvedValueOnce(Response.json({ message: "Confira a vigência antes de publicar." }, { status: 409 }))
    await c.confirmPublication()
    expect(c.getSnapshot().notice).toBeNull(); expect(notify).not.toHaveBeenCalled(); expect(c.getSnapshot().savedDraftId).toBe("draft")
    await c.beginSave(); c.reason("Conferir vigência"); await c.preparePublication()
    expect(fetcher.mock.calls.filter(([p]) => p === "/api/agenda/calendars")).toHaveLength(1)
    expect(c.getSnapshot().approval?.id).toBe("draft")
  })
  it("distinguishes local edits, saved drafts and published state; history has no enabled publication action", () => {
    const { c } = setup(); c.edit({ reason: "Local" })
    expect(html(createElement(OperatingHoursScreen, { controller: c }))).toContain("Alterações somente locais")
    c.tab("history")
    const rendered = html(createElement(OperatingHoursScreen, { controller: c }))
    const saveButton = rendered.match(/<button[^>]*>[^<]*(?:<[^>]+>[^<]*)*Salvar e publicar<\/button>/)?.[0]
    expect(saveButton).toContain('disabled=""')
    const saved = setup(hoursData([hoursRow(), hoursDraft()])).c
    expect(html(createElement(OperatingHoursScreen, { controller: saved }))).toContain("Continuando alterações salvas")
    saved.discard(); expect(saved.getSnapshot().notice).toContain("permanecem no histórico")
  })
  it("concurrent publication while editing requires explicit reload/review of preserved draft", async () => {
    const { c, fetcher } = setup(); fetcher.mockResolvedValueOnce(Response.json(hoursDraft())).mockResolvedValueOnce(Response.json(hoursDetail(hoursDraft({ expectedRevision: 3 }))))
    await prepare(c)
    expect(c.getSnapshot().status).toBe(409); expect(c.getSnapshot().savedDraftId).toBe("draft"); expect(c.getSnapshot().approval).toBeNull()
    expect(c.getSnapshot().error).toContain("mudou durante a edição")
  })
})
