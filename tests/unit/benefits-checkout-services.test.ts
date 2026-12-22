import type { Prisma, PrismaClient } from "@prisma/client"
import { beforeEach, expect, it, vi } from "vitest"
import { createCheckoutServices } from "@/lib/checkout/factory"
import { prepareCashback, previewCheckoutCashback, reverseCashback } from "@/lib/benefits/checkout"
import { db, owner, policy, lot, now, setupBenefits, role } from "../setup/benefits"
import { productSale, sale } from "../setup/checkout"
import { MAX_CENTS } from "@/lib/checkout/validation"
vi.mock("@/lib/prisma", () => { throw new Error("Cashback reached singleton") })
const api = createCheckoutServices(db as unknown as PrismaClient)
const activeSale = () => productSaleWithCustomer()
function productSaleWithCustomer() { return { ...productSale(), cashbackEnabled: true, customerId: "customer" } }
beforeEach(() => {
  setupBenefits()
  db.$queryRaw.mockImplementation(async (query: unknown) => String((query as { strings: string[] }).strings).includes("clock_timestamp") ? [{ now: new Date(now) }] : [{ id: "locked" }])
  db.cashbackPolicyRevision.findFirst.mockResolvedValue({ ...policy(), minimumPurchaseCents: 0, maximumUseBasisPoints: 10000 })
  db.cashbackSale.create.mockResolvedValue({ id: "settlement" })
  db.cashbackSale.findUnique.mockResolvedValue(null)
  db.cashbackRecoveryEntry.findMany.mockResolvedValue([])
  db.cashbackRecoveryEntry.create.mockResolvedValue({ id: "recovery" })
  db.sale.findFirst.mockResolvedValue(activeSale())
  db.sale.findFirstOrThrow.mockResolvedValue({ ...activeSale(), status: "PAID" })
})
it("preview uses official sale, policy and tenant lots without actor, ledger, audit or idempotency writes", async () => {
  const result = await previewCheckoutCashback(db as unknown as PrismaClient, owner, "sale", 400)
  expect(result.body).toMatchObject({ availableCents: 500, usedCents: 400, remainingCents: 600, grantedCents: 18 })
  expect(db.cashbackLot.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { barbershopId: "shop", accountId: "account" }, orderBy: [{ expiresAt: "asc" }, { id: "asc" }] }))
  for (const delegate of [db.checkoutActor, db.checkoutAuditEvent, db.checkoutIdempotency, db.cashbackEntry, db.cashbackSale]) expect(delegate.create).not.toHaveBeenCalled()
})
it("financial confirmation atomically posts consumption and accrual with unchanged commission snapshots", async () => {
  const prepared = await prepareCashback(db as unknown as PrismaClient, "shop", activeSale())
  await api.finalizeSale(owner, "final", "sale", { cashSessionId: "cash", expectedVersion: 0, cashback: { amountCents: 400, fingerprint: prepared!.dto.fingerprint }, payments: [{ method: "PIX", appliedCents: 600, confirmed: true }] })
  expect(db.payment.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ appliedCents: 600, method: "PIX" }) }))
  expect(db.cashbackSale.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ usedCents: 400, generatedCents: 18, grantedCents: 18 }) }))
  expect(db.cashbackEntry.create).toHaveBeenCalledWith({ data: expect.objectContaining({ kind: "REDEMPTION", amountCents: 400, lotId: "lot", saleId: "sale", barbershopId: "shop" }) })
  expect(db.cashbackLot.create).toHaveBeenCalledWith({ data: expect.objectContaining({ amountCents: 18, sourceSaleId: "sale", ruleSnapshot: expect.objectContaining({ cashbackReducesCommission: false }) }) })
  expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable" }))
})
it("replay with used cashback succeeds even after its original balance has been consumed", async () => {
  const prepared = await prepareCashback(db as unknown as PrismaClient, "shop", activeSale())
  const input = { cashSessionId: "cash", expectedVersion: 0, cashback: { amountCents: 400, fingerprint: prepared!.dto.fingerprint }, payments: [{ method: "PIX" as const, appliedCents: 600, confirmed: true as const }] }
  const first = await api.finalizeSale(owner, "cashback-replay", "sale", input)
  const stored = (db.checkoutIdempotency.create.mock.calls[0][0] as Prisma.CheckoutIdempotencyCreateArgs).data
  db.checkoutIdempotency.findUnique.mockResolvedValue(stored)
  db.cashbackLot.findMany.mockRejectedValue(new Error("Replay must not read or spend the changed balance"))
  const postings = db.cashbackEntry.create.mock.calls.length
  expect(await api.finalizeSale(owner, "cashback-replay", "sale", input)).toEqual(first)
  expect(db.cashbackEntry.create).toHaveBeenCalledTimes(postings)
})
it("new account and grant are created only inside confirmed payment", async () => {
  db.cashbackAccount.findUnique.mockResolvedValue(null)
  const preview = await prepareCashback(db as unknown as PrismaClient, "shop", activeSale())
  expect(preview!.dto.availableCents).toBe(0)
  expect(db.cashbackAccount.create).not.toHaveBeenCalled()
  await api.finalizeSale(owner, "new-account", "sale", { cashSessionId: "cash", expectedVersion: 0, payments: [{ method: "PIX", appliedCents: 1000, confirmed: true }] })
  expect(db.cashbackAccount.create).toHaveBeenCalledOnce()
  expect(db.cashbackLot.create).toHaveBeenCalledWith({ data: expect.objectContaining({ sourceSaleId: "sale", amountCents: 30 }) })
})
it("assistant retains sale permission without acquiring internal grant permission", async () => {
  await api.finalizeSale(role("ASSISTANT"), "assistant", "sale", { cashSessionId: "cash", expectedVersion: 0, payments: [{ method: "PIX", appliedCents: 1000, confirmed: true }] })
  expect(db.cashbackSale.create).toHaveBeenCalledOnce()
  expect(db.checkoutActor.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ roleSnapshot: "ASSISTANT" }) }))
})
it("same finalized intention replays before any consumption or grant", async () => {
  const input = { cashSessionId: "cash", expectedVersion: 0, payments: [{ method: "PIX" as const, appliedCents: 1000, confirmed: true as const }] }
  await api.finalizeSale(owner, "replay", "sale", input)
  const persisted = (db.checkoutIdempotency.create.mock.calls[0][0] as Prisma.CheckoutIdempotencyCreateArgs).data
  db.checkoutIdempotency.findUnique.mockResolvedValue({ ...persisted })
  const calls = db.cashbackEntry.create.mock.calls.length
  expect(await api.finalizeSale(owner, "replay", "sale", input)).toEqual({ status: 200, body: persisted.result })
  expect(db.cashbackEntry.create).toHaveBeenCalledTimes(calls)
  await expect(api.finalizeSale(owner, "replay", "sale", { ...input, expectedVersion: 1 })).rejects.toMatchObject({ status: 409 })
  expect(db.cashbackEntry.create).toHaveBeenCalledTimes(calls)
})
it("changed balance or policy rejects an old fingerprint for requested usage before payment, stock and ledger", async () => {
  const before = await prepareCashback(db as unknown as PrismaClient, "shop", activeSale())
  db.cashbackLot.findMany.mockResolvedValue([{ ...lot(), id: "other-lot" }])
  await expect(api.finalizeSale(owner, "changed", "sale", { cashSessionId: "cash", expectedVersion: 0, cashback: { amountCents: 400, fingerprint: before!.dto.fingerprint }, payments: [{ method: "PIX", appliedCents: 600, confirmed: true }] })).rejects.toMatchObject({ status: 409, message: "O saldo ou a política mudou. Confira o cashback novamente sem perder a comanda." })
  expect(db.payment.create).not.toHaveBeenCalled(); expect(db.inventoryBalance.updateMany).not.toHaveBeenCalled(); expect(db.cashbackEntry.create).not.toHaveBeenCalled()
})

// Blocker B: a fully financial payment (cashback.amountCents === 0) must not be
// blocked by automatic accrual. Requested usage keeps every check (see above).
const financial = (cashback?: { amountCents: number; fingerprint: string }) => ({ cashSessionId: "cash", expectedVersion: 0, ...(cashback ? { cashback } : {}), payments: [{ method: "PIX" as const, appliedCents: 1000, confirmed: true as const }] })
const auditMetadata = () => (db.checkoutAuditEvent.create.mock.calls.at(-1)![0] as Prisma.CheckoutAuditEventCreateArgs).data.metadata
function expectNoCashbackPosting() {
  expect(db.cashbackSale.create).not.toHaveBeenCalled(); expect(db.cashbackEntry.create).not.toHaveBeenCalled()
  expect(db.cashbackLot.create).not.toHaveBeenCalled(); expect(db.cashbackRecoveryEntry.create).not.toHaveBeenCalled(); expect(db.cashbackAccount.create).not.toHaveBeenCalled()
}
it("stale fingerprint without usage no longer blocks payment; accrual uses current server state and creates no REDEMPTION", async () => {
  const before = await prepareCashback(db as unknown as PrismaClient, "shop", activeSale())
  db.cashbackLot.findMany.mockResolvedValue([{ ...lot(), id: "other-lot" }])
  const result = await api.finalizeSale(owner, "stale-zero", "sale", financial({ amountCents: 0, fingerprint: before!.dto.fingerprint }))
  expect(result.status).toBe(200)
  expect(db.payment.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ method: "PIX", appliedCents: 1000 }) }))
  expect(db.cashbackSale.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ usedCents: 0, generatedCents: 30, grantedCents: 30 }) }))
  expect(db.cashbackEntry.create).not.toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ kind: "REDEMPTION" }) }))
  expect(result.body).not.toHaveProperty("cashbackGeneration")
})
it.each([
  ["blocked or inactive customer", "CUSTOMER_UNAVAILABLE", () => { db.barbershopCustomer.findFirst.mockResolvedValue(null) }],
  ["diverging projection", "PROJECTION_INCONSISTENT", () => { db.cashbackAccount.findUnique.mockResolvedValue({ id: "account", postedBalanceCents: 499 }) }],
  ["impossible ledger row", "PROJECTION_INCONSISTENT", () => { db.cashbackLot.findMany.mockResolvedValue([{ ...lot(), entries: [{ kind: "GRANT", amountCents: 100 }, { kind: "REDEMPTION", amountCents: 600 }] }]) }],
  ["balance limit", "BALANCE_LIMIT", () => { db.cashbackAccount.findUnique.mockResolvedValue({ id: "account", postedBalanceCents: MAX_CENTS }); db.cashbackLot.findMany.mockResolvedValue([{ ...lot(), amountCents: MAX_CENTS, entries: [{ kind: "GRANT", amountCents: MAX_CENTS }] }]) }],
] as const)("%s: fully financial payment is finalized with zero accrual and controlled reason", async (_case, reason, arrange) => {
  arrange()
  for (const [key, cashback] of [[`${reason}-zero`, { amountCents: 0, fingerprint: "0".repeat(64) }], [`${reason}-none`, undefined]] as const) {
    vi.clearAllMocks(); setupBenefits(); db.sale.findFirst.mockResolvedValue(activeSale()); db.sale.findFirstOrThrow.mockResolvedValue({ ...activeSale(), status: "PAID" })
    db.$queryRaw.mockImplementation(async (query: unknown) => String((query as { strings: string[] }).strings).includes("clock_timestamp") ? [{ now: new Date(now) }] : [{ id: "locked" }])
    db.cashbackPolicyRevision.findFirst.mockResolvedValue({ ...policy(), minimumPurchaseCents: 0, maximumUseBasisPoints: 10000 })
    arrange()
    const result = await api.finalizeSale(owner, key, "sale", financial(cashback))
    expect(result.status).toBe(200)
    expect(db.payment.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ method: "PIX", appliedCents: 1000 }) }))
    expect(db.sale.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "PAID" }) }))
    expectNoCashbackPosting()
    expect(result.body).toMatchObject({ cashbackGeneration: { status: "SKIPPED", reason } })
    expect(auditMetadata()).toMatchObject({ cashback: { usedCents: 0, grantedCents: 0, generation: { status: "SKIPPED", reason } } })
    expect(JSON.stringify(result.body)).not.toMatch(/postedBalance|Solicite|Projeção|Cliente indisponível/)
  }
})
it.each([
  ["blocked or inactive customer", () => { db.barbershopCustomer.findFirst.mockResolvedValue(null) }, "Cliente indisponível para cashback."],
  ["diverging projection", () => { db.cashbackAccount.findUnique.mockResolvedValue({ id: "account", postedBalanceCents: 499 }) }, "Projeção de cashback inconsistente. Solicite conferência ao proprietário."],
] as const)("%s still blocks requested usage before payment and ledger", async (_case, arrange, message) => {
  const before = await prepareCashback(db as unknown as PrismaClient, "shop", activeSale())
  arrange()
  await expect(api.finalizeSale(owner, "usage-blocked", "sale", { ...financial({ amountCents: 400, fingerprint: before!.dto.fingerprint }), payments: [{ method: "PIX", appliedCents: 600, confirmed: true }] })).rejects.toMatchObject({ status: 409, message })
  expect(db.payment.create).not.toHaveBeenCalled(); expectNoCashbackPosting()
})
it("preview keeps rejecting unavailable customers (strict quote unchanged)", async () => {
  db.barbershopCustomer.findFirst.mockResolvedValue(null)
  await expect(previewCheckoutCashback(db as unknown as PrismaClient, owner, "sale", 0)).rejects.toMatchObject({ status: 409, message: "Cliente indisponível para cashback." })
})
it("expired lots, zero balance and anonymous or historical sales cannot spend credit", async () => {
  db.cashbackLot.findMany.mockResolvedValue([{ ...lot(), expiresAt: new Date(now) }])
  await expect(prepareCashback(db as unknown as PrismaClient, "shop", activeSale(), { amountCents: 1, fingerprint: "0".repeat(64) })).rejects.toMatchObject({ status: 409 })
  expect(await prepareCashback(db as unknown as PrismaClient, "shop", sale())).toBeNull()
  await expect(prepareCashback(db as unknown as PrismaClient, "shop", sale(), { amountCents: 1, fingerprint: "0".repeat(64) })).rejects.toMatchObject({ status: 409 })
})
it("barber cannot preview another professional and all sale/customer reads carry tenant", async () => {
  db.sale.findFirst.mockResolvedValue({ ...sale(), cashbackEnabled: true, customerId: "customer", saleItem_sale: sale().saleItem_sale.map(i => ({ ...i, saleServiceComponent_saleItem: i.saleServiceComponent_saleItem.map(c => ({ ...c, professionalId: "other" })) })) })
  await expect(previewCheckoutCashback(db as unknown as PrismaClient, role("BARBER"), "sale", 0)).rejects.toMatchObject({ status: 403 })
  expect(db.sale.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { barbershopId: "shop", id: "sale" } }))
  expect(db.cashbackLot.findMany).not.toHaveBeenCalled()
})
it("restores expired consumption in a new lot for 30 days, preserving its original snapshot", async () => {
  db.cashbackSale.findUnique.mockResolvedValue({ id: "settlement" })
  const original = { ...lot(), policyId: "old-policy", expiresAt: new Date(now - 1) }
  db.cashbackEntry.findMany.mockResolvedValue([{ id: "redemption", accountId: "account", amountCents: 400, lot: original }])
  db.cashbackLot.findMany.mockResolvedValue([])
  await reverseCashback(db as unknown as PrismaClient, "shop", "actor", "sale")
  expect(db.cashbackLot.create).toHaveBeenCalledWith({ data: expect.objectContaining({ restoredFromEntryId: "redemption", amountCents: 400, policyId: "old-policy", ruleSnapshot: original.ruleSnapshot, expiresAt: new Date(now + 30 * 86400000) }) })
  expect(db.cashbackLot.update).not.toHaveBeenCalled()
})
it("revokes only residual grant, records spent recovery and never debits negative credit", async () => {
  db.cashbackSale.findUnique.mockResolvedValue({ id: "settlement" })
  db.cashbackEntry.findMany.mockResolvedValue([])
  db.cashbackLot.findMany.mockResolvedValue([{ ...lot(), entries: [{ kind: "GRANT", amountCents: 500 }, { kind: "REDEMPTION", amountCents: 300 }] }])
  await reverseCashback(db as unknown as PrismaClient, "shop", "actor", "sale")
  expect(db.cashbackEntry.create).toHaveBeenCalledWith({ data: expect.objectContaining({ kind: "REVOKE", amountCents: 200 }) })
  expect(db.cashbackRecoveryEntry.create).toHaveBeenCalledWith({ data: expect.objectContaining({ kind: "PENDING", amountCents: 300 }) })
})
it("restoration audit uses the exact expiry returned by PostgreSQL across a clock boundary", async () => {
  db.cashbackSale.findUnique.mockResolvedValue({ id: "settlement" })
  const original = { ...lot(), expiresAt: new Date(now + 1) }
  const actualExpiry = new Date(now + 10 + 30 * 86400000)
  db.cashbackEntry.findMany.mockResolvedValue([{ id: "redemption", accountId: "account", amountCents: 400, lot: original }])
  db.cashbackLot.findMany.mockResolvedValue([])
  db.cashbackLot.create.mockResolvedValue({ ...lot(), id: "restored", expiresAt: actualExpiry })
  const result = await reverseCashback(db as unknown as PrismaClient, "shop", "actor", "sale")
  expect(result?.restorations).toEqual([expect.objectContaining({ restoredExpiresAt: actualExpiry.toISOString(), originalExpiresAt: original.expiresAt.toISOString(), extensionDays: 30 })])
})
it("future cashback absorbs recovery before granting any spendable credit", async () => {
  db.cashbackRecoveryEntry.findMany.mockResolvedValue([{ id: "debt", lotId: "origin", kind: "PENDING", amountCents: 40 }])
  const q = await prepareCashback(db as unknown as PrismaClient, "shop", activeSale())
  expect(q!.dto).toMatchObject({ generatedCents: 30, recoveredCents: 30, grantedCents: 0 })
})
it("canceling a sale that offset recovery restores that obligation through a unique reversal", async () => {
  db.cashbackSale.findUnique.mockResolvedValue({ id: "settlement" })
  db.cashbackEntry.findMany.mockResolvedValue([])
  db.cashbackLot.findMany.mockResolvedValue([])
  db.cashbackRecoveryEntry.findMany.mockResolvedValue([{ id: "offset", accountId: "account", lotId: "origin", amountCents: 30, kind: "OFFSET" }])
  await reverseCashback(db as unknown as PrismaClient, "shop", "actor", "sale")
  expect(db.cashbackRecoveryEntry.create).toHaveBeenCalledWith({ data: expect.objectContaining({ kind: "OFFSET_REVERSAL", reversalOfId: "offset", amountCents: 30, lotId: "origin" }) })
})
it("ledger failure propagates through the same callback transaction and never escapes to singleton", async () => {
  const failure = new Error("injected ledger failure")
  db.cashbackEntry.create.mockRejectedValueOnce(failure)
  await expect(api.finalizeSale(owner, "rollback", "sale", { cashSessionId: "cash", expectedVersion: 0, payments: [{ method: "PIX", appliedCents: 1000, confirmed: true }] })).rejects.toBe(failure)
  expect(db.checkoutIdempotency.create).not.toHaveBeenCalled()
  expect(db.$transaction).toHaveBeenCalledTimes(1)
})
