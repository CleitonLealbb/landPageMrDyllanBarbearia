import { createElement, createRef } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { AgendaController } from "@/features/agenda/controller"
import { AgendaHttp } from "@/features/agenda/http"
import { AppointmentForm } from "@/features/agenda/components/appointment-form"
import { AgendaScreen } from "@/features/agenda/components/agenda-screen"
import { OverlapConfirmation } from "@/features/agenda/components/overlap-confirmation"
import { agendaBootstrap, appointment } from "../setup/agenda-interface"
import type { OverlapInfo } from "@/lib/agenda/overlap"

const observed = vi.hoisted(() => ({ content: {} as Record<string, unknown>, sheet: {} as Record<string, unknown>, reasonRef: null as unknown }))
vi.mock("@/components/ui/sidebar", () => ({ SidebarTrigger: () => null }))
vi.mock("@/components/ui/dialog", () => {
  const wrapper = ({ children }: { children?: React.ReactNode }) => createElement("div", null, children)
  return { Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) => open ? children : null,
    DialogContent: (props: Record<string, unknown>) => { observed.content = props; return createElement("section", { role: "dialog", "aria-labelledby": "overlap-title" }, props.children as React.ReactNode) },
    DialogTitle: ({ children }: { children?: React.ReactNode }) => createElement("h2", { id: "overlap-title" }, children),
    DialogHeader: wrapper, DialogDescription: wrapper, DialogFooter: wrapper }
})
vi.mock("@/components/ui/sheet", () => {
  const wrapper = ({ children }: { children?: React.ReactNode }) => createElement("div", null, children)
  return { Sheet: ({ open, children }: { open: boolean; children: React.ReactNode }) => open ? children : null,
    SheetContent: (props: Record<string, unknown>) => { observed.sheet = props; return wrapper({ children: props.children as React.ReactNode }) },
    SheetHeader: wrapper, SheetTitle: wrapper, SheetDescription: wrapper }
})
vi.mock("@/components/ui/textarea", () => ({ Textarea: (props: Record<string, unknown>) => {
  observed.reasonRef = props.ref
  return createElement("textarea", { "aria-label": props["aria-label"] as string, required: props.required as boolean, disabled: props.disabled as boolean, placeholder: props.placeholder as string, defaultValue: props.value as string })
} }))

const message = "Este horário se sobrepõe a outro atendimento."
const info: OverlapInfo = { token: "a".repeat(64), eligible: true, professionalId: "pro", startsAt: "2026-11-02T09:00:00Z", endsAt: "2026-11-02T09:30:00Z", conflicts: [{ entryId: "occupied", appointmentId: "prior", entryVersion: 0, appointmentVersion: 1, customerName: "Cliente anterior", startsAt: "2026-11-02T09:15:00Z", endsAt: "2026-11-02T09:45:00Z", overlapMinutes: 15 }] }
const official = { mode: "CREATE", professionalId: "pro", professionalName: "Professional", timezone: "UTC", startsAt: info.startsAt, endsAt: info.endsAt, durationMinutes: 30, subtotalCents: 4500, totalCents: 4500, available: true, items: [] }
const conflict = (value = info) => Response.json({ message, code: "AGENDA_OVERLAP", overlap: value }, { status: 409 })
function setup(role: "OWNER" | "ASSISTANT" | "BARBER" = "OWNER") {
  const data = agendaBootstrap(role === "BARBER" ? "OWN" : "TENANT")
  if (role === "OWNER") Object.assign(data.permissions, { authorizeOverlap: true })
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async url => String(url).includes("bootstrap") ? Response.json(data) : conflict())
  const c = new AgendaController(new AgendaHttp(fetcher), data)
  c.openCreate("pro", data.date, "09:00"); c.draft({ name: "Cliente novo", items: [{ kind: "SERVICE", catalogId: "cut", quantity: 1 }] })
  return { c, data, fetcher }
}
const form = (c: AgendaController) => renderToStaticMarkup(createElement(AppointmentForm, { state: c.getSnapshot(), controller: c }))
const writes = (fetcher: ReturnType<typeof setup>["fetcher"]) => fetcher.mock.calls.filter(([url]) => url === "/api/agenda/appointments")

describe("Agenda: clean two-step overlap confirmation", () => {
  it("normal submit always previews again and creates only after a fresh official success", async () => {
    const { c, fetcher } = setup()
    fetcher.mockResolvedValueOnce(Response.json(official)); await c.preview()
    const html = form(c); expect(html).toContain("Confirmar atendimento"); expect(html).not.toContain("Conferir seleção")
    fetcher.mockResolvedValueOnce(Response.json(official)).mockResolvedValueOnce(Response.json(appointment()))
    await c.confirmAppointment()
    expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("preview"))).toHaveLength(2)
    expect(writes(fetcher)).toHaveLength(1)
    expect(c.getSnapshot()).toMatchObject({ panel: null, notice: "Atendimento criado com sucesso.", overlapConfirmation: false })
  })
  it("advisory preview cannot open the dialog; main submit opens the owner's compact confirmation", async () => {
    const { c, fetcher } = setup(); await c.preview()
    expect(c.getSnapshot().overlapConfirmation).not.toBe(true)
    const initial = form(c); expect(initial.split(message)).toHaveLength(2)
    for (const text of ["Criar encaixe mesmo assim", "Escolher outro horário", "Atualizar agenda"]) expect(initial).not.toContain(text)
    await c.confirmAppointment()
    const html = form(c)
    for (const text of ["Confirmar encaixe", "Este atendimento irá sobrepor outro horário. Deseja continuar?", "Cliente novo", "Cliente anterior", "15 min sobrepostos", "Aceitar encaixe"]) expect(html).toContain(text)
    expect(html).not.toContain(message)
    expect(html).toContain('role="dialog" aria-labelledby="overlap-title"')
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Aceitar encaixe<\/button>/)
    expect(html).not.toContain("Motivo do encaixe")
    expect(writes(fetcher)).toHaveLength(0)
  })
  it.each(["ASSISTANT", "BARBER"] as const)("%s sees one blocking message and cannot submit an override", async role => {
    const { c, fetcher } = setup(role); await c.confirmAppointment(); await c.saveOverlap()
    expect(c.getSnapshot().overlapConfirmation).not.toBe(true)
    expect(form(c).split(message)).toHaveLength(2)
    expect(form(c)).not.toContain("Motivo do encaixe")
    expect(writes(fetcher)).toHaveLength(0)
  })
  it.each(["Horário bloqueado.", "Horário fora da jornada publicada."])("keeps %s as the only main message", async message => {
    const { c, fetcher } = setup(); fetcher.mockResolvedValueOnce(Response.json({ message }, { status: 409 }))
    await c.confirmAppointment()
    expect(form(c).split(message)).toHaveLength(2)
    expect(c.getSnapshot().overlapConfirmation).not.toBe(true)
    expect(writes(fetcher)).toHaveLength(0)
  })
  it("third simultaneous appointment cannot open the confirmation", async () => {
    const { c, fetcher } = setup(); fetcher.mockResolvedValueOnce(conflict({ ...info, eligible: false }))
    await c.confirmAppointment()
    expect(c.getSnapshot().error).toContain("dois atendimentos")
    expect(c.getSnapshot().overlapConfirmation).not.toBe(true)
  })
  it("explicit acceptance needs no typed reason; both dialogs remain open during the write and duplicate clicks cannot resubmit", async () => {
    const { c, fetcher } = setup(); await c.confirmAppointment()
    let complete!: (value: Response) => void
    fetcher.mockResolvedValueOnce(Response.json(official)).mockImplementationOnce(() => new Promise(resolve => { complete = resolve }))
    const pending = c.saveOverlap()
    await vi.waitFor(() => expect(writes(fetcher)).toHaveLength(1))
    expect(c.getSnapshot()).toMatchObject({ panel: "create", overlapConfirmation: true, busy: true, notice: null })
    c.close(); c.cancelOverlap(); await c.saveOverlap()
    expect(c.getSnapshot().overlapConfirmation).toBe(true)
    expect(writes(fetcher)).toHaveLength(1)
    const payload = JSON.parse(String(writes(fetcher)[0][1]?.body))
    expect(payload).toMatchObject({ allowOverlap: true, overlapToken: info.token })
    expect(payload).not.toHaveProperty("overlapReason")
    expect(payload).not.toHaveProperty("conflicts"); expect(payload).not.toHaveProperty("overlapAuthorization")
    complete(Response.json(appointment())); await pending
    expect(c.getSnapshot()).toMatchObject({ panel: null, overlapConfirmation: false, notice: "Encaixe criado com sucesso.", error: null })
  })
  it.each(["preview", "write"])("changed conflict at %s returns to the main form, refreshes and never repeats the write", async stage => {
    const { c, fetcher } = setup(); await c.confirmAppointment()
    if (stage === "write") fetcher.mockResolvedValueOnce(Response.json(official))
    fetcher.mockResolvedValueOnce(Response.json({ message: "O conflito mudou." }, { status: 409 })).mockResolvedValueOnce(conflict({ ...info, token: "b".repeat(64) }))
    await c.saveOverlap()
    expect(c.getSnapshot()).toMatchObject({ panel: "create", overlapConfirmation: false, overlapIntent: null, notice: null, error: "A agenda foi alterada. Confira o horário novamente.", overlap: { token: "b".repeat(64) } })
    expect(writes(fetcher)).toHaveLength(stage === "write" ? 1 : 0)
    expect(form(c).split("A agenda foi alterada. Confira o horário novamente.")).toHaveLength(2)
  })
  it("network uncertainty retains the dialog and replays the original body/key", async () => {
    const { c, fetcher } = setup(); await c.confirmAppointment()
    fetcher.mockResolvedValueOnce(Response.json(official)).mockRejectedValueOnce(new TypeError("network"))
    await c.saveOverlap()
    expect(c.getSnapshot()).toMatchObject({ panel: "create", overlapConfirmation: true, uncertain: true })
    const original = writes(fetcher)[0]
    fetcher.mockResolvedValueOnce(Response.json(appointment())); await c.retry()
    expect(writes(fetcher)[1][1]?.body).toBe(original[1]?.body)
    expect(writes(fetcher)[1][1]?.headers).toEqual(original[1]?.headers)
    expect(c.getSnapshot()).toMatchObject({ panel: null, overlapConfirmation: false, notice: "Encaixe criado com sucesso." })
  })
  it("revoked permission returns safely to the main form with one specific message", async () => {
    const { c, fetcher } = setup(); await c.confirmAppointment()
    fetcher.mockResolvedValueOnce(Response.json({ message: "Acesso negado." }, { status: 403 }))
    await c.saveOverlap()
    expect(c.getSnapshot()).toMatchObject({ panel: "create", overlapConfirmation: false, error: "Acesso negado.", notice: null })
    expect(form(c).split("Acesso negado.")).toHaveLength(2)
    expect(writes(fetcher)).toHaveLength(0)
  })
  it("a background authorization failure cannot leave an invisible confirmation locking the form", async () => {
    const { c, fetcher } = setup(); await c.confirmAppointment()
    fetcher.mockResolvedValueOnce(Response.json({ message: "Acesso negado." }, { status: 403 }))
    await c.load()
    expect(c.getSnapshot()).toMatchObject({ overlapConfirmation: false, error: "Acesso negado." })
    c.close(); expect(c.getSnapshot().panel).toBeNull()
  })
  it("focus starts at Back, Escape returns to the opener and outside interaction cannot close during sending", async () => {
    const { c } = setup(); await c.confirmAppointment()
    const focus = vi.fn(), trigger = createRef<HTMLButtonElement>()
    trigger.current = { focus } as unknown as HTMLButtonElement
    renderToStaticMarkup(createElement(OverlapConfirmation, { state: c.getSnapshot(), controller: c, returnFocus: trigger }))

    const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() }
    ;(observed.content.onOpenAutoFocus as (event: unknown) => void)(event)
    expect(event.preventDefault).toHaveBeenCalled()
    ;(observed.content.onEscapeKeyDown as (event: unknown) => void)(event)
    expect(c.getSnapshot()).toMatchObject({ panel: "create", overlapConfirmation: false })
    ;(observed.content.onCloseAutoFocus as (event: unknown) => void)(event)
    expect(focus).toHaveBeenCalledOnce()
    expect(event.stopPropagation).toHaveBeenCalled()
    renderToStaticMarkup(createElement(OverlapConfirmation, { state: { ...c.getSnapshot(), overlapConfirmation: true, confirmingAppointment: true }, controller: c, returnFocus: trigger }))
    const cancel = vi.spyOn(c, "cancelOverlap")
    ;(observed.content.onEscapeKeyDown as (event: unknown) => void)(event)
    ;(observed.content.onInteractOutside as (event: unknown) => void)(event)
    expect(cancel).not.toHaveBeenCalled()
  })
  it("page, sheet and form do not render the same error more than once; starting again clears old success", async () => {
    const { c, fetcher } = setup()
    fetcher.mockResolvedValueOnce(Response.json(official)).mockResolvedValueOnce(Response.json(appointment()))
    await c.confirmAppointment(); c.openCreate("pro", "2026-11-02", "09:00")
    c.draft({ name: "Cliente", items: [{ kind: "SERVICE", catalogId: "cut", quantity: 1 }] })
    await c.preview()
    const html = renderToStaticMarkup(createElement(AgendaScreen, { controller: c }))
    expect(html.split(message)).toHaveLength(2)
    expect(html).not.toContain("Atendimento criado com sucesso.")
    expect(typeof observed.sheet.onCloseAutoFocus).toBe("function")
  })
  it("outer panel stays open under the confirmation and returns focus to its original opener when closed", async () => {
    const { c } = setup(); await c.confirmAppointment()
    renderToStaticMarkup(createElement(AgendaScreen, { controller: c }))
    class Opener { isConnected = true; focus = vi.fn() }
    const opener = new Opener()
    vi.stubGlobal("HTMLElement", Opener); vi.stubGlobal("document", { activeElement: opener })
    ;(observed.sheet.onOpenAutoFocus as () => void)()
    const event = { preventDefault: vi.fn() }
    ;(observed.sheet.onEscapeKeyDown as (event: unknown) => void)(event)
    ;(observed.sheet.onInteractOutside as (event: unknown) => void)(event)
    expect(event.preventDefault).toHaveBeenCalledTimes(2)
    c.close(); expect(c.getSnapshot().panel).toBe("create")
    c.cancelOverlap(); c.close(); expect(c.getSnapshot().panel).toBeNull()
    ;(observed.sheet.onCloseAutoFocus as (event: unknown) => void)(event)
    expect(opener.focus).toHaveBeenCalledOnce()
    expect(opener.focus).toHaveBeenCalledWith({ preventScroll: true })
  })
})
