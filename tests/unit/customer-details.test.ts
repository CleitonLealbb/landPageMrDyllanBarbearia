import { beforeEach, describe, expect, it } from "vitest"
import type { PrismaClient } from "@prisma/client"
import { Prisma } from "@prisma/client"
import { createCustomerServices } from "@/lib/customers/services"
import { customerFields, customerUpdate } from "@/lib/customers/validation"
import { customerCode, maskedCpf, validCpf, localToday } from "@/lib/customers/details"
import { administrativeCustomerSearch } from "@/lib/customers/search"
import { customerCreation } from "@/lib/customers/retry"
import { db, owner, setupCheckout } from "../setup/checkout"

const cpf = "52998224725" // Public synthetic checksum example; never use real data.
const date = new Date("2026-11-24T12:00:00Z")
const row = (codeNumber = 1) => ({ id: `customer-${codeNumber}`, codeNumber, cpf, name: "Cliente teste", phone: "66999991234", email: null, birthDate: null, internalNotes: null, status: "ACTIVE", createdAt: date, updatedAt: date, customerAccount: null, preferredProfessionalId: null, preferredProfessional: null, marketingConsent: false })
const input = () => customerFields.parse({ name: "Cliente teste", phone: "66999991234" })
const client = db as unknown as PrismaClient
const services = () => createCustomerServices(client, () => Date.parse("2026-11-25T02:30:00Z"))
beforeEach(() => { setupCheckout(); db.barbershop.findFirst.mockResolvedValue({ timezone: "America/Sao_Paulo" }); db.barbershopCustomer.create.mockResolvedValue(row()); db.barbershopCustomer.findFirst.mockResolvedValue(row()); db.barbershopCustomer.update.mockResolvedValue(row()); db.barbershopCustomer.findMany.mockResolvedValue([row()]); db.barbershopCustomer.count.mockResolvedValue(1) })

describe("Cliente: identidade visual e privacidade", () => {
  it("formats only the number allocated by persistence, including more than six digits", async () => {
    expect(customerCode(1)).toBe("CLI-000001"); expect(customerCode(1000001)).toBe("CLI-1000001")
    const first = await services().create(owner, "one", input())
    expect(first.body).toMatchObject({ code: "CLI-000001" })
    db.barbershopCustomer.create.mockResolvedValue(row(2))
    expect((await services().create(owner, "two", input())).body).toMatchObject({ code: "CLI-000002" })
    for (const [arg] of db.barbershopCustomer.create.mock.calls) {
      const data = (arg as { data: Record<string, unknown> }).data
      expect(data).not.toHaveProperty("codeNumber"); expect(data).not.toHaveProperty("code")
    }
  })
  it.each(["code", "codeNumber", "createdAt", "updatedAt", "customerCodeSequence"])("rejects a browser-controlled automatic field: %s", field => {
    expect(customerFields.safeParse({ ...input(), [field]: "forged" }).success).toBe(false)
    expect(customerUpdate.safeParse({ name: "Nome", expectedUpdatedAt: date.toISOString(), [field]: "forged" }).success).toBe(false)
  })
  it("only a masked CPF leaves the service or reaches audit/idempotency responses", async () => {
    const result = await services().create(owner, "cpf", customerFields.parse({ ...input(), cpf }))
    expect(result.body).toMatchObject({ cpfMasked: "***.***.***-25" })
    expect(JSON.stringify(result.body).includes(cpf)).toBe(false)
    expect(JSON.stringify(db.checkoutAuditEvent.create.mock.calls).includes(cpf)).toBe(false)
    expect(JSON.stringify(db.checkoutIdempotency.create.mock.calls).includes(cpf)).toBe(false)
    expect(maskedCpf(null)).toBeNull()
  })
  it("store CPF digits, lowercase email, explicit consent and same-tenant preference", async () => {
    await services().create(owner, "details", customerFields.parse({ ...input(), cpf: "529.982.247-25", email: " TEST@EXAMPLE.INVALID ", marketingConsent: true, preferredProfessionalId: "pro" }))
    const data = (db.barbershopCustomer.create.mock.calls[0][0] as { data: Record<string, unknown> }).data
    expect(data.email).toBe("test@example.invalid"); expect(data.marketingConsent).toBe(true)
    expect(data.cpf === cpf).toBe(true)
    expect(db.professional.findFirst).toHaveBeenCalledWith({ where: { id: "pro", barbershopId: "shop", status: "ACTIVE", permissionLevel: "BARBER" }, select: { id: true } })
  })
  it("default consent is false; omitted PATCH preserves optional details", async () => {
    expect(input().marketingConsent).toBe(false)
    await services().update(owner, "name", "customer-1", { name: "Outro nome", expectedUpdatedAt: date.toISOString() })
    expect((db.barbershopCustomer.update.mock.calls[0][0] as { data: object }).data).toEqual({ name: "Outro nome" })
    expect(customerFields.safeParse({ ...input(), marketingConsent: "true" }).success).toBe(false)
  })
  it("CPF removal and consent withdrawal are explicit and audited", async () => {
    await services().update(owner, "withdraw", "customer-1", { cpf: "", marketingConsent: false, preferredProfessionalId: "", expectedUpdatedAt: date.toISOString() })
    expect(db.barbershopCustomer.update).toHaveBeenCalledWith(expect.objectContaining({ data: { cpf: null, marketingConsent: false, preferredProfessionalId: null } }))
    expect(db.checkoutAuditEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ metadata: expect.objectContaining({ before: expect.any(Object), after: expect.any(Object) }) }) }))
  })
  it("unavailable, foreign or non-barber preference rejects before customer write", async () => {
    db.professional.findFirst.mockResolvedValue(null)
    await expect(services().create(owner, "foreign-preference", customerFields.parse({ ...input(), preferredProfessionalId: "foreign" }))).rejects.toMatchObject({ status: 400 })
    expect(db.barbershopCustomer.create).not.toHaveBeenCalled()
  })
  it("birth date is civil and checked against the tenant's today, not UTC", async () => {
    expect(localToday("America/Sao_Paulo", Date.parse("2026-11-25T02:30:00Z"))).toBe("2026-11-24")
    await expect(services().create(owner, "future", customerFields.parse({ ...input(), birthDate: "2026-11-25" }))).rejects.toMatchObject({ status: 400 })
    expect(db.barbershopCustomer.create).not.toHaveBeenCalled()
    await services().create(owner, "today", customerFields.parse({ ...input(), birthDate: "2026-11-24" }))
    const written = (db.barbershopCustomer.create.mock.calls[0][0] as { data: { birthDate: Date } }).data.birthDate
    expect(written.toISOString()).toBe("2026-11-24T00:00:00.000Z")
    for (const birthDate of ["2026-02-30", "2026-11-24T00:00:00Z", "24/11/2026"]) expect(customerFields.safeParse({ ...input(), birthDate }).success).toBe(false)
  })
  it("CPF validation rejects wrong check digits, repeated digits and invalid text", () => {
    expect(validCpf(cpf)).toBe(true)
    for (const value of ["52998224724", "11111111111", "00000000000", "123", "abcdef"]) expect(validCpf(value)).toBe(false)
    expect(customerFields.safeParse({ ...input(), cpf: "" }).success).toBe(true)
    expect(customerFields.safeParse({ ...input(), cpf: "CPF:" + cpf }).success).toBe(false)
  })
  it("code, email and exact normalized CPF search remain administrative and tenant scoped", async () => {
    expect(administrativeCustomerSearch("cli-000001").OR).toContainEqual({ codeNumber: 1 })
    const full = administrativeCustomerSearch("529.982.247-25").OR ?? []
    expect(full.some(row => typeof row.cpf === "string" && row.cpf === cpf)).toBe(true)
    expect(administrativeCustomerSearch("247-25").OR?.some(row => "cpf" in row)).toBe(false)
    await services().list(owner, { query: "CLIENTE@EXAMPLE.INVALID" })
    expect(db.barbershopCustomer.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ barbershopId: "shop", OR: expect.arrayContaining([{ email: { contains: "CLIENTE@EXAMPLE.INVALID", mode: "insensitive" } }]) }) }))
    expect(db.professional.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { barbershopId: "shop", status: "ACTIVE", permissionLevel: "BARBER" } }))
  })
})

describe("Cliente: concorrencia e retry limitado", () => {
  it.each(["40001", "40P01"])("only transient SQLSTATE %s retries the entire intention", async code => {
    let attempts = 0
    const result = await customerCreation(client, async () => {
      if (++attempts === 1) throw new Prisma.PrismaClientKnownRequestError("private", { code: "P2010", clientVersion: "6.6.0", meta: { code } })
      return "confirmed"
    })
    expect(result).toBe("confirmed"); expect(attempts).toBe(2)
  })
  it("an injected TransactionClient never retries an already aborted transaction", async () => {
    const nested = new Proxy(client, { get(target, key) { return key === "$transaction" ? undefined : Reflect.get(target, key) } })
    let attempts = 0
    await expect(customerCreation(nested, async () => { attempts++; throw new Prisma.PrismaClientKnownRequestError("private", { code: "P2034", clientVersion: "6.6.0" }) })).rejects.toMatchObject({ code: "P2034" })
    expect(attempts).toBe(1)
  })
  const serialization = () => new Prisma.PrismaClientKnownRequestError("private", { code: "P2034", clientVersion: "6.6.0" })
  it("retries the complete same idempotent intent after serialization, never a nested aborted tx", async () => {
    db.$transaction.mockRejectedValueOnce(serialization())
    const result = await services().create(owner, "serialized-intent", input())
    expect(result.body).toMatchObject({ code: "CLI-000001" })
    expect(db.barbershopCustomer.create).toHaveBeenCalledOnce()
    expect(db.checkoutIdempotency.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ key: "serialized-intent" }) }))
    expect(db.$transaction.mock.calls.every(([, options]) => (options as { isolationLevel: string }).isolationLevel === "Serializable")).toBe(true)
  })
  it("concurrent calls preserve persistence-allocated sequential codes and tenant-independent numbering", async () => {
    db.barbershopCustomer.create.mockResolvedValueOnce(row(1)).mockResolvedValueOnce(row(2))
    const [one, two] = await Promise.all([services().create(owner, "one", input()), services().create(owner, "two", { ...input(), phone: "66999991235" })])
    expect([one.body, two.body]).toEqual([expect.objectContaining({ code: "CLI-000001" }), expect.objectContaining({ code: "CLI-000002" })])
    db.barbershopCustomer.create.mockResolvedValue(row(1))
    const other = { ...owner, barbershopId: "other", session: { ...owner.session, barbershopId: "other" } }
    expect((await services().create(other, "one", input())).body).toMatchObject({ code: "CLI-000001" })
  })
  it("never retries unique phone failures and stops at three transient attempts", async () => {
    db.barbershopCustomer.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("private", { code: "P2002", clientVersion: "6.6.0" }))
    await expect(services().create(owner, "phone", input())).rejects.toMatchObject({ code: "P2002" })
    expect(db.barbershopCustomer.create).toHaveBeenCalledOnce()
    db.$transaction.mockRejectedValue(serialization())
    const before = db.$transaction.mock.calls.length
    await expect(services().create(owner, "limited", input())).rejects.toMatchObject({ code: "P2034" })
    // Each mutation also probes its idempotency winner once before returning 409.
    expect(db.$transaction.mock.calls.length - before).toBe(6)
  })
})
