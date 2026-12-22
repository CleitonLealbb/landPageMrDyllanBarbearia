import { readFileSync } from "node:fs"
import { expect, it } from "vitest"
import previous from "../fixtures/benefits-migrations-before.json"
import { matchesPrismaChecksum, readMigration } from "../helpers/migration-checksums"
const sql = readFileSync("prisma/migrations/20261126120000_customer_cashback_foundation/migration.sql", "utf8")
// Fixture keys were recorded with Windows separators; resolve them portably and
// compare with Prisma 6.6 checksum rules instead of checkout-specific bytes.
it("all 22 preexisting migration hashes are preserved", () => {
  expect(Object.keys(previous)).toHaveLength(22)
  for (const [path, hash] of Object.entries(previous)) expect(matchesPrismaChecksum(readMigration(path), hash), path).toBe(true)
})
it("one additive migration creates five models and three enums, with no financial backfill", () => {
  expect(sql.match(/CREATE TABLE /g)).toHaveLength(5); expect(sql.match(/CREATE TYPE /g)).toHaveLength(3)
  expect(sql.trim().startsWith("BEGIN;")).toBe(true); expect(sql.trim().endsWith("COMMIT;")).toBe(true)
  expect(sql).not.toMatch(/\b(?:DROP|TRUNCATE|CASCADE)\b/)
  expect(sql).not.toMatch(/(?:ALTER TABLE|INSERT INTO|UPDATE) "(?:Sale|Payment|CashMovement|CommissionEntry)"/)
})
it("every non-tenant FK preserves tenant; lot/account references cannot be mixed", () => {
  const keys = [...sql.matchAll(/FOREIGN KEY \(([^)]+)\) REFERENCES "([^"]+)"\(([^)]+)\)/g)]
  expect(keys.length).toBe(18)
  for (const [, fields, parent, refs] of keys) if (parent !== "Barbershop") { expect(fields).toContain('"barbershopId"'); expect(refs).toContain('"barbershopId"') }
  expect(sql).toContain('FOREIGN KEY ("barbershopId", "lotId", "accountId") REFERENCES "CashbackLot"("barbershopId", "id", "accountId")')
})
it("immutable content and final publication coexist with a trigger-only projection", () => {
  expect(sql).toContain("OLD.\"publishedAt\" IS NOT NULL")
  expect(sql).toContain("pg_trigger_depth()<2")
  expect(sql).toContain("TG_OP<>'INSERT'")
  expect(sql).toContain('"CashbackEntry_projection" AFTER INSERT')
  expect(sql).toContain('"CashbackAccount_balance_check" CHECK ("postedBalanceCents">=0)')
})
it("deferred audit proves same transaction, current owner and no fictional sale", () => {
  expect(sql.match(/CREATE CONSTRAINT TRIGGER /g)).toHaveLength(4)
  expect(sql).toContain("a.xmin::text=(txid_current() % 4294967296)::text")
  expect(sql).toContain("i.xmin::text=(txid_current() % 4294967296)::text")
  expect(sql).toContain('i."saleId" IS NULL')
  expect(sql).toContain("u.role='BARBERSHOP_OWNER'")
  expect(sql).toContain('WHERE id=NEW."barbershopId" FOR UPDATE')
})
it("a lot has exactly one grant and at most one full expiration, protected by uniqueness", () => {
  expect(sql).toContain('"CashbackEntry_barbershopId_lotId_kind_key"')
  expect(sql).toContain('NEW."amountCents"<>l."amountCents"')
  expect(sql).toContain('l."expiresAt">statement_timestamp()')
  expect(sql).toContain("Cashback lot requires grant entry")
  expect(sql).toContain("Cashback projection differs from ledger")
})
it("new timestamps are timezone-aware and deferred variables cannot shadow audit columns", () => {
  expect(sql.match(/TIMESTAMPTZ\(3\)/g)).toHaveLength(6)
  expect(sql).toContain("a.entity=v_entity")
  expect(sql).toContain("a.action=v_operation")
  expect(sql).not.toContain("a.entity=entity")
  expect(sql).not.toContain("a.action=operation")
})
