import { beforeEach, describe, expect, it, vi } from "vitest"
import { getSession } from "@/lib/auth/session"
import { owner } from "../setup/agenda"
const mocks = vi.hoisted(() => ({ inheritCalendar: vi.fn() }))
vi.mock("@/lib/agenda/production", () => mocks)
vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn() }))
import { POST } from "@/app/api/agenda/calendars/professionals/[id]/inherit/route"
const body = { expectedRevision: 1, expectedShopRevision: 1, reason: "Seguir geral" }
const request = (payload: unknown = body) => new Request("http://localhost/api/agenda/calendars/professionals/pro/inherit", { method: "POST", headers: { "Idempotency-Key": "key" }, body: JSON.stringify(payload) })
const params = { params: Promise.resolve({ id: "pro" }) }
beforeEach(() => { mocks.inheritCalendar.mockReset().mockResolvedValue({ status: 200, body: { inherited: true } }); vi.mocked(getSession).mockResolvedValue(owner.session) })
describe("Inheritance endpoint authorization", () => {
  it("401 without session", async () => { vi.mocked(getSession).mockResolvedValue(null); expect((await POST(request(), params)).status).toBe(401); expect(mocks.inheritCalendar).not.toHaveBeenCalled() })
  it.each(["ASSISTANT", "BARBER"] as const)("403 for %s before body parsing", async tenantRole => { vi.mocked(getSession).mockResolvedValue({ ...owner.session, tenantRole }); expect((await POST(new Request("http://localhost", { method: "POST", body: "malformed" }), params)).status).toBe(403); expect(mocks.inheritCalendar).not.toHaveBeenCalled() })
  it("owner context and idempotency come from session/header; only target professional comes from route", async () => { const result = await POST(request(), params); expect(result.status).toBe(200); expect(mocks.inheritCalendar).toHaveBeenCalledWith(owner, "key", "pro", body); expect(result.headers.get("Cache-Control")).toBe("private, no-store") })
  it.each(["barbershopId", "actorId", "tenantRole"])("rejects injected %s", async key => { expect((await POST(request({ ...body, [key]: "fake" }), params)).status).toBe(400); expect(mocks.inheritCalendar).not.toHaveBeenCalled() })
})
