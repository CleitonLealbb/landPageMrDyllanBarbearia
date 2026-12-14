import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import type { PrismaClient } from "@prisma/client"
import { describe, expect, it, vi } from "vitest"
import { clients, enabled, fixture, inventory, pending, prerequisite } from "./cashback-checkout-runtime"
import { createBarrier } from "./cashback-concurrency-barrier"
import { assertConcurrencyBaseline, assertConcurrencyTarget, canonicalReply, concurrencyDiagnostic, evidenceHash, expectedRetainedCounts, readDatabaseEvidence, sanitizedInventory, synchronizeFinancialClient, type CommitObservation, type DatabaseEvidence, type DiagnosticContext } from "./cashback-concurrency-observer"
vi.mock("@/lib/prisma", () => { throw new Error("Cashback runtime cannot reach singleton") })
const suite = enabled && process.env.CASHBACK_CHECKOUT_RETAIN_FIXTURES === "AUTHORIZED_DISPOSABLE" ? describe : describe.skip

async function financialEvidence(db: PrismaClient, tenant: string, reportIsolation: (isolation: string) => void) {
  return db.$transaction(async tx => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY")
    reportIsolation((await tx.$queryRawUnsafe<{ isolation: string }[]>("SELECT current_setting('transaction_isolation') AS isolation"))[0].isolation)
    const where = { barbershopId: tenant }, orderBy = { id: "asc" as const }
    return {
      settlements: await tx.cashbackSale.findMany({ where, orderBy }), lots: await tx.cashbackLot.findMany({ where, orderBy }),
      entries: await tx.cashbackEntry.findMany({ where, orderBy }), accounts: await tx.cashbackAccount.findMany({ where, orderBy }),
      actors: await tx.checkoutActor.findMany({ where, orderBy }), audits: await tx.checkoutAuditEvent.findMany({ where, orderBy }),
      idempotencies: await tx.checkoutIdempotency.findMany({ where, orderBy }), payments: await tx.payment.findMany({ where, orderBy }),
      commissions: await tx.commissionEntry.findMany({ where, orderBy }),
    }
  }, { isolationLevel: "ReadCommitted", timeout: 30000 })
}
type FinancialEvidence = Awaited<ReturnType<typeof financialEvidence>>

suite("Cashback committed concurrency: separate retention authorization required", () => {
  it("two independent Serializable transactions actually dispute the same balance", async () => {
    const destination = assertConcurrencyTarget(process.env) // Before explicit clients; never load .env.
    const { a, b, make } = await clients(), prefix = `CASHBACK_CHECKOUT_RACE_${randomUUID()}`
    const tenant = `${prefix}:tenant`
    let barrier = createBarrier(2, 15000)
    const observations: { pid: number; transaction: string; balance: number }[] = []
    const commits: CommitObservation[] = []
    const context: DiagnosticContext = { stage: "preflight", operation: "read_database_evidence", assertion: null, configuredIsolation: "ReadCommitted", effectiveIsolation: null }
    const isolation = new Map<string, string>()
    const operations = new Map<string, string>()
    const mark = (stage: string) => { context.stage = stage; context.assertion = stage.startsWith("assert_") ? stage : null }
    const emit = (error: unknown, event: string, client = context.client) => process.stderr.write("[cashback-concurrency-diagnostic] " + JSON.stringify({ event, ...concurrencyDiagnostic(error, { ...context, client, operation: client ? operations.get(client) ?? context.operation : context.operation, effectiveIsolation: client ? isolation.get(client) ?? null : context.effectiveIsolation }, destination.url) }) + "\n")
    for (const [client, label] of [[a, "a"], [b, "b"]] as const) client.$use(async (params, next) => {
      context.operation = `${params.model ?? "raw"}.${params.action}`; context.client = label
      operations.set(label, context.operation)
      try { return await next(params) }
      catch (error) { emit(error, "original_operation_exception", label); throw error }
    })
    let baseline: DatabaseEvidence | undefined, failure: unknown
    let expectedRetention: Record<string, number> | undefined
    try {
      baseline = await readDatabaseEvidence(a)
      mark("assert_authorized_disposable_baseline")
      const preservedTenant = process.env.CASHBACK_CHECKOUT_PRESERVED_TENANT
      assertConcurrencyBaseline(baseline, preservedTenant, preservedTenant ? JSON.parse(readFileSync("docs/06-operacao/cashback-fase2-cenario8-inventario.json", "utf8")) : undefined)
      await prerequisite(a)
      mark("fixture_creation")
      console.log("[cashback-checkout-retention-scope]", JSON.stringify({ prefix, tenant, firstWriteNotStarted: true, phases: ["distinct_keys", "same_key_same_intention", "same_key_divergent_intention"] }))
      context.configuredIsolation = "Serializable"
      const f = await a.$transaction(async tx => {
        isolation.set("a", (await tx.$queryRawUnsafe<{ isolation: string }[]>("SELECT current_setting('transaction_isolation') AS isolation"))[0].isolation)
        return fixture(tx, prefix, mark)
      }, { isolationLevel: "Serializable", timeout: 60000 })
      const { createCheckoutServices } = await import("@/lib/checkout/factory")
      const { createBenefitServices } = await import("@/lib/benefits/services")
      const { sqlstate } = await import("@/lib/agenda/errors")
      const root = { ...f, checkout: createCheckoutServices(a) }
      const readFinancial = () => {
        context.configuredIsolation = "ReadCommitted"; isolation.delete("a")
        return financialEvidence(a, tenant, value => { isolation.set("a", value); context.effectiveIsolation = value })
      }
      type Input = Parameters<typeof root.checkout.finalizeSale>[3]
      async function input(id: string, usedCents: number): Promise<Input> {
        const quote = await root.checkout.previewCashback(f.ctx, id, usedCents)
        return { cashSessionId: f.cash, expectedVersion: 0, cashback: { amountCents: usedCents, fingerprint: String(quote.body.fingerprint) }, payments: usedCents === 10000 ? [] : [{ method: "PIX", appliedCents: 10000 - usedCents, confirmed: true }] }
      }
      function synchronized(client: PrismaClient, label: string) {
        return synchronizeFinancialClient(client, {
          stage: () => context.stage,
          client: label, isolation: value => { context.configuredIsolation = "Serializable"; isolation.set(label, value); context.effectiveIsolation = value },
          commit: value => commits.push(value), error: (error, phase) => {
            if (phase === "commit") operations.set(label, "$transaction.commit")
            emit(error, `transaction_${phase}_not_acknowledged`, label)
          },
          beforeTenantLock: async tx => {
            const account = await tx.cashbackAccount.findUniqueOrThrow({ where: { barbershopId_customerId: { barbershopId: f.tenant, customerId: f.customer } } })
            const [identity] = await tx.$queryRawUnsafe<{ pid: number; transaction: string }[]>("SELECT pg_backend_pid() AS pid,txid_current()::text AS transaction")
            observations.push({ ...identity, balance: account.postedBalanceCents })
            await barrier.wait()
          },
        })
      }
      async function race(stage: string, ids: string[], keys: string[], requests: Input[]) {
        mark(stage); barrier.dispose(); barrier = createBarrier(2, 15000)
        context.configuredIsolation = "Serializable"; context.effectiveIsolation = null; isolation.clear()
        observations.length = 0; commits.length = 0
        const outcomes = await Promise.allSettled([a, b].map((client, i) => createCheckoutServices(synchronized(client, i === 0 ? "a" : "b")).finalizeSale(f.ctx, keys[i], ids[i], requests[i])))
        // Both root transactions must finish. No test-side financial retry.
        mark(`assert_${stage}_independent_backends_transactions_and_balance`)
        expect(observations).toHaveLength(2)
        expect(new Set(observations.map(o => o.pid)).size).toBe(2)
        expect(new Set(observations.map(o => o.transaction)).size).toBe(2)
        expect(observations.map(o => o.balance)).toEqual([10000, 10000])
        for (const [i, outcome] of outcomes.entries()) if (outcome.status === "fulfilled") {
          expect(commits.some(commit => commit.client === (i === 0 ? "a" : "b") && commit.committed)).toBe(true)
          expect(outcome.value.status).toBe(200)
        }
        console.log("[cashback-checkout-race]", JSON.stringify({ prefix, stage, observedTransactions: observations.length, effectiveIsolations: [...isolation.values()], outcomes: outcomes.map(o => o.status), commits }))
        return outcomes
      }
      const accountId = (evidence: FinancialEvidence) => evidence.accounts[0].id
      function assertOneFinancialOperation(before: FinancialEvidence, after: FinancialEvidence, id: string, key: string, used: number, generated: number) {
        mark("assert_one_committed_financial_operation_and_exact_projection")
        expect(after.settlements.length - before.settlements.length).toBe(1)
        expect(after.lots.length - before.lots.length).toBe(generated ? 1 : 0)
        expect(after.entries.length - before.entries.length).toBe(generated ? 2 : 1)
        expect(after.accounts).toHaveLength(1)
        expect(after.accounts[0].postedBalanceCents).toBe(before.accounts[0].postedBalanceCents - used + generated)
        expect(after.actors.length - before.actors.length).toBe(1)
        expect(after.audits.length - before.audits.length).toBe(1)
        expect(after.idempotencies.length - before.idempotencies.length).toBe(1)
        expect(after.commissions.length - before.commissions.length).toBe(1)
        expect(after.payments.length - before.payments.length).toBe(used === 10000 ? 0 : 1)
        expect(after.settlements.filter(s => s.saleId === id)).toHaveLength(1)
        expect(after.settlements.find(s => s.saleId === id)).toMatchObject({ usedCents: used, generatedCents: generated, grantedCents: generated, recoveredCents: 0, accountId: accountId(after), barbershopId: tenant })
        const redemption = after.entries.filter(e => e.saleId === id && e.kind === "REDEMPTION")
        expect(redemption).toHaveLength(1)
        expect(redemption[0].amountCents).toBe(used)
        const available = before.lots.filter(l => before.entries.filter(e => e.lotId === l.id).reduce((n, e) => n + (e.kind === "GRANT" ? e.amountCents : -e.amountCents), 0) > 0)
          .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        expect(available).toHaveLength(1)
        expect(redemption[0].lotId).toBe(available[0].id)
        expect(after.idempotencies.filter(i => i.operation === "sale.finalize" && i.key === key)).toHaveLength(1)
        expect(after.audits.filter(a => a.action === "sale.finalize" && a.entityId === id && a.metadata && typeof a.metadata === "object" && !Array.isArray(a.metadata) && a.metadata.idempotencyKey === key)).toHaveLength(1)
        expect(after.lots.every(l => l.accountId === accountId(after) && l.barbershopId === tenant)).toBe(true)
        expect(after.entries.every(e => e.accountId === accountId(after) && e.barbershopId === tenant && after.lots.some(l => l.id === e.lotId))).toBe(true)
        const newLots = after.lots.filter(l => !before.lots.some(old => old.id === l.id))
        const newGrants = after.entries.filter(e => e.kind === "GRANT" && !before.entries.some(old => old.id === e.id))
        expect(newLots).toHaveLength(generated ? 1 : 0)
        expect(newGrants).toHaveLength(generated ? 1 : 0)
        if (generated) {
          expect(newLots[0]).toMatchObject({ sourceSaleId: id, accountId: accountId(after), amountCents: generated })
          expect(newGrants[0]).toMatchObject({ saleId: id, lotId: newLots[0].id, accountId: accountId(after), amountCents: generated })
        }
        for (const lot of after.lots) expect(after.entries.filter(e => e.lotId === lot.id).reduce((sum, e) => sum + (e.kind === "GRANT" ? e.amountCents : -e.amountCents), 0)).toBeGreaterThanOrEqual(0)
        const ledger = after.entries.reduce((sum, entry) => sum + (entry.kind === "GRANT" ? entry.amountCents : -entry.amountCents), 0)
        expect(after.accounts[0].postedBalanceCents).toBe(ledger)
        expect(after.accounts[0].customerId).toBe(f.customer)
        expect(ledger).toBeGreaterThanOrEqual(0)
      }
      async function assertReplyPersisted(reply: { status: number; body: unknown }, id: string, key: string) {
        mark("assert_response_matches_acknowledged_commit_and_stored_idempotency")
        expect(await a.sale.findUniqueOrThrow({ where: { barbershopId_id: { barbershopId: tenant, id } }, select: { status: true, customerId: true } })).toEqual({ status: "PAID", customerId: f.customer })
        const saved = await a.checkoutIdempotency.findUniqueOrThrow({ where: { barbershopId_operation_key: { barbershopId: tenant, operation: "sale.finalize", key } } })
        expect(saved.saleId).toBe(id)
        expect(reply.status).toBe(saved.responseStatus)
        expect(canonicalReply(reply.body)).toBe(canonicalReply(saved.result))
      }
      async function topUp(key: string) {
        mark("next_intention_explicit_owner_grant")
        context.configuredIsolation = "Serializable"; isolation.delete("a"); context.effectiveIsolation = null
        expect((await a.cashbackAccount.findFirstOrThrow({ where: { barbershopId: tenant } })).postedBalanceCents).toBe(0)
        await createBenefitServices(a).grant(f.ctx, key, f.customer, { amountCents: 10000, validityDays: 365, reason: prefix })
      }
      // Original distinct-key case, including all original winner assertions.
      mark("distinct_keys_sales_and_quotes")
      const ids = [await pending(root, "first"), await pending(root, "second")], keys = [`${prefix}:pay:0`, `${prefix}:pay:1`]
      const requests = await Promise.all(ids.map(id => input(id, 10000))), beforeDistinct = await readFinancial()
      const outcomes = await race("distinct_keys", ids, keys, requests)
      mark("assert_original_distinct_key_outcomes")
      expect(outcomes.filter(o => o.status === "fulfilled")).toHaveLength(1)
      for (const outcome of outcomes) if (outcome.status === "rejected") {
        const status = outcome.reason && typeof outcome.reason === "object" ? Reflect.get(outcome.reason, "status") : undefined
        expect(status === 409 || ["40001", "40P01"].includes(sqlstate(outcome.reason) ?? "")).toBe(true)
      }
      const sales = await a.sale.findMany({ where: { barbershopId: f.tenant }, select: { status: true } })
      expect(sales.map(s => s.status).sort()).toEqual(["PAID", "PENDING"])
      expect((await a.cashbackAccount.findFirstOrThrow({ where: { barbershopId: f.tenant } })).postedBalanceCents).toBe(0)
      expect(await a.cashbackEntry.count({ where: { barbershopId: f.tenant, kind: "REDEMPTION" } })).toBe(1)
      expect(await a.cashbackSale.count({ where: { barbershopId: f.tenant } })).toBe(1)
      const firstWinner = outcomes.findIndex(o => o.status === "fulfilled")
      expect(firstWinner).toBeGreaterThanOrEqual(0)
      const winning = outcomes[firstWinner]
      if (winning.status !== "fulfilled") throw new Error("No acknowledged distinct-key winner")
      await assertReplyPersisted(winning.value, ids[firstWinner], keys[firstWinner])
      assertOneFinancialOperation(beforeDistinct, await readFinancial(), ids[firstWinner], keys[firstWinner], 10000, 0)

      // Same key + same intention: a production replay must refer to the single
      // committed operation, never to an aborted callback or a second debit.
      await topUp(`${prefix}:grant:same`)
      const sameId = await pending(root, "same"), sameKey = `${prefix}:pay:same`
      const sameInput = await input(sameId, 10000), beforeSame = await readFinancial()
      const same = await race("same_key_same_intention", [sameId, sameId], [sameKey, sameKey], [sameInput, sameInput])
      mark("assert_same_key_both_replies_and_single_persisted_operation")
      expect(same.filter(o => o.status === "fulfilled")).toHaveLength(2)
      if (same[0].status !== "fulfilled" || same[1].status !== "fulfilled") throw new Error("Same-key response was not acknowledged")
      expect(canonicalReply(same[0].value)).toBe(canonicalReply(same[1].value))
      await assertReplyPersisted(same[0].value, sameId, sameKey)
      await assertReplyPersisted(same[1].value, sameId, sameKey)
      const afterSame = await readFinancial()
      assertOneFinancialOperation(beforeSame, afterSame, sameId, sameKey, 10000, 0)
      expect(canonicalReply(await root.checkout.finalizeSale(f.ctx, sameKey, sameId, sameInput))).toBe(canonicalReply(same[0].value))
      expect(evidenceHash(await readFinancial())).toBe(evidenceHash(afterSame))

      // Two valid payloads: all cashback versus R$50 cashback + R$50 PIX.
      // The winner is nondeterministic; the divergent key reuse must be 409.
      await topUp(`${prefix}:grant:divergent`)
      const divergentId = await pending(root, "divergent"), divergentKey = `${prefix}:pay:divergent`
      const divergentInputs = await Promise.all([input(divergentId, 10000), input(divergentId, 5000)])
      const beforeDivergent = await readFinancial()
      const divergent = await race("same_key_divergent_intention", [divergentId, divergentId], [divergentKey, divergentKey], divergentInputs)
      mark("assert_divergent_payload_conflict_and_no_second_operation")
      expect(divergent.filter(o => o.status === "fulfilled")).toHaveLength(1)
      expect(divergent.filter(o => o.status === "rejected")).toHaveLength(1)
      const winnerIndex = divergent.findIndex(o => o.status === "fulfilled"), loserIndex = 1 - winnerIndex
      const winner = divergent[winnerIndex], loser = divergent[loserIndex]
      if (winner.status !== "fulfilled" || loser.status !== "rejected") throw new Error("Missing deterministic divergent-key outcomes")
      const conflictMessage = "Chave de idempotência já utilizada com outro conteúdo ou operador."
      expect(loser.reason).toMatchObject({ status: 409, message: conflictMessage })
      await assertReplyPersisted(winner.value, divergentId, divergentKey)
      const used = divergentInputs[winnerIndex].cashback!.amountCents, generated = used === 10000 ? 0 : 150
      const afterDivergent = await readFinancial()
      assertOneFinancialOperation(beforeDivergent, afterDivergent, divergentId, divergentKey, used, generated)
      await expect(root.checkout.finalizeSale(f.ctx, divergentKey, divergentId, divergentInputs[loserIndex])).rejects.toMatchObject({ status: 409, message: conflictMessage })
      expect(canonicalReply(await root.checkout.finalizeSale(f.ctx, divergentKey, divergentId, divergentInputs[winnerIndex]))).toBe(canonicalReply(winner.value))
      expect(evidenceHash(await readFinancial())).toBe(evidenceHash(afterDivergent))
      mark("assert_final_aggregates_and_minimal_retention")
      expect(afterDivergent.settlements).toHaveLength(3)
      expect(afterDivergent.lots).toHaveLength(generated ? 4 : 3)
      expect(afterDivergent.entries).toHaveLength(generated ? 7 : 6)
      expect(afterDivergent.accounts[0].postedBalanceCents).toBe(10000 - used + generated)
      expect(afterDivergent.actors).toHaveLength(14)
      expect(afterDivergent.audits).toHaveLength(14)
      expect(afterDivergent.idempotencies).toHaveLength(14)
      expect(afterDivergent.commissions).toHaveLength(3)
      expect(afterDivergent.commissions.every(c => c.baseCents === 10000 && c.amountCents === 4000)).toBe(true)
      const movements = await a.cashMovement.findMany({ where: { barbershopId: tenant }, select: { kind: true, amountCents: true, saleId: true, paymentId: true, cashSessionId: true } })
      expect(movements).toEqual([{ kind: "OPENING", amountCents: 0, saleId: null, paymentId: null, cashSessionId: f.cash }])
      expect(await a.cashbackRecoveryEntry.count({ where: { barbershopId: tenant } })).toBe(0)
      expectedRetention = expectedRetainedCounts(generated)
    } catch (error) {
      emit(error, "original_failure_before_final_inventory")
      failure = error // Preserve original AssertionError/Prisma error.
    } finally {
      barrier.dispose()
      const observer = make()
      try {
        // Always query by exclusive prefix, even if a commit response was lost.
        context.client = undefined; context.operation = "inventory(observer,prefix)"; context.configuredIsolation = "ReadCommitted"; context.effectiveIsolation = null
        const observed = await inventory(observer, prefix)
        console.log("[cashback-checkout-retained]", JSON.stringify({ ...sanitizedInventory(observed), expectedCounts: expectedRetention ?? null, completeExecution: Boolean(expectedRetention) }))
        const after = await readDatabaseEvidence(observer, tenant)
        mark("assert_preexisting_data_history_and_checksums_unchanged")
        if (!baseline) throw new Error("Baseline inventory was not completed")
        expect(after.externalCounts).toEqual(baseline.counts)
        expect(after.bootstrapHash).toBe(baseline.bootstrapHash)
        expect(after.historyHash).toBe(baseline.historyHash)
        for (const [table, count] of Object.entries(after.counts)) {
          expect(count - baseline.counts[table], table).toBe(observed.tables[table]?.count ?? 0)
          if (expectedRetention) expect(observed.tables[table]?.count ?? 0, `minimal retention: ${table}`).toBe(expectedRetention[table] ?? 0)
        }
        console.log("[cashback-checkout-integrity]", JSON.stringify({ tenant, preexistingUnchanged: true, activeChecksums: "27/27", counts: after.counts }))
      } catch (error) { emit(error, "independent_inventory_failure"); failure ??= error }
      finally { await Promise.allSettled([a.$disconnect(), b.$disconnect(), observer.$disconnect()]) }
    }
    if (failure) throw failure
  }, 180000)
})
