import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, expect, it, vi } from "vitest"
import { AgendaController } from "@/features/agenda/controller"
import { AgendaHttp } from "@/features/agenda/http"
import { AppointmentCustomer } from "@/features/agenda/components/appointment-customer"
import { createAgendaServices } from "@/lib/agenda/factory"
import { createCustomerServices } from "@/lib/customers/services"
import { customerFields } from "@/lib/customers/validation"
import { permissions } from "@/lib/agenda/authorization"
import { agendaBootstrap } from "../setup/agenda-interface"
import { client, db, input, owner, setupAgenda } from "../setup/agenda"
import { role } from "../setup/checkout"
beforeEach(setupAgenda)
function controller(own = false) {
  const data = agendaBootstrap(own ? "OWN" : "TENANT"), c = new AgendaController(new AgendaHttp(vi.fn()), data)
  c.openCreate("pro", data.date, "09:00"); return c
}
it("walk-in does not offer automatic registration; explicit registration only for owner/assistant", () => {
  for (const ctx of [owner, role("ASSISTANT")]) expect(permissions(ctx, { identityType: "USER", roleSnapshot: ctx.session.tenantRole } as Parameters<typeof permissions>[1]).createCustomer).toBe(true)
  expect(permissions(role("BARBER"), { identityType: "USER", roleSnapshot: "BARBER" } as Parameters<typeof permissions>[1]).createCustomer).toBe(false)
  const c = controller()
  const html = () => renderToStaticMarkup(createElement(AppointmentCustomer, { state: c.getSnapshot(), controller: c }))
  expect(html()).not.toContain("Cadastrar cliente")
  c.draft({ customerKind: "REGISTERED" }); expect(html()).toContain("Cadastrar cliente")
  const barber = controller(true); barber.draft({ customerKind: "REGISTERED" })
  expect(renderToStaticMarkup(createElement(AppointmentCustomer, { state: barber.getSnapshot(), controller: barber }))).not.toContain("Cadastrar cliente")
})
it("explicit registration during a future appointment uses actual server creation, not appointment date", async () => {
  const now = new Date("2026-10-25T14:00Z")
  db.barbershopCustomer.create.mockResolvedValue({ codeNumber: 1, cpf: null, preferredProfessionalId: null, preferredProfessional: null, marketingConsent: false, id: "customer", name: "Cliente", phone: "66999991234", email: null, birthDate: null, internalNotes: null, status: "ACTIVE", createdAt: now, updatedAt: now, customerAccount: null })
  const registered = await createCustomerServices(client).create(owner, "new-customer", customerFields.parse({ name: "Cliente", phone: "66999991234" }))
  expect(registered.body).toMatchObject({ createdAt: now.toISOString() })
  const c = controller(); c.draft({ customerKind: "REGISTERED" })
  c.selectCreatedCustomer(c.customerCreationScope(), { id: "customer", name: "Cliente", phone: "66999991234" })
  expect(c.getSnapshot().draft).toMatchObject({ customerKind: "REGISTERED", customerId: "customer", date: "2026-11-02" })
  expect(db.barbershopCustomer.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.not.objectContaining({ createdAt: expect.anything() }) }))
})
it("late registration response cannot overwrite another appointment or a selected customer", () => {
  const c = controller(); c.draft({ customerKind: "REGISTERED" }); const scope = c.customerCreationScope()
  c.close(); c.openCreate("pro", "2026-11-02", "11:00"); c.draft({ customerKind: "REGISTERED" })
  c.selectCreatedCustomer(scope, { id: "stale", name: "Cliente", phone: "66999991234" }); expect(c.getSnapshot().draft.customerId).toBe("")
  c.draft({ customerId: "chosen" }); c.selectCreatedCustomer(c.customerCreationScope(), { id: "late", name: "Cliente", phone: "66999991234" })
  expect(c.getSnapshot().draft.customerId).toBe("chosen")
})
it("registered administrative customer snapshots work without a login account", async () => {
  db.barbershopCustomer.findFirst.mockResolvedValue({ codeNumber: 1, cpf: null, preferredProfessionalId: null, preferredProfessional: null, marketingConsent: false, id: "customer", name: "Cliente local", phone: "66999991234", customerAccount: null })
  const result = await createAgendaServices(client).previewAppointment(owner, { professionalId: input.professionalId, date: input.date, time: input.time, items: input.items, mode: "CREATE", customer: { kind: "REGISTERED", id: "customer" } })
  expect(result.status).toBe(200)
  expect(db.barbershopCustomer.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "customer", barbershopId: "shop", status: "ACTIVE" } }))
  expect(db.barbershopCustomer.create).not.toHaveBeenCalled()
})
it("walk-in preview never creates customer relationship or account", async () => {
  await createAgendaServices(client).previewAppointment(owner, { professionalId: input.professionalId, date: input.date, time: input.time, items: input.items, customer: input.customer, mode: "CREATE" })
  expect(db.barbershopCustomer.findFirst).not.toHaveBeenCalled(); expect(db.barbershopCustomer.create).not.toHaveBeenCalled(); expect(db.user.create).not.toHaveBeenCalled()
})
