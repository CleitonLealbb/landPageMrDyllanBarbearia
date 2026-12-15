import { beforeEach, describe, expect, it, vi } from "vitest"
import { getSession } from "@/lib/auth/session"
import { owner, input } from "../setup/agenda"
import { postgres } from "../setup/agenda"
const mocks = vi.hoisted(() => Object.fromEntries(["createAppointment", "editAppointment", "transition", "createBlock", "releaseBlock", "appointmentCheckout", "bootstrap", "listAppointments", "readAppointment"].map(name => [name, vi.fn()])))
vi.mock("@/lib/agenda/production", () => mocks)
vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn() }))
import * as bootstrap from "@/app/api/agenda/bootstrap/route"
import * as appointments from "@/app/api/agenda/appointments/route"
import * as appointment from "@/app/api/agenda/appointments/[id]/route"
import * as confirm from "@/app/api/agenda/appointments/[id]/confirm/route"
import * as start from "@/app/api/agenda/appointments/[id]/start/route"
import * as cancel from "@/app/api/agenda/appointments/[id]/cancel/route"
import * as noShow from "@/app/api/agenda/appointments/[id]/no-show/route"
import * as checkout from "@/app/api/agenda/appointments/[id]/checkout/route"
import * as blocks from "@/app/api/agenda/blocks/route"
import * as release from "@/app/api/agenda/blocks/[id]/release/route"
const { origin: _origin, ...edit } = input
void _origin
const routes = [
  { name: "bootstrap", handler: bootstrap.GET, method: "GET", query: "?date=2026-11-02" },
  { name: "listAppointments", handler: appointments.GET, method: "GET", query: "?from=2026-11-02&to=2026-11-03" },
  { name: "readAppointment", handler: appointment.GET, method: "GET" },
  { name: "createAppointment", handler: appointments.POST, method: "POST", body: input },
  { name: "editAppointment", handler: appointment.PATCH, method: "PATCH", body: { ...edit, reason: "Revisão" } },
  { name: "confirm", handler: confirm.POST, method: "POST", body: { expectedVersion: 0 } },
  { name: "start", handler: start.POST, method: "POST", body: { expectedVersion: 0 } },
  { name: "cancel", handler: cancel.POST, method: "POST", body: { expectedVersion: 0, reason: "Cliente desistiu" } },
  { name: "no-show", handler: noShow.POST, method: "POST", body: { expectedVersion: 0, reason: "Não compareceu" } },
  { name: "appointmentCheckout", handler: checkout.POST, method: "POST", body: { expectedVersion: 0 } },
  { name: "createBlock", handler: blocks.POST, method: "POST", body: { ...input, customer: undefined, items: undefined, origin: undefined, endDate: "2026-11-02", endTime: "10:30", reason: "Almoço", blockReason: "LUNCH" } },
  { name: "releaseBlock", handler: release.POST, method: "POST", body: { expectedVersion: 0, reason: "Liberado" } },
]
beforeEach(() => {
  vi.mocked(getSession).mockResolvedValue(owner.session)
  for (const mock of Object.values(mocks)) mock.mockResolvedValue({ status: 200, body: { id: "result" } })
})
const request = (route: typeof routes[number], body: unknown = route.body) => new Request(`http://localhost/api/agenda/test${route.query ?? ""}`, { method: route.method, ...(route.method === "GET" ? {} : { headers: { "Idempotency-Key": "key", "Content-Type": "application/json" }, body: JSON.stringify(body) }) })
const params = { params: Promise.resolve({ id: "appointment" }) }
describe("Agenda: handlers autenticados, tenant-safe e assíncronos Next 16", () => {
  it.each(routes)("$name sem sessão retorna 401", async route => {
    vi.mocked(getSession).mockResolvedValue(null)
    expect((await route.handler(request(route), params)).status).toBe(401)
    for (const mock of Object.values(mocks)) expect(mock).not.toHaveBeenCalled()
  })
  it.each(routes)("$name proprietário usa contexto exclusivo da sessão", async route => {
    const response = await route.handler(request(route), params)
    expect(response.status).toBe(200); expect(response.headers.get("Cache-Control")).toBe("private, no-store")
    const called = Object.values(mocks).find(mock => mock.mock.calls.length)
    expect(called?.mock.calls[0][0]).toEqual(owner)
  })
  it.each(["editAppointment", "cancel", "no-show"])("barbeiro não acessa %s", async name => {
    vi.mocked(getSession).mockResolvedValue({ ...owner.session, tenantRole: "BARBER" })
    const route = routes.find(r => r.name === name)!
    expect((await route.handler(request(route), params)).status).toBe(403)
  })
  it.each(routes.filter(r => r.method !== "GET"))("$name exige idempotência", async route => {
    const req = request(route); req.headers.delete("Idempotency-Key")
    expect((await route.handler(req, params)).status).toBe(400)
  })
  it("rejeita identidade/tenant arbitrários no corpo", async () => {
    expect((await appointments.POST(request(routes[3], { ...input, barbershopId: "foreign", actorId: "forged" }))).status).toBe(400)
    expect(mocks.createAppointment).not.toHaveBeenCalled()
  })
  it("GETs só chamam os serviços de leitura", async () => {
    for (const route of routes.filter(r => r.method === "GET")) await route.handler(request(route), params)
    for (const name of ["createAppointment", "editAppointment", "transition", "createBlock", "releaseBlock", "appointmentCheckout"]) expect(mocks[name]).not.toHaveBeenCalled()
  })
  it("erro PostgreSQL 23P01 vira 409 seguro", async () => {
    mocks.createAppointment.mockRejectedValue(postgres("23P01"))
    const response = await appointments.POST(request(routes[3]))
    expect(response.status).toBe(409); expect(JSON.stringify(await response.json())).not.toMatch(/private|SQL|constraint/)
  })
  it("erro desconhecido continua 500 genérico", async () => {
    mocks.createAppointment.mockRejectedValue(new Error("private customer SQL"))
    const response = await appointments.POST(request(routes[3]))
    expect(response.status).toBe(500); expect(await response.json()).toEqual({ message: "Erro interno do servidor." })
  })
  it("período, data e payload inválidos retornam 400", async () => {
    expect((await bootstrap.GET(new Request("http://localhost/api/agenda/bootstrap?date=2026-02-30"))).status).toBe(400)
    expect((await appointments.GET(new Request("http://localhost/api/agenda/appointments?from=bad&to=bad"))).status).toBe(400)
  })
})


describe("edit reason at authenticated HTTP boundary", () => {
  const requestEdit = (body: unknown) => new Request("http://localhost/api/agenda/appointments/appointment", { method: "PATCH", headers: { "Content-Type": "application/json", "Idempotency-Key": "edit-reason" }, body: JSON.stringify(body) })
  const route = { params: Promise.resolve({ id: "appointment" }) }
  it("owner may omit reason; handler does not trust a role in the payload", async () => {
    expect((await appointment.PATCH(requestEdit(edit), route)).status).toBe(200)
    expect((await appointment.PATCH(requestEdit({ ...edit, role: "BARBERSHOP_OWNER" }), route)).status).toBe(400)
  })
  it("assistant needs a nonblank reason even with a mocked production service", async () => {
    vi.mocked(getSession).mockResolvedValue({ ...owner.session, tenantRole: "ASSISTANT" })
    for (const reason of [undefined, "", "   "]) expect((await appointment.PATCH(requestEdit({ ...edit, reason }), route)).status).toBe(400)
    expect(mocks.editAppointment).not.toHaveBeenCalled()
    expect((await appointment.PATCH(requestEdit({ ...edit, reason: "Correção" }), route)).status).toBe(200)
  })
})
