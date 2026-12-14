import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const sql = readFileSync("prisma/migrations/20261112120000_agenda_authorized_overlap/migration.sql", "utf8")
const previous = {
  "0_init": "c09df9b830518b419745fb67ab71b30ddad44afb7555bc40c6937058740c0db7",
  "20260725021546_canonical_roles_and_session_version": "24ad42ac8c093c5a69d621fe0ffd35f588ac05a0c7bea7556ef81eb288c1d033",
  "20260806222509_mobile_customer_catalog_foundation": "8d213108e519a80c926bfadb2a5fcd825efa240b17f29db52ba23a94263454ad",
  "20260813010000_service_categories": "ca8dac3f2978705af612e2c243206cac94efad60a428f6dd20b9e310923e3446",
  "20260813020000_link_owner_professional_profile": "a142cfde984e2caf0ea685d5a4fccd5e1250a1ce81aecf4334376b8408fbbda4",
  "20260814010000_service_packages": "668eccd10cd0513dd8bdb7cebea7c02d4262ff22fedec63f749733f78a45b8e5",
  "20260814020000_service_package_duration": "6a642bd8a2c34dbbc0c80eb99d50f52fbcd6d60a4cb4042e30c6b7be949a6d7f",
  "20260924_add_tv_media": "b748b5c342cf75cd586872051825abe62f3a08fad662ce85e873488acb1b9506",
  "20260929_add_tv_media_duration": "fec745eafd755599ce4e81507a46ca4f13a7fabca409c289e399266d8bfcf02a",
  "20261022120000_checkout_pdv_foundation": "b40706bafc64c50961fbc3145aa4cb871638e1c5dd0039ed3db7c415aad8a38f",
  "20261022130000_checkout_duration_snapshots": "b2fa0455fcab9d52be76beed0b5d49c862045fdeecf5a041db585dcaa9f1352b",
  "20261024160000_checkout_sale_voided_enum": "4ba7dce976ebaa6425db45360b0da7997be2c5d6e95d0f1c40b27891f362710e",
  "20261024160100_checkout_sale_voided_guards": "bf89772de2b1108a6edacdcf984416152dbc5dc681447fec06b1953274817d61",
  "20261024170000_checkout_pending_snapshots": "3d7d0d2c1656bf226e12ea812eee90afc5991a5d1b29b34b7a9b747a9996a008",
  "20261029120000_agenda_foundation": "e628922588460cb5a988e72d545990ee4169814200b1378e877ea3f1c44c366e",
  "20261029120100_agenda_checkout_links": "e5cbb42f39e025b23e92e1fc2d4b109a5cf205835cb6ba6a2529b3d13d30d24c",
  "20261030120000_agenda_barber_self_booking": "6fbfda14a087189d7eae5145a1c6a80f0090cbad3a017764de225ae9a64a4937",
  "20261103120000_agenda_calendar_publication": "622a180afabcfd007093d9dd4e74f08e848f58155705e92f91a47e64e89bb782",
  "20261104120000_agenda_professional_calendar_inheritance": "69b0b2bf0ff54f9f2bfdd2f451ce205c8e678521f948eb8e6fbce11687a827a0"
}

describe("Agenda authorized overlap incremental migration", () => {
  it("preserves previous migration content across Git LF/CRLF checkouts", () => {
    // Raw working-tree hashes were also compared before/after this delivery.
    // Normalize only CRLF here so this regression remains portable in CI.
    for (const [name, hash] of Object.entries(previous)) expect(createHash("sha256").update(readFileSync(`prisma/migrations/${name}/migration.sql`, "utf8").replace(/\r\n/g, "\n")).digest("hex"), name).toBe(hash)
  })
  it("changes only one column and one exclusion, adding a complementary guard without weakening existing guards", () => {
    expect(sql.match(/ADD COLUMN/g)).toHaveLength(1)
    expect(sql).toContain('ADD COLUMN "overlapAuthorization" JSONB')
    expect(sql.match(/CREATE FUNCTION/g)).toHaveLength(1)
    expect(sql.match(/CREATE TRIGGER/g)).toHaveLength(1)
    expect(sql).not.toMatch(/CREATE TABLE|CREATE TYPE|DELETE FROM|TRUNCATE|CASCADE|DROP (TABLE|FUNCTION|TRIGGER)/)
    expect(sql).toContain('WHERE ("releasedAt" IS NULL AND "overlapAuthorization" IS NULL)')
    expect(sql.trim().startsWith("BEGIN;")).toBe(true)
    expect(sql.trim().endsWith("COMMIT;")).toBe(true)
  })
  it("covers both directions, owner role, scoped locks, snapshots and the maximum concurrency", () => {
    expect(sql).toContain("current_setting('transaction_isolation') <> 'serializable'")
    expect(sql).toContain('NEW."professionalId" FOR UPDATE')
    expect(sql).toContain('IF approval IS NULL THEN')
    expect(sql).toContain('IF conflicts_count > 0 THEN')
    expect(sql).toContain('"agenda_actor_scope"(NEW."barbershopId",NEW."createdById",NEW."professionalId",true)')
    expect(sql).toContain('c->\'appointmentVersion\' = to_jsonb(occupation.appointment_version)')
    expect(sql).toContain('occupation."kind" <> \'APPOINTMENT\'')
    expect(sql).toContain('greatest(NEW."startsAt",a."startsAt",b."startsAt") < least(NEW."endsAt",a."endsAt",b."endsAt")')
    expect(sql).toContain('NEW."overlapAuthorization" IS DISTINCT FROM OLD."overlapAuthorization"')
    expect(sql).toContain("IS DISTINCT FROM TRUE THEN")
  })
})
