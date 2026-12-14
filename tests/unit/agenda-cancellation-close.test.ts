import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AgendaController } from "@/features/agenda/controller"
import { AgendaHttp } from "@/features/agenda/http"
import { AgendaDetails } from "@/features/agenda/components/details"
import { AgendaFeedback } from "@/features/agenda/components/feedback"
import { CANCELLATION_FEEDBACK_MS, useCancellationClose } from "@/features/agenda/use-cancellation-close"
import { agendaBootstrap, appointment } from "../setup/agenda-interface"
import type { Appointment, Mode } from "@/features/agenda/types"

const hook = vi.hoisted(() => ({ effect: undefined as (() => void | (() => void)) | undefined, deps: undefined as readonly unknown[] | undefined }))
vi.mock("react", async original => ({ ...await original<typeof import("react")>(), useEffect: (effect: () => void | (() => void), deps: readonly unknown[]) => { hook.effect = effect; hook.deps = deps } }))
// Exercise the hook's actual effect/cleanup on controller snapshot changes,
// without a DOM dependency. Equality is the same dependency contract as React.
function mount(c: AgendaController) {
  let deps: readonly unknown[] | undefined, cleanup: void | (() => void)
  const RenderHook = () => {
    useCancellationClose(c.getSnapshot(), c)
    if (!deps || !hook.deps?.every((value, i) => Object.is(value, deps![i]))) {
      cleanup?.(); deps = hook.deps; cleanup = hook.effect?.()
    }
  }
  const stop = c.subscribe(RenderHook); RenderHook()
  return () => { stop(); cleanup?.() }
}
async function setup(mode: Mode = "day") {
  const data = agendaBootstrap()
  let record = appointment()
  const other = appointment({ id: "other", customerName: "Other fixture" })
  data.appointments.items = [record, other]
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    if (String(url).includes("bootstrap")) return Response.json({ ...data, date: new URL(String(url), "http://localhost").searchParams.get("date") })
    if (init?.method === "POST") {
      record = { ...record, version: record.version + 1, status: "CANCELED", canceledAt: "2026-11-02T09:00Z", cancellationReason: "Fixture reason", entries: record.entries.map(e => ({ ...e, releasedAt: "2026-11-02T09:00Z" })) }
      return Response.json(record)
    }
    return Response.json(String(url).endsWith("other") ? other : record)
  })
  const c = new AgendaController(new AgendaHttp(fetcher), data)
  if (mode !== "day") await c.load(data.date, mode)
  c.filters({ professionalId: "pro", statusFilter: "SCHEDULED" })
  await c.openAppointment("appointment")
  return { c, fetcher, data }
}
beforeEach(() => { vi.useFakeTimers(); hook.effect = undefined; hook.deps = undefined })
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks() })

describe("Agenda: confirmed cancellation feedback lifecycle", () => {
  it.each(["day", "week", "list"] as const)("%s closes after 2 seconds without refetching, resetting context or changing unrelated cards", async mode => {
    const { c, fetcher } = await setup(mode), unmount = mount(c)
    const before = c.getSnapshot(), count = fetcher.mock.calls.length
    await c.act("cancel", "Fixture reason")
    expect(fetcher.mock.calls.slice(count).map(([url]) => url)).toEqual(["/api/agenda/appointments/appointment/cancel"])
    expect(c.getSnapshot()).toMatchObject({ panel: "details", detail: { status: "CANCELED" }, notice: "Atendimento cancelado e horário liberado.", loading: false, backgroundRefreshing: false })
    const html = renderToStaticMarkup(createElement(AgendaDetails, { state: c.getSnapshot(), controller: c, now: new Date() }))
    const genericFeedback = renderToStaticMarkup(createElement(AgendaFeedback, { state: c.getSnapshot(), controller: c }))
    expect(html.split("<footer")[1]).toContain("Atendimento cancelado e horário liberado.")
    expect((html + genericFeedback).split("Atendimento cancelado e horário liberado.")).toHaveLength(2)
    expect(c.getSnapshot().days[0].appointments.items.find(row => row.id === "other")).toBe(before.days[0].appointments.items.find(row => row.id === "other"))
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(CANCELLATION_FEEDBACK_MS - 1)
    expect(c.getSnapshot().panel).toBe("details")
    vi.advanceTimersByTime(1)
    expect(c.getSnapshot()).toMatchObject({ panel: null, notice: null, cancellationFeedback: null, date: before.date, mode: before.mode, professionalId: before.professionalId, statusFilter: before.statusFilter })
    expect(vi.getTimerCount()).toBe(0)
    unmount()
  })
  it("no success signal or close timer before the server confirms", async () => {
    const { c, fetcher } = await setup(), unmount = mount(c)
    let resolve!: (response: Response) => void
    fetcher.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const cancel = c.act("cancel", "Fixture reason")
    vi.advanceTimersByTime(2000)
    expect(c.getSnapshot()).toMatchObject({ panel: "details", cancellationFeedback: null, notice: null })
    const canceled: Appointment = { ...appointment(), version: 1, status: "CANCELED", entries: [{ ...appointment().entries[0], releasedAt: "2026-11-02T09:00Z" }] }
    resolve(Response.json(canceled)); await cancel
    vi.advanceTimersByTime(1999); expect(c.getSnapshot().panel).toBe("details")
    vi.advanceTimersByTime(1); expect(c.getSnapshot().panel).toBeNull()
    unmount()
  })
  it("failed cancellation keeps the panel, original card and API error with no scheduled close", async () => {
    const { c, fetcher } = await setup(), unmount = mount(c), before = c.getSnapshot().days[0]
    fetcher.mockResolvedValueOnce(Response.json({ message: "Versão alterada. Confira novamente." }, { status: 409 }))
    await c.act("cancel", "Fixture reason")
    expect(c.getSnapshot()).toMatchObject({ panel: "details", cancellationFeedback: null, error: "Versão alterada. Confira novamente.", notice: null })
    expect(c.getSnapshot().days[0]).toBe(before)
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(3000); expect(c.getSnapshot().panel).toBe("details")
    unmount()
  })
  it("manual close cancels the timer and clears transient success", async () => {
    const { c } = await setup(), unmount = mount(c)
    await c.act("cancel", "Fixture reason"); vi.advanceTimersByTime(500)
    const close = vi.spyOn(c, "close")
    c.close()
    expect(vi.getTimerCount()).toBe(0)
    expect(c.getSnapshot()).toMatchObject({ panel: null, cancellationFeedback: null, notice: null })
    vi.advanceTimersByTime(3000); expect(close).toHaveBeenCalledOnce()
    unmount()
  })
  it("opening another appointment cancels the timer; even an already queued callback cannot close the new panel", async () => {
    const { c } = await setup(), unmount = mount(c)
    await c.act("cancel", "Fixture reason")
    const completion = c.getSnapshot().cancellationFeedback!
    vi.advanceTimersByTime(500); await c.openAppointment("other")
    expect(vi.getTimerCount()).toBe(0)
    c.closeCancelledDetails(completion)
    vi.advanceTimersByTime(3000)
    expect(c.getSnapshot()).toMatchObject({ panel: "details", detail: { id: "other" }, cancellationFeedback: null, notice: null })
    unmount()
  })
  it("unmount clears the timeout and historical CANCELED details later never schedule another close", async () => {
    const { c } = await setup(), unmount = mount(c)
    await c.act("cancel", "Fixture reason")
    unmount(); expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(3000); expect(c.getSnapshot().panel).toBe("details")
    await c.openAppointment("appointment")
    const stop = mount(c)
    expect(c.getSnapshot()).toMatchObject({ panel: "details", detail: { status: "CANCELED" }, cancellationFeedback: null, notice: null })
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(3000); expect(c.getSnapshot().panel).toBe("details")
    stop()
  })
  it("Strict Mode effect cleanup/restart still produces exactly one close", async () => {
    const { c } = await setup(); await c.act("cancel", "Fixture reason")
    useCancellationClose(c.getSnapshot(), c)
    const cleanup = hook.effect?.(); cleanup?.()
    const restartedCleanup = hook.effect?.()
    expect(vi.getTimerCount()).toBe(1)
    const close = vi.spyOn(c, "close")
    vi.advanceTimersByTime(2000)
    expect(close).toHaveBeenCalledOnce()
    expect(c.getSnapshot().panel).toBeNull()
    restartedCleanup?.()
  })
  it("uncertain cancellation replays the same key and still closes locally without a full refetch", async () => {
    const { c, fetcher } = await setup(), unmount = mount(c), count = fetcher.mock.calls.length
    fetcher.mockRejectedValueOnce(new TypeError("Response lost"))
    await c.act("cancel", "Fixture reason")
    expect(c.getSnapshot()).toMatchObject({ uncertain: true, cancellationFeedback: null })
    expect(vi.getTimerCount()).toBe(0)
    await c.retry()
    const requests = fetcher.mock.calls.slice(count)
    expect(requests.map(([url]) => url)).toEqual(["/api/agenda/appointments/appointment/cancel", "/api/agenda/appointments/appointment/cancel"])
    expect(requests[1][1]?.body).toBe(requests[0][1]?.body)
    expect(new Headers(requests[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(requests[0][1]?.headers).get("Idempotency-Key"))
    expect(c.getSnapshot()).toMatchObject({ uncertain: false, notice: "Atendimento cancelado e horário liberado." })
    vi.advanceTimersByTime(2000); expect(c.getSnapshot().panel).toBeNull()
    unmount()
  })

})
