import { beforeEach, describe, expect, it, vi } from "vitest"
import { getSession } from "@/lib/auth/session"
import { previewAppointment } from "@/lib/agenda/production"
import { POST } from "@/app/api/agenda/appointments/preview/route"
import { input, owner, postgres } from "../setup/agenda"
vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn() }))
vi.mock("@/lib/agenda/production", () => ({ previewAppointment: vi.fn() }))
const value = { mode: "CREATE", professionalId: input.professionalId, date: input.date, time: input.time, customer: input.customer, items: input.items }
const request = (body: unknown = value) => new Request("http://localhost/api/agenda/appointments/preview", { method: "POST", body: JSON.stringify(body) })
beforeEach(() => { vi.mocked(getSession).mockResolvedValue(owner.session); vi.mocked(previewAppointment).mockResolvedValue({ status: 200, body: { available: true } } as Awaited<ReturnType<typeof previewAppointment>>) })
describe("Agenda preview handler", () => {
  it("401 without session", async () => { vi.mocked(getSession).mockResolvedValue(null); expect((await POST(request())).status).toBe(401); expect(previewAppointment).not.toHaveBeenCalled() })
  it("uses only session context, requires no idempotency and returns no-store", async () => { const response = await POST(request()); expect(response.status).toBe(200); expect(response.headers.get("Cache-Control")).toBe("private, no-store"); expect(previewAppointment).toHaveBeenCalledWith(owner, value) })
  it.each(["barbershopId", "role", "priceCents", "durationMinutes"])("rejects injected %s", async field => { expect((await POST(request({ ...value, [field]: "forged" }))).status).toBe(400); expect(previewAppointment).not.toHaveBeenCalled() })
  it("rejects barber edit at handler as well as domain", async () => { vi.mocked(getSession).mockResolvedValue({ ...owner.session, tenantRole: "BARBER" }); expect((await POST(request({ ...value, mode: "EDIT", appointmentId: "appointment", expectedVersion: 0 }))).status).toBe(403); expect(previewAppointment).not.toHaveBeenCalled() })
  it("limits composition and body size", async () => { expect((await POST(request({ ...value, items: Array.from({ length: 51 }, () => input.items[0]) }))).status).toBe(400); expect((await POST(new Request("http://localhost", { method: "POST", body: "x".repeat(65537) }))).status).toBe(413) })
  it.each(["23514", "23P01"])("safe conflict %s", async code => { vi.mocked(previewAppointment).mockRejectedValue(postgres(code)); const response = await POST(request()); expect(response.status).toBe(409); expect(JSON.stringify(await response.json())).not.toMatch(/private|SQL|constraint/) })
})
