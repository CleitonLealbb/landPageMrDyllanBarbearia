import { readFileSync } from "node:fs"
import { Prisma } from "@prisma/client"
import { expect, it } from "vitest"
const sql = readFileSync("prisma/migrations/20261124120000_customer_admin_profile/migration.sql", "utf8")
const model = Prisma.dmmf.datamodel.models.find(m => m.name === "BarbershopCustomer")!
it("reuses the original relationship timestamp and makes login identity optional", () => {
  expect(model.fields.find(f => f.name === "createdAt")).toMatchObject({ hasDefaultValue: true, default: { name: "now" } })
  expect(model.fields.find(f => f.name === "customerAccountId")?.isRequired).toBe(false)
  expect(model.uniqueFields).toContainEqual(["barbershopId", "phoneNormalized"])
  expect(model.fields.filter(f => /since|relationship/i.test(f.name))).toEqual([])
})
it("migration changes only customer profiles, copies existing explicit links and preserves timestamps", () => {
  expect(sql.trim().startsWith("BEGIN;")).toBe(true); expect(sql.trim().endsWith("COMMIT;")).toBe(true)
  expect(sql.match(/ADD COLUMN/g)).toHaveLength(5)
  expect(sql.match(/CREATE FUNCTION/g)).toHaveLength(2); expect(sql.match(/CREATE TRIGGER/g)).toHaveLength(1)
  const update = sql.slice(sql.indexOf('UPDATE "BarbershopCustomer" c'), sql.indexOf("CREATE UNIQUE INDEX"))
  expect(update).toContain('a."id" = c."customerAccountId"')
  expect(update).not.toMatch(/createdAt|updatedAt/)
  expect(sql).not.toMatch(/(?:INSERT INTO|UPDATE|DELETE FROM) "CustomerAccount"/)
  expect(sql).not.toMatch(/DROP TABLE|TRUNCATE|DELETE FROM/)
})
it("preflights duplicate phones, unique includes tenant, and identity/date cannot mutate", () => {
  expect(sql.indexOf("HAVING count(*) > 1")).toBeLessThan(sql.indexOf('UPDATE "BarbershopCustomer" c'))
  expect(sql).toContain('ON "BarbershopCustomer"("barbershopId", "phoneNormalized")')
  expect(sql).toContain('IS DISTINCT FROM (OLD."id", OLD."barbershopId", OLD."createdAt", OLD."customerAccountId")')
  expect(sql).toContain('NEW."phoneNormalized" := customers_admin_phone_key(NEW."phone")')
  expect(sql).toContain("TG_OP = 'DELETE'")
})
