import { beforeEach, expect, it, vi } from "vitest"
import { Prisma } from "@prisma/client"
import { api, db, input, lot, now, owner, policy, role, setupBenefits } from "../setup/benefits"
vi.mock("@/lib/prisma", () => { throw new Error("Benefits factory cannot import production singleton") })
beforeEach(setupBenefits)
it("grant uses injected Serializable tx, snapshot, audit and null saleId without finance writes", async () => {
  const result = await api.grant(owner, "grant", "customer", { amountCents: 500, validityDays: 90, reason: "Concessão" })
  expect(result.status).toBe(201)
  expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable" }))
  expect(db.cashbackLot.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ barbershopId: "shop", actorId: "actor", ruleSnapshot: expect.objectContaining({ basisPoints: 300, cashbackReducesCommission: false, recoverySource: "FUTURE_CASHBACK_ONLY", expiredRestorationDays: 30 }) }) }))
  expect(db.checkoutAuditEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "cashback.grant", entityId: "lot" }) }))
  expect(db.checkoutIdempotency.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ saleId: null }) }))
  for (const write of [db.sale.create, db.payment.create, db.cashMovement.create, db.commissionEntry.create, db.inventoryMovement.create]) expect(write).not.toHaveBeenCalled()
})
it("first response and replay have identical JSON types; divergent payload cannot write", async () => {
  const payload = { amountCents: 500, validityDays: 90, reason: "Concessão" }, first = await api.grant(owner, "same", "customer", payload)
  const stored = (db.checkoutIdempotency.create.mock.calls[0][0] as { data: object }).data
  db.checkoutIdempotency.findUnique.mockResolvedValue(stored)
  expect(await api.grant(owner, "same", "customer", payload)).toEqual(JSON.parse(JSON.stringify(first)))
  await expect(api.grant(owner, "same", "customer", { ...payload, amountCents: 600 })).rejects.toMatchObject({ status: 409 })
  expect(db.cashbackLot.create).toHaveBeenCalledOnce(); expect(db.checkoutAuditEvent.create).toHaveBeenCalledOnce()
})
it.each([role("ASSISTANT"), role("BARBER"), { ...owner, barbershopId: "foreign" }])("unauthorized grant never enters transaction", async ctx => {
  await expect(api.grant(ctx, "denied", "customer", { amountCents: 500, validityDays: 90, reason: "x" })).rejects.toMatchObject({ status: 403 })
  expect(db.$transaction).not.toHaveBeenCalled(); expect(db.cashbackLot.create).not.toHaveBeenCalled()
})
it("revoked membership, inactive customer and missing publication prevent grant", async () => {
  db.barbershopUser.findFirst.mockResolvedValueOnce(null)
  await expect(api.grant(owner, "revoked", "customer", { amountCents: 500, validityDays: 90, reason: "x" })).rejects.toMatchObject({ status: 403 })
  db.barbershopCustomer.findFirst.mockResolvedValueOnce({ id: "customer", status: "BLOCKED" })
  await expect(api.grant(owner, "inactive", "customer", { amountCents: 500, validityDays: 90, reason: "x" })).rejects.toMatchObject({ status: 409 })
  db.cashbackPolicyRevision.findFirst.mockResolvedValueOnce(null)
  await expect(api.grant(owner, "no-policy", "customer", { amountCents: 500, validityDays: 90, reason: "x" })).rejects.toMatchObject({ status: 409 })
  expect(db.cashbackLot.create).not.toHaveBeenCalled()
})
it("foreign customer and catalog references are refused with tenant-scoped queries", async () => {
  db.barbershopCustomer.findFirst.mockResolvedValueOnce(null)
  await expect(api.grant(owner, "foreign", "foreign", { amountCents: 500, validityDays: 90, reason: "x" })).rejects.toMatchObject({ status: 404 })
  db.service.findMany.mockResolvedValueOnce([])
  await expect(api.createPolicy(owner, "foreign-item", { ...input(), targets: [{ kind: "SERVICE", catalogId: "foreign", mode: "INCLUDE" }] })).rejects.toMatchObject({ status: 400 })
  expect(db.service.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ barbershopId: "shop" }) }))
})
it("new policy creates immutable aggregate, not an update to historical settings", async () => {
  db.cashbackPolicyRevision.findFirst.mockResolvedValueOnce({ revision: 1 }).mockResolvedValueOnce({ ...policy(), revision: 2, publishedAt: null })
  const result = await api.createPolicy(owner, "draft", input())
  expect(result.status).toBe(201); expect(result.body).toMatchObject({ revision: 2, publishedAt: null })
  expect(db.cashbackPolicyRevision.update).not.toHaveBeenCalled()
})
it("publication checks expected revision under lock and preserves before/after audit", async () => {
  db.cashbackPolicyRevision.findFirst.mockResolvedValueOnce(policy()).mockResolvedValueOnce({ ...policy(), id: "new", revision: 2, publishedAt: null })
  db.cashbackPolicyRevision.update.mockResolvedValueOnce({ ...policy(), id: "new", revision: 2 })
  await api.publish(owner, "publish", "new", { expectedPublishedRevision: 1 })
  expect(db.$queryRaw).toHaveBeenCalled()
  expect(db.checkoutAuditEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ metadata: expect.objectContaining({ before: expect.objectContaining({ revision: 1 }), after: expect.objectContaining({ revision: 2 }) }) }) }))
})
it("stale publication and repeated publication with a new intent fail before mutation", async () => {
  await expect(api.publish(owner, "stale", "policy", { expectedPublishedRevision: 0 })).rejects.toMatchObject({ status: 409 })
  await expect(api.publish(owner, "published", "policy", { expectedPublishedRevision: 1 })).rejects.toMatchObject({ status: 409 })
  expect(db.cashbackPolicyRevision.update).not.toHaveBeenCalled()
})
it("preview writes nothing and validates referenced active catalog", async () => {
  const result = await api.preview(owner, { policy: input(), lines: [{ kind: "SERVICE", catalogId: "service", amountCents: 10000 }], availableCents: 5000 })
  expect(result).toMatchObject({ cashbackCents: 300, maximumUseCents: 5000 })
  expect(db.$transaction).not.toHaveBeenCalled(); expect(db.checkoutActor.create).not.toHaveBeenCalled()
})
it("statement reconstructs ledger, uses tenant scope and omits internal reason for assistant", async () => {
  const result = await api.statement(role("ASSISTANT"), "customer", {})
  expect(result).toMatchObject({ availableCents: 500, canGrant: false, checkoutEnabled: false })
  expect(result.items[0]).not.toHaveProperty("reason")
  expect(db.cashbackLot.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { barbershopId: "shop", accountId: "account" } }))
  expect(db.cashbackEntry.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 21 }))
})
it("no account gives real zero, not account creation", async () => {
  db.cashbackAccount.findUnique.mockResolvedValueOnce(null)
  expect(await api.statement(owner, "customer", {})).toMatchObject({ availableCents: 0, items: [] })
  expect(db.cashbackAccount.upsert).not.toHaveBeenCalled()
})
it("projection mismatch is detected rather than silently rewritten", async () => {
  db.cashbackAccount.findUnique.mockResolvedValueOnce({ id: "account", postedBalanceCents: 999 })
  await expect(api.statement(owner, "customer", {})).rejects.toMatchObject({ status: 409 })
})
it("expiry posts once, preserving original lot snapshot and validity", async () => {
  db.cashbackLot.findFirst.mockResolvedValueOnce({ ...lot(), expiresAt: new Date(now - 1) })
  await api.expire(owner, "expire", "customer", "lot")
  expect(db.cashbackEntry.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ kind: "EXPIRATION", amountCents: 500 }) }))
  expect(db.cashbackLot.update).not.toHaveBeenCalled()
  await expect(api.expire(owner, "premature", "customer", "lot")).rejects.toMatchObject({ status: 409 })
})
it("failure aborts the transaction without an idempotent success", async () => {
  db.cashbackEntry.create.mockRejectedValueOnce(new Error("private failure"))
  await expect(api.grant(owner, "failed", "customer", { amountCents: 500, validityDays: 90, reason: "x" })).rejects.toThrow("private failure")
  expect(db.checkoutIdempotency.create).not.toHaveBeenCalled(); expect(db.checkoutAuditEvent.create).not.toHaveBeenCalled()
})
it("first account creation never performs an empty projection UPDATE", async () => {
  db.cashbackAccount.findUnique.mockResolvedValueOnce(null)
  await api.grant(owner, "first-account", "customer", { amountCents: 500, validityDays: 90, reason: "x" })
  expect(db.cashbackAccount.create).toHaveBeenCalledWith({ data: { barbershopId: "shop", customerId: "customer" } })
  expect(db.cashbackAccount.upsert).not.toHaveBeenCalled(); expect(db.cashbackAccount.update).not.toHaveBeenCalled()
})
it("injected TransactionClient is used directly without nested or root transactions", async () => {
  const { createBenefitServices } = await import("@/lib/benefits/services")
  const { $transaction: _root, ...tx } = db; void _root
  const service = createBenefitServices(tx as unknown as import("@/lib/benefits/client").BenefitsClient, () => now)
  await service.grant(owner, "injected-tx", "customer", { amountCents: 500, validityDays: 90, reason: "x" })
  expect(db.$transaction).not.toHaveBeenCalled(); expect(tx.cashbackEntry.create).toHaveBeenCalledOnce()
})
it("integrity errors never receive automatic transaction retry", async () => {
  db.cashbackEntry.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("private", { code: "P2010", clientVersion: "6.6.0", meta: { code: "23514" } }))
  await expect(api.grant(owner, "integrity", "customer", { amountCents: 500, validityDays: 90, reason: "x" })).rejects.toMatchObject({ code: "P2010" })
  expect(db.$transaction).toHaveBeenCalledOnce()
})
it("serializable failures stop after three work attempts", async () => {
  db.cashbackEntry.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("private", { code: "P2034", clientVersion: "6.6.0" }))
  await expect(api.grant(owner, "exhausted", "customer", { amountCents: 500, validityDays: 90, reason: "x" })).rejects.toMatchObject({ code: "P2034" })
  expect(db.cashbackEntry.create).toHaveBeenCalledTimes(3)
  expect(db.checkoutIdempotency.create).not.toHaveBeenCalled()
})
it("serializable retries are bounded, while integrity errors do not retry", async () => {
  const serialization = new Prisma.PrismaClientKnownRequestError("private", { code: "P2034", clientVersion: "6.6.0" })
  db.$transaction.mockRejectedValueOnce(serialization).mockRejectedValueOnce(serialization)
  expect((await api.grant(owner, "retry", "customer", { amountCents: 500, validityDays: 90, reason: "x" })).status).toBe(201)
  expect(db.$transaction).toHaveBeenCalledTimes(3)
})
