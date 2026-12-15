import type { Prisma } from "@prisma/client"
import { randomUUID } from "node:crypto"
import { describe, expect, it, vi } from "vitest"
import { enabled, clients, prerequisite, checkpoint, fixture, field, pending, pay, rollbackCase, expectRejected, assertNoFixtures, hasPostgresReason, databaseTime, safeFailure } from "./cashback-checkout-runtime"
vi.mock("@/lib/prisma", () => { throw new Error("Cashback runtime cannot reach singleton") })
const suite = enabled ? describe : describe.skip
suite("Cashback Phase 2 PostgreSQL, opt-in only", () => {
  it("lower isolation is refused by PostgreSQL; SQL failure after PAID rolls back every fixture", async () => {
    const { a, b } = await clients(), prefix = `CASHBACK_CHECKOUT_FAILURE_${randomUUID()}`
    const { sqlstate: diagnosticState } = await import("@/lib/agenda/errors")
    let stage = "prerequisite", operation = "migration_lookup", lastAssertion = "none"
    let configuredIsolation: string | null = null, effectiveIsolation: string | null = null
    let lastOperationError: unknown
    const property = (value: unknown, key: string): unknown => value && typeof value === "object" ? Reflect.get(value, key) : undefined
    const sensitive = (() => {
      const raw = process.env.CASHBACK_CHECKOUT_POSTGRES_URL
      if (!raw) return []
      const url = new URL(raw)
      return [raw, url.href, url.hostname, url.host, url.username, url.password, decodeURIComponent(url.username), decodeURIComponent(url.password)].filter(Boolean).sort((x, y) => y.length - x.length)
    })()
    const sanitized = (value: unknown): unknown => {
      if (value == null) return null
      if (typeof value === "string") {
        let text = value
        for (const secret of sensitive) text = text.split(secret).join("[REDACTED]")
        return text.replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, "[CONNECTION_REDACTED]")
          .replace(/ep-[a-z0-9-]+(?:\.[a-z0-9-]+)*\.neon\.tech/gi, "[HOST_REDACTED]")
          .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[EMAIL_REDACTED]")
          .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[ID_REDACTED]")
          .replace(/\bc[a-z0-9]{24,}\b/g, "[ID_REDACTED]")
          .replace(/\b\d{10,14}\b/g, "[NUMBER_REDACTED]")
          .split("\n").map(line => /^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER)\b/i.test(line) ? "[SQL_REDACTED]" : line).join("\n")
      }
      if (typeof value === "number" || typeof value === "boolean") return value
      if (typeof value === "bigint") return value.toString()
      return { type: value instanceof Error ? value.constructor.name : typeof value, keys: typeof value === "object" ? Object.keys(value) : [] }
    }
    const diagnostic = (error: unknown, event: string) => {
      const meta = property(error, "meta")
      const message = property(error, "message")
      const context = property(meta, "where") ?? property(error, "where")
      const responsible = [message, property(meta, "message"), context].filter((v): v is string => typeof v === "string").join("\n").match(/\b(?:cashback|checkout|agenda)_[a-z0-9_]+\b/g)
      // Bypass Vitest's console interception: its JSON reporter omits console
      // events, whereas direct stderr preserves the original sanitized error.
      process.stderr.write("[cashback-scenario-1-diagnostic] " + JSON.stringify({
        event, stage, operation, lastAssertion,
        kind: error instanceof Error ? error.constructor.name : typeof error,
        message: sanitized(message), databaseMessage: sanitized(property(meta, "message") ?? property(meta, "database_error")),
        expected: sanitized(property(error, "expected")), actual: sanitized(property(error, "actual")), operator: sanitized(property(error, "operator")),
        prismaCode: sanitized(property(error, "code") ?? property(error, "errorCode")), sqlstate: diagnosticState(error) ?? null,
        metaCode: sanitized(property(meta, "code")), context: sanitized(context), responsibleObject: responsible ? [...new Set(responsible)] : null,
        configuredIsolation, effectiveIsolation,
      }) + "\n")
    }
    a.$use(async (params, next) => {
      operation = `${params.model ?? "raw"}.${params.action}`
      try { return await next(params) }
      catch (error) { lastOperationError = error; diagnostic(error, "original_operation_exception"); throw error }
    })
    try {
      await prerequisite(a)
      for (const isolationLevel of ["ReadCommitted", "RepeatableRead"] as const) {
        const isolatedPrefix = `${prefix}_${isolationLevel}`
        let rejected: unknown
        configuredIsolation = isolationLevel; effectiveIsolation = null; lastOperationError = undefined
        try {
          await a.$transaction(async tx => {
            stage = "effective_isolation"
            effectiveIsolation = (await tx.$queryRaw<{ isolation: string }[]>`SELECT current_setting('transaction_isolation') AS isolation`)[0].isolation
            stage = "fixture_and_pending"
            const f = await fixture(tx, isolatedPrefix), id = await pending(f, "isolation")
            stage = "constraints_before_lower_isolation_payment"
            await checkpoint(tx)
            stage = "lower_isolation_payment"
            await pay(f, id, "isolation", 4000)
            throw new Error("Isolation guard did not reject the operation") // Still roll back if guard regresses.
          }, { isolationLevel, timeout: 60000 })
        } catch (e) { rejected = e; diagnostic(e, "lower_isolation_transaction_exception") }
        const { sqlstate } = await import("@/lib/agenda/errors")
        lastAssertion = "lower_isolation_SQLSTATE_equals_23514"
        expect(sqlstate(rejected)).toBe("23514")
        lastAssertion = "lower_isolation_exact_guard_reason"
        expect(hasPostgresReason(rejected, "Cashback financial postings require Serializable")).toBe(true)
        lastAssertion = "lower_isolation_zero_fixtures"
        await assertNoFixtures(b, isolatedPrefix)
      }
      let failure: unknown
      configuredIsolation = "Serializable"; effectiveIsolation = null; lastOperationError = undefined
      try {
        await a.$transaction(async tx => {
          stage = "effective_isolation"
          effectiveIsolation = (await tx.$queryRaw<{ isolation: string }[]>`SELECT current_setting('transaction_isolation') AS isolation`)[0].isolation
          stage = "fixture_and_pending"
          const f = await fixture(tx, prefix), id = await pending(f, "failure")
          stage = "constraints_before_injected_failure"
          await checkpoint(tx)
          stage = "cashback_preview"
          const quote = await f.checkout.previewCashback(f.ctx, id, 4000)
          const injected = new Proxy(tx, { get(target, key) {
            if (key === "cashbackEntry") return new Proxy(target.cashbackEntry, { get(delegate, method) {
              if (method === "create") return async (input: Prisma.CashbackEntryCreateArgs) => {
                stage = "ledger_write_before_failure"
                const written = await delegate.create(input)
                stage = "injected_SQL_failure"
                await target.$queryRawUnsafe("SELECT 1 / 0") // Intentional SQL failure, no DDL or repair.
                return written
              }
              return Reflect.get(delegate, method)
            } })
            const value = Reflect.get(target, key)
            return typeof value === "function" ? value.bind(target) : value
          } })
          const { createCheckoutServices } = await import("@/lib/checkout/factory")
          stage = "finalize_before_injected_failure"
          await createCheckoutServices(injected).finalizeSale(f.ctx, `${prefix}:final`, id, { cashSessionId: f.cash, expectedVersion: 0, cashback: { amountCents: 4000, fingerprint: String(field(quote.body, "fingerprint")) }, payments: [{ method: "PIX", appliedCents: 6000, confirmed: true }] })
        }, { isolationLevel: "Serializable", timeout: 60000 })
      } catch (e) { failure = e; diagnostic(e, "injected_failure_transaction_exception") }
      const { sqlstate } = await import("@/lib/agenda/errors")
      lastAssertion = "injected_SQLSTATE_equals_22012"
      expect(sqlstate(failure)).toBe("22012")
    } catch (e) {
      diagnostic(e, "original_final_exception_before_wrapper")
      if (lastOperationError && lastOperationError !== e) diagnostic(lastOperationError, "preceding_operation_exception")
      const { sqlstate } = await import("@/lib/agenda/errors")
      throw new Error(`Cashback rollback validation failed; kind=${e instanceof Error ? e.constructor.name : "Unknown"}; sqlstate=${sqlstate(e) ?? null}`)
    } finally {
      stage = "final_zero_fixture_inventory"
      try { await assertNoFixtures(b, prefix) }
      catch (e) { diagnostic(e, "inventory_exception"); throw await safeFailure(e, "isolation_failure_inventory") }
      finally { await Promise.allSettled([a.$disconnect(), b.$disconnect()]) }
    }
  }, 180000)
  it("pending and voided sales never move promotional or financial ledgers", () => rollbackCase(async (tx, f) => {
    const id = await pending(f, "void")
    expect(await tx.cashbackSale.count({ where: { barbershopId: f.tenant } })).toBe(0)
    await f.checkout.voidSale(f.ctx, `${f.prefix}:void`, id, { expectedVersion: 0, reason: f.prefix })
    expect(await tx.cashbackEntry.count({ where: { barbershopId: f.tenant, saleId: id } })).toBe(0)
    expect(await tx.payment.count({ where: { barbershopId: f.tenant, saleId: id } })).toBe(0)
  }), 90000)
  it("partial tender accrues only 1.80, replays, and cancellation restores/revokes atomically", () => rollbackCase(async (tx, f, stage) => {
    stage("sale_creation")
    const id = await pending(f, "partial")
    stage("deferred_constraints_after_creation")
    await checkpoint(tx)
    stage("partial_payment_preview")
    const proposed = await f.checkout.previewCashback(f.ctx, id, 4000)
    const forged = new Proxy(tx, { get(target, key) {
      if (key === "cashbackSale") return new Proxy(target.cashbackSale, { get(delegate, method) {
        if (method === "create") return (input: Prisma.CashbackSaleCreateArgs) => delegate.create({ ...input, data: { ...input.data, generatedCents: 300, grantedCents: 300, recoveredCents: 0 } })
        return Reflect.get(delegate, method)
      } })
      const value = Reflect.get(target, key)
      return typeof value === "function" ? value.bind(target) : value
    } })
    const { createCheckoutServices } = await import("@/lib/checkout/factory")
    stage("intentional_wrong_accrual_rejection")
    await expectRejected(tx, "23514", "Cashback accrual differs from eligible financial base", () => createCheckoutServices(forged).finalizeSale(f.ctx, `${f.prefix}:wrong-accrual`, id, { cashSessionId: f.cash, expectedVersion: 0, cashback: { amountCents: 4000, fingerprint: String(proposed.body.fingerprint) }, payments: [{ method: "PIX", appliedCents: 6000, confirmed: true }] }))
    stage("assertions_after_rejected_accrual")
    expect((await tx.sale.findUniqueOrThrow({ where: { id } })).status).toBe("PENDING")
    expect(await tx.payment.count({ where: { barbershopId: f.tenant, saleId: id } })).toBe(0)
    expect(await tx.cashbackSale.count({ where: { barbershopId: f.tenant } })).toBe(0)
    stage("partial_payment_consumption_and_grant")
    const { response, input } = await pay(f, id, "partial", 4000)
    expect((await tx.sale.findUniqueOrThrow({ where: { barbershopId_id: { barbershopId: f.tenant, id } }, select: { status: true } })).status).toBe("PAID")
    stage("deferred_constraints_after_payment")
    await checkpoint(tx)
    stage("grant_snapshot_assertions")
    expect(field(response.body, "cashbackSettlement")).toMatchObject({ usedCents: 4000, generatedCents: 180, grantedCents: 180 })
    const granted = await tx.cashbackLot.findFirstOrThrow({ where: { barbershopId: f.tenant, sourceSaleId: id, restoredFromEntryId: null } })
    expect(granted.expiresAt.getTime() - granted.createdAt.getTime()).toBe(365 * 86400000)
    const snapshot = field(field(response.body, "cashbackSettlement"), "snapshot")
    expect(new Date(String(field(snapshot, "expiresAt"))).getTime()).toBe(granted.expiresAt.getTime())
    const entriesBefore = await tx.cashbackEntry.count({ where: { barbershopId: f.tenant } })
    stage("idempotent_payment_replay")
    expect(await f.checkout.finalizeSale(f.ctx, `${f.prefix}:pay:partial`, id, input)).toEqual(response)
    expect(await tx.cashbackEntry.count({ where: { barbershopId: f.tenant } })).toBe(entriesBefore)
    stage("cancellation_compensation_and_restoration")
    await f.checkout.cancelSale(f.ctx, `${f.prefix}:cancel`, id, { reason: f.prefix })
    stage("deferred_constraints_after_cancellation")
    await checkpoint(tx)
    stage("compensation_restoration_assertions")
    expect(await tx.cashbackEntry.count({ where: { barbershopId: f.tenant, saleId: id, kind: "REVOKE" } })).toBe(1)
    expect(await tx.cashbackLot.count({ where: { barbershopId: f.tenant, sourceSaleId: id, restoredFromEntryId: { not: null } } })).toBe(1)
    const afterCancel = await tx.cashbackEntry.count({ where: { barbershopId: f.tenant } })
    stage("idempotent_cancellation_replay")
    const repeated = await f.checkout.cancelSale(f.ctx, `${f.prefix}:cancel`, id, { reason: f.prefix })
    expect(field(repeated.body, "status")).toBe("CANCELED")
    expect(await tx.cashbackEntry.count({ where: { barbershopId: f.tenant } })).toBe(afterCancel)
    expect(afterCancel).toBeGreaterThan(entriesBefore)
    // Compare the SQL formula against the real domain on net, discounted items
    // and independent generation/use scopes. These extra sales stay PENDING.
    stage("final_assertions_discount_allocation")
    const product = await tx.product.create({ data: { barbershopId: f.tenant, name: f.prefix, sku: f.prefix, priceCents: 501 } })
    const mixed = await f.checkout.createSale(f.ctx, `${f.prefix}:mixed`, { customerId: f.customer, items: [{ kind: "SERVICE", catalogId: f.service, professionalId: f.pro, quantity: 1 }, { kind: "SERVICE", catalogId: f.service, professionalId: f.pro, quantity: 1 }, { kind: "PRODUCT", catalogId: product.id, quantity: 1 }], discount: { kind: "FIXED", amountCents: 1 }, tips: [] })
    const mixedId = String(field(mixed.body, "id"))
    const rows = await tx.saleItem.findMany({ where: { barbershopId: f.tenant, saleId: mixedId, removedAt: null } })
    const { createBenefitServices } = await import("@/lib/benefits/services")
    const { checkoutAmounts } = await import("@/lib/benefits/checkout-calculations")
    const { policyInput } = await import("@/lib/benefits/validation")
    for (const usageScope of ["PRODUCTS", "ALL"] as const) {
      const config = policyInput.parse({ basisPoints: 300, maximumUseBasisPoints: 10000, minimumPurchaseCents: 3000, validityDays: 365, scope: "SERVICES", targets: [], usageScope, usageTargets: [], reason: f.prefix })
      const draft = await createBenefitServices(tx, () => f.grantTime.getTime()).createPolicy(f.ctx, `${f.prefix}:math:${usageScope}`, config)
      const expected = checkoutAmounts(config, rows.map(i => ({ id: i.id, kind: i.kind, catalogId: (i.serviceId ?? i.packageId ?? i.productId)!, totalCents: i.totalCents })), 10000, rows.reduce((n, i) => n + i.totalCents, 0), 101)
      const [actual] = await tx.$queryRaw<{ amounts: Prisma.JsonValue }[]>`SELECT cashback_checkout_amounts(${f.tenant},${mixedId},${String(draft.body.id)},${101}::integer) AS amounts`
      expect(actual.amounts).toEqual({ netTotalCents: rows.reduce((n, i) => n + i.totalCents, 0), usageBaseCents: expected.usageBaseCents, generationBaseCents: expected.generationBaseCents, financialBaseCents: expected.financialBaseCents, generatedCents: expected.generatedCents, items: expected.items })
    }
  }, 60000, true), 90000)
  it("full cashback generates zero; PostgreSQL enforces FEFO and equal-expiry ID order", () => rollbackCase(async (tx, f) => {
    const { createBenefitServices } = await import("@/lib/benefits/services")
    const instant = await databaseTime(tx)
    const benefits = createBenefitServices(tx, () => instant.getTime())
    for (const key of ["early-one", "early-two"]) await benefits.grant(f.ctx, `${f.prefix}:${key}`, f.customer, { amountCents: 5000, validityDays: 1, reason: f.prefix })
    await checkpoint(tx)
    const early = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "CashbackLot" WHERE "barbershopId"=${f.tenant} AND "expiresAt"=${new Date(instant.getTime() + 86400000)} ORDER BY id COLLATE "C"`
    expect(early).toHaveLength(2)
    const later = await tx.cashbackLot.findFirstOrThrow({ where: { barbershopId: f.tenant, expiresAt: { gt: new Date(instant.getTime() + 86400000) } } })
    const id = await pending(f, "full")
    await checkpoint(tx)
    const preview = await f.checkout.previewCashback(f.ctx, id, 10000)
    const { createCheckoutServices } = await import("@/lib/checkout/factory")
    for (const [suffix, wrongLotId] of [["later-expiry", later.id], ["later-tie-id", early[1].id]]) {
      const wrongOrder = new Proxy(tx, { get(target, key) {
        if (key === "cashbackEntry") return new Proxy(target.cashbackEntry, { get(delegate, method) {
          if (method === "create") return (input: Prisma.CashbackEntryCreateArgs) => delegate.create({ ...input, data: { ...input.data, lotId: wrongLotId } } as Prisma.CashbackEntryCreateArgs)
          return Reflect.get(delegate, method)
        } })
        const value = Reflect.get(target, key)
        return typeof value === "function" ? value.bind(target) : value
      } })
      await expectRejected(tx, "23514", "Cashback FEFO requires earlier available lot", () => createCheckoutServices(wrongOrder).finalizeSale(f.ctx, `${f.prefix}:${suffix}`, id, { cashSessionId: f.cash, expectedVersion: 0, cashback: { amountCents: 10000, fingerprint: String(preview.body.fingerprint) }, payments: [] }))
    }
    const { response: paid } = await pay(f, id, "full", 10000)
    expect(field(paid.body, "cashbackSettlement")).toMatchObject({ generatedCents: 0, grantedCents: 0, usedCents: 10000 })
    expect(await tx.payment.count({ where: { barbershopId: f.tenant, saleId: id } })).toBe(0)
    expect((await tx.commissionEntry.findFirstOrThrow({ where: { barbershopId: f.tenant, kind: "EARNED" } })).baseCents).toBe(10000)
    const consumption = await tx.cashbackEntry.findMany({ where: { barbershopId: f.tenant, saleId: id, kind: "REDEMPTION" }, orderBy: { lotId: "asc" }, select: { lotId: true, amountCents: true } })
    expect(consumption).toEqual(early.map(l => ({ lotId: l.id, amountCents: 5000 })))
    expect(await tx.cashbackEntry.count({ where: { barbershopId: f.tenant, lotId: later.id, kind: "REDEMPTION" } })).toBe(0)
  }), 90000)
  it("two real tenants reject foreign sales, lots and composite-FK links", () => rollbackCase(async (tx, f, stage) => {
    const other = await fixture(tx, `${f.prefix}_OTHER`)
    stage("sales_creation_no_settlement")
    const ownId = await pending(f, "local"), foreignId = await pending(other, "foreign")
    stage("deferred_constraints_after_two_sales")
    await checkpoint(tx)
    stage("assert_foreign_sale_preview_404")
    await expect(f.checkout.previewCashback(f.ctx, foreignId, 1)).rejects.toMatchObject({ status: 404 })
    await tx.$executeRawUnsafe("SAVEPOINT foreign_customer")
    try {
      stage("assert_foreign_customer_sale_400")
      await expect(f.checkout.createSale(f.ctx, `${f.prefix}:foreign-customer`, { customerId: other.customer, items: [{ kind: "SERVICE", catalogId: f.service, professionalId: f.pro, quantity: 1 }], tips: [] })).rejects.toMatchObject({ status: 400 })
    } finally {
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT foreign_customer")
      await tx.$executeRawUnsafe("RELEASE SAVEPOINT foreign_customer")
    }
    stage("assert_cross_tenant_professional_service_fk_23503")
    await expectRejected(tx, "23503", undefined, () => tx.professionalService.create({ data: { barbershopId: f.tenant, professionalId: f.pro, serviceId: other.service } }))
    stage("foreign_lot_account_and_local_actor_lookup")
    const foreignLot = await tx.cashbackLot.findFirstOrThrow({ where: { barbershopId: other.tenant } })
    const actor = await tx.checkoutActor.findFirstOrThrow({ where: { barbershopId: f.tenant, roleSnapshot: "BARBERSHOP_OWNER" } })
    // The foreign lot is not found by the combined tenant + lotId + accountId
    // lookup in cashback_validate_checkout, before the composite FK is reached.
    stage("assert_cross_tenant_ledger_rejected_23514")
    await expectRejected(tx, "23514", "Cashback lot unavailable", () => tx.cashbackEntry.create({ data: { barbershopId: f.tenant, accountId: foreignLot.accountId, lotId: foreignLot.id, actorId: actor.id, saleId: null, kind: "EXPIRATION", amountCents: 1, reason: f.prefix } }))
    stage("tenant_safe_fk_catalog_lookup")
    const keys = await tx.$queryRaw<{ child: string; parent: string; position: number }[]>`SELECT child.attname AS child,parent.attname AS parent,parts.ordinality::integer AS position FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace CROSS JOIN LATERAL unnest(c.conkey,c.confkey) WITH ORDINALITY parts(childnum,parentnum,ordinality) JOIN pg_attribute child ON child.attrelid=c.conrelid AND child.attnum=parts.childnum JOIN pg_attribute parent ON parent.attrelid=c.confrelid AND parent.attnum=parts.parentnum WHERE n.nspname='public' AND c.contype='f' AND t.relname IN ('CashbackSale','CashbackRecoveryEntry') AND parts.ordinality=1`
    stage("assert_composite_fk_count_9")
    expect(keys).toHaveLength(9)
    stage("assert_fk_tenant_columns")
    expect(keys.every(k => k.child === "barbershopId" && k.parent === "barbershopId")).toBe(true)
    stage("assert_both_tenants_have_no_payments")
    expect(await tx.payment.count({ where: { barbershopId: { in: [f.tenant, other.tenant] } } })).toBe(0)
    stage("assert_no_cashback_settlement")
    expect(await tx.cashbackSale.count({ where: { barbershopId: f.tenant } })).toBe(0)
    stage("assert_local_sale_pending")
    expect((await tx.sale.findUniqueOrThrow({ where: { id: ownId } })).status).toBe("PENDING")
  }, 60000, "5"), 90000)
  it("spent automatic grant becomes recovery, only future accrual offsets it", () => rollbackCase(async (tx, f, stage) => {
    stage("origin_sale_creation")
    const first = await pending(f, "origin")
    stage("deferred_constraints_1")
    await checkpoint(tx)
    stage("origin_payment_and_accrual")
    await pay(f, first, "origin", 0)
    stage("deferred_constraints_2")
    await checkpoint(tx)
    stage("origin_grant_lookup")
    const originLot = await tx.cashbackLot.findFirstOrThrow({ where: { barbershopId: f.tenant, sourceSaleId: first } })
    // Consume the original internal lot first (FEFO), leaving only the new
    // automatic grant available for a subsequent full-price sale.
    stage("drain_sale_creation")
    const drain = await pending(f, "drain")
    stage("deferred_constraints_3")
    await checkpoint(tx)
    stage("consume_initial_lot_fefo")
    await pay(f, drain, "drain", 10000)
    stage("deferred_constraints_4")
    await checkpoint(tx)
    stage("spend_origin_sale_creation")
    const spend = await pending(f, "spend-origin")
    stage("deferred_constraints_5")
    await checkpoint(tx)
    stage("consume_origin_cashback")
    await pay(f, spend, "spend-origin", 300)
    stage("deferred_constraints_6")
    await checkpoint(tx)
    stage("assert_origin_redeemed_once")
    expect(await tx.cashbackEntry.count({ where: { barbershopId: f.tenant, lotId: originLot.id, kind: "REDEMPTION" } })).toBe(1)
    stage("cancel_origin_and_create_pending_recovery")
    await f.checkout.cancelSale(f.ctx, `${f.prefix}:cancel-origin`, first, { reason: f.prefix })
    stage("deferred_constraints_7")
    await checkpoint(tx)
    stage("assert_pending_recovery_300")
    expect((await tx.cashbackRecoveryEntry.findFirstOrThrow({ where: { barbershopId: f.tenant, lotId: originLot.id, kind: "PENDING" } })).amountCents).toBe(300)
    stage("future_sale_creation")
    const future = await pending(f, "future")
    stage("deferred_constraints_8")
    await checkpoint(tx)
    stage("future_accrual_offsets_pending_recovery")
    const { response } = await pay(f, future, "future", 0)
    stage("assert_recovered_300_and_granted_zero")
    expect(field(response.body, "cashbackSettlement")).toMatchObject({ recoveredCents: 300, grantedCents: 0 })
  }, 60000, "6"), 90000)
  it("expired consumed credit is restored for 30 days using the database clock", () => rollbackCase(async (tx, f, stage) => {
    stage("database_clock")
    const now = await databaseTime(tx)
    const { createBenefitServices } = await import("@/lib/benefits/services")
    const marginMs = 30000
    const clock = now.getTime() - 86400000 + marginMs
    stage("grant_short_lived_cashback")
    await createBenefitServices(tx, () => clock).grant(f.ctx, `${f.prefix}:short`, f.customer, { amountCents: 500, validityDays: 1, reason: f.prefix })
    stage("deferred_constraints_1")
    await checkpoint(tx)
    stage("expiry_sale_creation")
    const id = await pending(f, "expiry")
    stage("deferred_constraints_2")
    await checkpoint(tx)
    stage("consume_short_lived_cashback")
    await pay(f, id, "expiry", 500)
    stage("deferred_constraints_3")
    await checkpoint(tx)
    stage("consumed_lot_lookup")
    const consumed = await tx.cashbackEntry.findFirstOrThrow({ where: { barbershopId: f.tenant, saleId: id, kind: "REDEMPTION" }, include: { lot: true } })
    stage("assert_original_expiry_database_clock")
    expect(consumed.lot.expiresAt.getTime()).toBe(now.getTime() + marginMs)
    let expired = false
    const deadline = consumed.lot.expiresAt.getTime() + 30000
    for (let attempt = 0; attempt < 600; attempt++) {
      stage("poll_database_clock_until_expired")
      const time = await databaseTime(tx)
      if (time.getTime() >= deadline) break
      if (time >= consumed.lot.expiresAt) { expired = true; break }
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    stage("assert_lot_expired")
    expect(expired).toBe(true)
    stage("cancel_and_restore_expired_credit")
    await f.checkout.cancelSale(f.ctx, `${f.prefix}:restore`, id, { reason: f.prefix })
    stage("restored_lot_lookup")
    const restored = await tx.cashbackLot.findUniqueOrThrow({ where: { restoredFromEntryId: consumed.id } })
    stage("assert_restoration_exactly_30_days")
    expect(restored.expiresAt.getTime() - restored.createdAt.getTime()).toBe(30 * 86400000)
    stage("assert_original_rule_snapshot_preserved")
    expect(restored.ruleSnapshot).toEqual(consumed.lot.ruleSnapshot)
  }, 120000, "7"), 150000)
})
