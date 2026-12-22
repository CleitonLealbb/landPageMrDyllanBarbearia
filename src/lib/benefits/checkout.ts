import { createHash } from "node:crypto"
import { Prisma } from "@prisma/client"
import type { Context } from "@/lib/checkout/authorization"
import { identity, ownOperation } from "@/lib/checkout/authorization"
import type { CheckoutDatabase } from "@/lib/checkout/client"
import { sum } from "@/lib/checkout/calculations"
import { check, CheckoutError } from "@/lib/checkout/errors"
import { json, saleSelect, type SaleView } from "@/lib/checkout/presentation"
import { configuration, current, ruleSnapshot } from "./services"
import { canonical } from "./transaction"
import { checkoutAmounts, lotRemaining, recoveryBalance } from "./checkout-calculations"
import { canAccess } from "@/lib/permissions"
import { MAX_CENTS } from "@/lib/checkout/validation"
import type { CashbackSkipReason } from "./generation-contract"

export async function lockBenefits(db: CheckoutDatabase, tenant: string) {
  // Same first lock as Phase 1 grants/publication/expiry; precedes cash and sale.
  const rows = await db.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT id FROM "Barbershop" WHERE id=${tenant} AND status='ACTIVE' FOR UPDATE`)
  check(rows.length === 1, 403, "Barbearia indisponível.")
}
async function databaseTime(db: CheckoutDatabase) {
  const rows = await db.$queryRaw<{ now: Date }[]>(Prisma.sql`SELECT clock_timestamp() AS now`)
  return rows[0].now
}
export type { CashbackSkipReason }
export type CashbackSkip = { skipped: CashbackSkipReason }
// strict=true (preview and requested usage): every check rejects exactly as before.
// strict=false (automatic accrual only, nothing spent): the same checks yield a
// controlled reason and zero accrual, never blocking the financial payment.
async function evaluate(db: CheckoutDatabase, tenant: string, sale: SaleView, usedCents: number, strict: boolean) {
  const skip = (skipped: CashbackSkipReason, status: number, message: string): CashbackSkip => {
    if (strict) throw new CheckoutError(status, message)
    return { skipped }
  }
  // Ledger arithmetic rejects impossible rows (CheckoutError). Only that domain
  // rejection is converted; database/infrastructure errors always propagate.
  const guard = <T,>(skipped: CashbackSkipReason, work: () => T): T | CashbackSkip => {
    try { return work() } catch (error) {
      if (strict || !(error instanceof CheckoutError)) throw error
      return { skipped }
    }
  }
  const now = await databaseTime(db)
  check(sale.cashbackEnabled && sale.customerId, 409, "Cashback exige cliente cadastrado e comanda elegível.")
  const customer = await db.barbershopCustomer.findFirst({ where: { barbershopId: tenant, id: sale.customerId, status: "ACTIVE" }, select: { id: true } })
  if (!customer) return skip("CUSTOMER_UNAVAILABLE", 409, "Cliente indisponível para cashback.")
  const policy = await current(db, tenant)
  if (!policy || policy.usageScope === null) return skip("POLICY_UNAVAILABLE", 409, "Publique uma política com utilização independente antes de usar cashback no Checkout.")
  const account = await db.cashbackAccount.findUnique({ where: { barbershopId_customerId: { barbershopId: tenant, customerId: sale.customerId } } })
  const lots = account ? await db.cashbackLot.findMany({ where: { barbershopId: tenant, accountId: account.id }, include: { entries: true }, orderBy: [{ expiresAt: "asc" }, { id: "asc" }] }) : []
  const projected = guard("PROJECTION_INCONSISTENT", () => sum(lots.map(l => lotRemaining(l.entries))))
  if (typeof projected !== "number") return projected
  if (account && projected !== account.postedBalanceCents) return skip("PROJECTION_INCONSISTENT", 409, "Projeção de cashback inconsistente. Solicite conferência ao proprietário.")
  const available = lots.filter(l => l.expiresAt > now).map(l => ({ ...l, remaining: lotRemaining(l.entries) })).filter(l => l.remaining > 0)
  const availableCents = sum(available.map(l => l.remaining))
  const debt = account ? await db.cashbackRecoveryEntry.findMany({ where: { barbershopId: tenant, accountId: account.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }) : []
  const pendingRecoveryCents = guard("PROJECTION_INCONSISTENT", () => recoveryBalance(debt))
  if (typeof pendingRecoveryCents !== "number") return pendingRecoveryCents
  const amounts = guard("GENERATION_UNAVAILABLE", () => checkoutAmounts(configuration(policy), sale.saleItem_sale.map(i => ({ id: i.id, kind: i.kind, catalogId: (i.serviceId ?? i.packageId ?? i.productId)!, totalCents: i.totalCents })), availableCents, sale.totalCents, usedCents))
  if ("skipped" in amounts) return amounts
  const fingerprint = createHash("sha256").update(canonical({ saleId: sale.id, version: sale.version, policy: ruleSnapshot(policy), available: available.map(l => ({ id: l.id, remaining: l.remaining, expiresAt: l.expiresAt.toISOString() })), debt: debt.map(e => e.id), items: amounts.items.map(({ usedCents: _used, financialCents: _financial, ...item }) => { void _used; void _financial; return item }) })).digest("hex")
  const recoveredCents = Math.min(amounts.generatedCents, pendingRecoveryCents)
  if ((account?.postedBalanceCents ?? 0) - usedCents > MAX_CENTS - (amounts.generatedCents - recoveredCents)) return skip("BALANCE_LIMIT", 409, "Crédito excede o limite de saldo. Solicite conferência ao proprietário.")
  return { now, policy, account, available, debt, dto: { ...amounts, availableCents, pendingRecoveryCents, recoveredCents, grantedCents: amounts.generatedCents - recoveredCents, fingerprint, nextExpiry: available[0]?.expiresAt.toISOString() ?? null, estimatedExpiresAt: new Date(now.getTime() + policy.validityDays * 86400000).toISOString(), estimatedBalanceCents: availableCents - usedCents, informationalOnly: true } }
}
async function quote(db: CheckoutDatabase, tenant: string, sale: SaleView, usedCents: number) {
  const result = await evaluate(db, tenant, sale, usedCents, true)
  // Unreachable: strict evaluation throws the original CheckoutError instead.
  if ("skipped" in result) throw new CheckoutError(409, "Cashback indisponível.")
  return result
}
export async function previewCheckoutCashback(db: CheckoutDatabase, ctx: Context, id: string, usedCents: number) {
  check(ctx.barbershopId === ctx.session.barbershopId && canAccess(ctx.session.tenantRole, "checkout:sales"), 403, "Acesso negado.")
  const who = await identity(db, ctx)
  const sale = await db.sale.findFirst({ where: { barbershopId: ctx.barbershopId, id }, select: saleSelect })
  check(sale, 404, "Venda não encontrada.")
  ownOperation(ctx, who, sale.saleItem_sale.flatMap(i => i.saleServiceComponent_saleItem), sale.saleTip_sale)
  check(sale.status === "PENDING", 409, "Somente comanda pendente pode simular cashback.")
  return { status: 200, body: json((await quote(db, ctx.barbershopId, sale, usedCents)).dto) }
}
export type PreparedCashback = Awaited<ReturnType<typeof quote>>
export type CashbackSettlement = { prepared: PreparedCashback | null; skipped: CashbackSkipReason | null }
export async function prepareCashbackSettlement(db: CheckoutDatabase, tenant: string, sale: SaleView, request?: { amountCents: number; fingerprint?: string }): Promise<CashbackSettlement> {
  const usedCents = request?.amountCents ?? 0
  if (!sale.cashbackEnabled || !sale.customerId) {
    check(!usedCents, 409, "Cashback exige cliente cadastrado e comanda elegível.")
    return { prepared: null, skipped: null }
  }
  const policy = await current(db, tenant)
  // Never configured (no published revision): cashback is off for this tenant.
  // Payment is normal and silent; requested usage is impossible (409).
  if (!policy) { check(!usedCents, 409, "Política de cashback indisponível."); return { prepared: null, skipped: null } }
  // Configured, but the published revision cannot serve Checkout (legacy shared
  // semantics, usageScope NULL). It still never acquires automatic accrual:
  // usage is rejected and accrual is zero with a controlled reason.
  if (policy.usageScope === null) { check(!usedCents, 409, "Política de cashback indisponível."); return { prepared: null, skipped: "POLICY_UNAVAILABLE" } }
  if (usedCents > 0) {
    // Requested usage: balance, validity, fingerprint, policy, projection and
    // limits are all enforced exactly as before; any failure blocks finalization.
    const prepared = await quote(db, tenant, sale, usedCents)
    check(request?.fingerprint !== undefined && request.fingerprint === prepared.dto.fingerprint, 409, "O saldo ou a política mudou. Confira o cashback novamente sem perder a comanda.")
    return { prepared, skipped: null }
  }
  // Automatic accrual only (nothing spent, no REDEMPTION): any fingerprint sent
  // is ignored and an ineligible accrual is zero with a controlled reason.
  const result = await evaluate(db, tenant, sale, 0, false)
  return "skipped" in result ? { prepared: null, skipped: result.skipped } : { prepared: result, skipped: null }
}
export async function prepareCashback(db: CheckoutDatabase, tenant: string, sale: SaleView, request?: { amountCents: number; fingerprint?: string }) {
  return (await prepareCashbackSettlement(db, tenant, sale, request)).prepared
}
export async function postCashback(db: CheckoutDatabase, tenant: string, actorId: string, saleId: string, prepared: PreparedCashback | null) {
  if (!prepared) return
  const { dto, policy, now, available, debt } = prepared
  if (!dto.usedCents && !dto.generatedCents) return
  const customerId = (await db.sale.findFirstOrThrow({ where: { barbershopId: tenant, id: saleId }, select: { customerId: true } })).customerId!
  const account = prepared.account ?? await db.cashbackAccount.create({ data: { barbershopId: tenant, customerId } })
  const common = { barbershopId: tenant, accountId: account.id, actorId, saleId }
  await db.cashbackSale.create({ data: { ...common, policyId: policy.id, usedCents: dto.usedCents, generatedCents: dto.generatedCents, grantedCents: dto.grantedCents, recoveredCents: dto.recoveredCents, snapshot: json({ rule: ruleSnapshot(policy), items: dto.items, generationBaseCents: dto.generationBaseCents, financialBaseCents: dto.financialBaseCents, usageBaseCents: dto.usageBaseCents, expiresAt: dto.estimatedExpiresAt }) } })
  let remaining = dto.usedCents
  for (const lot of available) {
    if (!remaining) break
    const amountCents = Math.min(remaining, lot.remaining)
    await db.cashbackEntry.create({ data: { ...common, lotId: lot.id, kind: "REDEMPTION", amountCents, reason: "Utilização confirmada no Checkout" } })
    remaining -= amountCents
  }
  let recovery = dto.recoveredCents
  for (const lotId of [...new Set(debt.map(e => e.lotId))]) {
    const pending = recoveryBalance(debt.filter(e => e.lotId === lotId))
    const amountCents = Math.min(recovery, pending)
    if (amountCents) await db.cashbackRecoveryEntry.create({ data: { ...common, lotId, kind: "OFFSET", amountCents } })
    recovery -= amountCents
  }
  if (dto.grantedCents) {
    const lot = await db.cashbackLot.create({ data: { barbershopId: tenant, accountId: account.id, actorId, policyId: policy.id, sourceSaleId: saleId, amountCents: dto.grantedCents, ruleSnapshot: ruleSnapshot(policy), reason: "Cashback da parcela financeira elegível", expiresAt: new Date(now.getTime() + policy.validityDays * 86400000) } })
    await db.cashbackEntry.create({ data: { ...common, lotId: lot.id, kind: "GRANT", amountCents: dto.grantedCents, reason: "Cashback da parcela financeira elegível" } })
  }
}
export async function reverseCashback(db: CheckoutDatabase, tenant: string, actorId: string, saleId: string) {
  const settlement = await db.cashbackSale.findUnique({ where: { barbershopId_saleId: { barbershopId: tenant, saleId } } })
  if (!settlement) return
  const now = await databaseTime(db)
  const entries = await db.cashbackEntry.findMany({ where: { barbershopId: tenant, saleId, kind: "REDEMPTION" }, include: { lot: true } })
  const restorations: { redemptionId: string; restoredLotId: string; originalExpiresAt: string; restoredExpiresAt: string; extensionDays: number }[] = []
  for (const entry of entries) {
    const extended = entry.lot.expiresAt <= now
    const expiresAt = extended ? new Date(now.getTime() + 30 * 86400000) : entry.lot.expiresAt
    const lot = await db.cashbackLot.create({ data: { barbershopId: tenant, accountId: entry.accountId, actorId, policyId: entry.lot.policyId, sourceSaleId: saleId, restoredFromEntryId: entry.id, amountCents: entry.amountCents, ruleSnapshot: entry.lot.ruleSnapshot as Prisma.InputJsonObject, reason: extended ? "Devolução do cashback utilizado; extensão de 30 dias após vencimento" : "Devolução do cashback utilizado; validade original preservada", expiresAt } })
    await db.cashbackEntry.create({ data: { barbershopId: tenant, accountId: entry.accountId, actorId, saleId, lotId: lot.id, kind: "GRANT", amountCents: entry.amountCents, reason: "Devolução do cashback utilizado" } })
    // The trigger chooses the authoritative instant and expiry, including a
    // boundary crossed between preparation and INSERT. Audit the returned row.
    restorations.push({ redemptionId: entry.id, restoredLotId: lot.id, originalExpiresAt: entry.lot.expiresAt.toISOString(), restoredExpiresAt: lot.expiresAt.toISOString(), extensionDays: lot.expiresAt.getTime() === entry.lot.expiresAt.getTime() ? 0 : 30 })
  }
  const generated = await db.cashbackLot.findMany({ where: { barbershopId: tenant, sourceSaleId: saleId, restoredFromEntryId: null }, include: { entries: true } })
  for (const lot of generated) {
    const available = lotRemaining(lot.entries)
    const consumed = sum(lot.entries.filter(e => e.kind === "REDEMPTION").map(e => e.amountCents))
    if (available) await db.cashbackEntry.create({ data: { barbershopId: tenant, accountId: lot.accountId, actorId, saleId, lotId: lot.id, kind: "REVOKE", amountCents: available, reason: "Cancelamento da venda que concedeu cashback" } })
    if (consumed) await db.cashbackRecoveryEntry.create({ data: { barbershopId: tenant, accountId: lot.accountId, actorId, saleId, lotId: lot.id, kind: "PENDING", amountCents: consumed } })
  }
  const offsets = await db.cashbackRecoveryEntry.findMany({ where: { barbershopId: tenant, saleId, kind: "OFFSET" } })
  for (const offset of offsets) await db.cashbackRecoveryEntry.create({ data: { barbershopId: tenant, accountId: offset.accountId, actorId, saleId, lotId: offset.lotId, kind: "OFFSET_REVERSAL", amountCents: offset.amountCents, reversalOfId: offset.id } })
  return { restoredCents: sum(entries.map(e => e.amountCents)), pendingRecoveryCents: sum(generated.map(l => sum(l.entries.filter(e => e.kind === "REDEMPTION").map(e => e.amountCents)))), restorations, financialRefundUnchanged: true }
}
