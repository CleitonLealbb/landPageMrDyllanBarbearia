import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { AgendaController } from "@/features/agenda/controller"
import { AgendaHttp } from "@/features/agenda/http"
import { AppointmentForm } from "@/features/agenda/components/appointment-form"
import { previewSchema } from "@/lib/agenda/validation"
import { agendaBootstrap, appointment } from "../setup/agenda-interface"
import type { Preview } from "@/features/agenda/types"

const preview: Preview = { mode: "CREATE", professionalId: "pro", professionalName: "Profissional de teste", timezone: "UTC", startsAt: "2026-11-02T09:00:00Z", endsAt: "2026-11-02T10:20:00Z", durationMinutes: 80, subtotalCents: 11500, totalCents: 11500, available: true, items: [] }
function setup(scope: "TENANT" | "OWN" = "TENANT") {
  const data = agendaBootstrap(scope)
  data.appointments.items = []
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async path => Response.json(String(path).includes("bootstrap") ? data : String(path).endsWith("preview") ? preview : appointment()))
  const c = new AgendaController(new AgendaHttp(fetcher), data)
  c.openCreate("pro", data.date, "09:00"); c.draft({ name: "Cliente de teste" }); c.addItem("SERVICE", "cut"); c.addItem("PACKAGE", "combo")
  return { c, fetcher }
}
describe("C.2 complemento do novo atendimento", () => {
  it("uses multiple services/combos and official preview for duration, end, price and availability", async () => {
    const { c, fetcher } = setup(); await c.preview()
    const payload = JSON.parse(String(fetcher.mock.calls.at(-1)![1]?.body))
    expect(payload.items).toEqual([{ kind: "SERVICE", catalogId: "cut", quantity: 1 }, { kind: "PACKAGE", catalogId: "combo", quantity: 1 }])
    const html = renderToStaticMarkup(createElement(AppointmentForm, { state: c.getSnapshot(), controller: c }))
    for (const text of ["80 min", "Início: 09:00", "Término: 10:20", "115,00", "Disponibilidade válida", "Canal de origem", "autor será registrado automaticamente pela sessão autenticada", "não quem o criou"]) expect(html).toContain(text)
    expect(html).not.toContain('name="createdById"')
  })
  it("registered customer sends only the customer reference; author is never supplied by the browser", async () => {
    const { c, fetcher } = setup(); c.draft({ customerKind: "REGISTERED", customerId: "customer", origin: "WALK_IN" }); await c.preview(); await c.save()
    const call = fetcher.mock.calls.find(([path]) => path === "/api/agenda/appointments")!
    const body = JSON.parse(String(call[1]?.body))
    expect(body.customer).toEqual({ kind: "REGISTERED", id: "customer" }); expect(body.origin).toBe("WALK_IN")
    for (const key of ["createdById", "actorId", "userId", "tenantRole", "barbershopId"]) expect(body).not.toHaveProperty(key)
  })
  it("walk-in has mandatory nonblank name in the real preview validator", () => {
    const { c } = setup(), d = c.getSnapshot().draft
    const input = { mode: "CREATE", date: d.date, time: d.time, professionalId: d.professionalId, items: d.items, customer: { kind: "WALK_IN", name: "   " } }
    expect(previewSchema.safeParse(input).success).toBe(false)
    expect(previewSchema.safeParse({ ...input, customer: { kind: "WALK_IN", name: "Cliente de teste" } }).success).toBe(true)
    expect(renderToStaticMarkup(createElement(AppointmentForm, { state: c.getSnapshot(), controller: c }))).toMatch(/<input[^>]*required[^>]*value="Cliente de teste"/)
  })
  it("barber's professional selector is locked to self; tenant operators retain selection", () => {
    const own = setup("OWN"), tenant = setup()
    const ownHtml = renderToStaticMarkup(createElement(AppointmentForm, { state: own.c.getSnapshot(), controller: own.c }))
    const tenantHtml = renderToStaticMarkup(createElement(AppointmentForm, { state: tenant.c.getSnapshot(), controller: tenant.c }))
    expect(ownHtml).toMatch(/<select[^>]* disabled=""/); expect(tenantHtml).not.toMatch(/<select[^>]* disabled=""/)
    expect(own.c.getSnapshot().draft.professionalId).toBe("pro")
  })
})
