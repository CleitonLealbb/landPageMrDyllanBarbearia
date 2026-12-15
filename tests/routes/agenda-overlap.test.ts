import { beforeEach, describe, expect, it, vi } from "vitest"
import { getSession } from "@/lib/auth/session"
import { createAppointment, editAppointment, previewAppointment } from "@/lib/agenda/production"
import { POST } from "@/app/api/agenda/appointments/route"
import { PATCH } from "@/app/api/agenda/appointments/[id]/route"
import { POST as preview } from "@/app/api/agenda/appointments/preview/route"
import { owner, input } from "../setup/agenda"
vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn() }))
vi.mock("@/lib/agenda/production", () => ({ createAppointment: vi.fn(), editAppointment: vi.fn(), previewAppointment: vi.fn() }))
const authorized = { ...input, allowOverlap: true, overlapToken: "a".repeat(64), overlapReason: "Cliente avisado sobre espera" }
const request = (value: unknown) => new Request("http://localhost/api/agenda/appointments", { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": "overlap-intent" }, body: JSON.stringify(value) })
beforeEach(() => {
  vi.mocked(getSession).mockResolvedValue(owner.session)
  vi.mocked(createAppointment).mockResolvedValue({ status: 201, body: { id: "new" } })
})
describe("Agenda overlap handler boundary", () => {
  it.each(["ASSISTANT", "BARBER"] as const)("%s cannot forward an override to the service", async role => {
    vi.mocked(getSession).mockResolvedValue({ ...owner.session, tenantRole: role })
    expect((await POST(request(authorized))).status).toBe(403)
    const { origin: _origin, expectedVersion: _v, ...proposal } = authorized; void _origin; void _v
    expect((await preview(request({ ...proposal, mode: "CREATE" }))).status).toBe(403)
    expect((await PATCH(request({ ...proposal, expectedVersion: 0, reason: "reason" }), { params: Promise.resolve({ id: "appointment" }) })).status).toBe(403)
    expect(createAppointment).not.toHaveBeenCalled(); expect(editAppointment).not.toHaveBeenCalled(); expect(previewAppointment).not.toHaveBeenCalled()
  })
  it("forwards an owner intention with session identity, never frontend authorization JSON", async () => {
    expect((await POST(request(authorized))).status).toBe(201)
    expect(createAppointment).toHaveBeenCalledWith(owner, "overlap-intent", authorized)
    expect((await POST(request({ ...authorized, overlapAuthorization: { actorId: "forged" } }))).status).toBe(400)
    expect(createAppointment).toHaveBeenCalledOnce()
  })
  it("conference is mandatory but a typed reason is not", async () => {
    const { overlapReason: _reason, ...withoutReason } = authorized; void _reason
    expect((await POST(request(withoutReason))).status).toBe(201)
    expect((await POST(request({ ...withoutReason, overlapToken: undefined }))).status).toBe(400)
    expect(createAppointment).toHaveBeenCalledOnce()
  })
})
