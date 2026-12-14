import { beforeEach, describe, expect, it, vi } from "vitest"
import { getSession } from "@/lib/auth/session"
import { owner } from "../setup/agenda"
const mocks = vi.hoisted(() => ({ listCalendars: vi.fn(), readCalendar: vi.fn(), createCalendar: vi.fn(), publishCalendar: vi.fn() }))
vi.mock("@/lib/agenda/production", () => mocks)
vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn() }))
import { GET, POST } from "@/app/api/agenda/calendars/route"
import * as item from "@/app/api/agenda/calendars/[id]/route"
import * as publish from "@/app/api/agenda/calendars/[id]/publish/route"
const body = { scope: "SHOP", date: "2090-01-01", time: "00:00", reason: "Hours", week: Array.from({ length: 7 }, (_, weekday) => ({ weekday, windows: [] })), exceptions: [] }
const routes = [{ name: "listCalendars", handler: GET, method: "GET", payload: undefined }, { name: "readCalendar", handler: item.GET, method: "GET", payload: undefined }, { name: "createCalendar", handler: POST, method: "POST", payload: body }, { name: "publishCalendar", handler: publish.POST, method: "POST", payload: { expectedRevision: 0, reason: "Publish", acknowledgeImpact: true } }]
const request = (r: typeof routes[number]) => new Request("http://localhost/api/agenda/calendars", { method: r.method, ...(r.payload ? { body: JSON.stringify(r.payload), headers: { "Idempotency-Key": "key" } } : {}) })
beforeEach(() => { vi.mocked(getSession).mockResolvedValue(owner.session); for (const mock of Object.values(mocks)) mock.mockResolvedValue({ status: 200, body: { items: [] } }) })
describe("Calendar administrative endpoints", () => {
  it.each(routes)("$name no session is 401", async r => { vi.mocked(getSession).mockResolvedValue(null); expect((await r.handler(request(r), { params: Promise.resolve({ id: "calendar" }) })).status).toBe(401) })
  it.each(routes.flatMap(r => ["ASSISTANT", "BARBER"].map(role => ({ ...r, role }))))("$name rejects $role", async r => { vi.mocked(getSession).mockResolvedValue({ ...owner.session, tenantRole: r.role as "BARBER" }); expect((await r.handler(request(r), { params: Promise.resolve({ id: "calendar" }) })).status).toBe(403); expect(mocks[r.name as keyof typeof mocks]).not.toHaveBeenCalled() })
  it.each(routes)("$name owner context comes only from session", async r => { const response = await r.handler(request(r), { params: Promise.resolve({ id: "calendar" }) }); expect(response.status).toBe(200); expect(response.headers.get("Cache-Control")).toBe("private, no-store"); expect(mocks[r.name as keyof typeof mocks].mock.calls[0][0]).toEqual(owner) })
  it("rejects injected tenant and requires idempotency", async () => {
    expect((await POST(new Request("http://localhost", { method: "POST", headers: { "Idempotency-Key": "key" }, body: JSON.stringify({ ...body, barbershopId: "foreign" }) }))).status).toBe(400)
    expect((await POST(new Request("http://localhost", { method: "POST", body: JSON.stringify(body) }))).status).toBe(400)
  })
  it.each(["BARBER", "ASSISTANT"] as const)("%s rejected before parsing body/id/query", async role => {
    vi.mocked(getSession).mockResolvedValue({ ...owner.session, tenantRole: role })
    expect((await POST(new Request("http://localhost", { method: "POST", body: "malformed" }))).status).toBe(403)
    expect((await item.GET(new Request("http://localhost"), { params: Promise.resolve({ id: "" }) })).status).toBe(403)
    expect((await GET(new Request("http://localhost?page=invalid"))).status).toBe(403)
  })
})
