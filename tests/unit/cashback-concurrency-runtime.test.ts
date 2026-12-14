import { readFileSync } from "node:fs"
import type { Prisma, PrismaClient } from "@prisma/client"
import { expect, it, vi } from "vitest"
import { createBarrier } from "../integration/cashback-concurrency-barrier"
import { assertConcurrencyBaseline, assertConcurrencyTarget, canonicalReply, concurrencyDiagnostic, expectedRetainedCounts, sanitizedInventory, synchronizeFinancialClient, type CommitObservation } from "../integration/cashback-concurrency-observer"

it("accepts only the explicitly authorized historical inventory and otherwise requires an empty baseline", () => {
  const saved = JSON.parse(readFileSync("docs/06-operacao/cashback-fase2-cenario8-inventario.json", "utf8"))
  const audited = JSON.parse(readFileSync("docs/06-operacao/cashback-fase2-fingerprint-auditoria.json", "utf8"))
  const baseline = { ...saved.after, historyHash: audited.migrationHistory.canonicalHash, bootstrapHash: audited.bootstrap.canonicalHash, legacyHistoryHash: saved.after.historyHash, legacyBootstrapHash: saved.after.bootstrapHash }
  expect(() => assertConcurrencyBaseline(baseline)).toThrow("Unexpected preexisting fixtures")
  expect(() => assertConcurrencyBaseline(baseline, saved.tenant, saved)).not.toThrow()
  expect(() => assertConcurrencyBaseline(baseline, "CASHBACK_CHECKOUT_RACE_00000000-0000-0000-0000-000000000000:tenant", saved)).toThrow()
  for (const field of ["bootstrapHash", "historyHash", "legacyBootstrapHash", "legacyHistoryHash"]) expect(() => assertConcurrencyBaseline({ ...baseline, [field]: "changed" }, saved.tenant, saved)).toThrow()
  expect(() => assertConcurrencyBaseline({ ...baseline, legacyBootstrapHash: baseline.bootstrapHash }, saved.tenant, saved)).toThrow()
  expect(() => assertConcurrencyBaseline(saved.after, saved.tenant, saved)).toThrow()
  expect(() => assertConcurrencyBaseline({ ...baseline, counts: { ...baseline.counts, Payment: 1 } }, saved.tenant, saved)).toThrow()
  expect(() => assertConcurrencyBaseline(baseline, saved.tenant, { ...saved, totalRetained: 65 })).toThrow()
  expect(() => assertConcurrencyBaseline({ ...baseline, counts: { Barbershop: 1, User: 0 } })).not.toThrow()
})

const host = "ep-unit-runtime.sa-east-1.aws.neon.tech"
const url = `postgresql://fixture_owner:fixture_password@${host}/cashback_fase2_validation?sslmode=require&schema=public`
const environment = () => ({ CASHBACK_FRESH_NEON_EXPECTED_HOST: host, CASHBACK_FRESH_NEON_EXPECTED_DATABASE: "cashback_fase2_validation", CASHBACK_FRESH_NEON_CONFIRM: "FRESH_DISPOSABLE_NEON", CASHBACK_CHECKOUT_POSTGRES_HOST: host, CASHBACK_CHECKOUT_POSTGRES_URL: url, CASHBACK_CHECKOUT_POSTGRES_CONFIRM: "DISPOSABLE_NEON", CASHBACK_CHECKOUT_RETAIN_FIXTURES: "AUTHORIZED_DISPOSABLE" })
it("requires explicit retention and the exact confirmed host/database before clients", () => {
  expect(assertConcurrencyTarget(environment())).toMatchObject({ host, database: "cashback_fase2_validation" })
  for (const key of ["CASHBACK_FRESH_NEON_EXPECTED_HOST", "CASHBACK_FRESH_NEON_EXPECTED_DATABASE", "CASHBACK_FRESH_NEON_CONFIRM", "CASHBACK_CHECKOUT_POSTGRES_HOST", "CASHBACK_CHECKOUT_POSTGRES_URL", "CASHBACK_CHECKOUT_POSTGRES_CONFIRM", "CASHBACK_CHECKOUT_RETAIN_FIXTURES"]) expect(() => assertConcurrencyTarget({ ...environment(), [key]: undefined })).toThrow()
})
it.each(["neondb", "postgres", "another_database"])("refuses database substitution: %s", database => {
  expect(() => assertConcurrencyTarget({ ...environment(), CASHBACK_CHECKOUT_POSTGRES_URL: url.replace("/cashback_fase2_validation?", `/${database}?`) })).toThrow()
})
it.each(["localhost", "127.0.0.1", "::1", "production.example"])("refuses a non-Neon or local destination: %s", forbidden => {
  expect(() => assertConcurrencyTarget({ ...environment(), CASHBACK_FRESH_NEON_EXPECTED_HOST: forbidden, CASHBACK_CHECKOUT_POSTGRES_HOST: forbidden, CASHBACK_CHECKOUT_POSTGRES_URL: url.replace(host, forbidden) })).toThrow()
})
it("compares complete replies at their JSON boundary without deleting fields or coercing BigInt", () => {
  const first = { status: 200, body: { date: new Date("2026-12-08T12:00:00Z"), a: 1, nested: { y: 2, x: [3] } } }
  const replay = { body: { nested: { x: [3], y: 2 }, a: 1, date: "2026-12-08T12:00:00.000Z" }, status: 200 }
  expect(canonicalReply(first)).toBe(canonicalReply(replay))
  expect(canonicalReply({ ...replay, extra: true })).not.toBe(canonicalReply(first))
  expect(() => canonicalReply({ amount: BigInt(100) })).toThrow()
})
it("keeps assertion values and SQL diagnostics while redacting credentials, IDs, contacts and stack", () => {
  const id = "12345678-1234-1234-1234-123456789abc"
  const error = Object.assign(new Error(`guard failed ${url} ${id} test@example.invalid\nSELECT secret\n at private stack`), {
    code: "P2010", meta: { code: "23514", message: "cashback_consistency rejected", field_name: "test_constraint" },
    expected: { amounts: [10000], id }, actual: { amounts: [9999], id }, operator: "deepStrictEqual",
  })
  const original = error.message
  const diagnostic = concurrencyDiagnostic(error, { stage: "assert_count", operation: "CashbackSale.create", assertion: "one_posting", effectiveIsolation: "serializable" }, url)
  expect(diagnostic).toMatchObject({ stage: "assert_count", prismaCode: "P2010", sqlstate: "23514", constraint: "test_constraint", expected: { amounts: [10000] }, actual: { amounts: [9999] }, operator: "deepStrictEqual", responsibleObjects: ["cashback_consistency"], configuredIsolation: "Serializable", effectiveIsolation: "serializable" })
  const printed = JSON.stringify(diagnostic)
  for (const secret of [url, host, "fixture_owner", "fixture_password", id, "test@example.invalid", "SELECT secret", "private stack"]) expect(printed).not.toContain(secret)
  expect(error.message).toBe(original)
})

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(yes => { resolve = yes })
  return { promise, resolve }
}
const lock = { sql: 'SELECT id FROM "Barbershop" FOR UPDATE' } as Prisma.Sql
function fakeClient(finish: () => Promise<void> = async () => {}, effectiveIsolation = "serializable") {
  const tx = { $queryRawUnsafe: vi.fn(async () => [{ isolation: effectiveIsolation }]), $queryRaw: vi.fn(async () => [{ id: "locked" }]) }
  const transaction = vi.fn(async (work: (tx: Prisma.TransactionClient) => Promise<unknown>) => {
    const value = await work(tx as unknown as Prisma.TransactionClient)
    await finish()
    return value
  })
  return { client: { $transaction: transaction } as unknown as PrismaClient, tx, transaction }
}
it("holds both independent contenders before the tenant lock and acknowledges only completed commits", async () => {
  const barrier = createBarrier(2, 1000), finish = deferred(), callbackDone = deferred()
  const a = fakeClient(() => finish.promise), b = fakeClient(() => finish.promise)
  const commits: CommitObservation[] = [], reached: string[] = []
  const make = (client: PrismaClient, label: string) => synchronizeFinancialClient(client, { client: label, beforeTenantLock: async () => { reached.push(label); await barrier.wait() }, isolation: value => expect(value).toBe("serializable"), commit: value => commits.push(value), error: error => { throw error } })
  const first = make(a.client, "a").$transaction(async tx => { await tx.$queryRaw(lock); return { status: 200 } }, { isolationLevel: "Serializable" })
  await vi.waitFor(() => expect(reached).toEqual(["a"]))
  expect(a.tx.$queryRaw).not.toHaveBeenCalled()
  const second = make(b.client, "b").$transaction(async tx => { await tx.$queryRaw(lock); callbackDone.resolve(); return { status: 200 } }, { isolationLevel: "Serializable" })
  await callbackDone.promise
  expect(reached).toEqual(["a", "b"])
  expect(commits).toEqual([])
  finish.resolve()
  expect(await Promise.all([first, second])).toEqual([{ status: 200 }, { status: 200 }])
  expect(commits).toEqual([{ client: "a", transaction: 1, committed: true }, { client: "b", transaction: 1, committed: true }])
  expect(a.transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable", timeout: 60000 }))
  barrier.dispose()
})
it("preserves an uncertain commit exception even when its callback returned a success value", async () => {
  const original = new Error("commit response unavailable")
  const fake = fakeClient(async () => { throw original }), commits: CommitObservation[] = [], errors: unknown[] = [], phases: string[] = []
  const wrapped = synchronizeFinancialClient(fake.client, { client: "a", beforeTenantLock: async () => {}, isolation: () => {}, commit: value => commits.push(value), error: (error, phase) => { errors.push(error); phases.push(phase) } })
  await expect(wrapped.$transaction(async () => ({ status: 200 }), { isolationLevel: "Serializable" })).rejects.toBe(original)
  expect(commits).toEqual([{ client: "a", transaction: 1, committed: false }])
  expect(errors).toEqual([original])
  expect(phases).toEqual(["commit"])
})
it("does not reenter the financial barrier for retry transactions or fresh replay snapshots", async () => {
  const fake = fakeClient(), beforeLock = vi.fn(async () => {}), commits: CommitObservation[] = []
  const wrapped = synchronizeFinancialClient(fake.client, { client: "a", beforeTenantLock: beforeLock, isolation: () => {}, commit: value => commits.push(value), error: error => { throw error } })
  await wrapped.$transaction(async tx => { await tx.$queryRaw(lock); await tx.$queryRaw(lock); return "posted" }, { isolationLevel: "Serializable" })
  await wrapped.$transaction(async tx => { await tx.$queryRaw(lock); return "retried_financial_transaction" }, { isolationLevel: "Serializable" })
  await wrapped.$transaction(async () => "stored_response", { isolationLevel: "Serializable" })
  expect(beforeLock).toHaveBeenCalledTimes(1)
  expect(commits.map(c => c.transaction)).toEqual([1, 2, 3])
})
it("rejects configured and effective lower isolation before financial work", async () => {
  const fake = fakeClient(async () => {}, "read committed"), work = vi.fn(async () => "invalid")
  const wrapped = synchronizeFinancialClient(fake.client, { client: "a", beforeTenantLock: async () => {}, isolation: () => {}, commit: () => {}, error: () => {} })
  await expect(wrapped.$transaction(work, { isolationLevel: "ReadCommitted" })).rejects.toThrow("requires Serializable")
  expect(fake.transaction).not.toHaveBeenCalled()
  await expect(wrapped.$transaction(work, { isolationLevel: "Serializable" })).rejects.toThrow("Unexpected effective transaction isolation")
  expect(work).not.toHaveBeenCalled()
})
it("prints the exclusive tenant but abbreviates retained record and relation IDs", () => {
  const prefix = "CASHBACK_CHECKOUT_RACE_12345678-1234-1234-1234-123456789abc", id = "abcdef12-1234-1234-1234-123456789abc"
  const result = sanitizedInventory({ prefix, tables: { Sale: { count: 1, ids: [id] }, ProfessionalService: { count: 1, keys: [{ professionalId: id }] } }, totalRecords: 2 })
  expect(result.tenant).toBe(`${prefix}:tenant`)
  expect(result.tables.Sale.ids).toEqual(["abcdef12…789abc"])
  expect(result.tables.ProfessionalService.keys).toEqual([{ professionalId: "abcdef12…789abc" }])
  expect(JSON.stringify(result.tables)).not.toContain(id)
})
it("bounds minimal retention for either valid divergent-key winner without adding customers or policies", () => {
  for (const generated of [0, 150] as const) {
    const counts = expectedRetainedCounts(generated)
    expect(counts).toMatchObject({ Barbershop: 1, User: 1, BarbershopCustomer: 1, Professional: 1, Service: 1, CashbackAccount: 1, CashbackPolicyRevision: 1, Sale: 4, CashbackSale: 3, CheckoutActor: 14, CheckoutAuditEvent: 14, CheckoutIdempotency: 14 })
    expect(counts.CashbackLot).toBe(generated ? 4 : 3)
    expect(counts.CashbackEntry).toBe(generated ? 7 : 6)
    expect(counts.Payment).toBe(generated ? 1 : 0)
    expect(Object.values(counts).reduce((sum, count) => sum + count, 0)).toBe(generated ? 84 : 81)
    expect(counts.CustomerAccount ?? 0).toBe(0)
    expect(counts.CashMovement).toBe(1)
  }
})
it("prepares all three races, preserves the original checks, and inventories independently of commit replies", () => {
  const source = readFileSync("tests/integration/benefits-checkout-concurrency-postgres.test.ts", "utf8")
  for (const phase of ["distinct_keys", "same_key_same_intention", "same_key_divergent_intention"]) expect(source).toContain(`race("${phase}"`)
  expect(source.indexOf("assertConcurrencyTarget(process.env)")).toBeLessThan(source.indexOf("await clients()"))
  expect(source).toContain('expect(outcomes.filter(o => o.status === "fulfilled")).toHaveLength(1)')
  expect(source).toContain('expect(same.filter(o => o.status === "fulfilled")).toHaveLength(2)')
  expect(source).toContain('expect(loser.reason).toMatchObject({ status: 409, message: conflictMessage })')
  expect(source).toContain('expect(movements).toEqual([{ kind: "OPENING", amountCents: 0, saleId: null, paymentId: null, cashSessionId: f.cash }])')
  expect(source).toContain('await barrier.wait()')
  expect(source).toContain('inventory(observer, prefix)')
  expect(source).toContain('expect(after.externalCounts).toEqual(baseline.counts)')
  expect(source).toContain('expect(after.historyHash).toBe(baseline.historyHash)')
  expect(source).toContain('failure = error')
  expect(source).not.toContain('failure = await safeFailure')
  expect(source).not.toMatch(/if\s*\(created\)|DELETE FROM|TRUNCATE|migrate deploy|migrate resolve/)
})
