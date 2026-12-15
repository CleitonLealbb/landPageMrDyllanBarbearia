import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { expect, it } from "vitest"
import previous from "../fixtures/cashback-checkout-migrations-before.json"

const sql = readFileSync("prisma/migrations/20261204130000_cashback_sale_close_current_state/migration.sql", "utf8")
const original = readFileSync("prisma/migrations/20261128120000_cashback_checkout/migration.sql", "utf8")
const oldFunction = original.match(/CREATE FUNCTION cashback_check_sale_close\(\)[\s\S]*?\$close\$;/)![0]
const newFunction = sql.match(/CREATE OR REPLACE FUNCTION cashback_check_sale_close\(\)[\s\S]*?\$close\$;/)![0]

it("only replaces the existing function inside one transaction, without recreating its trigger", () => {
  expect(sql.replace(newFunction, "").replace(/\s/g, "")).toBe("BEGIN;COMMIT;")
  expect(sql).not.toMatch(/CREATE\s+(?:CONSTRAINT\s+)?TRIGGER|DROP|ALTER TABLE|INSERT|UPDATE|DELETE/)
  expect(original).toContain('CREATE CONSTRAINT TRIGGER "Sale_cashback_close_consistency" AFTER UPDATE ON "Sale" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cashback_check_sale_close();')
})

it("loads the current Sale by tenant and ID, rejects absence, and never decides state from NEW", () => {
  expect(newFunction).toContain('v_current_sale "Sale"%ROWTYPE;')
  expect(newFunction).toContain('SELECT * INTO v_current_sale FROM "Sale" WHERE "barbershopId"=NEW."barbershopId" AND id=NEW.id;')
  expect(newFunction).toContain("IF NOT FOUND THEN RAISE EXCEPTION 'Cashback sale not found' USING ERRCODE='23514'; END IF;")
  expect(newFunction).not.toMatch(/NEW\.(?:status|"status")/)
  expect(newFunction).toContain("IF v_current_sale.status NOT IN ('PAID','CANCELED')")
  expect(newFunction).toContain("IF v_current_sale.status='CANCELED'")
})

it("preserves the entire remaining function, including Serializable and every compensation rule", () => {
  const reverted = newFunction.replace("CREATE OR REPLACE FUNCTION", "CREATE FUNCTION")
    .replace(' v_current_sale "Sale"%ROWTYPE;', "")
    .replace('  SELECT * INTO v_current_sale FROM "Sale" WHERE "barbershopId"=NEW."barbershopId" AND id=NEW.id;\r\n', "")
    .replace("  IF NOT FOUND THEN RAISE EXCEPTION 'Cashback sale not found' USING ERRCODE='23514'; END IF;\r\n", "")
    .replaceAll("v_current_sale.status", "NEW.status")
  expect(reverted).toBe(oldFunction)
})

it("preserves all 26 previous migration hashes and the payment MVCC update", () => {
  const hashes = { ...previous,
    "20261128120000_cashback_checkout": "651b129667bf6094cfffc0383f4995b00d4da80338e4eec1e47ed12d044267ac",
    "20261204120000_cashback_guard_alias_disambiguation": "b75c4dc4534821690630ea1001a2d2c3e6304dfcf84e3765e168545d9f2b2583",
  }
  expect(Object.keys(hashes)).toHaveLength(26)
  for (const [name, hash] of Object.entries(hashes)) expect(createHash("sha256").update(readFileSync(`prisma/migrations/${name}/migration.sql`)).digest("hex"), name).toBe(hash)
  const guards = readFileSync("prisma/migrations/20261024160100_checkout_sale_voided_guards/migration.sql", "utf8")
  expect(guards).toContain('UPDATE "Sale" SET "version" = "version"')
})

it("asserts the tenant-scoped PAID state after pay and before the scenario 3 checkpoint", () => {
  const runtime = readFileSync("tests/integration/benefits-checkout-postgres.test.ts", "utf8")
  const payment = runtime.indexOf('const { response, input } = await pay(f, id, "partial", 4000)')
  const checkpoint = runtime.indexOf("await checkpoint(tx)", payment)
  const between = runtime.slice(payment, checkpoint)
  expect(between).toContain('where: { barbershopId_id: { barbershopId: f.tenant, id } }, select: { status: true }')
  expect(between).toContain('.status).toBe("PAID")')
})
