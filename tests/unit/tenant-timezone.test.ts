import { beforeEach, describe, expect, it, vi } from "vitest"
import { Prisma } from "@prisma/client"
import { geographicResolver, storedLocation } from "@/lib/tenant-location"
import { resolveLocalTime } from "@/lib/agenda/local-time"
import { localInstant } from "@/lib/agenda/foundation"
import { dayAvailability, daySegments } from "@/lib/agenda/availability"
import { createAppointment } from "@/lib/agenda/appointments"
import { createBlock } from "@/lib/agenda/blocks"
import { previewAppointment } from "@/lib/agenda/preview"
import { currentTimePosition } from "@/features/agenda/current-time"
import { selectionFrom } from "@/features/company/location-selection"
import { previewCompanyLocation, saveCompanyLocation, readCompanyLocation } from "@/lib/agenda/company-location"
import { client, db, owner, setupAgenda } from "../setup/agenda"
import { input as appointmentInput } from "../setup/agenda"
import { role } from "../setup/checkout"
const geoInput = { city: "S\u00e3o Paulo", region: "SP", country: "BR" }
const now = new Date("2026-11-04T15:00:00Z")
const input = { city: "São Paulo", region: "SP", country: "BR", address: "Rua do salão, 10", operationalTimezone: "America/Sao_Paulo" as const }
const location = { city: "São Paulo", region: "São Paulo", country: "BR", timezone: "America/Sao_Paulo" }
const resolve = vi.fn(async () => location)
const place = (overrides = {}) => ({ name: "São Paulo", admin1: "São Paulo", country_code: "BR", timezone: "America/Sao_Paulo", feature_code: "PPLA", ...overrides })
const old = () => ({ id: "calendar", barbershopId: "shop", scope: "SHOP", professionalId: null, version: 1, timezoneSnapshot: "America/Cuiaba", publishedAt: new Date("2020-01-01Z") as Date | null, effectiveFrom: new Date("2020-01-01Z"), effectiveUntil: null as Date | null, createdById: "historic-actor", supersededById: null, changeReason: "Horários anteriores", weeklyWindows: [{ weekday: 1, startMinute: 480, endMinute: 720, validFrom: new Date("2020-01-01Z"), validUntil: null }], dateExceptions: [{ id: "exception", date: new Date("2026-12-25Z"), kind: "CLOSED", reason: "Feriado", windows: [] }] })
let profile: { name: string; address: string; timezone: string }
let rows: ReturnType<typeof old>[]
beforeEach(() => {
  setupAgenda(); resolve.mockReset(); resolve.mockResolvedValue(location)
  profile = { name: "Barbearia", address: "Endereço anterior", timezone: "America/Cuiaba" }; rows = []
  db.barbershop.findFirst.mockImplementation(async () => ({ ...profile }))
  db.barbershop.update.mockImplementation(async (...args: unknown[]) => { Object.assign(profile, (args[0] as { data: object }).data); return { ...profile } })
  db.$queryRaw.mockImplementation(async (...args: unknown[]) => (args[0] as Prisma.Sql).sql.includes("transaction_timestamp") ? [{ now }] : [{ id: "shop" }])
  db.professional.findMany.mockResolvedValue([])
  db.scheduleEntry.findMany.mockResolvedValue([])
  db.scheduleCalendar.findMany.mockImplementation(async () => [...rows])
  db.scheduleCalendar.findFirst.mockImplementation(async (...args: unknown[]) => {
    const where = (args[0] as { where: { id?: string } }).where
    return where.id ? rows.find(row => row.id === where.id) ?? null : rows.at(-1) ?? null
  })
  db.scheduleCalendar.create.mockImplementation(async (...args: unknown[]) => { const row = { ...old(), id: "new-calendar", publishedAt: null, ...((args[0] as { data: object }).data) }; rows.push(row); return row })
  db.scheduleCalendar.update.mockImplementation(async (...args: unknown[]) => ({ ...old(), ...(args[0] as { data: object }).data }))
  db.scheduleDateException.create.mockResolvedValue({ id: "new-exception" })
  db.scheduleWeeklyWindow.create.mockResolvedValue({ id: "new-window" })
})
describe("Server geographic timezone resolution", () => {
  it("uses only city, state and country, validates IANA and never sends address or credentials", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ results: [place()] }))
    expect(await geographicResolver(transport)({ city: " São Paulo ", region: "sp", country: "br" })).toEqual(location)
    const [url, init] = transport.mock.calls[0]
    expect(String(url)).toContain("countryCode=BR"); expect(String(url)).not.toMatch(/address|Rua|password|token/)
    expect(init).toMatchObject({ cache: "no-store", redirect: "error" })
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })
  it.each([
    { name: "Cuiabá", admin1: "Mato Grosso", timezone: "America/Cuiaba" },
    { name: "Rio Branco", admin1: "Acre", timezone: "America/Rio_Branco" },
    { name: "Manaus", admin1: "Amazonas", timezone: "America/Manaus" },
  ])("detects $name without a fixed Brazil-wide offset", async row => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ results: [place(row)] }))
    expect((await geographicResolver(transport)({ city: row.name, region: row.admin1, country: "BR" })).timezone).toBe(row.timezone)
  })
  it("does not pick a city with a different state or country", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ results: [place({ admin1: "Outro estado" }), place({ country_code: "US" })] }))
    await expect(geographicResolver(transport)(geoInput)).rejects.toMatchObject({ status: 400 })
  })
  it("rejects ambiguous timezone results and missing cities instead of using browser/default timezone", async () => {
    for (const results of [[], [place(), place({ timezone: "America/Manaus" })]]) {
      await expect(geographicResolver(vi.fn<typeof fetch>().mockResolvedValue(Response.json({ results })))(geoInput)).rejects.toMatchObject({ status: 400 })
    }
  })
  it("provider failure and invalid timezone fail closed", async () => {
    await expect(geographicResolver(vi.fn<typeof fetch>().mockRejectedValue(new Error("private-provider")))(geoInput)).rejects.toMatchObject({ status: 503 })
    await expect(geographicResolver(vi.fn<typeof fetch>().mockResolvedValue(Response.json({ results: [place({ timezone: "Invalid/Zone" })] })))(geoInput)).rejects.toMatchObject({ status: 503 })
  })
})
describe("Tenant location changes preserve history", () => {
  it("reads only its authenticated tenant; unknown city remains explicitly unconfirmed", async () => {
    expect((await readCompanyLocation(client, owner)).body.location).toBeNull()
    expect(db.barbershop.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "shop", status: "ACTIVE" } }))
  })
  it("previews impact without actors, audit, idempotency, reservations or writes", async () => {
    rows = [old()]
    db.appointment.findMany.mockResolvedValue([{ id: "upcoming", version: 1, timezoneSnapshot: "America/Cuiaba", status: "SCHEDULED", entries: [{ startsAt: new Date("2090-01-01Z"), endsAt: new Date("2090-01-01T01:00Z") }] }])
    const result = await previewCompanyLocation(client, owner, input, resolve)
    expect(resolve).toHaveBeenCalledWith({ city: input.city, region: input.region, country: input.country })
    expect(result.body).toMatchObject({ changesTimezone: true, futureAppointments: 1, calendarsToRepublish: 1, blocked: true, previousTimezone: "America/Cuiaba", location })
    expect(JSON.stringify(result.body)).not.toContain("upcoming")
    for (const delegate of [db.barbershop, db.checkoutActor, db.checkoutAuditEvent, db.checkoutIdempotency, db.scheduleCalendar]) { expect(delegate.create).not.toHaveBeenCalled(); expect(delegate.update).not.toHaveBeenCalled() }
  })
  it("same-timezone location update persists audited city without changing calendars or appointments", async () => {
    profile.timezone = location.timezone
    const preview = await previewCompanyLocation(client, owner, input, resolve)
    await saveCompanyLocation(client, owner, "key", { ...input, expectedImpact: preview.body.expectedImpact, acknowledge: true }, resolve)
    expect(profile.address).toBe(input.address)
    expect(db.scheduleCalendar.create).not.toHaveBeenCalled(); expect(db.appointment.update).not.toHaveBeenCalled()
    expect(db.checkoutAuditEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ entity: "Barbershop", action: "agenda.location.update", barbershopId: "shop", metadata: expect.objectContaining({ location }) }) }))
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable" }))
  })
  it("new timezone copies immutable calendar children, closes only old validity and audits before publishing", async () => {
    rows = [old()]; const original = JSON.stringify(rows[0])
    const preview = await previewCompanyLocation(client, owner, input, resolve)
    await saveCompanyLocation(client, owner, "key", { ...input, expectedImpact: preview.body.expectedImpact, acknowledge: true }, resolve)
    expect(profile.timezone).toBe(location.timezone); expect(JSON.stringify(rows[0])).toBe(original)
    expect(db.scheduleCalendar.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ timezoneSnapshot: location.timezone, version: 2, effectiveFrom: now }) }))
    expect(db.scheduleCalendar.update.mock.calls[0][0]).toMatchObject({ where: { barbershopId_id: { id: "calendar", barbershopId: "shop" } }, data: { effectiveUntil: now, supersededById: "actor" } })
    expect(db.scheduleWeeklyWindow.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ startMinute: 480, endMinute: 720, validFrom: new Date("2020-01-01Z") }) }))
    expect(db.scheduleDateException.create).toHaveBeenCalledOnce()
    expect(db.scheduleWeeklyWindow.update).not.toHaveBeenCalled(); expect(db.scheduleDateException.update).not.toHaveBeenCalled(); expect(db.appointment.update).not.toHaveBeenCalled(); expect(db.scheduleEntry.update).not.toHaveBeenCalled()
    expect(db.checkoutAuditEvent.create.mock.calls.map(call => (call[0] as { data: { action: string } }).data.action)).toEqual(["agenda.calendar.revision", "agenda.calendar.supersede", "agenda.calendar.publish", "agenda.location.update"])
  })
  it.each(["future", "bounded"])("%s publication blocks before any actor or write", async kind => {
    rows = [old()]
    if (kind === "future") rows[0].effectiveFrom = new Date("2090-01-01Z")
    else rows[0].effectiveUntil = new Date("2090-01-01Z")
    const preview = await previewCompanyLocation(client, owner, input, resolve)
    expect(preview.body.blocked).toBe(true)
    await expect(saveCompanyLocation(client, owner, "key", { ...input, expectedImpact: preview.body.expectedImpact, acknowledge: true }, resolve)).rejects.toMatchObject({ status: 409 })
    expect(db.barbershop.update).not.toHaveBeenCalled(); expect(db.checkoutActor.create).not.toHaveBeenCalled(); expect(db.checkoutAuditEvent.create).not.toHaveBeenCalled()
  })
  it("changed impact requires a new confirmation and rejects partial/forged requests", async () => {
    const preview = await previewCompanyLocation(client, owner, input, resolve)
    rows.push(old())
    await expect(saveCompanyLocation(client, owner, "key", { ...input, expectedImpact: preview.body.expectedImpact, acknowledge: true }, resolve)).rejects.toMatchObject({ status: 409 })
    expect(db.barbershop.update).not.toHaveBeenCalled(); expect(db.checkoutActor.create).not.toHaveBeenCalled()
  })
  it("a future publication appearing after preview loses to the impact check before any write", async () => {
    const preview = await previewCompanyLocation(client, owner, input, resolve)
    rows = [{ ...old(), effectiveFrom: new Date("2090-01-01Z") }]
    await expect(saveCompanyLocation(client, owner, "key", { ...input, expectedImpact: preview.body.expectedImpact, acknowledge: true }, resolve)).rejects.toMatchObject({ status: 409 })
    expect(db.checkoutActor.create).not.toHaveBeenCalled(); expect(db.barbershop.update).not.toHaveBeenCalled(); expect(db.checkoutIdempotency.create).not.toHaveBeenCalled()
  })
  it("same-day grid after timezone change keeps closed historical segments unbookable and new publication available", async () => {
    const boundary = new Date("2000-01-01T12:00Z")
    const content = { weeklyWindows: Array.from({ length: 7 }, (_, weekday) => ({ weekday, startMinute: 480, endMinute: 1200, validFrom: new Date("1999-01-01Z"), validUntil: null })), dateExceptions: [] }
    const historic = { ...old(), ...content, effectiveFrom: new Date("1999-01-01Z"), effectiveUntil: boundary }
    const current = { ...old(), ...content, id: "new", version: 2, timezoneSnapshot: location.timezone, effectiveFrom: boundary }
    db.scheduleCalendar.findMany.mockResolvedValue([historic, current])
    const original = JSON.stringify(historic)
    const segments = await daySegments(client, "shop", "pro", new Date("2000-01-01Z"), new Date("2000-01-02Z"), location.timezone)
    expect(segments[0]).toMatchObject({ published: false, windows: [], endsAt: boundary.toISOString() })
    expect(segments[1]).toMatchObject({ published: true, windows: [{ startMinute: 480, endMinute: 1200 }] })
    db.scheduleCalendar.findMany.mockResolvedValue([historic])
    expect(await dayAvailability(client, "shop", "pro", new Date("2000-01-01T10:00Z"), location.timezone)).toMatchObject({ published: false, windows: [] })
    expect(JSON.stringify(historic)).toBe(original)
  })
  it.each(["ASSISTANT", "BARBER"] as const)("%s cannot inspect private impact or save", async tenantRole => {
    await expect(previewCompanyLocation(client, role(tenantRole), input, resolve)).rejects.toMatchObject({ status: 403 })
    await expect(saveCompanyLocation(client, role(tenantRole), "key", { ...input, expectedImpact: "a".repeat(64), acknowledge: true }, resolve)).rejects.toMatchObject({ status: 403 })
    expect(resolve).not.toHaveBeenCalled(); expect(db.barbershop.update).not.toHaveBeenCalled()
  })
  it("revalidates membership and rejects cross-tenant context", async () => {
    await expect(previewCompanyLocation(client, { ...owner, barbershopId: "other" }, input, resolve)).rejects.toMatchObject({ status: 403 })
    db.barbershopUser.findFirst.mockResolvedValue(null)
    await expect(previewCompanyLocation(client, owner, input, resolve)).rejects.toMatchObject({ status: 403 })
    expect(resolve).not.toHaveBeenCalled()
  })
  it("replay returns original response without geocoding or writes; divergent intent conflicts", async () => {
    const preview = await previewCompanyLocation(client, owner, input, resolve), payload = { ...input, expectedImpact: preview.body.expectedImpact, acknowledge: true as const }
    const first = await saveCompanyLocation(client, owner, "key", payload, resolve)
    db.checkoutIdempotency.findUnique.mockResolvedValue((db.checkoutIdempotency.create.mock.calls[0][0] as { data: object }).data)
    resolve.mockRejectedValueOnce(new Error("Provider unavailable"))
    expect(await saveCompanyLocation(client, owner, "key", payload, resolve)).toEqual(first)
    await expect(saveCompanyLocation(client, owner, "key", { ...payload, city: "Outra" }, resolve)).rejects.toMatchObject({ status: 409 })
    expect(db.barbershop.update).toHaveBeenCalledOnce(); expect(db.checkoutIdempotency.create).toHaveBeenCalledOnce()
  })
  it("intermediate calendar failure escapes the single transaction; no success, audit or idempotency is returned", async () => {
    rows = [old()]; const preview = await previewCompanyLocation(client, owner, input, resolve)
    db.scheduleWeeklyWindow.create.mockRejectedValue(new Error("Injected snapshot failure"))
    await expect(saveCompanyLocation(client, owner, "key", { ...input, expectedImpact: preview.body.expectedImpact, acknowledge: true }, resolve)).rejects.toThrow("Injected snapshot failure")
    expect(db.$transaction).toHaveBeenCalledOnce(); expect(db.checkoutIdempotency.create).not.toHaveBeenCalled(); expect(db.checkoutAuditEvent.create).not.toHaveBeenCalled()
  })
  it("stored city is tenant-scoped and ignored if an out-of-band address/timezone no longer matches", async () => {
    db.checkoutAuditEvent.findFirst.mockResolvedValue({ metadata: { after: { address: profile.address, timezone: profile.timezone }, location: { ...location, timezone: profile.timezone } } })
    expect((await storedLocation(client, "shop"))?.city).toBe(location.city)
    profile.address = "Outro endereço"; expect(await storedLocation(client, "shop")).toBeNull()
    expect(db.checkoutAuditEvent.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { barbershopId: "shop", entity: "Barbershop", entityId: "shop", action: "agenda.location.update" } }))
  })
})
describe("Server civil-time resolution", () => {
  it.each([
    ["2026-11-01", "01:30", 2], ["2026-03-08", "02:30", 0], ["2026-03-08", "03:30", 1],
  ])("DST %s %s returns exactly %i real occurrences without writes", async (date, time, length) => {
    profile.timezone = "America/New_York"
    const result = await resolveLocalTime(client, owner, { date, time })
    expect(result.body.occurrences).toHaveLength(length); expect(result.body.timezone).toBe(profile.timezone)
    expect(db.checkoutActor.create).not.toHaveBeenCalled(); expect(db.checkoutAuditEvent.create).not.toHaveBeenCalled(); expect(db.checkoutIdempotency.create).not.toHaveBeenCalled()
    if (length === 2) expect(result.body.occurrences.map(row => row.instant)).toEqual(["2026-11-01T05:30:00.000Z", "2026-11-01T06:30:00.000Z"])
  })
  it("tenant is definitive; forged timezone is rejected; historical conversion stays stable", async () => {
    profile.timezone = "America/Cuiaba"
    const original = localInstant("2026-11-04", "10:00", profile.timezone).toISOString()
    await expect(resolveLocalTime(client, owner, { date: "2026-11-04", time: "10:00", timezone: "UTC" } as never)).rejects.toThrow()
    profile.timezone = "America/Sao_Paulo"
    expect((await resolveLocalTime(client, owner, { date: "2026-11-04", time: "10:00" })).body.occurrences[0].instant).toBe("2026-11-04T13:00:00.000Z")
    expect(original).toBe("2026-11-04T14:00:00.000Z")
    expect(localInstant("2026-11-04", "10:00", "America/Cuiaba").toISOString()).toBe(original)
  })
})

describe("Owner-confirmed operational timezone independent of geography", () => {
  const nova = { ...input, city: "Nova Xavantina", region: "MT" }
  const suggested = { city: "Nova Xavantina", region: "Mato Grosso", country: "BR", timezone: "America/Cuiaba" }
  async function confirmBrasilia() {
    resolve.mockResolvedValue(suggested)
    const preview = await previewCompanyLocation(client, owner, nova, resolve)
    const result = await saveCompanyLocation(client, owner, "operational-choice", { ...nova, expectedImpact: preview.body.expectedImpact, acknowledge: true }, resolve)
    const audit = db.checkoutAuditEvent.create.mock.calls.map(call => (call[0] as { data: { entity: string; metadata: object } }).data).find(row => row.entity === "Barbershop")!
    db.checkoutAuditEvent.findFirst.mockResolvedValue({ metadata: audit.metadata })
    return { preview, result }
  }
  it("MT suggests Cuiaba but owner persists Brasilia; reload and a new geographic lookup never replace it", async () => {
    const { preview } = await confirmBrasilia()
    expect(preview.body).toMatchObject({ location: suggested, operationalTimezone: "America/Sao_Paulo", requiresConfirmation: true, changesTimezone: true, blocked: false })
    expect(profile.timezone).toBe("America/Sao_Paulo")
    const reloaded = await readCompanyLocation(client, owner)
    expect(reloaded.body).toMatchObject({ timezone: "America/Sao_Paulo", operationalTimezoneConfirmed: true, location: suggested })
    expect(selectionFrom(reloaded.body)).toMatchObject({ city: "Nova Xavantina", region: "MT", operationalTimezone: "America/Sao_Paulo" })
    expect((await storedLocation(client, "shop"))?.city).toBe("Nova Xavantina")
    const again = await previewCompanyLocation(client, owner, nova, resolve)
    expect(again.body).toMatchObject({ operationalTimezone: "America/Sao_Paulo", changesTimezone: false, requiresConfirmation: false, location: suggested })
    expect(db.barbershop.update).toHaveBeenCalledOnce()
    await saveCompanyLocation(client, owner, "address-reconfirm", { ...nova, expectedImpact: again.body.expectedImpact, acknowledge: true }, resolve)
    expect(profile.timezone).toBe("America/Sao_Paulo")
    expect(db.barbershop.update.mock.calls.every(call => (call[0] as { data: { timezone: string } }).data.timezone === "America/Sao_Paulo")).toBe(true)
  })
  it("first configuration requires explicit owner confirmation even when the chosen timezone equals current", async () => {
    profile.timezone = "America/Sao_Paulo"
    const result = await previewCompanyLocation(client, owner, nova, resolve)
    expect(result.body).toMatchObject({ changesTimezone: false, requiresConfirmation: true })
    await expect(saveCompanyLocation(client, owner, "key", { ...nova, expectedImpact: result.body.expectedImpact, acknowledge: false } as never, resolve)).rejects.toThrow()
    expect(db.barbershop.update).not.toHaveBeenCalled()
  })
  it("an address change cannot erase the confirmed operational choice or reuse stale geographic evidence", async () => {
    await confirmBrasilia()
    profile.address = "Endereço atualizado por outro fluxo autorizado"
    const reloaded = await readCompanyLocation(client, owner)
    expect(reloaded.body).toMatchObject({ timezone: "America/Sao_Paulo", operationalTimezoneConfirmed: true, location: null })
    expect(selectionFrom(reloaded.body).operationalTimezone).toBe("America/Sao_Paulo")
  })
  it("operational confirmation and location evidence never cross tenants", async () => {
    const first = { name: "Empresa A", address: "Endereço A", timezone: "America/Sao_Paulo" }
    const second = { name: "Empresa B", address: "Endereço B", timezone: "America/Manaus" }
    db.barbershop.findFirst.mockImplementation(async (...args: unknown[]) => (args[0] as { where: { id: string } }).where.id === "shop" ? first : second)
    db.checkoutAuditEvent.findFirst.mockImplementation(async (...args: unknown[]) => (args[0] as { where: { barbershopId: string } }).where.barbershopId === "shop" ? { metadata: { after: { address: first.address, timezone: first.timezone }, location: suggested, operationalTimezone: first.timezone, timezoneSelection: "OWNER" } } : null)
    const other = { ...owner, barbershopId: "other", session: { ...owner.session, barbershopId: "other" } }
    expect((await readCompanyLocation(client, owner)).body).toMatchObject({ timezone: "America/Sao_Paulo", location: suggested, operationalTimezoneConfirmed: true })
    expect((await readCompanyLocation(client, other)).body).toMatchObject({ timezone: "America/Manaus", location: null, operationalTimezoneConfirmed: false })
    expect(db.checkoutAuditEvent.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ barbershopId: "other", entityId: "other" }) }))
    expect(db.barbershop.update).not.toHaveBeenCalled()
  })
  it.each(["UTC-3", "-180", "Unsupported/Zone"])("offsets and unsupported identifiers are rejected: %s", async operationalTimezone => {
    await expect(previewCompanyLocation(client, owner, { ...nova, operationalTimezone } as never, resolve)).rejects.toThrow()
    expect(resolve).not.toHaveBeenCalled(); expect(db.barbershop.update).not.toHaveBeenCalled()
  })
  it.each(["appointment", "in-progress", "block", "future-publication", "bounded-publication"])("%s blocks before every write and reports only categories/counts", async kind => {
    resolve.mockResolvedValue(suggested)
    if (kind === "appointment" || kind === "in-progress") db.appointment.findMany.mockResolvedValue([{ id: "private-id", version: 0, status: kind === "in-progress" ? "IN_PROGRESS" : "CONFIRMED", timezoneSnapshot: "America/Cuiaba", entries: [{ startsAt: new Date("2090-01-01T13:00Z"), endsAt: new Date("2090-01-01T14:00Z") }] }])
    if (kind === "block") db.scheduleEntry.findMany.mockResolvedValue([{ id: "private-block", version: 0, startsAt: new Date("2090-01-01T13:00Z"), endsAt: new Date("2090-01-01T14:00Z"), professionalId: "private-professional" }])
    if (kind === "future-publication") rows = [{ ...old(), effectiveFrom: new Date("2090-01-01Z") }]
    if (kind === "bounded-publication") rows = [{ ...old(), effectiveUntil: new Date("2090-01-01Z") }]
    const result = await previewCompanyLocation(client, owner, nova, resolve)
    expect(result.body.blocked).toBe(true); expect(result.body.blockers[0].count).toBe(1)
    await expect(saveCompanyLocation(client, owner, "blocked", { ...nova, expectedImpact: result.body.expectedImpact, acknowledge: true }, resolve)).rejects.toMatchObject({ status: 409, message: expect.stringContaining(result.body.blockers[0].label) })
    expect(JSON.stringify(result.body)).not.toMatch(/private-id|private-block|private-professional|customerName/)
    for (const delegate of [db.barbershop, db.checkoutActor, db.checkoutAuditEvent, db.checkoutIdempotency, db.appointment, db.scheduleEntry, db.scheduleCalendar]) { expect(delegate.create).not.toHaveBeenCalled(); expect(delegate.update).not.toHaveBeenCalled() }
    expect(profile.timezone).toBe("America/Cuiaba")
  })
  it("a reservation appearing after the advisory preview is rechecked under the transaction locks", async () => {
    const preview = await previewCompanyLocation(client, owner, nova, resolve)
    db.scheduleEntry.findMany.mockResolvedValue([{ id: "new-block", version: 0, startsAt: new Date("2090-01-01T13:00Z"), endsAt: new Date("2090-01-01T14:00Z"), professionalId: "pro" }])
    await expect(saveCompanyLocation(client, owner, "raced", { ...nova, expectedImpact: preview.body.expectedImpact, acknowledge: true }, resolve)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("Bloqueios ativos ou futuros (1)") })
    const queries = db.$queryRaw.mock.calls.map(call => (call[0] as Prisma.Sql).sql)
    expect(queries).toEqual(expect.arrayContaining([expect.stringContaining('FROM "Professional"'), expect.stringContaining("FOR NO KEY UPDATE")]))
    expect(db.checkoutActor.create).not.toHaveBeenCalled(); expect(db.barbershop.update).not.toHaveBeenCalled()
  })
  it("confirmed Brasilia is used for creation, blocks and the current line, independently of geographic suggestion", async () => {
    await confirmBrasilia()
    const calendar = { ...old(), timezoneSnapshot: profile.timezone }
    db.scheduleCalendar.findMany.mockResolvedValue([calendar])
    const preview = await previewAppointment(client, owner, { mode: "CREATE", professionalId: appointmentInput.professionalId, date: "2026-11-09", time: "09:00", customer: appointmentInput.customer, items: appointmentInput.items })
    expect(preview.body).toMatchObject({ timezone: "America/Sao_Paulo", startsAt: "2026-11-09T12:00:00.000Z" })
    await createAppointment(client, owner, "create-operational", { ...appointmentInput, date: "2026-11-09", time: "09:00" })
    expect(db.appointment.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ timezoneSnapshot: "America/Sao_Paulo" }) }))
    expect(db.scheduleEntry.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ startsAt: new Date("2026-11-09T12:00Z") }) }))
    await createBlock(client, owner, "block-operational", { professionalId: "pro", date: "2026-11-10", time: "09:00", endDate: "2026-11-10", endTime: "10:00", blockReason: "MANUAL", reason: "Reserva operacional", expectedVersion: 0 })
    expect(db.scheduleEntry.create).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ startsAt: new Date("2026-11-10T12:00Z"), endsAt: new Date("2026-11-10T13:00Z") }) }))
    const browserHour = vi.spyOn(Date.prototype, "getHours").mockReturnValue(22)
    const browserOffset = vi.spyOn(Date.prototype, "getTimezoneOffset").mockReturnValue(-540)
    try {
      expect(currentTimePosition(Date.parse("2026-11-05T13:00Z"), profile.timezone, "2026-11-05", 480, 1200)).toMatchObject({ time: "10:00", elapsedMinutes: 120, visible: true })
      expect(browserHour).not.toHaveBeenCalled(); expect(browserOffset).not.toHaveBeenCalled()
    } finally { browserHour.mockRestore(); browserOffset.mockRestore() }
  })
})
