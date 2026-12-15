import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { OperatingHoursController } from "@/features/agenda/calendars/operating-controller"
import { ProfessionalHours } from "@/features/agenda/calendars/professional-hours"
import { InheritanceDialog } from "@/features/agenda/calendars/inheritance-dialog"
import { OperatingHistory } from "@/features/agenda/calendars/operating-history"
import { AgendaHttp } from "@/features/agenda/http"
import { hoursData, hoursDetail, hoursNow, hoursRow } from "../setup/operating-hours"
const personal = () => hoursRow({ id: "individual", scope: "PROFESSIONAL", professionalId: "pro" })
function setup(future = false) {
  const extra = hoursRow({ id: "future", scope: "PROFESSIONAL", professionalId: "pro", revision: 2, effectiveFrom: "2090-01-01T00:00:00Z" })
  const data = hoursData([hoursRow(), personal(), ...(future ? [extra] : [])])
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async path => Response.json(String(path).includes("calendars?") ? data : String(path).endsWith("/inherit") ? { inherited: true, effectiveAt: hoursNow().toISOString() } : hoursDetail(extra)))
  const notify = vi.fn(), c = new OperatingHoursController(new AgendaHttp(fetcher), data, hoursNow, notify)
  return { c, data, fetcher, notify }
}
describe("Agenda inheritance UI", () => {
  it("action appears only for active or future personalization; confirmation includes professional, general, timezone and history", async () => {
    const { c } = setup()
    const html = renderToStaticMarkup(createElement(ProfessionalHours, { state: c.getSnapshot(), controller: c, now: hoursNow() }))
    expect((html.match(/Voltar a usar o horário geral<\/button>/g) ?? [])).toHaveLength(1)
    await c.beginInheritance("pro")
    const intent = c.getSnapshot().inheritance!
    expect(intent).toMatchObject({ professionalName: "Profissional A", expectedRevision: 1, general: { revision: 1, scope: "SHOP" } })
    expect(createElement(InheritanceDialog, { state: c.getSnapshot(), controller: c }).props.state.inheritance?.general.timezone).toBe("America/Cuiaba")
  })
  it("confirmed server success refreshes official calendars and invalidates Agenda, without creating a draft", async () => {
    const { c, data, fetcher, notify } = setup(); await c.beginInheritance("pro"); c.inheritanceReason("Seguir geral")
    data.items = [hoursRow(), { ...personal(), effectiveUntil: hoursNow().toISOString() }]
    await c.confirmInheritance()
    expect(notify).toHaveBeenCalledOnce(); expect(c.getSnapshot().notice).toContain("voltou a usar o horário geral")
    expect(c.getSnapshot().inheritance).toBeNull()
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST").map(([p]) => p)).toEqual(["/api/agenda/calendars/professionals/pro/inherit"])
    expect(renderToStaticMarkup(createElement(ProfessionalHours, { state: c.getSnapshot(), controller: c, now: hoursNow() }))).not.toContain("Voltar a usar o horário geral</button>")
  })
  it("409 preserves customization/editor, does not retry, refreshes data and navigates to highlighted future publication", async () => {
    const { c, data, fetcher, notify } = setup(true); await c.beginInheritance("pro"); c.inheritanceReason("Seguir geral")
    const editor = JSON.stringify(c.getSnapshot().editor)
    fetcher.mockResolvedValueOnce(Response.json({ message: "Existe uma configuração individual futura para este profissional. Revise essa publicação antes de voltar ao horário geral." }, { status: 409 }))
    await c.confirmInheritance(); const calls = fetcher.mock.calls.length
    expect(c.getSnapshot()).toMatchObject({ status: 409, notice: null, uncertain: false, inheritanceConflict: "pro" })
    expect(JSON.stringify(c.getSnapshot().editor)).toBe(editor); expect(c.getSnapshot().records).toEqual(data.items); expect(notify).not.toHaveBeenCalled()
    await c.retry(); expect(fetcher).toHaveBeenCalledTimes(calls)
    await c.showInheritanceConflict(); expect(c.getSnapshot()).toMatchObject({ tab: "history", highlightedCalendarId: "future" })
    expect(renderToStaticMarkup(createElement(OperatingHistory, { state: c.getSnapshot(), controller: c, now: hoursNow() }))).toContain("Publicação futura que impede o retorno ao horário geral")
  })
  it("network uncertainty repeats only the same body/key and blocks changes", async () => {
    const { c, fetcher } = setup(); await c.beginInheritance("pro"); c.inheritanceReason("Seguir geral"); fetcher.mockRejectedValueOnce(new TypeError("Network"))
    await c.confirmInheritance(); const first = fetcher.mock.calls.at(-1)![1]
    c.inheritanceReason("Changed"); expect(c.getSnapshot().inheritance?.reason).toBe("Seguir geral")
    await c.retry(); const posts = fetcher.mock.calls.filter(([, init]) => init?.method === "POST")
    expect(posts).toHaveLength(2); expect(posts[1][1]?.body).toBe(first?.body); expect(posts[1][1]?.headers).toEqual(first?.headers)
  })
  it("unsaved local edits cannot be overwritten by inheritance", async () => {
    const { c, fetcher } = setup(); c.edit({ reason: "Local" }); await c.beginInheritance("pro")
    expect(c.getSnapshot().inheritance).toBeNull(); expect(c.getSnapshot().dirty).toBe(true); expect(fetcher).not.toHaveBeenCalled()
  })
})
