import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { AgendaDetails } from "@/features/agenda/components/details"
import { AgendaController } from "@/features/agenda/controller"
import { AgendaHttp } from "@/features/agenda/http"
import { appointmentCheckoutView } from "@/features/agenda/appointment-checkout"
import { appointmentActions } from "@/features/agenda/helpers"
import { agendaBootstrap, appointment } from "../setup/agenda-interface"
import type { Appointment } from "@/features/agenda/types"

async function setup(sales: Appointment["sales"] = [], status: Appointment["status"] = "IN_PROGRESS") {
  const day = agendaBootstrap()
  let row = appointment({ sales, status, version: 2 })
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    if (String(url).includes("bootstrap")) return Response.json(day)
    if (init?.method === "POST") return Response.json({ id: "sale", sale: { status: "PENDING" } })
    return Response.json(row)
  })
  const c = new AgendaController(new AgendaHttp(fetcher), day)
  await c.openAppointment(row.id)
  return { c, day, fetcher, setRow: (next: Appointment) => { row = next } }
}
const markup = (c: AgendaController) => renderToStaticMarkup(createElement(AgendaDetails, { state: c.getSnapshot(), controller: c, now: new Date("2026-11-02T10:15Z") }))
const posts = (fetcher: ReturnType<typeof vi.fn<typeof fetch>>) => fetcher.mock.calls.filter(([, init]) => init?.method === "POST")
describe("Agenda detail: one Checkout action per authoritative state", () => {
  it("no linked sale offers Send once in the sticky responsive footer, with cancellation separate", async () => {
    const { c } = await setup(), html = markup(c)
    expect(html.split("Enviar ao Checkout")).toHaveLength(2)
    expect(html).not.toContain("Abrir no Checkout")
    expect(html.split("<footer")[1]).toContain("Enviar ao Checkout")
    expect(html).toContain("Cancelar atendimento")
    expect(html).toContain("sticky bottom-0 flex flex-wrap")
  })
  it("a pending sale loaded from the server has one Open action, in the footer only", async () => {
    const { c } = await setup([{ id: "sale", status: "PENDING" }]), html = markup(c)
    expect(html.split("Abrir no Checkout")).toHaveLength(2)
    expect(html).not.toContain("Enviar ao Checkout")
    expect(html).not.toContain("Enviar novamente")
    expect(html.split("<footer")[0]).not.toContain("Abrir no Checkout")
    expect(html.split("<footer")[1]).toContain("view=checkout&amp;saleId=sale")
    expect(html).toContain("Comanda pendente. O atendimento permanece em andamento até o pagamento confirmado.")
    await c.act("checkout")
    expect(c.getSnapshot().detail?.status).toBe("IN_PROGRESS")
  })
  it.each(["IN_PROGRESS", "COMPLETED"] as const)("PAID on %s never sends again or invents completion", async status => {
    const { c, fetcher } = await setup([{ id: "sale", status: "PAID" }], status), html = markup(c)
    expect(html).toContain("Pagamento confirmado")
    expect(html).not.toContain("Abrir no Checkout")
    expect(html).not.toContain("Enviar ao Checkout")
    await c.act("checkout"); expect(posts(fetcher)).toHaveLength(0)
    expect(c.getSnapshot().detail?.status).toBe(status)
  })
  it.each(["VOIDED", "CANCELED"] as const)("%s permits explicit resend only while IN_PROGRESS", async saleStatus => {
    const { c } = await setup([{ id: "old", status: saleStatus }])
    expect(markup(c)).toContain("Enviar novamente ao Checkout")
    const final = await setup([{ id: "old", status: saleStatus }], "COMPLETED")
    expect(markup(final.c)).not.toContain("Enviar novamente")
  })
  it("a double click sends once and even a delayed detail read cannot leave Send available", async () => {
    const { c, fetcher } = await setup(); let resolve!: (r: Response) => void
    fetcher.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const pending = c.act("checkout"); await c.act("checkout")
    expect(posts(fetcher)).toHaveLength(1)
    expect(markup(c)).toContain("Enviando...")
    resolve(Response.json({ id: "sale", sale: { status: "PENDING" } })); await pending
    expect(markup(c)).toContain("Abrir no Checkout")
    expect(markup(c)).not.toContain("Enviar ao Checkout")
    await c.act("checkout"); expect(posts(fetcher)).toHaveLength(1)
  })
  it("updated detail supersedes a stale linked response and switches Open to Payment confirmed", async () => {
    const { c, setRow } = await setup([{ id: "sale", status: "PENDING" }])
    expect(markup(c)).toContain("Abrir no Checkout")
    setRow(appointment({ status: "COMPLETED", version: 3, sales: [{ id: "sale", status: "PAID" }] }))
    await c.openAppointment("appointment")
    expect(markup(c)).toContain("Pagamento confirmado")
    expect(markup(c)).not.toContain("Abrir no Checkout")
    expect(appointmentCheckoutView(c.getSnapshot().detail!, true, { id: "sale", status: "PENDING" }).kind).toBe("paid")
  })
  it("explicit resend after voiding uses a new key instead of replaying the discarded sale", async () => {
    const { c, fetcher, setRow } = await setup()
    await c.act("checkout")
    setRow(appointment({ status: "IN_PROGRESS", version: 2, sales: [{ id: "sale", status: "VOIDED" }] }))
    await c.openAppointment("appointment"); await c.act("checkout")
    expect(posts(fetcher)).toHaveLength(2)
    const keys = posts(fetcher).map(([, init]) => new Headers(init?.headers).get("Idempotency-Key"))
    expect(keys[0]).toBeTruthy(); expect(keys[1]).not.toBe(keys[0])
  })
  it("read visibility never grants a missing Checkout permission", async () => {
    const { c, day, fetcher } = await setup([{ id: "sale", status: "PENDING" }]); day.permissions.checkout = false
    expect(markup(c)).not.toContain("Abrir no Checkout")
    await c.act("checkout"); expect(posts(fetcher)).toHaveLength(0)
    expect(appointmentActions(c.getSnapshot().detail!, day.permissions)).not.toContain("checkout")
  })
})
