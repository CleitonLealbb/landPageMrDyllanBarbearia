import { describe, expect, it } from "vitest"
import { checkoutAmounts, lotRemaining, recoveryBalance, type BenefitLine } from "@/lib/benefits/checkout-calculations"
import { defaults, policyInput } from "@/lib/benefits/validation"
const policy = () => policyInput.parse({ ...defaults, validityDays: 365, maximumUseBasisPoints: 10000, reason: "Teste" })
const line = (totalCents: number): BenefitLine[] => [{ id: "a", kind: "SERVICE", catalogId: "s", totalCents }]
describe("Checkout promotional cashback, integer allocation", () => {
  it.each([[10000, 5000, 5000], [4000, 5000, 4000], [10000, 15000, 10000], [10000, 10000, 10000], [10000, 0, 0]])("caps purchase %i against balance %i at %i", (total, available, maximum) => {
    const result = checkoutAmounts(policy(), line(total), available, total, maximum)
    expect(result.maximumUseCents).toBe(maximum)
    expect(result.remainingCents).toBe(total - maximum)
    expect(available - result.usedCents).toBeGreaterThanOrEqual(0)
  })
  it("100 financed with 40 cashback accrues 1.80, full cashback accrues zero", () => {
    expect(checkoutAmounts(policy(), line(10000), 10000, 10000, 4000)).toMatchObject({ financialBaseCents: 6000, generatedCents: 180 })
    expect(checkoutAmounts(policy(), line(10000), 10000, 10000, 10000)).toMatchObject({ generatedCents: 0, remainingCents: 0 })
  })
  it("50% restricts the purchase base rather than the available balance", () => {
    expect(checkoutAmounts({ ...policy(), maximumUseBasisPoints: 5000 }, line(10000), 15000, 10000, 5000).maximumUseCents).toBe(5000)
  })
  it("independent generation and use, after commercial discounts, exclude tips", () => {
    const items: BenefitLine[] = [{ id: "a", kind: "SERVICE", catalogId: "s", totalCents: 4000 }, { id: "b", kind: "PRODUCT", catalogId: "p", totalCents: 5000 }]
    const r = checkoutAmounts({ ...policy(), scope: "SERVICES", usageScope: "PRODUCTS" }, items, 10000, 10000, 5000)
    expect(r).toMatchObject({ usageBaseCents: 5000, generationBaseCents: 4000, financialBaseCents: 4000, generatedCents: 120, remainingCents: 5000 })
    expect(r.items.map(i => i.usedCents)).toEqual([0, 5000])
  })
  it("largest remainder ties use immutable IDs; input order never changes allocation", () => {
    const items = [{ id: "b", kind: "SERVICE" as const, catalogId: "s", totalCents: 101 }, { id: "a", kind: "SERVICE" as const, catalogId: "s", totalCents: 101 }]
    const r = checkoutAmounts({ ...policy(), minimumPurchaseCents: 0 }, items, 1, 202, 1)
    expect(r.items).toEqual([{ itemId: "a", netCents: 101, usedCents: 1, financialCents: 100 }, { itemId: "b", netCents: 101, usedCents: 0, financialCents: 101 }])
    expect(checkoutAmounts({ ...policy(), minimumPurchaseCents: 0 }, [...items].reverse(), 1, 202, 1)).toEqual(r)
    expect(r.items.reduce((n, i) => n + i.usedCents, 0)).toBe(r.usedCents)
    expect(r.generatedCents).toBe(6)
  })
  it.each([-1, 10001, 0.5])("refuses invalid consumption %i without negative totals", use => expect(() => checkoutAmounts(policy(), line(10000), 10000, 10000, use)).toThrow())
  it("remaining purchase and disallowed items cap consumption, floor fractional cap cents", () => {
    expect(checkoutAmounts(policy(), line(10000), 10000, 2000, 2000).maximumUseCents).toBe(2000)
    expect(checkoutAmounts({ ...policy(), maximumUseBasisPoints: 5000 }, line(101), 10000, 101, 50).maximumUseCents).toBe(50)
    expect(() => checkoutAmounts({ ...policy(), usageScope: "PRODUCTS" }, line(10000), 10000, 10000, 1)).toThrow()
  })
  it("lot ledger reconstructs partial usage, residual expiry and revocation", () => {
    const entries = [{ kind: "GRANT", amountCents: 1000 }, { kind: "REDEMPTION", amountCents: 400 }]
    expect(lotRemaining(entries)).toBe(600)
    expect(lotRemaining([...entries, { kind: "EXPIRATION", amountCents: 600 }])).toBe(0)
    expect(() => lotRemaining([...entries, { kind: "REVOKE", amountCents: 601 }])).toThrow()
  })
  it("recovery stays separate from credit, is offset only once and restored when offset sale cancels", () => {
    const entries = [{ kind: "PENDING", amountCents: 100 }, { kind: "OFFSET", amountCents: 30 }]
    expect(recoveryBalance(entries)).toBe(70)
    expect(recoveryBalance([...entries, { kind: "OFFSET_REVERSAL", amountCents: 30 }])).toBe(100)
    expect(() => recoveryBalance([{ kind: "OFFSET", amountCents: 1 }])).toThrow()
  })
})
