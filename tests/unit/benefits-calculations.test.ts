import { describe, expect, it } from "vitest"
import { balance, eligible, simulate } from "@/lib/benefits/calculations"
import { defaults, grantInput, policyInput } from "@/lib/benefits/validation"
import { canAccess } from "@/lib/permissions"
import { decimalUnits, BenefitIntentKeys } from "@/features/benefits/api"
const p = () => policyInput.parse({ ...defaults, reason: "Teste" })
describe("Cashback Phase 1: pure rules", () => {
  it("approved defaults simulate 3% and cap usage at 50% of the eligible purchase", () => {
    expect(simulate(p(), [{ kind: "SERVICE", catalogId: "s", amountCents: 10000 }], 5000)).toMatchObject({ eligibleCents: 10000, cashbackCents: 300, maximumUseCents: 5000, informationalOnly: true, checkoutEnabled: false })
  })
  it.each([
    [10000, 5000, 10000, 5000],
    [4000, 5000, 10000, 4000],
    [10000, 15000, 10000, 10000],
    [10000, 10000, 10000, 10000],
    [10000, 15000, 5000, 5000],
    [10000, 2000, 5000, 2000],
    [101, 1000, 5000, 50],
    [101, 1000, 10000, 101],
    [1, 1, 5000, 0],
    [0, 5000, 10000, 0],
    [10000, 0, 10000, 0],
  ])("purchase %i, balance %i and cap %i produce %i usable cents", (amountCents, availableCents, maximumUseBasisPoints, expected) => {
    const result = simulate({ ...p(), maximumUseBasisPoints }, [{ kind: "SERVICE", catalogId: "s", amountCents }], availableCents)
    expect(result.maximumUseCents).toBe(expected)
    expect(availableCents - result.maximumUseCents).toBeGreaterThanOrEqual(0)
    expect(amountCents - result.maximumUseCents).toBeGreaterThanOrEqual(0)
  })
  it.each([5000, 10000])("limits a partially eligible purchase by its permitted base at %i basis points", maximumUseBasisPoints => {
    const result = simulate({ ...p(), maximumUseBasisPoints, usageScope: "SERVICES" }, [
      { kind: "SERVICE", catalogId: "s", amountCents: 4001 },
      { kind: "PRODUCT", catalogId: "p", amountCents: 5999 },
    ], 15000)
    expect(result.usageEligibleCents).toBe(4001)
    expect(result.maximumUseCents).toBe(maximumUseBasisPoints === 10000 ? 4001 : 2000)
  })
  it("100% is informational, reflects the configured cap and preserves the owner's policy", () => {
    const policy = { ...p(), validityDays: 365, maximumUseBasisPoints: 10000 }
    const before = structuredClone(policy)
    const result = simulate(policy, [{ kind: "SERVICE", catalogId: "s", amountCents: 10000 }], 15000)
    expect(result.warnings).toEqual(["Esta configuração permite pagar até 100% da compra elegível com cashback."])
    expect(result.warnings.join(" ")).not.toContain("acima de 50%")
    expect(policy).toEqual(before)
    expect(simulate({ ...policy, maximumUseBasisPoints: 7550 }, [], 0).warnings).toContain("Esta configuração permite pagar até 75,5% da compra elegível com cashback.")
    expect(simulate({ ...policy, maximumUseBasisPoints: 5000 }, [], 0).warnings).toEqual([])
  })
  it.each([0, 2999])("minimum purchase excludes generation for %i, independent usage has its own base", amountCents => expect(simulate(p(), [{ kind: "SERVICE", catalogId: "s", amountCents }], 5000)).toMatchObject({ cashbackCents: 0, maximumUseCents: Math.floor(amountCents / 2) }))
  it("minimum is inclusive and cents round exactly", () => {
    expect(simulate(p(), [{ kind: "PRODUCT", catalogId: "p", amountCents: 3000 }], 100)).toMatchObject({ cashbackCents: 90, maximumUseCents: 100 })
    expect(simulate({ ...p(), minimumPurchaseCents: 0 }, [{ kind: "PRODUCT", catalogId: "p", amountCents: 50 }], 100)).toMatchObject({ cashbackCents: 2, maximumUseCents: 25 })
  })
  it("zero and 100% are supported; unusual settings warn", () => {
    expect(simulate({ ...p(), basisPoints: 0 }, [{ kind: "SERVICE", catalogId: "s", amountCents: 10000 }], 0).cashbackCents).toBe(0)
    expect(simulate({ ...p(), basisPoints: 10000, maximumUseBasisPoints: 10000 }, [{ kind: "SERVICE", catalogId: "s", amountCents: 10000 }], 50000)).toMatchObject({ cashbackCents: 10000, maximumUseCents: 10000, warnings: expect.any(Array) })
  })
  it.each(["SERVICE", "PACKAGE"] as const)("service scope includes %s", kind => expect(eligible({ ...p(), scope: "SERVICES" }, kind, "s")).toBe(true))
  it("scope, whitelist and exclusion are explicit", () => {
    expect(eligible({ ...p(), scope: "PRODUCTS" }, "SERVICE", "s")).toBe(false)
    expect(eligible({ ...p(), targets: [{ kind: "SERVICE", catalogId: "s", mode: "INCLUDE" }] }, "PRODUCT", "p")).toBe(false)
    expect(eligible({ ...p(), targets: [{ kind: "PRODUCT", catalogId: "p", mode: "EXCLUDE" }] }, "PRODUCT", "p")).toBe(false)
  })
  it.each([-1, 10001, 3.1])("rejects invalid percentage %s", value => expect(() => policyInput.parse({ ...p(), basisPoints: value })).toThrow())
  it("rejects duplicates, conflicting modes and out-of-scope targets", () => {
    expect(() => policyInput.parse({ ...p(), targets: [{ kind: "SERVICE", catalogId: "s", mode: "INCLUDE" }, { kind: "SERVICE", catalogId: "s", mode: "EXCLUDE" }] })).toThrow()
    expect(() => policyInput.parse({ ...p(), scope: "PRODUCTS", targets: [{ kind: "SERVICE", catalogId: "s", mode: "INCLUDE" }] })).toThrow()
  })
  it("integer overflow, empty reason, forged fields and invalid expiry are rejected", () => {
    expect(() => simulate(p(), [{ kind: "SERVICE", catalogId: "s", amountCents: 2147483647 }, { kind: "SERVICE", catalogId: "s", amountCents: 1 }], 0)).toThrow()
    for (const raw of [{ amountCents: 0, validityDays: 90, reason: "x" }, { amountCents: 1, validityDays: 0, reason: "x" }, { amountCents: 1, validityDays: 90, reason: " " }, { amountCents: 1, validityDays: 90, reason: "x", role: "BARBERSHOP_OWNER" }]) expect(() => grantInput.parse(raw)).toThrow()
  })
  it("expiry is exclusive; overdue money is unavailable even before posting", () => {
    const l = { amountCents: 500, expiresAt: new Date(1000), entries: [{ kind: "GRANT", amountCents: 500 }] }
    expect(balance([l], 999)).toMatchObject({ availableCents: 500 })
    expect(balance([l], 1000)).toMatchObject({ availableCents: 0, postedBalanceCents: 500, expiredAwaitingPostingCents: 500 })
    expect(balance([{ ...l, entries: [...l.entries, { kind: "EXPIRATION", amountCents: 500 }] }], 1001)).toMatchObject({ availableCents: 0, postedBalanceCents: 0, expiredAwaitingPostingCents: 0 })
  })
  it("negative ledger and oversized lot balance fail safely", () => {
    expect(() => balance([{ amountCents: 100, expiresAt: new Date(1000), entries: [{ kind: "EXPIRATION", amountCents: 100 }] }], 0)).toThrow()
    expect(() => balance([{ amountCents: 100, expiresAt: new Date(1000), entries: [{ kind: "GRANT", amountCents: 101 }] }], 0)).toThrow()
  })
  it.each(["BARBERSHOP_OWNER", "ASSISTANT", "BARBER", "SUPER_ADMIN"])("permissions remain explicit for %s", role => {
    expect(canAccess(role, "benefits:grant")).toBe(role === "BARBERSHOP_OWNER")
    expect(canAccess(role, "benefits:configure")).toBe(role === "BARBERSHOP_OWNER")
    expect(canAccess(role, "benefits:read")).toBe(["BARBERSHOP_OWNER", "ASSISTANT"].includes(role))
  })
  it("UI parses exact decimal cents and retains intent on retry", () => {
    expect(decimalUnits("0,29")).toBe(29); expect(decimalUnits("30")).toBe(3000); expect(decimalUnits("1.999")).toBeNull(); expect(decimalUnits("-1")).toBeNull()
    const keys = new BenefitIntentKeys(); expect(keys.forIntent("grant", { value: 1 })).toBe(keys.forIntent("grant", { value: 1 })); expect(keys.forIntent("grant", { value: 2 })).not.toBe(keys.forIntent("grant", { value: 1 }))
  })
})
