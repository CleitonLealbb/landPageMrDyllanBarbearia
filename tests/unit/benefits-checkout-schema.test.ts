import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { Prisma } from "@prisma/client"
import { expect, it } from "vitest"
import previous from "../fixtures/cashback-checkout-migrations-before.json"
import { matchesPrismaChecksum, readMigration } from "../helpers/migration-checksums"
const sql = readFileSync("prisma/migrations/20261128120000_cashback_checkout/migration.sql", "utf8")
it("parenthesizes the restoration CASE in IF and preserves every other migration byte", () => {
  // PostgreSQL compilation returned 42601 without these two parentheses;
  // the otherwise identical definition compiled with them (both rolled back).
  const corrected = String.raw`IS DISTINCT FROM (CASE WHEN l."expiresAt">(data->>'createdAt')::timestamptz THEN l."expiresAt" ELSE (data->>'createdAt')::timestamptz+30*interval '24 hours' END) THEN`
  const original = corrected.replace("FROM (CASE", "FROM CASE").replace("END) THEN", "END THEN")
  expect(sql.split(corrected)).toHaveLength(2)
  const bytes = readFileSync("prisma/migrations/20261128120000_cashback_checkout/migration.sql")
  const restored = Buffer.from(sql.replace(corrected, original), "utf8")
  expect(bytes.length).toBe(41692)
  expect(bytes.length - restored.length).toBe(2)
  expect(createHash("sha256").update(restored).digest("hex")).toBe("d4328d772b0ea91e50bf54d8906eb6ae2fcf140aef9f66d14384967b8a8c416c")
})
// Recorded hashes come from a Windows autocrlf checkout; Prisma 6.6 accepts
// the same script with CRLF or LF, so the check is portable across checkouts.
it("all 24 previous migrations retain their Prisma checksums", () => {
  expect(Object.keys(previous)).toHaveLength(24)
  for (const [name, hash] of Object.entries(previous)) expect(matchesPrismaChecksum(readMigration(name), hash), name).toBe(true)
})
it("single incremental transaction, no historical updates, two new ledger models", () => {
  expect(sql.trim().startsWith("BEGIN;")).toBe(true); expect(sql.trim().endsWith("COMMIT;")).toBe(true)
  expect(sql.match(/CREATE TABLE /g)).toHaveLength(2)
  expect(sql).not.toMatch(/\b(?:TRUNCATE|CASCADE)\b|DELETE FROM|UPDATE "Sale"/)
  expect(sql).toContain('"cashbackEnabled" BOOLEAN NOT NULL DEFAULT false')
  expect(sql).toContain('NEW."cashbackEnabled" IS DISTINCT FROM OLD."cashbackEnabled"')
})
it.each(["CashbackSale", "CashbackRecoveryEntry"])("%s has tenant composite references for every parent", name => {
  const model = Prisma.dmmf.datamodel.models.find(m => m.name === name)!
  for (const r of model.fields.filter(f => f.relationFromFields?.length)) {
    expect(r.relationFromFields?.[0]).toBe("barbershopId")
    expect(r.relationToFields?.[0]).toBe("barbershopId")
    expect(r.relationOnDelete).toBe("Restrict")
  }
})
it("new enum values are not used as enum literals before migration commit", () => {
  expect(sql).not.toMatch(/(?:kind|"kind")\s*=\s*'(?:REDEMPTION|REVOKE)'/)
  expect(sql).toContain("kind::text='REDEMPTION'")
  expect(sql).toContain('"CashbackEntry_single_terminal_kind"')
})
it("guards require atomic sale audit, idempotency, restoration, balance and settlement", () => {
  for (const text of ['i."saleId" IS NOT DISTINCT FROM sale_id', "Cashback redemption aggregate differs", "Cancellation requires cashback restoration", "Negative cashback lot", "Negative cashback recovery", "FOR UPDATE", "TG_OP<>'INSERT'", "cashback_require_checkout"]) expect(sql).toContain(text)
  expect(sql.match(/CREATE CONSTRAINT TRIGGER /g)).toHaveLength(3)
})
it("distinct permission enums are compared explicitly and audit locals do not shadow columns", () => {
  expect(sql).toContain('"permissionLevel"::text=a."roleSnapshot"::text')
  expect(sql).toContain("a.action=v_operation")
  expect(sql).not.toContain("a.action=operation")
})
it("database independently enforces isolation, integer accrual, FEFO and exact expiry", () => {
  expect(sql).toContain("current_setting('transaction_isolation') IS DISTINCT FROM 'serializable'")
  expect(sql.match(/PERFORM cashback_require_serializable\(\)/g)?.length).toBeGreaterThanOrEqual(3)
  expect(sql).toContain('expected:=cashback_checkout_amounts(')
  expect(sql).toContain('(sum(weight) OVER ())::bigint')
  expect(sql).toContain('t.financial_base*p."basisPoints"+5000')
  expect(sql).toContain('ORDER BY remainder DESC,id COLLATE "C"')
  expect(sql).toContain('Cashback FEFO requires earlier available lot')
  expect(sql).toContain('Cashback FEFO allocation differs')
  expect(sql).toContain('earlier.id COLLATE "C"')
  expect(sql).toContain("date_trunc('milliseconds',clock_timestamp())")
  expect(sql).toContain('settlement."createdAt"+p."validityDays"*interval \'24 hours\'')
  expect(sql).toContain("+30*interval '24 hours'")
  expect(sql).not.toMatch(/interval '29 days'|validityDays"\s*-\s*1/)
})
it("PostgreSQL rollback cases and committed concurrency remain separate and default off", () => {
  const rollback = readFileSync("tests/integration/benefits-checkout-postgres.test.ts", "utf8")
  const race = readFileSync("tests/integration/benefits-checkout-concurrency-postgres.test.ts", "utf8")
  const runtime = readFileSync("tests/integration/cashback-checkout-runtime.ts", "utf8")
  expect(rollback.match(/\bit\("/g)).toHaveLength(7)
  expect(rollback).toContain('fixture(tx, `${f.prefix}_OTHER`)')
  expect(rollback).toContain('"RepeatableRead"')
  expect(rollback).toContain('generatedCents: 300')
  expect(rollback).toContain('generatedCents: 180')
  expect(rollback).toContain('"SAVEPOINT foreign_customer"')
  expect(rollback).not.toContain('2500')
  expect(race).toContain('CASHBACK_CHECKOUT_RETAIN_FIXTURES === "AUTHORIZED_DISPOSABLE"')
  expect(race).toContain('await barrier.wait()')
  expect(race).toContain('inventory(observer, prefix)')
  expect(race).not.toMatch(/if\s*\(created\)/)
  expect(runtime).toContain('await assertNoFixtures(b, prefix)')
  expect(runtime).toContain('clock_timestamp()')
})

const aliasRepair = readFileSync("prisma/migrations/20261204120000_cashback_guard_alias_disambiguation/migration.sql", "utf8")
function guardDefinition(text: string) {
  const start = text.indexOf("CREATE OR REPLACE FUNCTION cashback_guard()")
  expect(start).toBeGreaterThanOrEqual(0)
  const end = text.indexOf("$guard$;", start)
  expect(end).toBeGreaterThan(start)
  return text.slice(start, end + "$guard$;".length)
}
function variableAliasCollisions(body: string) {
  const declaration = /\bDECLARE\b([\s\S]*?)\bBEGIN\b/.exec(body)?.[1] ?? ""
  const variables = declaration.split(";").flatMap(part => /^\s*([a-z_]\w*)\s+/i.exec(part)?.[1] ?? [])
  const keywords = new Set(["where", "join", "on", "order", "group", "for", "limit", "set", "union", "having", "returning", "cross", "left", "right", "inner", "full"])
  const aliases = [...body.matchAll(/\b(?:FROM|JOIN)\s+"[^"]+"\s+(?:AS\s+)?([a-z_]\w*)/gi)].map(m => m[1]).filter(name => !keywords.has(name.toLowerCase()))
  return [...new Set(variables.filter(name => aliases.includes(name)))]
}
it("all 25 applied migrations retain their hashes before the incremental alias repair", () => {
  const baseline = { ...previous, "20261128120000_cashback_checkout": "651b129667bf6094cfffc0383f4995b00d4da80338e4eec1e47ed12d044267ac" }
  expect(Object.keys(baseline)).toHaveLength(25)
  for (const [name, checksum] of Object.entries(baseline)) expect(matchesPrismaChecksum(readMigration(name), checksum), name).toBe(true)
})
it("incremental repair replaces only the full cashback_guard without other DDL or data writes", () => {
  expect(aliasRepair.trim().startsWith("BEGIN;")).toBe(true)
  expect(aliasRepair.trim().endsWith("COMMIT;")).toBe(true)
  expect([...aliasRepair.matchAll(/CREATE (?:OR REPLACE )?FUNCTION (\w+)/g)].map(m => m[1])).toEqual(["cashback_guard"])
  expect(aliasRepair).not.toMatch(/^\s*(?:CREATE\s+(?:TABLE|TYPE|INDEX|UNIQUE|TRIGGER)|ALTER|DROP|INSERT|UPDATE|DELETE|TRUNCATE)\b/m)
  const original = guardDefinition(sql)
  const before = String.raw`SELECT 1 FROM "CashbackLot" l WHERE l."barbershopId"=to_jsonb(NEW)->>'barbershopId' AND l.id=to_jsonb(NEW)->>'lotId' AND l."sourceSaleId" IS NOT NULL`
  const after = before.replace('"CashbackLot" l WHERE', '"CashbackLot" entry_lot WHERE').replace(/\bl\./g, "entry_lot.")
  expect(original.split(before)).toHaveLength(2)
  expect(guardDefinition(aliasRepair)).toBe(original.replace(before, after))
  expect(guardDefinition(aliasRepair)).toContain('l "CashbackLot"')
  expect(guardDefinition(aliasRepair)).not.toContain('FROM "CashbackLot" l WHERE')
})
it("detects the original 42702 collision and rejects variable/alias collisions in repaired Phase 2 functions", () => {
  expect(variableAliasCollisions(guardDefinition(sql))).toEqual(["l"])
  expect(variableAliasCollisions(guardDefinition(aliasRepair))).toEqual([])
  const functions = [...sql.matchAll(/CREATE (?:OR REPLACE )?FUNCTION (\w+)\([\s\S]*?AS (\$[a-z_]*\$)([\s\S]*?)\2;/g)]
  expect(functions).toHaveLength(8)
  for (const definition of functions.filter(m => m[1] !== "cashback_guard")) expect(variableAliasCollisions(definition[3]), definition[1]).toEqual([])
})
