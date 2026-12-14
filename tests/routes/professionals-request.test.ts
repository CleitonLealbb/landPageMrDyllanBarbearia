import { Prisma } from "@prisma/client"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { prismaMock as db } from "../setup/prisma-mock"
import { ownerSession } from "../setup/session-fixtures"
import * as management from "@/lib/professionals/management"
import { professionalApiMessage, professionalJsonRequest } from "@/features/professionals/team"
const auth = vi.hoisted(() => ({ session: vi.fn(), shop: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ getSession: auth.session, getCurrentBarbershop: auth.shop }))
import { POST } from "@/app/api/professionals/route"

const payload = { name: "Fixture privada", email: "private@example.invalid", role: "Barbeiro Proprietário", permissionLevel: "ASSISTANT", commission: 40, specialties: ["Corte", "Barba"], photoUrl: "" }
const row = { id: "fixture-profile", ...payload, email: null, permissionLevel: "BARBER", status: "ACTIVE", membership: { user: { email: payload.email } } }
const url = "http://localhost/api/professionals"
function formRequest(patch: Record<string, string | undefined> = {}) {
  const form = new FormData()
  const fields = { name: payload.name, email: payload.email, role: payload.role, permissionLevel: payload.permissionLevel, commission: "40", specialties: JSON.stringify(payload.specialties), photoUrl: "", ...patch }
  for (const [name, value] of Object.entries(fields)) if (value !== undefined) form.append(name, value)
  return new Request(url, { method: "POST", body: form })
}
const log = () => JSON.parse(vi.mocked(console.error).mock.calls[0][1] as string)
const known = (code: string, state?: string) => new Prisma.PrismaClientKnownRequestError("SECRET SQL private@example.invalid", { code, clientVersion: "6.6.0", meta: state ? { code: state, message: "SECRET" } : undefined })
beforeEach(() => {
  auth.session.mockResolvedValue(ownerSession); auth.shop.mockResolvedValue({ id: ownerSession.barbershopId })
  db.barbershopUser.findFirst.mockImplementation(async (...args: unknown[]) => (args[0] as { where: { user?: unknown } }).where.user ? { userId: ownerSession.userId } : { id: "membership" })
  db.professional.findFirst.mockResolvedValue(null); db.professional.create.mockResolvedValue(row)
  db.$transaction.mockImplementation(async (...args: unknown[]) => (args[0] as (tx: Prisma.TransactionClient) => Promise<unknown>)(db as unknown as Prisma.TransactionClient))
  vi.spyOn(management, "createProfessional")
  vi.spyOn(console, "error").mockImplementation(() => {})
})

describe("Professional POST: native request transport and sanitized diagnosis", () => {
  it("uses exactly the JSON request builder called by the interface, never formData, and invokes the real management service", async () => {
    const req = new Request(url, professionalJsonRequest("POST", { ...payload, commission: Number("40") }))
    const formData = vi.spyOn(req, "formData").mockRejectedValue(new Error("JSON must not use formData"))
    expect(req.headers.get("content-type")).toBe("application/json")
    const response = await POST(req)
    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({ identityType: "LINKED_USER", permissionLevel: "BARBER" })
    expect(formData).not.toHaveBeenCalled()
    expect(management.createProfessional).toHaveBeenCalledExactlyOnceWith(db, ownerSession, payload, expect.any(Function))
    expect(db.professional.create).toHaveBeenCalledOnce()
    expect(db.user.create).not.toHaveBeenCalled(); expect(db.user.update).not.toHaveBeenCalled()
    expect(console.error).not.toHaveBeenCalled()
  })
  it.each([undefined, "", "https://images.example.invalid/profile.jpg"])("accepts native FormData, commission text, JSON specialties and photo URL %s", async photoUrl => {
    const req = formRequest({ photoUrl }), json = vi.spyOn(req, "json").mockRejectedValue(new Error("Multipart must not use json"))
    expect(req.headers.get("content-type")).toMatch(/^multipart\/form-data; boundary=/)
    expect((await POST(req)).status).toBe(201)
    expect(json).not.toHaveBeenCalled()
    expect(management.createProfessional).toHaveBeenCalledOnce()
    expect(db.professional.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ userId: ownerSession.userId, permissionLevel: "BARBER", role: "Barbeiro Proprietário", commission: 40, specialties: ["Corte", "Barba"], photoUrl: photoUrl || null }) }))
  })
  it.each(["", "-1", "101", "4.5", "NaN", "1e2"])("rejects invalid multipart commission %s before invoking management or any transaction", async commission => {
    const response = await POST(formRequest({ commission }))
    expect(response.status).toBe(400)
    expect(management.createProfessional).not.toHaveBeenCalled()
    expect(db.$transaction).not.toHaveBeenCalled(); expect(db.professional.create).not.toHaveBeenCalled()
    expect(log()).toMatchObject({ stage: "validate", phase: "validation", kind: "ZodError", invalidFields: ["commission"], contentType: "multipart/form-data" })
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("boundary")
  })
  it("does not coerce invalid JSON commission text and logs only its field name", async () => {
    const response = await POST(new Request(url, professionalJsonRequest("POST", { ...payload, commission: "private text" })))
    expect(response.status).toBe(400)
    expect(log()).toMatchObject({ invalidFields: ["commission"], contentType: "application/json" })
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/private text|private@example|Fixture/)
    expect(management.createProfessional).not.toHaveBeenCalled(); expect(db.professional.create).not.toHaveBeenCalled()
  })
  it.each([
    [new Request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" }), "parse_json"],
    [new Request(url, { method: "POST", headers: { "Content-Type": "multipart/form-data" }, body: "broken" }), "parse_form"],
    [new Request(url, { method: "POST", headers: { "Content-Type": "text/plain" }, body: "SECRET" }), "parse_body"],
  ])("rejects malformed bodies with 400, without treating the parser failure as an internal error", async (req, stage) => {
    const response = await POST(req)
    expect(response.status).toBe(400); expect(log().stage).toBe(stage)
    expect(management.createProfessional).not.toHaveBeenCalled(); expect(db.$transaction).not.toHaveBeenCalled()
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/SECRET|broken/)
  })
  it("rejects malformed specialties instead of silently changing their composition", async () => {
    expect((await POST(formRequest({ specialties: "not JSON" }))).status).toBe(400)
    expect(log()).toMatchObject({ stage: "parse_form", invalidFields: ["specialties"] })
    expect(management.createProfessional).not.toHaveBeenCalled()
  })
  it("keeps images on the existing upload/photoUrl contract and never persists File names or contents", async () => {
    const form = new FormData()
    form.append("photoUrl", new Blob(["PRIVATE IMAGE"], { type: "image/png" }), "private-file.png")
    expect((await POST(new Request(url, { method: "POST", body: form }))).status).toBe(400)
    expect(log().invalidFields).toEqual(["photoUrl"])
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/PRIVATE IMAGE|private-file/)
    expect(db.professional.create).not.toHaveBeenCalled()
  })
  it("preserves the specific 409 for a linked profile", async () => {
    db.professional.findFirst.mockResolvedValueOnce({ id: "already-linked" })
    const response = await POST(formRequest())
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ message: "Este usuário já possui um perfil profissional." })
    expect(db.professional.create).not.toHaveBeenCalled()
  })
  it("identifies a transaction-opening error when no INSERT could have executed", async () => {
    db.$transaction.mockRejectedValue(known("P2028"))
    const response = await POST(formRequest())
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ message: "Erro interno do servidor." })
    expect(log()).toMatchObject({ stage: "transaction", phase: "transaction", kind: "PrismaClientKnownRequestError", prismaCode: "P2028", sqlstate: null })
    expect(db.professional.create).not.toHaveBeenCalled()
    expect(console.error).toHaveBeenCalledOnce()
  })
  it.each(["resolve_identity", "check_link", "check_duplicate"] as const)("distinguishes pre-write Prisma failure at %s", async stage => {
    if (stage === "resolve_identity") db.barbershopUser.findFirst.mockImplementation(async (...args: unknown[]) => { if ((args[0] as { where: { user?: unknown } }).where.user) throw known("P2010", "42703"); return { id: "membership" } })
    else {
      if (stage === "check_duplicate") db.professional.findFirst.mockResolvedValueOnce(null)
      db.professional.findFirst.mockRejectedValueOnce(known("P2010", "42703"))
    }
    const response = await POST(formRequest())
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ message: "Erro interno do servidor." })
    expect(log()).toMatchObject({ stage, kind: "PrismaClientKnownRequestError", prismaCode: "P2010", sqlstate: "42703", metaCode: "42703" })
    expect(console.error).toHaveBeenCalledOnce()
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/SECRET|private@example|fixture-profile|boundary|SELECT|INSERT|stack/)
    expect(db.professional.create).not.toHaveBeenCalled()
  })
  it("records the original uniqueness error before translating it to a safe 409", async () => {
    db.professional.create.mockRejectedValue(known("P2002"))
    const response = await POST(formRequest())
    expect(response.status).toBe(409)
    expect(log()).toMatchObject({ stage: "create_professional", kind: "PrismaClientKnownRequestError", prismaCode: "P2002" })
    expect(console.error).toHaveBeenCalledOnce()
  })
  it("returns 500 only with a generic public message for an unexpected failure", async () => {
    db.professional.findFirst.mockRejectedValue(new Error("SECRET SQL private@example.invalid"))
    const response = await POST(new Request(url, professionalJsonRequest("POST", payload)))
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ message: "Erro interno do servidor." })
    expect(log()).toMatchObject({ stage: "check_link", kind: "Error", prismaCode: null, sqlstate: null })
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/SECRET|SQL|private@example/)
  })
  it.each([400, 403, 404, 409, 500])("preserves the API message for status %s in the shared interface presenter", status => {
    const message = status === 500 ? "Erro interno do servidor." : "Mensagem funcional segura."
    expect(professionalApiMessage({ message })).toBe(message)
    expect(professionalApiMessage(null)).toBe("Não foi possível concluir o cadastro.")
  })
})
