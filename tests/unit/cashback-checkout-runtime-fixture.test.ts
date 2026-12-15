import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

it("creates the shared cashback runtime professional as ACTIVE before linking its service", () => {
  const runtime = readFileSync("tests/integration/cashback-checkout-runtime.ts", "utf8")
  const creation = runtime.match(/const pro = await tx\.professional\.create\(\{ data: \{([^\n]+)\} \}\)/)
  expect(creation).not.toBeNull()
  expect(creation![1]).toMatch(/\bstatus:\s*"ACTIVE"/)
  expect(creation![1]).toContain("barbershopId: tenant")
  const link = runtime.indexOf("await tx.professionalService.create", creation!.index)
  expect(link).toBeGreaterThan(creation!.index!)
  expect(runtime.slice(link, runtime.indexOf("\n", link))).toContain("professionalId: pro.id, serviceId: service.id")
})

it("enables original-error diagnostics for scenarios 6 and 7 without changing rollback or timeouts", () => {
  const runtime = readFileSync("tests/integration/cashback-checkout-runtime.ts", "utf8")
  const scenarios = readFileSync("tests/integration/benefits-checkout-postgres.test.ts", "utf8")
  for (const scenario of ["6", "7"]) expect(runtime).toContain(`process.stderr.write("[cashback-scenario-${scenario}-diagnostic] "`)
  expect(runtime).toContain('failure = diagnose ? e : await safeFailure(e, "rollback_case")')
  expect(runtime).toContain('isolationLevel: "Serializable", maxWait: 5000, timeout')
  expect(runtime).toContain('await checkpoint(tx); throw marker')
  expect(runtime).toContain('expected: assertionValue(property(error, "expected")), actual: assertionValue(property(error, "actual"))')
  expect(scenarios).toContain('}, 60000, "6"), 90000)')
  expect(scenarios).toContain('}, 120000, "7"), 150000)')
  for (const stage of ["assert_pending_recovery_300", "assert_recovered_300_and_granted_zero", "assert_lot_expired", "assert_restoration_exactly_30_days", "assert_original_rule_snapshot_preserved"]) expect(scenarios).toContain(`stage("${stage}")`)
})

it("requires the specific tenant-safe lot rejection and preserves the independent cross-tenant FK check", () => {
  const scenarios = readFileSync("tests/integration/benefits-checkout-postgres.test.ts", "utf8")
  const scenario = scenarios.slice(scenarios.indexOf('it("two real tenants reject'), scenarios.indexOf('it("spent automatic grant'))
  expect(scenario).toContain('expectRejected(tx, "23514", "Cashback lot unavailable"')
  expect(scenario).not.toContain('"Invalid cashback posting"')
  expect(scenario).toContain('expectRejected(tx, "23503", undefined, () => tx.professionalService.create')
  expect(scenario).toContain('accountId: foreignLot.accountId, lotId: foreignLot.id')
  const migration = readFileSync("prisma/migrations/20261128120000_cashback_checkout/migration.sql", "utf8")
  expect(migration).toContain('FROM "CashbackLot" WHERE "barbershopId"=tenant AND id=data->>\'lotId\' AND "accountId"=data->>\'accountId\' FOR UPDATE;')
  expect(migration).toContain("IF l.id IS NULL THEN RAISE EXCEPTION 'Cashback lot unavailable' USING ERRCODE='23514'; END IF;")
})

it("records the original opt-in error before rethrowing it and identifies scenario 3 phases", () => {
  const runtime = readFileSync("tests/integration/cashback-checkout-runtime.ts", "utf8")
  expect(runtime).toContain('process.stderr.write("[cashback-scenario-3-diagnostic] "')
  expect(runtime.indexOf('await diagnostic(e, "original_exception_before_wrapper")')).toBeLessThan(runtime.indexOf('failure = diagnose ? e : await safeFailure'))
  expect(runtime).toContain("if (failure) throw failure")
  expect(runtime).toContain("current_setting('transaction_isolation')")
  const scenarios = readFileSync("tests/integration/benefits-checkout-postgres.test.ts", "utf8")
  for (const stage of ["sale_creation", "partial_payment_consumption_and_grant", "idempotent_payment_replay", "cancellation_compensation_and_restoration", "deferred_constraints_after_cancellation", "compensation_restoration_assertions", "final_assertions_discount_allocation"]) {
    expect(scenarios).toContain(`stage("${stage}")`)
  }
})
