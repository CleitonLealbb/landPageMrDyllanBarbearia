import { allocate, integer, percentage, sum } from "@/lib/checkout/calculations"
import { check } from "@/lib/checkout/errors"
import type { PolicyInput } from "./validation"
import { eligible, usageAllowed } from "./calculations"

export type BenefitLine = { id: string; kind: "SERVICE" | "PACKAGE" | "PRODUCT"; catalogId: string; totalCents: number }
// SaleItem.totalCents already contains the commercial discount. The tie-break
// is the immutable item ID, not request order. No benefit reduces commission.
export function checkoutAmounts(policy: PolicyInput, input: BenefitLine[], availableCents: number, remainingCents: number, usedCents: number) {
  const lines = [...input].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  const weights = lines.map(l => usageAllowed(policy, l.kind, l.catalogId) ? l.totalCents : 0)
  const usageBaseCents = sum(weights)
  const maximumUseCents = Math.min(availableCents, integer(BigInt(usageBaseCents) * BigInt(policy.maximumUseBasisPoints) / BigInt(10000)), remainingCents)
  check(Number.isSafeInteger(usedCents) && usedCents >= 0 && usedCents <= maximumUseCents, 409, "Cashback excede o saldo ou o limite permitido. Confira novamente.")
  const allocations = allocate(usedCents, weights)
  const generationBaseCents = sum(lines.filter(l => eligible(policy, l.kind, l.catalogId)).map(l => l.totalCents))
  const financialBaseCents = sum(lines.map((l, i) => eligible(policy, l.kind, l.catalogId) ? l.totalCents - allocations[i] : 0))
  const generatedCents = generationBaseCents >= policy.minimumPurchaseCents ? percentage(financialBaseCents, policy.basisPoints) : 0
  return { usageBaseCents, maximumUseCents, generationBaseCents, financialBaseCents, generatedCents, usedCents, remainingCents: remainingCents - usedCents, items: lines.map((l, i) => ({ itemId: l.id, netCents: l.totalCents, usedCents: allocations[i], financialCents: l.totalCents - allocations[i] })) }
}
export function lotRemaining(entries: { kind: string; amountCents: number }[]) {
  return integer(entries.reduce((n, e) => n + BigInt(e.amountCents) * (e.kind === "GRANT" ? BigInt(1) : -BigInt(1)), BigInt(0)))
}
export function recoveryBalance(entries: { kind: string; amountCents: number }[]) {
  return integer(entries.reduce((n, e) => n + BigInt(e.amountCents) * (e.kind === "OFFSET" ? -BigInt(1) : BigInt(1)), BigInt(0)))
}
