import { Prisma, type PrismaClient } from "@prisma/client"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { createProfessional, professionalIdentity, requireProfessionalOwner, teamSummary, validateProfessionalInput } from "@/lib/professionals/management"
import { z, ZodError } from "zod"
import { prismaMock as db } from "../setup/prisma-mock"
import { ownerSession } from "../setup/session-fixtures"

const input = { name: " Proprietário ", email: " OWNER@EXAMPLE.TEST ", role: "Barbeiro Proprietário", permissionLevel: "ASSISTANT", commission: 45, specialties: [" Corte "], photoUrl: "https://example.test/photo.jpg" }
const dto = { id: "profile", name: "Proprietário", email: null, role: input.role, permissionLevel: "BARBER", commission: 45, specialties: ["Corte"], photoUrl: input.photoUrl, status: "ACTIVE", membership: { user: { email: "owner@example.test" } } }
const client = db as unknown as PrismaClient
beforeEach(() => {
  db.$transaction.mockImplementation(async (...args: unknown[]) => (args[0] as (tx: Prisma.TransactionClient) => Promise<unknown>)(db as unknown as Prisma.TransactionClient))
  db.barbershopUser.findFirst.mockImplementation(async (...args: unknown[]) => {
    const { where } = args[0] as { where: { user?: unknown } }
    return where.user ? { userId: ownerSession.userId } : { id: "owner-membership" }
  })
  db.professional.findFirst.mockResolvedValue(null)
  db.professional.create.mockResolvedValue(dto)
})

describe("Professional creation with existing tenant User", () => {
  it("reproduces the original empty-photo TypeError in the previous refinement, without Prisma", () => {
    const previousPhoto = z.union([z.url().refine(value => ["https:", "http:"].includes(new URL(value).protocol)), z.literal("")]).optional()
    expect(() => previousPhoto.parse("")).toThrow(TypeError)
    expect(() => validateProfessionalInput({ ...input, photoUrl: "" })).not.toThrow()
  })
  it.each([undefined, "", "https://example.test/photo.jpg"])("accepts the real optional photo payload %s", photoUrl => {
    expect(validateProfessionalInput({ ...input, photoUrl }).photoUrl).toBe(photoUrl)
  })
  it.each(["not a URL", "javascript:alert(1)", "file:///private.png"])("invalid photo %s produces a validation error, never a TypeError", photoUrl => {
    expect(() => validateProfessionalInput({ ...input, photoUrl })).toThrow(ZodError)
  })
  it("creates only Professional, reuses identity and preserves membership and submitted fields", async () => {
    const result = await createProfessional(client, ownerSession, input)
    expect(result.invitation).toBeNull()
    expect(result.professional).toEqual(dto)
    expect(db.professional.create).toHaveBeenCalledExactlyOnceWith({ data: { name: "Proprietário", barbershopId: ownerSession.barbershopId, userId: ownerSession.userId, email: null, role: input.role, permissionLevel: "BARBER", commission: 45, specialties: ["Corte"], photoUrl: input.photoUrl, status: "ACTIVE" }, select: expect.any(Object) })
    expect(db.user.create).not.toHaveBeenCalled(); expect(db.user.update).not.toHaveBeenCalled()
    expect(db.user.findUnique).not.toHaveBeenCalled()
    expect(db.professional.create.mock.calls[0][0]).not.toHaveProperty("data.password")
    expect(db.professional.create.mock.calls[0][0]).not.toHaveProperty("data.inviteToken")
    expect(db.barbershopUser.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { barbershopId: ownerSession.barbershopId, user: { email: { equals: "owner@example.test", mode: "insensitive" } } } }))
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable", maxWait: 5000, timeout: 10000 })
  })
  it("never escapes to root delegates while in the transaction", async () => {
    const root = { $transaction: vi.fn(async (work: (tx: Prisma.TransactionClient) => Promise<unknown>) => work(db as unknown as Prisma.TransactionClient)) }
    await createProfessional(root as unknown as PrismaClient, ownerSession, input)
    expect(root.$transaction).toHaveBeenCalledOnce()
    expect(db.professional.create).toHaveBeenCalledOnce()
  })
  it("returns the specific 409 when already linked without creating anything", async () => {
    db.professional.findFirst.mockResolvedValueOnce({ id: "existing" })
    await expect(createProfessional(client, ownerSession, input)).rejects.toMatchObject({ status: 409, message: "Este usuário já possui um perfil profissional." })
    expect(db.professional.create).not.toHaveBeenCalled(); expect(db.user.create).not.toHaveBeenCalled()
  })
  it("rejects an existing professional identity even with a different displayed name", async () => {
    db.professional.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "duplicate-email" })
    await expect(createProfessional(client, ownerSession, { ...input, name: "Outro nome" })).rejects.toMatchObject({ status: 409 })
    expect(db.professional.create).not.toHaveBeenCalled()
  })
  it("does not link a global User lacking tenant membership or disclose its identity", async () => {
    db.barbershopUser.findFirst.mockResolvedValueOnce({ id: "membership" }).mockResolvedValueOnce(null)
    db.user.findUnique.mockResolvedValue({ id: "foreign-private" })
    await expect(createProfessional(client, ownerSession, input)).rejects.toMatchObject({ status: 409, message: "Nao foi possivel criar o profissional com esse e-mail." })
    expect(db.professional.create).not.toHaveBeenCalled()
    expect(db.user.create).not.toHaveBeenCalled()
  })
  it("continues normal independent creation with a pending invitation", async () => {
    db.barbershopUser.findFirst.mockResolvedValueOnce({ id: "membership" }).mockResolvedValueOnce(null)
    db.user.findUnique.mockResolvedValue(null)
    const result = await createProfessional(client, ownerSession, { ...input, role: "Barber", permissionLevel: "ASSISTANT" })
    expect(result.invitation?.token).toMatch(/^[a-f0-9]{64}$/)
    expect(db.professional.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ email: "owner@example.test", status: "PENDING", permissionLevel: "ASSISTANT", inviteExpires: expect.any(Date) }) }))
    expect(db.professional.create.mock.calls[0][0]).not.toHaveProperty("data.userId")
    expect(db.user.create).not.toHaveBeenCalled()
  })
  it("revalidates the owner membership inside the transaction", async () => {
    db.barbershopUser.findFirst.mockResolvedValueOnce(null)
    await expect(createProfessional(client, ownerSession, input)).rejects.toMatchObject({ status: 403 })
    expect(db.professional.create).not.toHaveBeenCalled()
  })
  it.each([null, { ...ownerSession, tenantRole: "ASSISTANT" }, { ...ownerSession, tenantRole: "BARBER" }] as const)("does not trust forged or insufficient actor roles", async actor => {
    await expect(createProfessional(client, actor, input)).rejects.toHaveProperty("status", actor ? 403 : 401)
    expect(db.$transaction).not.toHaveBeenCalled()
  })
  it.each([{ commission: -1 }, { commission: 101 }, { commission: 1.5 }, { commission: NaN }, { commission: "40" }, { email: "invalid" }, { name: " " }, { specialties: [] }, { specialties: [""] }, { permissionLevel: "BARBERSHOP_OWNER" }, { photoUrl: "javascript:alert(1)" }, { userId: "forged" }])("rejects invalid input before any transaction: %j", async patch => {
    await expect(createProfessional(client, ownerSession, { ...input, ...patch })).rejects.toBeDefined()
    expect(db.$transaction).not.toHaveBeenCalled(); expect(db.professional.create).not.toHaveBeenCalled()
  })
  it.each(["P2002", "P2034"])("translates expected %s conflicts without exposing internal metadata", async code => {
    db.professional.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("private SQL", { code, clientVersion: "6.6.0" }))
    await expect(createProfessional(client, ownerSession, input)).rejects.toMatchObject({ status: 409, message: expect.not.stringContaining("private") })
  })
  it("models simultaneous inserts under the existing composite uniqueness: at most one wins", async () => {
    // Offline constraint simulation, not a claim of real PostgreSQL execution.
    const persisted = new Set<string>()
    db.professional.create.mockImplementation(async (...args: unknown[]) => {
      const { data } = args[0] as { data: { barbershopId: string; userId: string } }
      const key = `${data.barbershopId}:${data.userId}`
      if (persisted.has(key)) throw new Prisma.PrismaClientKnownRequestError("unique", { code: "P2002", clientVersion: "6.6.0" })
      persisted.add(key)
      return dto
    })
    const results = await Promise.allSettled([createProfessional(client, ownerSession, input), createProfessional(client, ownerSession, input)])
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1)
    expect(results.find(result => result.status === "rejected")).toMatchObject({ reason: { status: 409 } })
    expect(persisted.size).toBe(1)
  })
  it("rolls back provisional writes when the transaction fails and performs no outside writes", async () => {
    const committed: unknown[] = [], failure = new Error("database failure")
    db.$transaction.mockImplementation(async (...args: unknown[]) => {
      const pending: unknown[] = []
      const tx = { barbershopUser: db.barbershopUser, user: db.user, professional: { ...db.professional, create: vi.fn(async (row: unknown) => { pending.push(row); throw failure }) } }
      const result = await (args[0] as (transactionDb: typeof tx) => Promise<unknown>)(tx)
      committed.push(...pending)
      return result
    })
    await expect(createProfessional(client, ownerSession, input)).rejects.toBe(failure)
    expect(committed).toEqual([])
    expect(db.professional.create).not.toHaveBeenCalled(); expect(db.user.update).not.toHaveBeenCalled()
  })
})

describe("Read-only professional identity and team metrics", () => {
  it("exposes only the possibility of linking, never internal User IDs", async () => {
    expect(await professionalIdentity(client, requireProfessionalOwner(ownerSession), input.email)).toEqual({ mode: "LINK_EXISTING" })
    db.professional.findFirst.mockResolvedValue({ id: "profile" })
    expect(await professionalIdentity(client, requireProfessionalOwner(ownerSession), input.email)).toEqual({ mode: "ALREADY_LINKED" })
    expect(db.user.findUnique).not.toHaveBeenCalled(); expect(db.professional.create).not.toHaveBeenCalled()
  })
  it("returns the same discovery response for absent and foreign accounts", async () => {
    db.barbershopUser.findFirst.mockResolvedValue(null)
    expect(await professionalIdentity(client, requireProfessionalOwner(ownerSession), "other@example.test")).toEqual({ mode: "INVITE" })
    expect(await professionalIdentity(client, requireProfessionalOwner(ownerSession), "absent@example.test")).toEqual({ mode: "INVITE" })
    expect(db.user.findUnique).not.toHaveBeenCalled()
  })
  it("reports actual totals, active rows and valid commission averages, without NPS", () => {
    expect(teamSummary([{ status: "ACTIVE", commission: 40 }, { status: "INACTIVE", commission: 20 }, { status: "PENDING", commission: 45 }])).toEqual({ total: 3, active: 1, averageCommission: 35 })
    expect(teamSummary([])).toEqual({ total: 0, active: 0, averageCommission: null })
    expect(teamSummary([{ status: "ACTIVE", commission: 0 }, { status: "INACTIVE", commission: NaN }, { status: "ACTIVE", commission: 101 }])).toEqual({ total: 3, active: 2, averageCommission: 0 })
  })
})
