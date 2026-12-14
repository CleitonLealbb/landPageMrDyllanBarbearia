import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { AgendaController } from "@/features/agenda/controller"
import { AgendaHttp } from "@/features/agenda/http"
import { AgendaScreen } from "@/features/agenda/components/agenda-screen"
import { AgendaGrid } from "@/features/agenda/components/agenda-grid"
import { pendingDestinations } from "@/features/agenda/pending-presentation"
import { reconcileDay } from "@/features/agenda/reconciliation"
import { agendaBootstrap, appointment } from "../setup/agenda-interface"
import type { Appointment, Preview } from "@/features/agenda/types"
vi.mock("@/components/ui/sidebar", () => ({ SidebarTrigger: () => null }))
const sheet = vi.hoisted(() => ({ modal: undefined as boolean | undefined }))
vi.mock("@/components/ui/sheet", async original => {
  const actual = await original<typeof import("@/components/ui/sheet")>()
  return { ...actual, Sheet: (props: React.ComponentProps<typeof actual.Sheet>) => { sheet.modal = props.modal; return createElement(actual.Sheet, props) } }
})
function deferred<T>() { let resolve!: (v: T) => void; return { promise: new Promise<T>(done => { resolve = done }), resolve: (v: T) => resolve(v) } }
const entry = (time: string, end: string) => ({ ...appointment().entries[0], startsAt: `2026-11-02T${time}:00.000Z`, endsAt: `2026-11-02T${end}:00.000Z` })
const row = (id = "existing", version = 0) => appointment({ id, version, customerName: id, entries: [entry(id === "other" ? "15:00" : "10:00", id === "other" ? "15:30" : "10:30")] })
function setup() {
  const data = agendaBootstrap(); data.appointments.items = [row(), row("other")]
  data.professionals.push({ id: "pro-2", name: "Other professional" }); data.services[0].professionalIds.push("pro-2")
  data.availability.push({ ...data.availability[0], professionalId: "pro-2" })
  let server = structuredClone(data)
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    if (String(url).includes("bootstrap")) return Response.json({ ...server, date: new URL(String(url), "http://localhost").searchParams.get("date") })
    if (String(url).endsWith("preview")) {
      const input = JSON.parse(String(init?.body)) as { time: string; date: string; professionalId: string }
      const start = Date.parse(`${input.date}T${input.time}:00Z`)
      const preview: Preview = { mode: "CREATE", professionalId: input.professionalId, professionalName: "Fixture", timezone: "UTC", startsAt: new Date(start).toISOString(), endsAt: new Date(start + 25 * 60000).toISOString(), durationMinutes: 25, subtotalCents: 4500, totalCents: 4500, available: true, items: [] }
      return Response.json(preview)
    }
    return Response.json(server.appointments.items.find(row => String(url).endsWith(row.id)) ?? row())
  })
  const c = new AgendaController(new AgendaHttp(fetcher), data)
  return { c, data, fetcher, setRows: (items: Appointment[]) => { server = { ...server, appointments: { ...server.appointments, items } } } }
}
async function creating(c: AgendaController, time = "11:00") { c.openCreate("pro", "2026-11-02", time); c.draft({ name: "Fixture", items: [{ kind: "SERVICE", catalogId: "cut", quantity: 1 }] }); await c.preview() }
const screen = (c: AgendaController) => renderToStaticMarkup(createElement(AgendaScreen, { controller: c }))
const grid = (c: AgendaController) => renderToStaticMarkup(createElement(AgendaGrid, { day: c.getSnapshot().days[0], state: c.getSnapshot(), controller: c, now: Date.parse("2026-11-02T09:00Z") }))

describe("Agenda: snapshots and local pending operations", () => {
  it("only first access without a snapshot shows the global skeleton", () => {
    const c = new AgendaController(new AgendaHttp(vi.fn()))
    expect(c.getSnapshot().initialLoading).toBe(true)
    expect(screen(c)).toContain("Carregando agenda")
    expect(screen(setup().c)).not.toContain("Carregando agenda")
  })
  it("background reads preserve snapshot identity, grid, filters and context until the new response", async () => {
    const { c, fetcher, data } = setup(), wait = deferred<Response>(), before = c.getSnapshot().days[0]
    c.filters({ professionalId: "pro", statusFilter: "SCHEDULED" })
    fetcher.mockImplementationOnce(() => wait.promise)
    const refresh = c.load()
    expect(c.getSnapshot()).toMatchObject({ loading: false, initialLoading: false, backgroundRefreshing: true, date: data.date, mode: "day", professionalId: "pro", statusFilter: "SCHEDULED" })
    expect(c.getSnapshot().days[0]).toBe(before)
    expect(screen(c)).toContain("Grade diária")
    expect(screen(c)).not.toContain("Carregando agenda")
    wait.resolve(Response.json(data)); await refresh
    expect(c.getSnapshot().days[0].appointments.items[0]).toBe(before.appointments.items[0])
  })
  it("creation uses the official preview interval/key for one local skeleton and atomically replaces it", async () => {
    const { c, fetcher, setRows } = setup(); await creating(c)
    const wait = deferred<Response>(); fetcher.mockImplementationOnce(() => wait.promise)
    const save = c.save(true), pending = c.getSnapshot().pendingAppointments[0]
    expect(pending).toMatchObject({ kind: "create", date: "2026-11-02", professionalId: "pro", startsAt: "2026-11-02T11:00:00.000Z", endsAt: "2026-11-02T11:25:00.000Z" })
    expect(new Headers(fetcher.mock.calls.at(-1)![1]?.headers).get("Idempotency-Key")).toBe(pending.key)
    expect(c.getSnapshot().days[0].appointments.items).toHaveLength(2)
    expect(c.gridLocked()).toBe(false)
    expect(grid(c)).toContain('height:80px')
    expect(grid(c)).toContain("Criando atendimento...")
    const html = screen(c)
    expect(sheet.modal).toBe(false)
    expect(html.match(/^<div[^>]*>/)?.[0]).not.toContain("aria-busy")
    expect(c.canEditItems(row("other"))).toBe(true)
    const official = appointment({ id: "created", entries: [entry("11:00", "11:25")] }); setRows([row(), row("other"), official])
    wait.resolve(Response.json(official)); await save
    expect(c.getSnapshot().pendingAppointments).toHaveLength(0)
    expect(c.getSnapshot().days[0].appointments.items.filter(row => row.id === "created")).toHaveLength(1)
    expect(grid(c)).not.toContain("Criando atendimento...")
  })
  it("editing shows origin busy and destination without touching the original snapshot; 409 restores exactly", async () => {
    const { c, fetcher } = setup(); await c.openAppointment("existing"); c.edit(); c.draft({ time: "11:00", professionalId: "pro-2" }); await c.preview()
    const before = c.getSnapshot().days[0].appointments.items[0], wait = deferred<Response>()
    fetcher.mockImplementationOnce(() => wait.promise)
    const save = c.save(true)
    expect(c.cardLocked("existing")).toBe(true); expect(c.cardLocked("other")).toBe(false)
    expect(pendingDestinations(c.getSnapshot().days[0], c.getSnapshot())).toHaveLength(1)
    expect(grid(c)).toContain("Atualizando...")
    expect(c.getSnapshot().days[0].appointments.items[0]).toBe(before)
    wait.resolve(Response.json({ message: "Versão divergente." }, { status: 409 })); await save
    expect(c.getSnapshot().days[0].appointments.items[0]).toBe(before)
    expect(c.getSnapshot().pendingAppointments).toHaveLength(0)
    expect(c.getSnapshot()).toMatchObject({ panel: "edit", draft: { time: "11:00", professionalId: "pro-2" }, error: "Versão divergente." })
  })
  it("same-interval editing marks only the original card even with different ISO formatting", async () => {
    const { c, fetcher } = setup(); await c.openAppointment("existing"); c.edit(); c.draft({ notes: "Changed" }); await c.preview()
    const preview = { ...c.getSnapshot().preview!, startsAt: "2026-11-02T10:00:00Z", endsAt: "2026-11-02T10:30:00Z" }
    // The real preview endpoint owns these timestamps.
    fetcher.mockResolvedValueOnce(Response.json(preview)); await c.preview()
    const wait = deferred<Response>(); fetcher.mockImplementationOnce(() => wait.promise)
    const save = c.save()
    expect(pendingDestinations(c.getSnapshot().days[0], c.getSnapshot())).toHaveLength(0)
    wait.resolve(Response.json({ message: "Recusado." }, { status: 400 })); await save
  })
  it("cancellation disables only its card and removes occupation only after server confirmation", async () => {
    const { c, fetcher, setRows } = setup(); await c.openAppointment("existing")
    const wait = deferred<Response>(); fetcher.mockImplementationOnce(() => wait.promise)
    const cancel = c.act("cancel", "Fixture")
    expect(c.cardLocked("existing")).toBe(true); expect(c.canEditItems(row("other"))).toBe(true)
    expect(grid(c)).toContain('title="existing"')
    const canceled = row(); canceled.status = "CANCELED"; canceled.entries[0].releasedAt = "2026-11-02T09:00Z"
    setRows([canceled, row("other")]); wait.resolve(Response.json(canceled)); await cancel
    expect(grid(c)).not.toContain('title="existing"')
    expect(grid(c)).toContain('title="other"')
  })
  it("external additions and removals reconcile by id/version with no skeleton", async () => {
    const { c, setRows } = setup(), external = row("external", 2)
    setRows([row(), row("other"), external]); const refresh = c.load()
    expect(c.getSnapshot().backgroundRefreshing).toBe(true); expect(screen(c)).not.toContain("Carregando agenda")
    await refresh; expect(c.getSnapshot().days[0].appointments.items.map(row => row.id)).toContain("external")
    setRows([external]); await c.load()
    expect(c.getSnapshot().days[0].appointments.items.map(row => row.id)).toEqual(["external"])
    setRows([row("external", 1)]); await c.load()
    expect(c.getSnapshot().days[0].appointments.items[0].version).toBe(2)
  })
  it("an older read cannot replace a confirmed mutation and duplicates never appear", async () => {
    const { c, fetcher, data, setRows } = setup(), old = deferred<Response>()
    fetcher.mockImplementationOnce(() => old.promise); const refreshing = c.load()
    await c.openAppointment("existing"); c.edit(); c.draft({ time: "11:00" }); await c.preview()
    const updated = row("existing", 1); updated.entries = [entry("11:00", "11:25")]
    setRows([updated, row("other")]); fetcher.mockResolvedValueOnce(Response.json(updated))
    await c.save(true); old.resolve(Response.json(data)); await refreshing
    expect(c.getSnapshot().days[0].appointments.items.filter(row => row.id === "existing")).toHaveLength(1)
    expect(c.getSnapshot().days[0].appointments.items.find(row => row.id === "existing")?.version).toBe(1)
  })
  it("complete snapshots keep a just-confirmed creation if their read started before that write", () => {
    const day = agendaBootstrap(), created = row("created", 1)
    const merged = reconcileDay(day, day, [created])
    expect(merged.appointments.items.some(row => row.id === created.id)).toBe(true)
  })
  it("cached dates render instantly and uncached context only loads the grid area", async () => {
    const { c } = setup(); const previous = c.getSnapshot().days
    const forward = c.load("2026-11-03")
    expect(c.getSnapshot()).toMatchObject({ initialLoading: false, contextLoading: true })
    expect(c.getSnapshot().days).toBe(previous)
    expect(screen(c)).toContain("Agenda operacional")
    await forward
    const back = c.load("2026-11-02")
    expect(c.getSnapshot()).toMatchObject({ loading: false, backgroundRefreshing: true })
    expect(c.getSnapshot().days[0].date).toBe("2026-11-02")
    await back
  })
  it("two card operations retain independent pending entries and late success never closes another detail", async () => {
    const { c, fetcher, setRows } = setup(); await c.openAppointment("existing")
    const a = deferred<Response>(); fetcher.mockImplementationOnce(() => a.promise); const first = c.act("confirm")
    await c.openAppointment("other")
    const b = deferred<Response>(); fetcher.mockImplementationOnce(() => b.promise); const second = c.act("confirm")
    expect(c.getSnapshot().pendingAppointments.map(p => p.appointmentId).sort()).toEqual(["existing", "other"])
    const officialA = { ...row("existing", 1), status: "CONFIRMED" as const }, officialB = { ...row("other", 1), status: "CONFIRMED" as const }
    setRows([officialA, row("other")]); a.resolve(Response.json(officialA)); await first
    expect(c.getSnapshot().detail?.id).toBe("other")
    expect(c.getSnapshot().busy).toBe(true)
    expect(c.getSnapshot().pendingAppointments.map(p => p.appointmentId)).toEqual(["other"])
    setRows([officialA, officialB]); b.resolve(Response.json(officialB)); await second
    expect(c.getSnapshot().pendingAppointments).toHaveLength(0)
    expect(c.getSnapshot().days[0].appointments.items.every(row => row.version === 1)).toBe(true)
  })
  it("pending overlap occupies only its lane and never hides the existing appointment", async () => {
    const { c, data, fetcher } = setup(); data.permissions.authorizeOverlap = true
    // Server preview has accepted an explicit owner-authorized overlap.
    await creating(c, "10:15")
    const wait = deferred<Response>(); fetcher.mockImplementationOnce(() => wait.promise); const save = c.save()
    expect(grid(c)).toContain('data-appointment-columns="2"')
    expect(grid(c)).toContain('data-pending-lane="1"')
    expect(grid(c)).toContain('title="existing"')
    wait.resolve(Response.json({ message: "O conflito mudou." }, { status: 409 })); await save
  })
  it("failed background refresh retains the visible snapshot and reports the specific error without uncertainty", async () => {
    const { c, fetcher } = setup(), before = c.getSnapshot().days[0]
    fetcher.mockResolvedValueOnce(Response.json({ message: "Calendário indisponível." }, { status: 409 }))
    await c.load()
    expect(c.getSnapshot().days[0]).toBe(before)
    expect(c.getSnapshot()).toMatchObject({ loading: false, initialLoading: false, backgroundRefreshing: false, uncertain: false, backgroundError: "Calendário indisponível." })
  })
  it("uncertain creation retries the exact key even if another form or HTTP intent is started", async () => {
    const { c, fetcher, setRows } = setup(); await creating(c)
    fetcher.mockRejectedValueOnce(new TypeError("response lost")); await c.save()
    const pending = c.getSnapshot().pendingAppointments[0]
    expect(pending.uncertain).toBe(true)
    const before = fetcher.mock.calls.find(([, init]) => init?.method === "POST" && new Headers(init.headers).has("Idempotency-Key"))!
    await c.openAppointment("other")
    expect(c.getSnapshot().detail?.id).toBe("other")
    c.openCreate("pro", "2026-11-02", "16:00") // A new intent must not change the pending request's key.
    const official = appointment({ id: "created", entries: [entry("11:00", "11:25")] }); setRows([row(), row("other"), official])
    fetcher.mockResolvedValueOnce(Response.json(official)); await c.retryAppointment(pending.key)
    expect(c.getSnapshot()).toMatchObject({ panel: "create", draft: { time: "16:00" } })
    const writes = fetcher.mock.calls.filter(([, init]) => init?.method === "POST" && new Headers(init.headers).has("Idempotency-Key"))
    expect(writes).toHaveLength(2)
    expect(writes[1][1]?.body).toBe(before[1]?.body)
    expect(new Headers(writes[1][1]?.headers).get("Idempotency-Key")).toBe(pending.key)
    expect(c.getSnapshot().pendingAppointments).toHaveLength(0)
  })
  it("a stale snapshot from the old date cannot resurrect an appointment already moved to another date", async () => {
    const { c, fetcher, setRows } = setup(); await c.openAppointment("existing"); c.edit(); c.draft({ date: "2026-11-03", time: "11:00" }); await c.preview()
    const moved = row("existing", 1); moved.entries = [{ ...entry("11:00", "11:25"), startsAt: "2026-11-03T11:00:00Z", endsAt: "2026-11-03T11:25:00Z" }]
    setRows([moved, row("other")]); fetcher.mockResolvedValueOnce(Response.json(moved)); await c.save(true)
    setRows([row("existing", 0), row("other")]); await c.load()
    expect(c.getSnapshot().days[0].appointments.items.some(row => row.id === "existing")).toBe(false)
  })

  it("failed cancellation retains its original card and does not freeze other appointments", async () => {
    const { c, fetcher } = setup(); await c.openAppointment("existing")
    const before = c.getSnapshot().days[0].appointments.items[0], wait = deferred<Response>()
    fetcher.mockImplementationOnce(() => wait.promise)
    const cancel = c.act("cancel", "Fixture reason")
    expect(c.cardLocked("other")).toBe(false)
    wait.resolve(Response.json({ message: "Atendimento alterado por outro operador." }, { status: 409 })); await cancel
    expect(c.getSnapshot().days[0].appointments.items[0]).toBe(before)
    expect(c.getSnapshot()).toMatchObject({ busy: false, pendingAppointments: [], error: "Atendimento alterado por outro operador." })
    expect(grid(c)).toContain('title="existing"')
  })

  it("legacy block uncertainty keeps its own retry key while another appointment is pending", async () => {
    const { c, fetcher } = setup(); await creating(c)
    fetcher.mockRejectedValueOnce(new TypeError("lost creation")); await c.save()
    await c.openAppointment("other"); c.openBlock("pro", "2026-11-02", "16:00")
    fetcher.mockRejectedValueOnce(new TypeError("lost block")); await c.saveBlock()
    const block = fetcher.mock.calls.find(([url]) => String(url).endsWith("/blocks"))!
    c.openCreate("pro", "2026-11-02", "17:00")
    expect(c.getSnapshot().panel).toBe("block")
    fetcher.mockResolvedValueOnce(Response.json({ id: "block" })); await c.retry()
    const blocks = fetcher.mock.calls.filter(([url]) => String(url).endsWith("/blocks"))
    expect(blocks).toHaveLength(2)
    expect(new Headers(blocks[1][1]?.headers).get("Idempotency-Key")).toBe(new Headers(block[1]?.headers).get("Idempotency-Key"))
    expect(c.getSnapshot().pendingAppointments).toHaveLength(1)
  })

})
