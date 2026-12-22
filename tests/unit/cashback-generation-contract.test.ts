import { Prisma, type PrismaClient } from "@prisma/client"
import { beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest"
import { createCheckoutServices } from "@/lib/checkout/factory"
import { CheckoutError } from "@/lib/checkout/errors"
import { finalizeSchema } from "@/lib/checkout/validation"
import { prepareCashbackSettlement } from "@/lib/benefits/checkout"
import { CASHBACK_SKIP_REASONS, type CashbackGeneration, type CashbackSkipReason } from "@/lib/benefits/generation-contract"
import type { Sale } from "@/features/checkout/types"
import { db, lot, now, owner, policy, setupBenefits } from "../setup/benefits"
import { knownError, productSale } from "../setup/checkout"
vi.mock("@/lib/prisma", () => { throw new Error("Cashback contract reached singleton") })

const api = createCheckoutServices(db as unknown as PrismaClient)
const tx = db as unknown as Parameters<typeof prepareCashbackSettlement>[0]
const activeSale = () => ({ ...productSale(), cashbackEnabled: true, customerId: "customer" })
const view = (overrides: object = {}) => ({ ...activeSale(), ...overrides }) as unknown as Parameters<typeof prepareCashbackSettlement>[2]
const hex = "a".repeat(64)
const pix = (cashback?: { amountCents: number; fingerprint?: string }, appliedCents = 1000) => ({ cashSessionId: "cash", expectedVersion: 0, ...(cashback ? { cashback } : {}), payments: [{ method: "PIX" as const, appliedCents, confirmed: true as const }] })
const deadlock = () => new Prisma.PrismaClientUnknownRequestError('ConnectorError(ConnectorError { user_facing_error: None, kind: QueryError(PostgresError { code: "40P01", message: "deadlock detected", severity: "ERROR", detail: None, column: None, hint: None }), transient: false })', { clientVersion: "6.6.0" })
beforeEach(() => {
  setupBenefits()
  db.$queryRaw.mockImplementation(async (query: unknown) => String((query as { strings: string[] }).strings).includes("clock_timestamp") ? [{ now: new Date(now) }] : [{ id: "locked" }])
  db.cashbackPolicyRevision.findFirst.mockResolvedValue({ ...policy(), minimumPurchaseCents: 0, maximumUseBasisPoints: 10000 })
  db.cashbackSale.create.mockResolvedValue({ id: "settlement" }); db.cashbackSale.findUnique.mockResolvedValue(null)
  db.cashbackRecoveryEntry.findMany.mockResolvedValue([]); db.cashbackRecoveryEntry.create.mockResolvedValue({ id: "recovery" })
  db.sale.findFirst.mockResolvedValue(activeSale()); db.sale.findFirstOrThrow.mockResolvedValue({ ...activeSale(), status: "PAID" })
})

describe("public cashbackGeneration contract", () => {
  it("is an optional, closed status/reason union on the public Sale type", () => {
    expectTypeOf<Sale["cashbackGeneration"]>().toEqualTypeOf<CashbackGeneration | undefined>()
    expectTypeOf<CashbackGeneration["status"]>().toEqualTypeOf<"SKIPPED">()
    expectTypeOf<CashbackSkipReason>().toEqualTypeOf<"CUSTOMER_UNAVAILABLE" | "POLICY_UNAVAILABLE" | "PROJECTION_INCONSISTENT" | "GENERATION_UNAVAILABLE" | "BALANCE_LIMIT">()
    expectTypeOf<string>().not.toMatchTypeOf<CashbackSkipReason>()
    const legacy: Sale = { id: "s", status: "PAID", version: 1, customerId: null, servicesSubtotalCents: 0, productsSubtotalCents: 0, discountCents: 0, tipCents: 0, totalCents: 0, createdAt: "", finalizedAt: null, canceledAt: null, items: [], tips: [], payments: [] } as unknown as Sale
    expect(legacy.cashbackGeneration).toBeUndefined()
  })
  it("finalization response carries only the closed code and is replayed identically", async () => {
    db.barbershopCustomer.findFirst.mockResolvedValue(null)
    const first = await api.finalizeSale(owner, "contract-replay", "sale", pix())
    const generation = (first.body as unknown as Sale).cashbackGeneration
    expect(generation).toEqual({ status: "SKIPPED", reason: "CUSTOMER_UNAVAILABLE" })
    expect(Object.keys(generation!).sort()).toEqual(["reason", "status"])
    expect(CASHBACK_SKIP_REASONS).toContain(generation!.reason)
    const stored = (db.checkoutIdempotency.create.mock.calls[0][0] as Prisma.CheckoutIdempotencyCreateArgs).data
    expect((stored.result as unknown as Sale).cashbackGeneration).toEqual(generation)
    db.checkoutIdempotency.findUnique.mockResolvedValue(stored)
    db.barbershopCustomer.findFirst.mockResolvedValue({ id: "customer", status: "ACTIVE" })
    const writes = db.payment.create.mock.calls.length
    const replay = await api.finalizeSale(owner, "contract-replay", "sale", pix())
    expect((replay.body as unknown as Sale).cashbackGeneration).toEqual(generation)
    expect(replay).toEqual(first)
    expect(db.payment.create).toHaveBeenCalledTimes(writes)
  })
  it("normal accrual keeps the old response shape without the field", async () => {
    const result = await api.finalizeSale(owner, "contract-normal", "sale", pix())
    expect(Object.prototype.hasOwnProperty.call(result.body, "cashbackGeneration")).toBe(false)
    expect(db.cashbackSale.create).toHaveBeenCalledOnce()
  })
})

describe("finalize schema: conditional cashback fingerprint", () => {
  it.each([
    ["cashback absent", undefined, true],
    ["amountCents 0 without fingerprint", { amountCents: 0 }, true],
    ["amountCents 0 with valid fingerprint", { amountCents: 0, fingerprint: hex }, true],
    ["amountCents 0 with malformed fingerprint", { amountCents: 0, fingerprint: "ABC" }, false],
    ["amountCents 0 with empty fingerprint", { amountCents: 0, fingerprint: "" }, false],
    ["positive usage without fingerprint", { amountCents: 400 }, false],
    ["positive usage with valid fingerprint", { amountCents: 400, fingerprint: hex }, true],
    ["positive usage with malformed fingerprint", { amountCents: 400, fingerprint: "g".repeat(64) }, false],
    ["negative amount", { amountCents: -1 }, false],
    ["unknown cashback key", { amountCents: 0, extra: true }, false],
  ] as const)("%s", (_case, cashback, valid) => {
    expect(finalizeSchema.safeParse(pix(cashback as never)).success).toBe(valid)
  })
  it("amountCents 0 without fingerprint finalizes and never relies on a fingerprint", async () => {
    const result = await api.finalizeSale(owner, "zero-no-fingerprint", "sale", finalizeSchema.parse(pix({ amountCents: 0 })))
    expect(result.status).toBe(200)
    expect(db.cashbackSale.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ usedCents: 0 }) }))
    expect(db.cashbackEntry.create).not.toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ kind: "REDEMPTION" }) }))
  })
  it("service still rejects positive usage that bypassed the schema without fingerprint", async () => {
    await expect(api.finalizeSale(owner, "positive-no-fingerprint", "sale", pix({ amountCents: 400 }, 600))).rejects.toMatchObject({ status: 409 })
    expect(db.payment.create).not.toHaveBeenCalled()
  })
})

describe("technical failures are never converted into zero accrual", () => {
  const failures = [
    ["Prisma P2034", () => knownError("P2034")],
    ["Prisma P1001 connection", () => knownError("P1001")],
    ["Prisma P2002 integrity", () => knownError("P2002")],
    ["SQLSTATE 40P01", deadlock],
    ["Error", () => new Error("unexpected")],
    ["TypeError", () => new TypeError("programming bug")],
  ] as const
  const reads = {
    customer: (error: unknown) => db.barbershopCustomer.findFirst.mockRejectedValue(error),
    account: (error: unknown) => db.cashbackAccount.findUnique.mockRejectedValue(error),
    lots: (error: unknown) => db.cashbackLot.findMany.mockRejectedValue(error),
    recovery: (error: unknown) => db.cashbackRecoveryEntry.findMany.mockRejectedValue(error),
  }
  it.each(failures.flatMap(([name, make]) => Object.keys(reads).map(read => [`${name} at ${read}`, make, read] as const)))("%s propagates unchanged", async (_case, make, read) => {
    const error = make()
    reads[read as keyof typeof reads](error)
    await expect(prepareCashbackSettlement(tx, "shop", view())).rejects.toBe(error)
  })
  it("a non-domain error raised inside guarded ledger arithmetic propagates", async () => {
    db.cashbackLot.findMany.mockResolvedValue([{ ...lot(), entries: null }])
    await expect(prepareCashbackSettlement(tx, "shop", view())).rejects.toBeInstanceOf(TypeError)
  })
  it("finalization without usage propagates SQLSTATE 40P01 and writes no payment", async () => {
    const error = deadlock()
    db.cashbackAccount.findUnique.mockRejectedValue(error)
    await expect(api.finalizeSale(owner, "deadlock", "sale", pix({ amountCents: 0 }))).rejects.toBe(error)
    expect(db.payment.create).not.toHaveBeenCalled(); expect(db.checkoutIdempotency.create).not.toHaveBeenCalled()
  })
})

describe("CheckoutError during calculation: tolerated only for automatic accrual", () => {
  const impossibleLedger = (): void => { db.cashbackLot.findMany.mockResolvedValue([{ ...lot(), entries: [{ kind: "GRANT", amountCents: 100 }, { kind: "REDEMPTION", amountCents: 600 }] }]) }
  const overflowingSale = (): ReturnType<typeof view> => view({ saleItem_sale: activeSale().saleItem_sale.flatMap((item: { id: string }) => [{ ...item, id: `${item.id}-a`, totalCents: 2147483647 }, { ...item, id: `${item.id}-b`, totalCents: 2147483647 }]) })
  it.each([
    ["ledger arithmetic", impossibleLedger, view, "PROJECTION_INCONSISTENT"],
    ["amount calculation", (): void => undefined, overflowingSale, "GENERATION_UNAVAILABLE"],
  ] as const)("%s: automatic accrual becomes zero with %s", async (_case, arrange, sale, reason) => {
    arrange()
    expect(await prepareCashbackSettlement(tx, "shop", sale())).toEqual({ prepared: null, skipped: reason })
    expect(await prepareCashbackSettlement(tx, "shop", sale(), { amountCents: 0, fingerprint: hex })).toEqual({ prepared: null, skipped: reason })
  })
  it.each([
    ["ledger arithmetic", impossibleLedger, view],
    ["amount calculation", (): void => undefined, overflowingSale],
  ] as const)("%s: the same CheckoutError is not tolerated with requested usage", async (_case, arrange, sale) => {
    arrange()
    const failure = await prepareCashbackSettlement(tx, "shop", sale(), { amountCents: 1, fingerprint: hex }).then(() => null, error => error)
    expect(failure).toBeInstanceOf(CheckoutError)
    expect(failure).toMatchObject({ status: 422 })
  })
})

describe("policy availability rule", () => {
  it("cashback never configured for the tenant: normal payment, no warning", async () => {
    db.cashbackPolicyRevision.findFirst.mockResolvedValue(null)
    const result = await api.finalizeSale(owner, "never-configured", "sale", pix())
    expect(result.status).toBe(200)
    expect(result.body).not.toHaveProperty("cashbackGeneration")
    expect(db.cashbackSale.create).not.toHaveBeenCalled()
  })
  it("configured but the published policy cannot serve Checkout: zero accrual with POLICY_UNAVAILABLE", async () => {
    db.cashbackPolicyRevision.findFirst.mockResolvedValue({ ...policy(), usageScope: null, usageTargets: [] })
    const result = await api.finalizeSale(owner, "policy-unavailable", "sale", pix())
    expect(result.status).toBe(200)
    expect(result.body).toMatchObject({ cashbackGeneration: { status: "SKIPPED", reason: "POLICY_UNAVAILABLE" } })
    expect(db.cashbackSale.create).not.toHaveBeenCalled(); expect(db.cashbackLot.create).not.toHaveBeenCalled()
  })
  it.each([
    ["never configured", null],
    ["published policy unavailable", { ...policy(), usageScope: null, usageTargets: [] }],
  ] as const)("positive usage with %s is rejected with 409 before payment", async (_case, current) => {
    db.cashbackPolicyRevision.findFirst.mockResolvedValue(current)
    await expect(api.finalizeSale(owner, `usage-${_case}`, "sale", pix({ amountCents: 400, fingerprint: hex }, 600))).rejects.toMatchObject({ status: 409, message: "Política de cashback indisponível." })
    expect(db.payment.create).not.toHaveBeenCalled()
  })
})
