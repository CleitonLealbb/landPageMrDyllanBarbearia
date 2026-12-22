// Public, closed contract for an automatic cashback accrual that was not posted
// at finalization. Shared by server and client; never carries free text.
export const CASHBACK_SKIP_REASONS = ["CUSTOMER_UNAVAILABLE", "POLICY_UNAVAILABLE", "PROJECTION_INCONSISTENT", "GENERATION_UNAVAILABLE", "BALANCE_LIMIT"] as const
export type CashbackSkipReason = (typeof CASHBACK_SKIP_REASONS)[number]
export type CashbackGeneration = { readonly status: "SKIPPED"; readonly reason: CashbackSkipReason }
export function skippedGeneration(reason: CashbackSkipReason): CashbackGeneration {
  return { status: "SKIPPED", reason }
}
