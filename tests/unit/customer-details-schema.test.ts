import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { Prisma } from "@prisma/client"
import { expect, it } from "vitest"
import historical from "../fixtures/customer-migrations-before-details.json"
const sql = readFileSync("prisma/migrations/20261125120000_customer_administrative_details/migration.sql", "utf8")
const models = Prisma.dmmf.datamodel.models
const customer = models.find(m => m.name === "BarbershopCustomer")!
it("pins all 21 previous migrations without depending on checkout line endings", () => {
  expect(historical).toHaveLength(21)
  // Raw hashes are retained in the fixture and verified for this delivery.
  // Permanent regression also runs on checkouts with a different core.autocrlf.
  for (const row of historical) expect(createHash("sha256").update(readFileSync(row.path, "utf8").replace(/\r\n/g, "\n")).digest("hex"), row.path).toBe(row.normalizedSha256)
})
it("adds only five columns, three indexes, three checks, one FK, two functions and one trigger, replacing one guard", () => {
  expect(sql.match(/ADD COLUMN/g)).toHaveLength(5)
  expect(sql.match(/CREATE (?:UNIQUE )?INDEX/g)).toHaveLength(3)
  expect(sql.match(/ADD CONSTRAINT[^\n]+CHECK/g)).toHaveLength(3)
  expect(sql.match(/FOREIGN KEY/g)).toHaveLength(1)
  expect(sql.match(/CREATE FUNCTION/g)).toHaveLength(2)
  expect(sql.match(/CREATE OR REPLACE FUNCTION/g)).toHaveLength(1)
  expect(sql.match(/CREATE TRIGGER/g)).toHaveLength(1)
  expect(sql.replace(/--[^\n]*/g, "")).not.toMatch(/CREATE TABLE|CREATE TYPE|DROP\s|DELETE FROM|TRUNCATE/)
  expect(sql.trim()).toMatch(/^BEGIN;[\s\S]*COMMIT;$/)
})
it("tenant row update is atomic; unique index and immutable customer guard preserve issued numbers", () => {
  expect(customer.uniqueFields).toContainEqual(["barbershopId", "codeNumber"])
  expect(sql).toContain('UPDATE "Barbershop" SET "customerCodeSequence" = "customerCodeSequence" + 1')
  expect(sql).toContain('WHERE "id" = NEW."barbershopId" RETURNING "customerCodeSequence" INTO NEW."codeNumber"')
  expect(sql).toContain('NEW."codeNumber" <> 0')
  expect(sql).toContain('NEW."customerCodeSequence" < OLD."customerCodeSequence"')
  expect(sql).toContain('OLD."createdAt", OLD."customerAccountId", OLD."codeNumber"')
  expect(sql).toContain("TG_OP = 'DELETE'")
  expect(sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION customers_guard_admin_profile"))).not.toMatch(/max\("codeNumber"\)/)
})
it("preference FK includes tenant; guard requires active barber and shares the row lock", () => {
  const relation = customer.fields.find(f => f.name === "preferredProfessional")!
  expect(relation).toMatchObject({ relationFromFields: ["barbershopId", "preferredProfessionalId"], relationToFields: ["barbershopId", "id"], relationOnDelete: "Restrict" })
  expect(sql).toContain('AND "status" = \'ACTIVE\' AND "permissionLevel" = \'BARBER\' FOR SHARE')
  expect(sql).toContain('statement_timestamp() AT TIME ZONE tenant_timezone')
})
it("legacy numbering is deterministic and dates/consent are not invented", () => {
  expect(sql).toContain('PARTITION BY "barbershopId" ORDER BY "createdAt", "id"')
  expect(sql).not.toMatch(/SET\s+"(?:createdAt|updatedAt|marketingConsent|birthDate|cpf)"/)
  expect(customer.fields.find(f => f.name === "marketingConsent")).toMatchObject({ default: false, isRequired: true })
  expect(customer.fields.find(f => f.name === "birthDate")).toMatchObject({ type: "DateTime", isRequired: false })
  expect(customer.fields.find(f => f.name === "customerAccountId")?.isRequired).toBe(false)
})
