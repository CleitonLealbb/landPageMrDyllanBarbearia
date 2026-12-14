import { beforeEach, describe, expect, it } from "vitest"
import { draftMetadataReader } from "@/lib/agenda/calendar-draft-metadata"
import { db, client, setupAgenda } from "../setup/agenda"
type Header = Parameters<ReturnType<typeof draftMetadataReader>>[0]
const now = new Date("2026-11-04T12:00:00Z")
const header = (changes: Partial<Header> = {}): Header => ({ id: "published", scope: "SHOP", professionalId: null, version: 1, timezoneSnapshot: "UTC", publishedAt: new Date("2020-01-01Z"), effectiveFrom: new Date("2020-01-01Z"), effectiveUntil: null, ...changes })
const draft = (changes: Partial<Header> = {}) => header({ id: "draft", version: 2, publishedAt: null, effectiveFrom: new Date("2099-01-01Z"), ...changes })
beforeEach(() => {
  setupAgenda()
  db.scheduleCalendar.findFirst.mockResolvedValue(header())
  db.checkoutAuditEvent.findFirst.mockImplementation(async (...args: unknown[]) => {
    const where = (args[0] as { where: { action: unknown } }).where
    return { createdAt: new Date("2026-11-03T09:00:00Z"), metadata: { _agendaTransactionId: where.action === "agenda.calendar.publish" ? "100" : "200", sourceCalendarId: "published" } }
  })
})
describe("Read-only immutable draft provenance", () => {
  it("derives creation time and base from audit, not application date; returns no raw metadata", async () => {
    const result = await draftMetadataReader(client, "shop", "UTC", now)(draft(), header())
    expect(result).toEqual({ createdAt: "2026-11-03T09:00:00.000Z", sourceCalendarId: "published", basePublicationId: "published", draftCompatible: true })
    expect(JSON.stringify(result)).not.toContain("_agendaTransactionId")
    expect(db.scheduleCalendar.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { barbershopId: "shop", id: "published" } }))
    expect(db.checkoutActor.create).not.toHaveBeenCalled(); expect(db.checkoutAuditEvent.create).not.toHaveBeenCalled()
  })
  it("old base is historical even if the draft revision is higher than the new publication", async () => {
    expect((await draftMetadataReader(client, "shop", "UTC", now)(draft({ version: 8 }), header({ id: "replacement", version: 3 }))).draftCompatible).toBe(false)
  })
  it("future publication, missing evidence, closed publication or wrong timezone cannot be auto-selected", async () => {
    for (const latest of [header({ effectiveFrom: new Date("2090-01-01Z") }), header({ effectiveUntil: new Date("2026-11-01Z") })]) expect((await draftMetadataReader(client, "shop", "UTC", now)(draft(), latest)).draftCompatible).toBe(false)
    expect((await draftMetadataReader(client, "shop", "America/Cuiaba", now)(draft(), header())).draftCompatible).toBe(false)
    db.checkoutAuditEvent.findFirst.mockResolvedValue(null)
    expect((await draftMetadataReader(client, "shop", "UTC", now)(draft(), header())).draftCompatible).toBe(false)
  })
  it("first proven draft without a publication is compatible; published rows need no provenance query", async () => {
    db.checkoutAuditEvent.findFirst.mockResolvedValue({ createdAt: now, metadata: { _agendaTransactionId: "200" } })
    const reader = draftMetadataReader(client, "shop", "UTC", now)
    expect((await reader(draft({ version: 1 }), null)).draftCompatible).toBe(true)
    db.checkoutAuditEvent.findFirst.mockClear(); expect((await reader(header(), header())).draftCompatible).toBe(false); expect(db.checkoutAuditEvent.findFirst).not.toHaveBeenCalled()
  })
  it("follows draft ancestry and does not mistake a later publication of the source for the original base", async () => {
    db.scheduleCalendar.findFirst.mockImplementation(async (...args: unknown[]) => (args[0] as { where: { id: string } }).where.id === "middle" ? header({ id: "middle", version: 2 }) : header())
    db.checkoutAuditEvent.findFirst.mockImplementation(async (...args: unknown[]) => {
      const { entityId, action } = (args[0] as { where: { entityId: string; action: unknown } }).where
      const stamp = action === "agenda.calendar.publish" ? entityId === "middle" ? "300" : "100" : entityId === "middle" ? "150" : "200"
      return { createdAt: now, metadata: { _agendaTransactionId: stamp, sourceCalendarId: entityId === "middle" ? "published" : "middle" } }
    })
    const result = await draftMetadataReader(client, "shop", "UTC", now)(draft({ version: 3 }), header({ id: "middle", version: 2 }))
    expect(result.basePublicationId).toBe("published"); expect(result.draftCompatible).toBe(false)
  })
  it("cross-scope provenance is rejected and every query remains tenant-scoped", async () => {
    db.scheduleCalendar.findFirst.mockResolvedValue(header({ scope: "PROFESSIONAL", professionalId: "foreign-pro" }))
    expect((await draftMetadataReader(client, "shop", "UTC", now)(draft(), header())).draftCompatible).toBe(false)
    for (const [args] of db.checkoutAuditEvent.findFirst.mock.calls) expect(args).toMatchObject({ where: { barbershopId: "shop" } })
  })
  it("a long legitimate draft ancestry remains compatible; traversal requires decreasing revisions", async () => {
    db.scheduleCalendar.findFirst.mockImplementation(async (...args: unknown[]) => {
      const id = (args[0] as { where: { id: string } }).where.id
      return id === "published" ? header() : draft({ id, version: Number(id.split("-")[1]) })
    })
    db.checkoutAuditEvent.findFirst.mockImplementation(async (...args: unknown[]) => {
      const { entityId, action } = (args[0] as { where: { entityId: string; action: unknown } }).where, version = Number(entityId.split("-")[1])
      return { createdAt: now, metadata: { _agendaTransactionId: action === "agenda.calendar.publish" ? "100" : String(100 + version), sourceCalendarId: version === 2 ? "published" : `draft-${version - 1}` } }
    })
    expect((await draftMetadataReader(client, "shop", "UTC", now)(draft({ id: "draft-40", version: 40 }), header())).draftCompatible).toBe(true)
  })
})
