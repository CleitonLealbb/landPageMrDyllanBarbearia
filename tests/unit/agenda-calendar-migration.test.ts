import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import hashes from "../fixtures/agenda-migrations-before-c1.json"
const path = "prisma/migrations/20261103120000_agenda_calendar_publication/migration.sql"
const sql = readFileSync(path, "utf8")
const body = (name: string) => { const match = sql.match(new RegExp(`CREATE (?:OR REPLACE )?FUNCTION "${name}"[\\s\\S]*?AS \\$\\$([\\s\\S]*?)\\$\\$;`)); expect(match, name).not.toBeNull(); return match![1] }
describe("C1 incremental migration protections", () => {
  it.each(Object.entries(hashes))("previous migration remains unchanged: %s", (file, expected) => { const bytes = readFileSync(file, "utf8").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"); expect(createHash("sha256").update(bytes).digest("hex")).toBe(expected) })
  it("DDL is transactional, preflights legacy data while writers are locked, no table/column/backfill/delete/cascade", () => {
    expect(sql.trim().startsWith("BEGIN;")).toBe(true); expect(sql.trim().endsWith("COMMIT;")).toBe(true)
    expect(sql.indexOf("LOCK TABLE")).toBeLessThan(sql.indexOf('DROP CONSTRAINT'))
    expect(sql.indexOf("Existing calendar invariants")).toBeLessThan(sql.indexOf('DROP CONSTRAINT'))
    expect(sql).not.toMatch(/\b(?:CREATE TABLE|ADD COLUMN|TRUNCATE|CASCADE|DELETE FROM)\b/i)
    expect(sql).not.toMatch(/^\s*(?:INSERT INTO|UPDATE "|DROP TABLE)/m)
  })
  it("drafts are excluded from all three publication-only occupancy protections", () => {
    for (const name of ["ScheduleCalendar_published_open_shop", "ScheduleCalendar_published_open_professional", "ScheduleCalendar_published_no_overlap"]) {
      const statement = sql.slice(sql.indexOf(`"${name}"`)).split(";")[0]
      expect(statement).toContain('"publishedAt" IS NOT NULL')
    }
    expect(sql).toContain("tstzrange(\"effectiveFrom\",\"effectiveUntil\",'[)')")
  })
  it("preserves signatures, checks expectedRevision in the database and uses scoped transactional advisory lock", () => {
    const guard = body("agenda_guard_calendar")
    expect(guard).toContain("pg_advisory_xact_lock(hashtextextended")
    expect(guard).toContain('NEW."professionalId"')
    expect(guard).toContain("published_version")
    expect(guard).toContain("'agenda.calendar.publish',to_jsonb(OLD),to_jsonb(NEW),published_version")
    expect(guard).toContain('OLD."effectiveUntil" IS NOT NULL')
    expect(guard).toContain("to_jsonb(NEW)-ARRAY['effectiveUntil','supersededById']")
    expect(sql).not.toMatch(/DROP (?:FUNCTION|TRIGGER)/)
  })
  it("complete same-transaction audit validates author, before/after, content and revision source", () => {
    const audit = body("agenda_calendar_audit_actor")
    for (const text of ["pg_current_xact_id()::text", "agenda_actor_scope", "before_image", "after_image", "calendarContent", "expectedRevision", "sourceCalendarId", "Ambiguous calendar audit"]) expect(audit).toContain(text)
    const deferred = body("agenda_deferred_calendar")
    expect(deferred).not.toContain("must be published before commit")
    expect(deferred).toContain("agenda.calendar.revision"); expect(deferred).toContain("Supersession requires atomic successor")
    expect(deferred).toContain('c."effectiveFrom"=NEW."effectiveUntil"')
  })
  it("persisted draft snapshots are immutable; audit seals even before SET CONSTRAINTS drains parent", () => {
    const child = body("agenda_guard_calendar_child")
    expect(child).toContain("c.xmin=pg_current_xact_id()::xid")
    expect(child).toContain("AND NOT EXISTS (SELECT 1 FROM \"CheckoutAuditEvent\"")
    expect(child).toContain("agenda.calendar.revision")
    expect(sql).not.toContain('DROP TRIGGER "ScheduleWeeklyWindow_immutable"')
  })
  it("future publication allowed without weakening positive intervals or already bounded history", () => {
    const check = sql.slice(sql.indexOf('ADD CONSTRAINT "ScheduleCalendar_revision_check"'), sql.indexOf('DROP INDEX'))
    expect(check).not.toContain('"publishedAt">="effectiveFrom"')
    expect(check).toContain('"effectiveUntil">"effectiveFrom"')
    expect(body("agenda_guard_calendar")).toContain('NEW."effectiveFrom"<NEW."publishedAt"')
  })
})
