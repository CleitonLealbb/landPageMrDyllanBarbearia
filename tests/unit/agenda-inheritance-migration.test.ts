import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import manifest from "../fixtures/agenda-migrations-before-inheritance.json"
const sql = readFileSync("prisma/migrations/20261104120000_agenda_professional_calendar_inheritance/migration.sql", "utf8")
describe("Inheritance migration is strictly incremental", () => {
  it.each(Object.entries(manifest))("keeps previous SQL checksum: %s", (path, hash) => expect(createHash("sha256").update(readFileSync(path, "utf8").replace(/\r\n/g, "\n")).digest("hex")).toBe(hash))
  it("replaces exactly two existing function signatures without dropping any protection or changing CHECKs", () => {
    expect(Object.keys(manifest)).toHaveLength(18)
    expect(sql.match(/CREATE OR REPLACE FUNCTION "(\w+)"\(\) RETURNS trigger/g)).toEqual(['CREATE OR REPLACE FUNCTION "agenda_guard_calendar"() RETURNS trigger', 'CREATE OR REPLACE FUNCTION "agenda_deferred_calendar"() RETURNS trigger'])
    expect(sql.trim().startsWith("BEGIN;")).toBe(true); expect(sql.trim().endsWith("COMMIT;")).toBe(true)
    expect(sql.indexOf('LOCK TABLE "ScheduleCalendar"')).toBeLessThan(sql.indexOf("CREATE OR REPLACE"))
    expect(sql).not.toMatch(/^\s*(?:DROP|ALTER|DELETE|UPDATE|INSERT|TRUNCATE|CREATE (?:TABLE|INDEX|TRIGGER|TYPE))/m)
  })
  it("closure is limited to a current open professional publication and a positive real interval", () => {
    const branch = sql.slice(sql.indexOf("-- The ONLY additional"), sql.indexOf("-- One monotonic"))
    for (const fragment of ['OLD."scope"<>\'PROFESSIONAL\'', 'OLD."effectiveUntil" IS NOT NULL', 'NEW."effectiveUntil"<=OLD."effectiveFrom"', 'NEW."effectiveUntil">clock_timestamp()', 'published_version<>OLD."version"', "'agenda.calendar.inherit'", 'RETURN NEW;']) expect(branch).toContain(fragment)
    expect(branch).toContain("to_jsonb(NEW)-ARRAY['effectiveUntil','supersededById']")
    expect(branch).toContain('c."effectiveFrom">NEW."effectiveUntil"')
    expect(branch).toContain('c."scope"=\'SHOP\'')
  })
  it("both guards verify full database-stamped audit and original supersession still requires successor", () => {
    expect(sql.match(/'agenda.calendar.inherit',to_jsonb\(OLD\),to_jsonb\(NEW\),OLD\."version"/g)).toHaveLength(2)
    expect(sql.match(/_agendaTransactionId'=pg_current_xact_id\(\)::text/g)).toHaveLength(3)
    expect(sql).toContain("Supersession requires atomic successor")
    expect(sql).toContain('author<>NEW."supersededById"')
  })
  it("publishing a pre-inheritance draft loses the race; a new transaction/revision may personalize again", () => {
    const publication = sql.slice(sql.indexOf('ELSIF OLD."publishedAt" IS NULL'), sql.indexOf('-- The ONLY additional'))
    expect(publication).toContain("SELECT min((a.\"metadata\"->>'_agendaTransactionId')::numeric)")
    expect(publication).toContain("draft_tx IS NULL OR draft_tx<=inherited_tx")
    expect(publication).toContain("c.\"version\"=published_version")
    expect(publication.indexOf("draft_tx<=inherited_tx")).toBeLessThan(publication.indexOf("'agenda.calendar.publish'"))
  })
})
