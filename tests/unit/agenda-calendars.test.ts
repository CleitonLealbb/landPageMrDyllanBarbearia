import { beforeEach, describe, expect, it } from "vitest"
import { calendarSchema, type CalendarInput } from "@/lib/agenda/calendar-validation"
import { createAgendaServices } from "@/lib/agenda/factory"
import { db, client, owner, setupAgenda } from "../setup/agenda"
import { role } from "../setup/checkout"
import { dayAvailability, daySegments } from "@/lib/agenda/availability"
const header = (overrides = {}) => ({ id: "draft", barbershopId: "shop", scope: "SHOP" as const, professionalId: null, timezoneSnapshot: "UTC", version: 2, changeReason: "New hours", createdById: "actor", supersededById: null, effectiveFrom: new Date("2090-01-01Z"), effectiveUntil: null, publishedAt: null as Date | null, ...overrides })
const row = (overrides = {}) => ({ ...header(), weeklyWindows: [{ id: "weekly", barbershopId: "shop", calendarId: "draft", weekday: 1, startMinute: 480, endMinute: 720, validFrom: new Date("2020-01-01Z"), validUntil: null }], dateExceptions: [], ...overrides })
const input = (): CalendarInput => ({ scope: "SHOP", date: "2090-01-01", time: "00:00", reason: "New hours", week: Array.from({ length: 7 }, (_, weekday) => ({ weekday, windows: weekday === 1 ? [{ startMinute: 480, endMinute: 720 }, { startMinute: 810, endMinute: 1200 }] : [] })), exceptions: [{ date: "2090-12-25", kind: "CLOSED", reason: "Holiday", windows: [] }, { date: "2090-12-24", kind: "REPLACE_WINDOWS", reason: "Special day", windows: [{ startMinute: 480, endMinute: 600 }] }] })
const api = () => createAgendaServices(client)
beforeEach(() => {
  setupAgenda(); db.appointment.findMany.mockResolvedValue([])
  db.scheduleWeeklyWindow.create.mockResolvedValue({ id: "weekly" }); db.scheduleDateException.create.mockResolvedValue({ id: "exception" }); db.scheduleExceptionWindow.create.mockResolvedValue({ id: "exception-window" })
  db.$queryRaw.mockResolvedValue([{ now: new Date("2026-11-03T10:00Z") }]); db.scheduleCalendar.create.mockResolvedValue(header())
  db.scheduleCalendar.update.mockResolvedValue(header())
})
describe("Calendar administration: immutable aggregates", () => {
  it("read DTO preserves publication author from tenant-scoped immutable audit without private actor fields", async () => {
    const publication = row({ publishedAt: new Date("2026-01-01Z") })
    db.scheduleCalendar.findFirst.mockResolvedValue(publication)
    db.scheduleCalendar.findMany.mockResolvedValue([publication])
    db.professional.findMany.mockResolvedValue([])
    db.checkoutAuditEvent.findFirst.mockResolvedValue({ actor: { nameSnapshot: "Autor da publicação" } })
    const detail = await api().readCalendar(owner, "draft")
    const list = await api().listCalendars(owner, {})
    expect(detail.body.publishedByName).toBe("Autor da publicação")
    expect(list.body.items[0].publishedByName).toBe("Autor da publicação")
    expect(db.checkoutAuditEvent.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { barbershopId: "shop", entity: "ScheduleCalendar", entityId: "draft", action: "agenda.calendar.publish" }, select: { actor: { select: { nameSnapshot: true } } } }))
    for (const value of [detail.body, list.body.items[0]]) {
      expect(value).not.toHaveProperty("actor"); expect(value).not.toHaveProperty("createdById"); expect(value).not.toHaveProperty("barbershopId")
    }
    expect(db.checkoutAuditEvent.create).not.toHaveBeenCalled(); expect(db.scheduleCalendar.update).not.toHaveBeenCalled()
  })
  it("missing publication authorship is explicit, never substituted with the logged-in owner", async () => {
    db.scheduleCalendar.findFirst.mockResolvedValue(row({ publishedAt: new Date("2026-01-01Z") }))
    expect((await api().readCalendar(owner, "draft")).body.publishedByName).toBeNull()
  })
  it("creates complete general draft with explicit weekly/exceptions snapshots and audit", async () => {
    db.scheduleCalendar.findFirst.mockImplementation(async (...args: unknown[]) => {
      const where = (args[0] as { where: { id?: string; publishedAt?: unknown } }).where
      return where.id ? row() : where.publishedAt ? null : { id: "previous", version: 1 }
    })
    const result = await api().createCalendar(owner, "key", input())
    expect(result.status).toBe(201); expect(result.body).toMatchObject({ state: "DRAFT", revision: 2 })
    for (const field of ["createdAt", "sourceCalendarId", "basePublicationId", "draftCompatible"]) expect(result.body).not.toHaveProperty(field)
    expect(db.scheduleWeeklyWindow.create).toHaveBeenCalledTimes(2); expect(db.scheduleDateException.create).toHaveBeenCalledTimes(2); expect(db.scheduleExceptionWindow.create).toHaveBeenCalledOnce()
    expect(db.scheduleCalendar.update).not.toHaveBeenCalled(); expect(db.appointment.update).not.toHaveBeenCalled()
    expect(db.checkoutAuditEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "agenda.calendar.revision", metadata: expect.objectContaining({ before: null, sourceCalendarId: "previous", calendarContent: expect.objectContaining({ week: expect.any(Array) }) }) }) }))
  })
  it("new revision reads tenant-safe source without updating its header or children", async () => {
    const original = row({ id: "old", publishedAt: new Date("2026-01-01Z"), version: 1 }), bytes = JSON.stringify(original)
    db.scheduleCalendar.findFirst.mockImplementation(async (...args: unknown[]) => { const where = (args[0] as { where: { id?: string; publishedAt?: unknown } }).where; return where.id === "old" ? original : where.id === "draft" ? row() : where.publishedAt ? original : { version: 1 } })
    await api().createCalendar(owner, "revision", { ...input(), sourceCalendarId: "old" })
    expect(JSON.stringify(original)).toBe(bytes); expect(db.scheduleCalendar.update).not.toHaveBeenCalled()
    for (const delegate of [db.scheduleWeeklyWindow, db.scheduleDateException, db.scheduleExceptionWindow]) expect(delegate.update).not.toHaveBeenCalled()
  })
  it("atomic supersession records exact boundary, author and both complete audit images before updates", async () => {
    const previous = row({ id: "old", version: 1, effectiveFrom: new Date("2020-01-01Z"), publishedAt: new Date("2020-01-01Z") }), bytes = JSON.stringify(previous)
    db.scheduleCalendar.findFirst.mockImplementation(async (...args: unknown[]) => (args[0] as { where: { id?: string } }).where.id ? row() : previous)
    const result = await api().publishCalendar(owner, "publish", "draft", { expectedRevision: 1, acknowledgeImpact: true, reason: "Publish" })
    expect(result.body).toMatchObject({ state: "PUBLISHED", expectedRevision: 2 })
    expect(db.scheduleCalendar.update.mock.calls[0][0]).toMatchObject({ where: { barbershopId_id: { barbershopId: "shop", id: "old" } }, data: { effectiveUntil: new Date("2090-01-01Z"), supersededById: "actor" } })
    expect(db.scheduleCalendar.update.mock.calls[1][0]).toMatchObject({ data: { publishedAt: new Date("2026-11-03T10:00Z") } })
    expect(db.checkoutAuditEvent.create.mock.invocationCallOrder[0]).toBeLessThan(db.scheduleCalendar.update.mock.invocationCallOrder[0])
    expect(JSON.stringify(previous)).toBe(bytes); expect(db.$transaction).toHaveBeenCalledOnce(); expect(db.appointment.update).not.toHaveBeenCalled()
  })
  it("expectedRevision rejects a concurrent losing publication before any update/audit", async () => {
    db.scheduleCalendar.findFirst.mockImplementation(async (...args: unknown[]) => (args[0] as { where: { id?: string } }).where.id ? row() : row({ id: "winner", version: 3, publishedAt: new Date() }))
    await expect(api().publishCalendar(owner, "loser", "draft", { expectedRevision: 1, acknowledgeImpact: true, reason: "Publish" })).rejects.toMatchObject({ status: 409 })
    expect(db.scheduleCalendar.update).not.toHaveBeenCalled(); expect(db.checkoutAuditEvent.create).not.toHaveBeenCalled()
  })
  it("starts after already bounded history without rewriting its existing boundary", async () => {
    const previous = row({ id: "old", version: 1, effectiveFrom: new Date("2020-01-01Z"), effectiveUntil: new Date("2021-01-01Z"), supersededById: "historical-actor", publishedAt: new Date("2020-01-01Z") })
    db.scheduleCalendar.findFirst.mockImplementation(async (...args: unknown[]) => (args[0] as { where: { id?: string } }).where.id ? row() : previous)
    await api().publishCalendar(owner, "after-gap", "draft", { expectedRevision: 1, acknowledgeImpact: true, reason: "Resume" })
    expect(db.scheduleCalendar.update).toHaveBeenCalledOnce()
    expect(db.scheduleCalendar.update.mock.calls[0][0]).toMatchObject({ where: { barbershopId_id: { id: "draft" } } })
  })
  it.each(["ASSISTANT", "BARBER"] as const)("%s cannot read, create or publish", async r => {
    const ctx = role(r)
    for (const task of [() => api().listCalendars(ctx, {}), () => api().readCalendar(ctx, "draft"), () => api().createCalendar(ctx, "key", input()), () => api().publishCalendar(ctx, "key", "draft", { expectedRevision: 0, acknowledgeImpact: true, reason: "Publish" })]) await expect(task()).rejects.toMatchObject({ status: 403 })
    expect(db.scheduleCalendar.create).not.toHaveBeenCalled()
  })
  it("foreign tenant/source rejected and source query includes tenant", async () => {
    await expect(api().createCalendar({ ...owner, barbershopId: "other" }, "key", input())).rejects.toMatchObject({ status: 403 })
    db.scheduleCalendar.findFirst.mockResolvedValue(null)
    await expect(api().createCalendar(owner, "key", { ...input(), sourceCalendarId: "foreign" })).rejects.toMatchObject({ status: 404 })
    expect(db.scheduleCalendar.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { barbershopId: "shop", id: "foreign" } }))
  })
  it("professional calendar requires active tenant profile and published DTO never exposes raw actor", async () => {
    db.professional.findFirst.mockResolvedValue(null)
    await expect(api().createCalendar(owner, "key", { ...input(), scope: "PROFESSIONAL", professionalId: "pro" })).rejects.toMatchObject({ status: 409 })
    db.scheduleCalendar.findFirst.mockResolvedValue(row()); const result = await api().readCalendar(owner, "draft")
    expect(result.body).not.toHaveProperty("createdById"); expect(result.body).not.toHaveProperty("barbershopId")
  })
  it("audit failure rejects before any published header update", async () => {
    db.scheduleCalendar.findFirst.mockImplementation(async (...args: unknown[]) => (args[0] as { where: { id?: string } }).where.id ? row() : null)
    db.checkoutAuditEvent.create.mockRejectedValue(new Error("audit failure"))
    await expect(api().publishCalendar(owner, "key", "draft", { expectedRevision: 0, acknowledgeImpact: true, reason: "Publish" })).rejects.toThrow("audit failure")
    expect(db.scheduleCalendar.update).not.toHaveBeenCalled(); expect(db.checkoutIdempotency.create).not.toHaveBeenCalled()
  })
  it("retains idempotency response and detects divergent payload without new writes", async () => {
    db.scheduleCalendar.findFirst.mockImplementation(async (...args: unknown[]) => (args[0] as { where: { id?: string } }).where.id ? row() : null)
    const first = await api().publishCalendar(owner, "same-key", "draft", { expectedRevision: 0, acknowledgeImpact: true, reason: "Publish" })
    const data = (db.checkoutIdempotency.create.mock.calls[0][0] as { data: object }).data
    db.checkoutIdempotency.findUnique.mockResolvedValue(data); const updates = db.scheduleCalendar.update.mock.calls.length
    expect(await api().publishCalendar(owner, "same-key", "draft", { expectedRevision: 0, acknowledgeImpact: true, reason: "Publish" })).toEqual(first)
    await expect(api().publishCalendar(owner, "same-key", "draft", { expectedRevision: 0, acknowledgeImpact: true, reason: "Changed" })).rejects.toMatchObject({ status: 409 })
    expect(db.scheduleCalendar.update).toHaveBeenCalledTimes(updates)
  })
  it.each(["missingDay", "overlap", "interval", "exception", "validity", "duplicateDate"])("refuses incomplete/invalid aggregate: %s", kind => {
    const value = input()
    if (kind === "missingDay") value.week.pop()
    if (kind === "overlap") value.week[1].windows.push({ startMinute: 600, endMinute: 700 })
    if (kind === "interval") value.week[1].windows[0].endMinute = 480
    if (kind === "exception") value.exceptions[0].windows.push({ startMinute: 600, endMinute: 700 })
    if (kind === "validity") value.week[1].windows[0] = { startMinute: 480, endMinute: 720, validFrom: "2090-02-01", validUntil: "2090-01-01" }
    if (kind === "duplicateDate") value.exceptions[1].date = value.exceptions[0].date
    expect(calendarSchema.safeParse(value).success).toBe(false)
  })
  it("permits seven explicit closed days, multiple windows and both exception types", () => {
    expect(calendarSchema.safeParse(input()).success).toBe(true)
    const value = input(); value.week.forEach(d => { d.windows = [] }); expect(calendarSchema.safeParse(value).success).toBe(true)
  })
  it("drafts are excluded from availability and future publication not active early", async () => {
    db.scheduleCalendar.findMany.mockResolvedValue([{ ...row({ id: "shop", scope: "SHOP", effectiveFrom: new Date("2020-01-01Z") }), weeklyWindows: row().weeklyWindows }])
    await dayAvailability(client, "shop", "pro", new Date("2026-11-02T09:00Z"), "UTC")
    expect(db.scheduleCalendar.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ publishedAt: { not: null }, effectiveFrom: { lte: new Date("2026-11-02T09:00Z") } }) }))
    db.scheduleCalendar.findMany.mockResolvedValue([row({ scope: "SHOP", effectiveFrom: new Date("2090-01-01Z") })])
    const parts = await daySegments(client, "shop", "pro", new Date("2089-12-31Z"), new Date("2090-01-02Z"), "UTC")
    expect(parts[0].published).toBe(false); expect(parts[1].published).toBe(true)
  })
  it("new revision uses server timezone, rejects DST gap/fold without offset", async () => {
    db.barbershop.findFirst.mockResolvedValue({ timezone: "America/New_York" })
    db.scheduleCalendar.findFirst.mockImplementation(async (...args: unknown[]) => (args[0] as { where: { id?: string } }).where.id ? row({ timezoneSnapshot: "America/New_York", version: 1 }) : null)
    for (const value of [{ date: "2026-03-08", time: "02:30" }, { date: "2026-11-01", time: "01:30" }]) await expect(api().createCalendar(owner, `dst-${value.date}`, { ...input(), ...value })).rejects.toMatchObject({ status: 400 })
    expect(db.scheduleCalendar.create).not.toHaveBeenCalled()
    await api().createCalendar(owner, "fold-offset", { ...input(), date: "2026-11-01", time: "01:30", offsetMinutes: -300 })
    expect(db.scheduleCalendar.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ timezoneSnapshot: "America/New_York", effectiveFrom: new Date("2026-11-01T06:30Z") }) }))
  })
})
