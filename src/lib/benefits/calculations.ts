import type { PolicyInput } from "./validation"
import { check } from "@/lib/checkout/errors"
import { MAX_CENTS } from "@/lib/checkout/validation"

export function eligible(policy: Pick<PolicyInput, "scope" | "targets">, kind: "SERVICE" | "PACKAGE" | "PRODUCT", catalogId: string) {
  if (policy.scope === "SERVICES" && kind === "PRODUCT" || policy.scope === "PRODUCTS" && kind !== "PRODUCT") return false
  const match = policy.targets.find(t => t.kind === kind && t.catalogId === catalogId)
  if (match?.mode === "EXCLUDE") return false
  return !policy.targets.some(t => t.mode === "INCLUDE") || match?.mode === "INCLUDE"
}
export function usageAllowed(policy: Pick<PolicyInput, "scope" | "targets" | "usageScope" | "usageTargets">, kind: "SERVICE" | "PACKAGE" | "PRODUCT", catalogId: string) {
  if (policy.usageScope == null) return eligible(policy, kind, catalogId) // Legacy contract, never reinterpreted.
  if (policy.usageScope === "ALL") return true
  if (policy.usageScope === "SERVICES") return kind !== "PRODUCT"
  if (policy.usageScope === "PRODUCTS") return kind === "PRODUCT"
  return policy.usageTargets.some(t => t.kind === kind && t.catalogId === catalogId)
}
export function validityPreview(now: number, days: number, timezone: string) {
  return { grantedAt: new Date(now).toISOString(), expiresAt: new Date(now + days * 86400000).toISOString(), validityDays: days, timezone }
}
export function simulate(policy: PolicyInput, lines: { kind: "SERVICE" | "PACKAGE" | "PRODUCT"; catalogId: string; amountCents: number }[], availableCents: number) {
  const eligibleCents = lines.filter(l => eligible(policy, l.kind, l.catalogId)).reduce((n, l) => n + BigInt(l.amountCents), BigInt(0))
  check(eligibleCents <= BigInt(MAX_CENTS), 400, "Simulação excede o limite permitido.")
  const qualified = eligibleCents >= BigInt(policy.minimumPurchaseCents)
  const cashbackCents = qualified ? Number((eligibleCents * BigInt(policy.basisPoints) + BigInt(5000)) / BigInt(10000)) : 0
  const usageCents = lines.filter(l => usageAllowed(policy, l.kind, l.catalogId)).reduce((n, l) => n + BigInt(l.amountCents), BigInt(0))
  check(usageCents <= BigInt(MAX_CENTS), 400, "Simulação excede o limite permitido.")
  // The simulation has no previous payments: its remaining total is the sum of
  // the proposed lines. Round the usage cap down so it never exceeds the rule.
  const remainingCents = lines.reduce((n, l) => n + BigInt(l.amountCents), BigInt(0))
  check(remainingCents <= BigInt(MAX_CENTS), 400, "Simulação excede o limite permitido.")
  const usageCapCents = usageCents * BigInt(policy.maximumUseBasisPoints) / BigInt(10000)
  const maximumUseCents = policy.usageScope == null && !qualified ? 0 : Math.max(0, Math.min(availableCents, Number(usageCapCents), Number(remainingCents)))
  const usagePercent = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(policy.maximumUseBasisPoints / 100)
  return { eligibleCents: Number(eligibleCents), generationEligibleCents: Number(eligibleCents), usageEligibleCents: Number(usageCents), usageRule: policy.usageScope == null ? "LEGACY_SHARED" : "INDEPENDENT", itemPermissions: lines.map(l => ({ kind: l.kind, catalogId: l.catalogId, usageAllowed: usageAllowed(policy, l.kind, l.catalogId) })), cashbackCents, maximumUseCents, warnings: [policy.basisPoints > 1000 ? "Percentual de cashback acima de 10%. Confira o impacto." : null, policy.maximumUseBasisPoints > 5000 ? `Esta configuração permite pagar até ${usagePercent}% da compra elegível com cashback.` : null].filter((s): s is string => s !== null), informationalOnly: true, checkoutEnabled: false }
}
export function balance(lots: { amountCents: number; expiresAt: Date; entries: { kind: string; amountCents: number }[] }[], now: number) {
  let posted = BigInt(0), available = BigInt(0), pendingExpiry = BigInt(0)
  for (const lot of lots) {
    const net = lot.entries.reduce((n, e) => n + BigInt(e.kind === "GRANT" ? e.amountCents : -e.amountCents), BigInt(0))
    check(net >= BigInt(0) && net <= BigInt(lot.amountCents), 409, "Saldo inconsistente. Solicite conferência ao proprietário.")
    posted += net
    if (lot.expiresAt.getTime() > now) available += net
    else pendingExpiry += net
  }
  check(posted <= BigInt(MAX_CENTS), 409, "Saldo excede o limite permitido.")
  return { postedBalanceCents: Number(posted), availableCents: Number(available), expiredAwaitingPostingCents: Number(pendingExpiry), pendingCents: 0, checkoutEnabled: false }
}
