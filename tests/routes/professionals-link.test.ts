import { Prisma } from "@prisma/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { prismaMock as db } from "../setup/prisma-mock"
import { ownerSession } from "../setup/session-fixtures"
const auth = vi.hoisted(() => ({ session: vi.fn(), shop: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ getSession: auth.session, getCurrentBarbershop: auth.shop }))
vi.mock("resend", () => ({ Resend: class { constructor() { throw new Error("No invitation for linked user") } } }))
import { GET, POST } from "@/app/api/professionals/route"
import { POST as identity } from "@/app/api/professionals/identity/route"
const body = { name: "Proprietário", email: " OWNER@EXAMPLE.TEST ", role: "Barbeiro Proprietário", permissionLevel: "ASSISTANT", commission: 40, specialties: ["Corte"] }
const row = { id: "profile", name: body.name, email: null, role: body.role, permissionLevel: "BARBER", commission: 40, specialties: ["Corte"], photoUrl: null, status: "ACTIVE", membership: { user: { email: "owner@example.test" } } }
const request = (payload: unknown = body) => new Request("http://localhost/api/professionals", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
beforeEach(() => {
  auth.session.mockResolvedValue(ownerSession); auth.shop.mockResolvedValue({ id: ownerSession.barbershopId })
  db.barbershopUser.findFirst.mockImplementation(async (...args: unknown[]) => (args[0] as { where: { user?: unknown } }).where.user ? { userId: ownerSession.userId } : { id: "membership" })
  db.$transaction.mockImplementation(async (...args: unknown[]) => (args[0] as (tx: Prisma.TransactionClient) => Promise<unknown>)(db as unknown as Prisma.TransactionClient))
  db.professional.findFirst.mockResolvedValue(null); db.professional.create.mockResolvedValue(row)
})
afterEach(() => vi.unstubAllEnvs())
describe("Professional linking and read contracts", () => {
  it("links an existing tenant User, returns a safe DTO and sends no invite even with an email provider", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-only")
    const response = await POST(request()), data = await response.json()
    expect(response.status).toBe(201)
    expect(data).toMatchObject({ identityType: "LINKED_USER", accessEmail: "owner@example.test", status: "ACTIVE", permissionLevel: "BARBER" })
    for (const field of ["userId", "membership", "password", "inviteToken", "sessionVersion"]) expect(data).not.toHaveProperty(field)
    expect(db.user.create).not.toHaveBeenCalled(); expect(db.user.update).not.toHaveBeenCalled()
  })
  it("does not replace the specific duplicate-link message with a generic UI conflict", async () => {
    db.professional.findFirst.mockResolvedValue({ id: "existing" })
    const response = await POST(request())
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ message: "Este usuário já possui um perfil profissional." })
    expect(db.professional.create).not.toHaveBeenCalled()
  })
  it("returns a generic, safe 409 for a foreign global User", async () => {
    db.barbershopUser.findFirst.mockImplementation(async (...args: unknown[]) => (args[0] as { where: { user?: unknown } }).where.user ? null : { id: "membership" })
    db.user.findUnique.mockResolvedValue({ id: "foreign" })
    const response = await POST(request())
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ message: "Nao foi possivel criar o profissional com esse e-mail." })
    expect(db.professional.create).not.toHaveBeenCalled()
  })
  it("maps a uniqueness race to 409 without leaking constraint information", async () => {
    db.professional.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("SQL constraint secret", { code: "P2002", clientVersion: "6.6.0" }))
    const response = await POST(request())
    expect(response.status).toBe(409)
    expect(JSON.stringify(await response.json())).not.toMatch(/SQL|constraint|secret|P2002/)
  })
  it.each([null, { ...ownerSession, tenantRole: "ASSISTANT" }, { ...ownerSession, tenantRole: "BARBER" }] as const)("restricts identity discovery to the authenticated owner", async session => {
    auth.session.mockResolvedValue(session)
    const response = await identity(request({ email: body.email, barbershopId: "foreign" }))
    expect(response.status).toBe(session ? 403 : 401)
    expect(db.barbershopUser.findFirst).not.toHaveBeenCalled(); expect(db.user.findUnique).not.toHaveBeenCalled()
  })
  it("uses normalized email and session tenant in read-only discovery with no raw User payload", async () => {
    const response = await identity(request({ email: body.email, barbershopId: "foreign", role: "SUPER_ADMIN" }))
    expect(await response.json()).toEqual({ mode: "LINK_EXISTING" })
    expect(response.headers.get("Cache-Control")).toBe("private, no-store")
    expect(db.barbershopUser.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { barbershopId: ownerSession.barbershopId, user: { email: { equals: "owner@example.test", mode: "insensitive" } } } }))
    expect(db.$transaction).not.toHaveBeenCalled(); expect(db.professional.create).not.toHaveBeenCalled()
  })
  it("keeps the existing array contract for catalogue consumers", async () => {
    db.professional.findMany.mockResolvedValue([row])
    const response = await GET()
    expect(Array.isArray(await response.json())).toBe(true)
  })
  it("returns list and real summary from the same tenant/search set", async () => {
    db.professional.findMany.mockResolvedValue([row, { ...row, id: "other", status: "INACTIVE", commission: 60 }])
    const response = await GET(new Request("http://localhost/api/professionals?summary=true&search=%20Corte%20&barbershopId=foreign"))
    const data = await response.json()
    expect(data.items).toHaveLength(2)
    expect(data.summary).toEqual({ total: 2, active: 1, averageCommission: 50 })
    expect(db.professional.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { barbershopId: ownerSession.barbershopId, OR: expect.arrayContaining([{ name: { contains: "Corte", mode: "insensitive" } }]) } }))
    expect(data.summary).not.toHaveProperty("nps")
  })
  it("returns zeros and no fabricated commission for an empty team", async () => {
    db.professional.findMany.mockResolvedValue([])
    const response = await GET(new Request("http://localhost/api/professionals?summary=true"))
    expect(await response.json()).toEqual({ items: [], summary: { total: 0, active: 0, averageCommission: null } })
  })
  it("rejects an invalid commission without entering a writing transaction", async () => {
    expect((await POST(request({ ...body, commission: 101 }))).status).toBe(400)
    expect(db.$transaction).not.toHaveBeenCalled(); expect(db.professional.create).not.toHaveBeenCalled()
  })
})
