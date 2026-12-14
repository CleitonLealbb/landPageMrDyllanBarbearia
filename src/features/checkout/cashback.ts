export type CashbackQuote = {
  availableCents: number; nextExpiry: string | null; usageBaseCents: number;
  maximumUseCents: number; usedCents: number; remainingCents: number;
  grantedCents: number; recoveredCents: number; estimatedBalanceCents: number;
  estimatedExpiresAt: string; fingerprint: string; informationalOnly: boolean;
}
export function financialTotal(state: { sale: { totalCents: number } | null; cashback?: CashbackQuote | null }) {
  return Math.max(0, (state.sale?.totalCents ?? 0) - (state.cashback?.usedCents ?? 0))
}
