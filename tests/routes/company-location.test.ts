import { beforeEach, describe, expect, it, vi } from "vitest"
import { getSession } from "@/lib/auth/session"
import { readCompanyLocation, previewCompanyLocation, saveCompanyLocation, resolveLocalTime } from "@/lib/agenda/production"
import { GET, PUT } from "@/app/api/company/location/route"
import { POST as preview } from "@/app/api/company/location/preview/route"
import { POST as localTime } from "@/app/api/agenda/local-time/route"
import { owner } from "../setup/checkout"
vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn() }))
vi.mock("@/lib/agenda/production", () => ({ readCompanyLocation: vi.fn(), previewCompanyLocation: vi.fn(), saveCompanyLocation: vi.fn(), resolveLocalTime: vi.fn() }))
const location = { city: "Cuiabá", region: "MT", country: "BR", address: "Rua do salão", operationalTimezone: "America/Cuiaba" }
const payload = { ...location, expectedImpact: "a".repeat(64), acknowledge: true }
const request = (body: unknown, method = "POST") => new Request("http://localhost/api/company/location", { method, headers: { "Idempotency-Key": "location-test" }, body: JSON.stringify(body) })
beforeEach(() => {
  vi.mocked(getSession).mockResolvedValue(owner.session)
  vi.mocked(readCompanyLocation).mockResolvedValue({ status: 200, body: { name: "Salão", timezone: "America/Cuiaba", address: "Rua", location: null, operationalTimezoneConfirmed: false } })
  vi.mocked(previewCompanyLocation).mockResolvedValue({ status: 200, body: {} } as Awaited<ReturnType<typeof previewCompanyLocation>>)
  vi.mocked(saveCompanyLocation).mockResolvedValue({ status: 200, body: { saved: true } })
  vi.mocked(resolveLocalTime).mockResolvedValue({ status: 200, body: { timezone: "America/Cuiaba", occurrences: [] } })
})
describe("Company location and civil-time handlers", () => {
  it("all routes require session", async () => {
    vi.mocked(getSession).mockResolvedValue(null)
    expect((await GET(new Request("http://localhost"))).status).toBe(401)
    expect((await preview(request(location))).status).toBe(401)
    expect((await PUT(request(payload, "PUT"))).status).toBe(401)
    expect((await localTime(request({ date: "2026-11-04", time: "09:00" }))).status).toBe(401)
  })
  it.each(["ASSISTANT", "BARBER"] as const)("%s cannot change or inspect company location", async tenantRole => {
    vi.mocked(getSession).mockResolvedValue({ ...owner.session, tenantRole })
    expect((await GET(new Request("http://localhost"))).status).toBe(403)
    expect((await preview(request(location))).status).toBe(403)
    expect((await PUT(request(payload, "PUT"))).status).toBe(403)
    expect(saveCompanyLocation).not.toHaveBeenCalled()
  })
  it("owner context and key come from authenticated handler, never client identity", async () => {
    const response = await PUT(request(payload, "PUT"))
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("private, no-store")
    expect(saveCompanyLocation).toHaveBeenCalledWith(owner, "location-test", payload)
    expect((await preview(request(location))).status).toBe(200)
    expect(previewCompanyLocation).toHaveBeenCalledWith(owner, location)
  })
  it.each(["barbershopId", "timezone", "role", "actorId", "operationalTimezoneConfirmed", "suggestedTimezone", "timezoneSelection"])("rejects injected %s", async field => {
    expect((await PUT(request({ ...payload, [field]: "forged" }, "PUT"))).status).toBe(400)
    expect((await preview(request({ ...location, [field]: "forged" }))).status).toBe(400)
    expect(saveCompanyLocation).not.toHaveBeenCalled()
  })
  it("requires explicit impact confirmation and idempotency", async () => {
    expect((await PUT(request({ ...payload, acknowledge: false }, "PUT"))).status).toBe(400)
    expect((await PUT(new Request("http://localhost", { method: "PUT", body: JSON.stringify(payload) }))).status).toBe(400)
    expect(saveCompanyLocation).not.toHaveBeenCalled()
  })
  it("civil-time resolution uses only tenant session and permits read-only roles", async () => {
    vi.mocked(getSession).mockResolvedValue({ ...owner.session, tenantRole: "BARBER" })
    const input = { date: "2026-11-01", time: "01:30" }
    expect((await localTime(request(input))).status).toBe(200)
    expect(resolveLocalTime).toHaveBeenCalledWith(expect.objectContaining({ barbershopId: "shop" }), input)
    expect((await localTime(request({ ...input, timezone: "America/New_York" }))).status).toBe(400)
  })
  it("unknown failures remain generic and do not expose address, SQL or provider internals", async () => {
    vi.mocked(saveCompanyLocation).mockRejectedValue(new Error("SECRET SQL private address"))
    const response = await PUT(request(payload, "PUT"))
    expect(response.status).toBe(500); expect(JSON.stringify(await response.json())).not.toMatch(/SECRET|SQL|address|stack/)
  })
})
