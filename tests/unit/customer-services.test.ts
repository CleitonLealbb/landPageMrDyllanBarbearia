import { beforeEach, describe, expect, it, vi } from "vitest"
import type { PrismaClient } from "@prisma/client"
import { createCustomerServices } from "@/lib/customers/services"
import { customerFields, customerUpdate } from "@/lib/customers/validation"
import { normalizedPhone } from "@/lib/customers/profile"
import { db, owner, role, setupCheckout } from "../setup/checkout"
vi.mock("@/lib/prisma", () => { throw new Error("Customer factory must not reach the production singleton") })

const createdAt = new Date("2024-07-20T02:00:00Z"), updatedAt = new Date("2026-11-24T12:00:00Z")
const row = () => ({ codeNumber: 1, cpf: null, preferredProfessionalId: null, preferredProfessional: null, marketingConsent: false, id: "customer", name: "Cliente teste", phone: "(66) 99999-1234", email: null, birthDate: null, internalNotes: null, status: "ACTIVE", createdAt, updatedAt, customerAccount: null })
const input = () => customerFields.parse({ name: "Cliente teste", phone: "(66) 99999-1234" })
const services = createCustomerServices(db as unknown as PrismaClient)
beforeEach(() => {
  setupCheckout()
  db.barbershopCustomer.create.mockResolvedValue(row())
  db.barbershopCustomer.update.mockResolvedValue(row())
  db.barbershopCustomer.findFirst.mockResolvedValue(row())
  db.barbershopCustomer.findMany.mockResolvedValue([row()])
  db.barbershopCustomer.count.mockResolvedValue(1)
})
describe("Clientes administrativos: vinculo sem conta", () => {
  it("legacy account creation never replaces the original tenant relationship date", async () => {
    db.barbershopCustomer.findMany.mockResolvedValue([{ ...row(), name: null, phone: null, customerAccount: { name: "Legado", phone: "66999991234", email: "fixture@example.test", createdAt: new Date("2000-01-01Z") } }])
    const result = await services.list(owner, {})
    expect(result.items[0]).toMatchObject({ name: "Legado", createdAt: createdAt.toISOString() })
    expect(result.items[0]).not.toHaveProperty("customerAccount")
  })
  it.each([owner, role("ASSISTANT")])("name and phone suffice; server default supplies the real date", async ctx => {
    const result = await services.create(ctx, "registration", input())
    expect(result.status).toBe(201)
    expect(result.body).toMatchObject({ createdAt: createdAt.toISOString(), email: null })
    const write = db.barbershopCustomer.create.mock.calls[0][0] as { data: Record<string, unknown> }
    expect(write.data).toMatchObject({ customerAccountId: null, barbershopId: "shop", phoneNormalized: "5566999991234" })
    for (const field of ["createdAt", "updatedAt", "customerAccount", "password", "scheduledAt"]) expect(write.data).not.toHaveProperty(field)
    expect(db.user.create).not.toHaveBeenCalled()
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable" }))
    expect(db.checkoutAuditEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "customer.create", barbershopId: "shop" }) }))
  })
  it("edit, block and reactivate preserve relationship date and identity", async () => {
    for (const status of ["BLOCKED", "ACTIVE"] as const) {
      const result = await services.update(owner, status, "customer", { status, expectedUpdatedAt: updatedAt.toISOString() })
      expect(result.body).toMatchObject({ createdAt: createdAt.toISOString() })
    }
    for (const [arg] of db.barbershopCustomer.update.mock.calls) {
      const change = arg as { data: object; where: object }
      expect(change.where).toEqual({ barbershopId_id: { barbershopId: "shop", id: "customer" } })
      expect(change.data).not.toHaveProperty("createdAt"); expect(change.data).not.toHaveProperty("customerAccountId")
    }
    expect(db.checkoutAuditEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ metadata: expect.objectContaining({ before: expect.any(Object), after: expect.any(Object) }) }) }))
  })
  it("stale update fails before writing", async () => {
    await expect(services.update(owner, "stale", "customer", { name: "Novo", expectedUpdatedAt: createdAt.toISOString() })).rejects.toMatchObject({ status: 409 })
    expect(db.barbershopCustomer.update).not.toHaveBeenCalled(); expect(db.checkoutAuditEvent.create).not.toHaveBeenCalled()
  })
  it("tenant isolation applies to list and every aggregate/detail query", async () => {
    await services.list(owner, {})
    expect(db.barbershopCustomer.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { barbershopId: "shop" }, take: 51 }))
    db.sale.aggregate.mockResolvedValue({ _sum: { totalCents: 1000 }, _count: { _all: 1 } })
    db.appointment.count.mockResolvedValue(0); db.appointment.findMany.mockResolvedValue([]); db.scheduleEntry.findFirst.mockResolvedValue(null)
    const result = await services.detail(owner, "customer")
    expect(result).toMatchObject({ totalRevenue: 10, createdAt: createdAt.toISOString(), recentAppointments: [] })
    for (const delegate of [db.sale.aggregate, db.appointment.count, db.appointment.findMany, db.scheduleEntry.findFirst]) expect(delegate).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ barbershopId: "shop" }) }))
    db.barbershopCustomer.findFirst.mockResolvedValue(null)
    await expect(services.detail(owner, "foreign")).rejects.toMatchObject({ status: 404 })
  })
  it("barber and a mismatched tenant cannot register or read private profiles", async () => {
    expect(() => services.create(role("BARBER"), "denied", input())).toThrow()
    await expect(services.list({ ...owner, barbershopId: "foreign" }, {})).rejects.toMatchObject({ status: 403 })
    expect(db.barbershopCustomer.create).not.toHaveBeenCalled()
  })
  it("revoked membership prevents mutation", async () => {
    db.barbershopUser.findFirst.mockResolvedValue(null)
    await expect(services.create(owner, "revoked", input())).rejects.toMatchObject({ status: 403 })
    expect(db.barbershopCustomer.create).not.toHaveBeenCalled()
  })
  it("replay is identical and divergent payload cannot create or audit again", async () => {
    const first = await services.create(owner, "repeat", input())
    const stored = (db.checkoutIdempotency.create.mock.calls[0][0] as { data: Record<string, unknown> }).data
    db.checkoutIdempotency.findUnique.mockResolvedValue({ ...stored })
    expect(await services.create(owner, "repeat", input())).toEqual(first)
    await expect(services.create(owner, "repeat", { ...input(), name: "Outro" })).rejects.toMatchObject({ status: 409 })
    expect(db.barbershopCustomer.create).toHaveBeenCalledOnce(); expect(db.checkoutAuditEvent.create).toHaveBeenCalledOnce()
    expect(stored.saleId).toBeNull()
  })
  it.each(["createdAt", "customerAccountId", "barbershopId", "role", "password"])("rejects injected %s before transaction", field => {
    expect(customerFields.safeParse({ ...input(), [field]: "forged" }).success).toBe(false)
    expect(customerUpdate.safeParse({ name: "Nome", expectedUpdatedAt: updatedAt.toISOString(), [field]: "forged" }).success).toBe(false)
  })
  it.each(["(66) 99999-1234", "+55 66 99999-1234", "5566999991234"])("normalizes the same tenant duplicate key: %s", phone => expect(normalizedPhone(phone)).toBe("5566999991234"))
  it.each(["", "123", "00000000000", "+1 999 9999"])("invalid phone rejected: %s", phone => expect(customerFields.safeParse({ ...input(), phone }).success).toBe(false))
})
