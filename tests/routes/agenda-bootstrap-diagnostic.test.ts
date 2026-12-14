import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Prisma } from "@prisma/client"
import { getSession } from "@/lib/auth/session"
import { bootstrapDiagnostic } from "@/lib/agenda/bootstrap-diagnostic"
import { client, db, entry, owner, setupAgenda } from "../setup/agenda"
import { knownError } from "../setup/checkout"

vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn() }))
vi.mock("@/lib/agenda/production", async () => {
  const { bootstrap } = await import("@/lib/agenda/queries")
  const { client } = await import("../setup/agenda")
  return { bootstrap: bootstrap.bind(null, client) }
})
import { GET } from "@/app/api/agenda/bootstrap/route"
import { bootstrap } from "@/lib/agenda/queries"

const request = (date = "2026-11-07") => new Request(`http://localhost/api/agenda/bootstrap?date=${date}`)
const logged = () => JSON.parse(vi.mocked(console.error).mock.calls[0][1] as string)
beforeEach(() => {
  setupAgenda()
  vi.mocked(getSession).mockResolvedValue(owner.session)
  vi.spyOn(console, "error").mockImplementation(() => {})
  db.barbershop.findFirst.mockResolvedValue({ timezone: "America/Sao_Paulo" })
  db.scheduleEntry.findMany.mockResolvedValue([])
  db.barbershopCustomer.findMany.mockResolvedValue([])
  db.scheduleCalendar.findMany.mockResolvedValue([{ id: "calendar", scope: "SHOP", professionalId: null, timezoneSnapshot: "America/Sao_Paulo", effectiveFrom: new Date("2026-01-01T03:00Z"), effectiveUntil: null, weeklyWindows: [0, 1, 2, 3, 4, 5, 6].map(weekday => ({ weekday, startMinute: 480, endMinute: 1200, validFrom: new Date("2026-01-01"), validUntil: null })), dateExceptions: [] }])
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe("Agenda bootstrap: temporary sanitized first-failure diagnostic", () => {
  it.each([
    ["services", () => db.service.findMany],
    ["packages", () => db.servicePackage.findMany],
    ["blocks", () => db.scheduleEntry.findMany],
    ["appointments", () => db.appointment.findMany],
  ] as const)("identifies parallel %s and preserves the generic public error", async (stage, mock) => {
    mock().mockRejectedValue(knownError("P2021"))
    const response = await GET(request())
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ message: "Erro interno do servidor." })
    expect(console.error).toHaveBeenCalledOnce()
    expect(logged()).toEqual({ stage, kind: "PrismaClientKnownRequestError", prismaCode: "P2021", sqlstate: null, metaCode: null })
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/SECRET|SQL|password|shop|owner|https?:|stack/)
  })
  it("does not log sibling failures or the enclosing bootstrap catch again", async () => {
    const original = knownError("P2010", "23514")
    db.service.findMany.mockRejectedValue(original)
    db.servicePackage.findMany.mockRejectedValue(knownError("P2021"))
    await expect(bootstrap(client, owner, "2026-11-07")).rejects.toBe(original)
    await Promise.resolve()
    expect(console.error).toHaveBeenCalledOnce()
    expect(logged()).toEqual({ stage: "services", kind: "PrismaClientKnownRequestError", prismaCode: "P2010", sqlstate: "23514", metaCode: "23514" })
  })
  it("logs the first observed rejection, not the first operation in Promise.all order", async () => {
    let rejectServices!: (error: unknown) => void
    db.service.findMany.mockReturnValue(new Promise((_resolve, reject) => { rejectServices = reject }))
    db.servicePackage.findMany.mockRejectedValue(knownError("P2021"))
    expect((await GET(request())).status).toBe(500)
    expect(logged().stage).toBe("packages")
    rejectServices(knownError("P2010", "23514"))
    await Promise.resolve(); await Promise.resolve()
    expect(console.error).toHaveBeenCalledOnce()
  })
  it("keeps the first-failure flag scoped to each request", async () => {
    db.service.findMany.mockRejectedValue(knownError("P2021"))
    await GET(request()); await GET(request())
    expect(console.error).toHaveBeenCalledTimes(2)
  })
  it("retains the existing conflict response for a structured integrity failure", async () => {
    db.scheduleEntry.findMany.mockRejectedValue(knownError("P2010", "23514"))
    const response = await GET(request())
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ message: "A operação conflita com o estado atual dos dados." })
  })
  it.each(["availability.windows", "availability.segments"] as const)("identifies %s without a professional ID", async stage => {
    if (stage === "availability.segments") db.scheduleCalendar.findMany.mockResolvedValueOnce([])
    db.scheduleCalendar.findMany.mockRejectedValueOnce(knownError("P2021"))
    expect((await GET(request())).status).toBe(500)
    expect(logged().stage).toBe(stage)
    expect(console.error).toHaveBeenCalledOnce()
  })
  it("catches a post-query Invalid Date during DTO presentation", async () => {
    db.scheduleEntry.findMany.mockResolvedValue([entry({ startsAt: new Date(NaN) })])
    expect((await GET(request())).status).toBe(500)
    expect(logged()).toEqual({ stage: "presentation", kind: "RangeError", prismaCode: null, sqlstate: null, metaCode: null })
  })
  it("identifies server date/timezone preparation and location lookup failures", async () => {
    db.checkoutAuditEvent.findFirst.mockRejectedValue(knownError("P2021"))
    expect((await GET(request())).status).toBe(500)
    expect(logged().stage).toBe("location")
    vi.mocked(console.error).mockClear()
    db.barbershop.findFirst.mockResolvedValue({ timezone: "invalid/IANA" })
    expect((await GET(request())).status).toBe(400)
    expect(logged().stage).toBe("range")
  })
  it("reads SQLSTATE only from the known Prisma connector envelope", async () => {
    const error = new Prisma.PrismaClientUnknownRequestError('ConnectorError(ConnectorError { user_facing_error: None, kind: QueryError(PostgresError { code: "22007", message: "SECRET SQL", severity: "ERROR", detail: None, column: None, hint: None }), transient: false })', { clientVersion: "6.6.0" })
    db.service.findMany.mockRejectedValue(error)
    expect((await GET(request())).status).toBe(500)
    expect(logged()).toMatchObject({ kind: "PrismaClientUnknownRequestError", prismaCode: null, sqlstate: "22007", metaCode: null })
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("SECRET")
  })
  it("drops arbitrary metadata and never replaces the original failure if logging fails", async () => {
    const step = bootstrapDiagnostic(), error = knownError("P2010", "private metadata")
    await expect(step("services", () => { throw error })).rejects.toBe(error)
    expect(logged()).toMatchObject({ sqlstate: null, metaCode: null })
    vi.mocked(console.error).mockImplementation(() => { throw new Error("logger failure") })
    await expect(bootstrapDiagnostic()("packages", () => { throw error })).rejects.toBe(error)
  })
  it.each([
    ["2026-11-06T18:13:00Z", "2026-11-06"],
    ["2026-11-07T02:30:00Z", "2026-11-06"],
    ["2026-11-07T15:00:00Z", "2026-11-07"],
  ])("serves operational today %s without browser globals or browser timezone", async (instant, today) => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(instant)); vi.stubEnv("TZ", "Asia/Tokyo")
    vi.spyOn(Date.prototype, "getHours").mockImplementation(() => { throw new Error("Browser clock forbidden") })
    vi.spyOn(Date.prototype, "getTimezoneOffset").mockImplementation(() => { throw new Error("Browser offset forbidden") })
    expect(typeof window).toBe("undefined")
    const response = await GET(request(today)), body = await response.json()
    expect(response.status).toBe(200)
    expect(body).toMatchObject({ date: today, timezone: "America/Sao_Paulo", availability: [{ professionalId: "pro", published: true }] })
    expect(db.scheduleEntry.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ barbershopId: owner.barbershopId, startsAt: { lt: new Date(`${today === "2026-11-06" ? "2026-11-07" : "2026-11-08"}T03:00:00Z`) }, endsAt: { gt: new Date(`${today}T03:00:00Z`) } }) }))
    expect(response.headers.get("Cache-Control")).toBe("private, no-store")
    expect(console.error).not.toHaveBeenCalled()
    expect(db.$transaction).not.toHaveBeenCalled()
    expect(db.checkoutActor.create).not.toHaveBeenCalled(); expect(db.checkoutAuditEvent.create).not.toHaveBeenCalled()
  })
})
