import { readFileSync } from "node:fs"
import { expect, it } from "vitest"
import previous from "../fixtures/cashback-usage-migrations-before.json"
import { matchesPrismaChecksum, readMigration } from "../helpers/migration-checksums"
const sql = readFileSync("prisma/migrations/20261127120000_cashback_usage_scope/migration.sql", "utf8")
// Windows-separated fixture paths, compared with Prisma 6.6 checksum rules.
it("preserves all 23 previous SQL files under Prisma checksum rules", () => {
  expect(Object.keys(previous)).toHaveLength(23)
  for (const [file, hash] of Object.entries(previous)) expect(matchesPrismaChecksum(readMigration(file), hash), file).toBe(true)
})
it("adds one nullable scope, one enum and one normalized table without historical writes", () => {
  expect(sql.match(/CREATE TABLE /g)).toHaveLength(1); expect(sql.match(/CREATE TYPE /g)).toHaveLength(1)
  expect(sql).toContain('ADD COLUMN "usageScope" "CashbackUsageScope";')
  expect(sql).not.toMatch(/\b(?:DROP|TRUNCATE|CASCADE|UPDATE|DELETE)\s+"(?:CashbackLot|CashbackPolicyRevision)"/)
  expect(sql).not.toContain('ALTER TABLE "CashbackLot"')
  expect(sql.trim()).toMatch(/^BEGIN;[\s\S]*COMMIT;$/)
})
it("all utilization catalog and policy foreign keys preserve tenant", () => {
  const foreign = [...sql.matchAll(/FOREIGN KEY \(([^)]+)\) REFERENCES "([^"]+)"/g)]
  expect(foreign).toHaveLength(5)
  for (const [, fields, parent] of foreign) if (parent !== "Barbershop") expect(fields).toContain('"barbershopId"')
  expect(sql.match(/CREATE UNIQUE INDEX/g)).toHaveLength(3)
  expect(sql).toContain('num_nonnulls("serviceId","packageId","productId")=1')
})
it("guards require a complete immutable aggregate in the original creation transaction", () => {
  expect(sql).toContain("TG_OP<>'INSERT'"); expect(sql).toContain('p."publishedAt" IS NOT NULL')
  expect(sql).toContain("xmin::text=(txid_current()%4294967296)::text")
  expect(sql).toContain("PERFORM cashback_require_owner")
  expect(sql).toContain("configured='SELECTED' AND target_count=0")
  expect(sql).toContain("DEFERRABLE INITIALLY DEFERRED")
  expect(sql).toContain("BEFORE INSERT ON \"CashbackPolicyRevision\"")
})
it("snapshot function keeps legacy JSON and uses version 2 only for explicitly separated rules", () => {
  expect(sql).toContain('CASE WHEN p."usageScope" IS NULL THEN \'{}\'::jsonb')
  expect(sql).toContain("'ruleVersion',2,'scopePurpose','GENERATION'")
  expect(sql).toContain("'usageTargets'")
  expect(sql).not.toMatch(/CREATE OR REPLACE FUNCTION cashback_guard\(/)
})
