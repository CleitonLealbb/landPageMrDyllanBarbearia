import { beforeEach, expect, it, vi } from "vitest"
import { Prisma } from "@prisma/client"
import { finalizeSale } from "@/lib/checkout/finalization"
import { mutate } from "@/lib/checkout/transaction"
import { CheckoutError } from "@/lib/checkout/errors"
import type { CheckoutClient, CheckoutDatabase } from "@/lib/checkout/client"
import { db, knownError, owner, sale, setupCheckout } from "../setup/checkout"
import { db as benefitsDb, setupBenefits, policy, now } from "../setup/benefits"

vi.mock("@/lib/agenda/completion", () => ({ completePaidAppointment: vi.fn(async () => {}) }))
const client = () => db as unknown as CheckoutClient
const input = () => ({ cashSessionId: "cash", expectedVersion: 0, payments: [{ method: "PIX" as const, appliedCents: 1000, confirmed: true as const }] })
beforeEach(() => { setupCheckout(); db.sale.findFirstOrThrow.mockResolvedValue(sale({ status: "PAID", version: 1 })) })

it("authorizes before locking and locks tenant before actor, cash and sale", async () => {
  const events: string[] = []
  db.barbershopUser.findFirst.mockImplementation(async () => { events.push("authorization"); return { user: { name: "Operator" } } })
  db.checkoutActor.create.mockImplementation(async () => { events.push("actor"); return { id: "actor" } })
  db.$queryRaw.mockImplementation(async query => { events.push(String((query as Prisma.Sql).sql).match(/FROM "(\w+)"/)![1]); return [{ id: "locked" }] })
  await finalizeSale(client(), owner, "key", "sale", input())
  expect(events.slice(0, 5)).toEqual(["authorization", "Barbershop", "actor", "CashSession", "Sale"])
})
it("authorization failure never acquires locks or creates an actor", async () => {
  db.barbershopUser.findFirst.mockResolvedValue(null)
  await expect(finalizeSale(client(), owner, "key", "sale", input())).rejects.toMatchObject({ status: 403 })
  expect(db.$queryRaw).not.toHaveBeenCalled(); expect(db.checkoutActor.create).not.toHaveBeenCalled()
})
it("does not prelock unrelated mutate operations", async () => {
  await mutate(client(), owner, "sale.create", "key", {}, async () => ({ status: 200, body: {}, entity: "Sale", entityId: "sale" }))
  expect(db.$queryRaw).not.toHaveBeenCalled()
})
it.each(["40P01", "40001"])("retries %s in a new Serializable transaction for WALK_IN and Agenda before identification", async state => {
  for (const origin of ["WALK_IN", "AGENDA"] as const) {
    vi.clearAllMocks(); setupCheckout()
    db.sale.findFirst.mockResolvedValue(sale({ origin }))
    db.sale.findFirstOrThrow.mockResolvedValue(sale({ origin, status: "PAID" }))
    db.$queryRaw.mockRejectedValueOnce(knownError("P2010", state))
    const transactions: CheckoutDatabase[] = []
    db.$transaction.mockImplementation(async work => {
      const tx = { ...db } as unknown as CheckoutDatabase
      transactions.push(tx)
      return (work as (tx: CheckoutDatabase) => Promise<unknown>)(tx)
    })
    expect((await finalizeSale(client(), owner, "same-key", "sale", input())).status).toBe(200)
    // Initial abort, three bounded read-only recovery transactions, fresh attempt.
    expect(transactions).toHaveLength(5)
    expect(new Set(transactions).size).toBe(5)
    for (const call of db.$transaction.mock.calls) expect(call[1]).toMatchObject({ isolationLevel: "Serializable" })
    expect(db.payment.create).toHaveBeenCalledOnce(); expect(db.commissionEntry.createMany).toHaveBeenCalledOnce()
    expect(db.checkoutActor.create).toHaveBeenCalledOnce(); expect(db.checkoutAuditEvent.create).toHaveBeenCalledOnce(); expect(db.checkoutIdempotency.create).toHaveBeenCalledOnce()
  }
})
it("caps financial attempts at three and throws the original transient error", async () => {
  const original = knownError("P2010", "40P01")
  db.$queryRaw.mockRejectedValue(original)
  await expect(finalizeSale(client(), owner, "key", "sale", input())).rejects.toBe(original)
  expect(db.$queryRaw).toHaveBeenCalledTimes(3)
  expect(db.$transaction).toHaveBeenCalledTimes(12)
  expect(db.checkoutActor.create).not.toHaveBeenCalled()
})
it("captures the same key, payload and principal even if caller objects change while waiting", async () => {
  const request = input(), context = structuredClone(owner)
  db.$queryRaw.mockImplementationOnce(async () => {
    request.expectedVersion = 99
    if (context.session.type === "USER") context.session.userId = "changed-caller"
    throw knownError("P2010", "40001")
  })
  expect((await finalizeSale(client(), context, "stable-key", "sale", request)).status).toBe(200)
  expect(db.checkoutActor.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ userId: "owner" }) }))
  expect(db.sale.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ version: 0 }) }))
  for (const [args] of db.checkoutIdempotency.findUnique.mock.calls) expect(args).toMatchObject({ where: { barbershopId_operation_key: { barbershopId: "shop", operation: "sale.finalize", key: "stable-key" } } })
})
it("waits for a confirmed response and replays the full response without new postings", async () => {
  const first = await finalizeSale(client(), owner, "same", "sale", input())
  const stored = (db.checkoutIdempotency.create.mock.calls[0][0] as Prisma.CheckoutIdempotencyCreateArgs).data
  vi.clearAllMocks()
  db.checkoutIdempotency.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(stored)
  db.$queryRaw.mockRejectedValueOnce(knownError("P2010", "40P01"))
  const recovered = await finalizeSale(client(), owner, "same", "sale", input())
  expect(JSON.parse(JSON.stringify(recovered))).toEqual(JSON.parse(JSON.stringify(first)))
  expect(db.$transaction).toHaveBeenCalledTimes(3)
  for (const delegate of [db.payment, db.cashbackSale, db.cashbackLot, db.cashbackEntry, db.checkoutActor, db.checkoutAuditEvent, db.checkoutIdempotency]) expect(delegate.create).not.toHaveBeenCalled()
  expect(db.commissionEntry.createMany).not.toHaveBeenCalled()
})
it("preserves the specific 409 for a divergent intention found during recovery", async () => {
  db.checkoutIdempotency.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ requestHash: "different", result: {}, responseStatus: 200 })
  db.$queryRaw.mockRejectedValueOnce(knownError("P2010", "40001"))
  await expect(finalizeSale(client(), owner, "key", "sale", input())).rejects.toMatchObject({ status: 409, message: "Chave de idempotência já utilizada com outro conteúdo ou operador." })
  expect(db.$queryRaw).toHaveBeenCalledOnce(); expect(db.checkoutActor.create).not.toHaveBeenCalled()
})
it("a failed recovery read cannot mask the original abort", async () => {
  const original = knownError("P2010", "40P01")
  let recovery = false
  db.$queryRaw.mockImplementation(async () => { recovery = true; throw original })
  db.checkoutIdempotency.findUnique.mockImplementation(async () => {
    if (recovery) { recovery = false; throw new Error("recovery unavailable") }
    return null
  })
  await expect(finalizeSale(client(), owner, "key", "sale", input())).rejects.toBe(original)
  expect(db.$queryRaw).toHaveBeenCalledTimes(3)
  expect(db.$transaction).toHaveBeenCalledTimes(6)
})
it("rolls back all postings on a confirmed commit abort, then commits exactly one full operation", async () => {
  setupBenefits()
  const pending = sale({ customerId: "customer", cashbackEnabled: true })
  db.sale.findFirst.mockResolvedValue(pending)
  db.sale.findFirstOrThrow.mockResolvedValue({ ...pending, status: "PAID", version: 1 })
  benefitsDb.cashbackPolicyRevision.findFirst.mockResolvedValue({ ...policy(), minimumPurchaseCents: 0 })
  db.$queryRaw.mockImplementation(async query => (query as Prisma.Sql).sql.includes("clock_timestamp") ? [{ now: new Date(now) }] : [{ id: "locked" }])
  db.cashbackSale.create.mockResolvedValue({ id: "settlement" })
  const counts: Record<string, number> = {}
  let persisted: unknown = null, abortFirstCommit = true
  const transactions: object[] = []
  db.checkoutIdempotency.findUnique.mockImplementation(async () => persisted)
  db.$transaction.mockImplementation(async work => {
    const before = { ...counts }, beforeIdempotency = persisted
    let wrote = false
    const tx = new Proxy(benefitsDb, { get(target, key) {
      const value = Reflect.get(target, key)
      if (value && typeof value === "object" && "create" in value) return new Proxy(value, { get(delegate, method) {
        const fn = Reflect.get(delegate, method)
        if (method === "create" || method === "createMany") return async (args: { data: unknown }) => {
          wrote = true
          counts[String(key)] = (counts[String(key)] ?? 0) + 1
          const result = await fn(args)
          if (key === "checkoutIdempotency") persisted = args.data
          return result
        }
        return fn
      } })
      return value
    } })
    transactions.push(tx)
    try {
      const result = await (work as (tx: CheckoutDatabase) => Promise<unknown>)(tx as unknown as CheckoutDatabase)
      if (wrote && abortFirstCommit) { abortFirstCommit = false; throw knownError("P2010", "40001") }
      return result
    } catch (error) {
      for (const key of Object.keys(counts)) delete counts[key]
      Object.assign(counts, before); persisted = beforeIdempotency
      throw error
    }
  })
  const result = await finalizeSale(benefitsDb as unknown as CheckoutClient, owner, "same-intention", "sale", input())
  expect(result.status).toBe(200)
  for (const model of ["payment", "cashbackSale", "cashbackLot", "cashbackEntry", "commissionEntry", "checkoutActor", "checkoutAuditEvent", "checkoutIdempotency"]) expect(counts[model], model).toBe(1)
  const after = { ...counts }
  expect(await finalizeSale(benefitsDb as unknown as CheckoutClient, owner, "same-intention", "sale", input())).toEqual(result)
  expect(counts).toEqual(after)
  expect(new Set(transactions).size).toBe(transactions.length)
})
it.each([
  new CheckoutError(409, "Domain conflict"), new SyntaxError("Invalid body"),
  knownError("P2010", "23514"), knownError("P2010", "23503"), knownError("P2010", "23P01"),
  knownError("P2028"), knownError("P1001"), new Error("commit acknowledgement lost"),
  Object.assign(new Error("Untrusted SQLSTATE text"), { code: "40P01" }),
])("does not retry domain, integrity, validation or unknown commit failures: %s", async original => {
  db.$transaction.mockRejectedValue(original)
  await expect(finalizeSale(client(), owner, "key", "sale", input())).rejects.toBe(original)
  expect(db.$transaction).toHaveBeenCalledOnce()
})
it("does not resubmit financial work when the callback returned but COMMIT acknowledgement is unknown", async () => {
  const original = knownError("P2028")
  db.$transaction.mockImplementation(async work => {
    const callbackResult = await (work as (tx: CheckoutDatabase) => Promise<unknown>)(db as unknown as CheckoutDatabase)
    expect(callbackResult).toMatchObject({ status: 200 })
    throw original
  })
  await expect(finalizeSale(client(), owner, "key", "sale", input())).rejects.toBe(original)
  expect(db.$transaction).toHaveBeenCalledOnce()
  expect(db.payment.create).toHaveBeenCalledOnce()
  expect(db.checkoutIdempotency.findUnique).toHaveBeenCalledOnce()
})
it("a uniqueness conflict may read confirmed idempotency, but never retries financial work", async () => {
  const original = knownError("P2010", "23505")
  db.$queryRaw.mockRejectedValue(original)
  await expect(finalizeSale(client(), owner, "key", "sale", input())).rejects.toBe(original)
  expect(db.$queryRaw).toHaveBeenCalledOnce()
  expect(db.$transaction).toHaveBeenCalledTimes(2)
})
it("never restarts or escapes an externally owned TransactionClient", async () => {
  const { $transaction: _transaction, ...tx } = db
  void _transaction
  const original = knownError("P2010", "40001")
  db.$queryRaw.mockRejectedValue(original)
  await expect(finalizeSale(tx as unknown as CheckoutClient, owner, "key", "sale", input())).rejects.toBe(original)
  expect(db.$transaction).not.toHaveBeenCalled(); expect(db.$queryRaw).toHaveBeenCalledOnce()
})
