import { beforeEach, expect, it, vi } from "vitest"
import { Prisma } from "@prisma/client"
import { getSession } from "@/lib/auth/session"
import { POST, GET } from "@/app/api/customers/route"
import { PATCH } from "@/app/api/customers/[id]/route"
import { POST as SEARCH } from "@/app/api/customers/search/route"
import { db, owner, role, setupCheckout } from "../setup/checkout"
vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn() }))
const session = vi.mocked(getSession)
const date = new Date("2026-11-24T12:00:00Z")
const customer = { codeNumber: 1, cpf: null, preferredProfessionalId: null, preferredProfessional: null, marketingConsent: false, id: "customer", name: "Cliente teste", phone: "66999991234", email: null, birthDate: null, internalNotes: null, status: "ACTIVE", createdAt: date, updatedAt: date, customerAccount: null }
const request = (body: unknown, method = "POST") => new Request("http://localhost/api/customers", { method, headers: { "Content-Type": "application/json", "Idempotency-Key": "customer-registration" }, body: JSON.stringify(body) })
const input = { name: "Cliente teste", phone: "66999991234" }
beforeEach(() => { setupCheckout(); session.mockResolvedValue(owner.session); db.barbershopCustomer.create.mockResolvedValue(customer); db.barbershopCustomer.findFirst.mockResolvedValue(customer); db.barbershopCustomer.update.mockResolvedValue(customer) })
it("real registration calls transactional service, returns relationship date and no credentials", async () => {
  const response = await POST(request(input)), body = await response.json()
  expect(response.status).toBe(201); expect(body.createdAt).toBe(date.toISOString())
  expect(body).not.toHaveProperty("customerAccountId"); expect(body).not.toHaveProperty("passwordHash")
  expect(db.barbershopCustomer.create).toHaveBeenCalledOnce()
  expect(response.headers.get("cache-control")).toContain("no-store")
})
it("no session is 401; barber is 403", async () => {
  session.mockResolvedValue(null); expect((await POST(request(input))).status).toBe(401)
  session.mockResolvedValue(role("BARBER").session); expect((await GET(new Request("http://localhost/api/customers"))).status).toBe(403)
  expect(db.barbershopCustomer.create).not.toHaveBeenCalled()
})
it.each([{ ...input, createdAt: date.toISOString() }, { ...input, customerAccountId: "account" }, { ...input, phone: "123" }, { ...input, barbershopId: "foreign" }])("invalid body never writes", async body => {
  expect((await POST(request(body))).status).toBe(400); expect(db.$transaction).not.toHaveBeenCalled()
})
it("duplicate phone gives a safe specific 409 including blocked profiles", async () => {
  db.barbershopCustomer.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("SECRET", { code: "P2002", clientVersion: "6.6.0", meta: { target: ["barbershopId", "phoneNormalized"] } }))
  const response = await POST(request(input)), text = await response.text()
  expect(response.status).toBe(409); expect(text).toContain("telefone"); expect(text).not.toContain("SECRET")
})
it("unexpected errors remain generic and do not expose internals", async () => {
  db.barbershopCustomer.create.mockRejectedValue(new Error("SECRET SQL"))
  const response = await POST(request(input)); expect(response.status).toBe(500)
  expect(await response.json()).toEqual({ message: "Erro interno do servidor." })
})
it("PATCH edits local data and preserves original date", async () => {
  const response = await PATCH(request({ name: "Outro nome", expectedUpdatedAt: date.toISOString() }, "PATCH"), { params: Promise.resolve({ id: "customer" }) })
  expect(response.status).toBe(200); expect((await response.json()).createdAt).toBe(date.toISOString())
  expect(db.barbershopCustomer.update).toHaveBeenCalledWith(expect.objectContaining({ data: { name: "Outro nome" } }))
})
it("private search uses JSON, returns masked CPF/code and never writes", async () => {
  const cpf = "52998224725"
  db.barbershopCustomer.findMany.mockResolvedValue([{ ...customer, cpf, codeNumber: 7 }])
  db.barbershopCustomer.count.mockResolvedValue(1)
  const response = await SEARCH(request({ query: cpf }))
  expect(response.status).toBe(200)
  const body = await response.json()
  expect(body.items[0]).toMatchObject({ code: "CLI-000007", cpfMasked: "***.***.***-25" })
  expect(JSON.stringify(body).includes(cpf)).toBe(false)
  expect(db.barbershopCustomer.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ barbershopId: "shop" }) }))
  expect(db.barbershopCustomer.create).not.toHaveBeenCalled(); expect(db.checkoutAuditEvent.create).not.toHaveBeenCalled()
  expect(response.headers.get("cache-control")).toContain("no-store")
})
it("sensitive search authorization and strict validation preserve safe public errors", async () => {
  expect((await SEARCH(request({ query: "Cliente", barbershopId: "foreign" }))).status).toBe(400)
  session.mockResolvedValue(role("BARBER").session)
  expect((await SEARCH(request({ query: "Cliente" }))).status).toBe(403)
  expect(db.barbershopCustomer.findMany).not.toHaveBeenCalled()
})
