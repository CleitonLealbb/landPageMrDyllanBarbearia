import { createHash, randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import type { Prisma, PrismaClient } from "@prisma/client"
import type { Context } from "@/lib/checkout/authorization"
vi.mock("@/lib/prisma", () => { throw new Error("Benefits PostgreSQL must never import singleton") })
const enabled = process.env.BENEFITS_POSTGRES_CONFIRM === "DISPOSABLE_NEON"
const runtime = enabled ? describe : describe.skip
const rollback = new Error("BENEFITS_ROLLBACK")
const migration = "20261126120000_customer_cashback_foundation"
type Factory = typeof import("@/lib/benefits/services")["createBenefitServices"]
type Tx = Prisma.TransactionClient
const policy = () => ({ basisPoints: 300, maximumUseBasisPoints: 5000, minimumPurchaseCents: 3000, validityDays: 90, scope: "BOTH", reason: "BENEFITS_TEST policy", targets: [], usageScope: "ALL", usageTargets: [] })
function explicitUrl() {
  const raw = process.env.BENEFITS_POSTGRES_URL, host = process.env.BENEFITS_POSTGRES_HOST
  if (!enabled || !raw || !host || !/^ep-[a-z0-9-]+\.[a-z0-9-]+\.aws\.neon\.tech$/.test(host)) throw new Error("Explicit authorized disposable host required")
  let url: URL
  try { url = new URL(raw) } catch { throw new Error("Invalid disposable URL") }
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== host || url.port && url.port !== "5432" || !url.pathname || url.pathname === "/" || url.hash) throw new Error("Unauthorized database target")
  for (const [k, v] of url.searchParams) if (!["sslmode", "channel_binding", "connection_limit", "connect_timeout", "pool_timeout", "pgbouncer", "schema"].includes(k) || k === "schema" && v !== "public") throw new Error("Unsupported database option")
  return raw
}
async function clients() {
  const url = explicitUrl() // Before any Prisma/service runtime import; no dotenv.
  const { PrismaClient } = await import("@prisma/client")
  const { createBenefitServices } = await import("@/lib/benefits/services")
  const make = () => new PrismaClient({ datasources: { db: { url } }, errorFormat: "minimal", __internal: { configOverride: (config: Record<string, unknown>) => ({ ...config, relativeEnvPaths: {}, injectableEdgeEnv: undefined }) } } as ConstructorParameters<typeof PrismaClient>[0])
  return { a: make(), b: make(), factory: createBenefitServices }
}
async function prerequisite(db: PrismaClient) {
  const rows = await db.$queryRaw<{ checksum: string }[]>`SELECT checksum FROM _prisma_migrations WHERE migration_name=${migration} AND finished_at IS NOT NULL AND rolled_back_at IS NULL`
  expect(rows).toHaveLength(1)
  expect(rows[0].checksum).toBe(createHash("sha256").update(readFileSync(`prisma/migrations/${migration}/migration.sql`)).digest("hex"))
  const usage = "20261127120000_cashback_usage_scope"
  const usageRows = await db.$queryRaw<{ checksum: string }[]>`SELECT checksum FROM _prisma_migrations WHERE migration_name=${usage} AND finished_at IS NOT NULL AND rolled_back_at IS NULL`
  expect(usageRows).toHaveLength(1)
  expect(usageRows[0].checksum).toBe(createHash("sha256").update(readFileSync(`prisma/migrations/${usage}/migration.sql`)).digest("hex"))
}
async function fixture(tx: Tx) {
  const prefix = `BENEFITS_RUNTIME_TEST_${randomUUID()}`, tenant = `${prefix}:tenant`, user = `${prefix}:owner`, customer = `${prefix}:customer`
  await tx.barbershop.create({ data: { id: tenant, name: prefix, slug: prefix.toLowerCase(), status: "ACTIVE", timezone: "America/Sao_Paulo" } })
  await tx.user.create({ data: { id: user, name: prefix, email: `${prefix}@example.test`, password: "NOT_A_LOGIN", role: "BARBERSHOP_OWNER" } })
  await tx.barbershopUser.create({ data: { userId: user, barbershopId: tenant, role: "BARBERSHOP_OWNER" } })
  await tx.barbershopCustomer.create({ data: { id: customer, barbershopId: tenant, name: prefix, phone: "66999991234", phoneNormalized: "5566999991234" } })
  const ctx: Context = { barbershopId: tenant, session: { type: "USER", userId: user, barbershopId: tenant, tenantRole: "BARBERSHOP_OWNER", globalRole: null, sessionVersion: 0 } }
  return { prefix, tenant, user, customer, ctx }
}
type Fixture = Awaited<ReturnType<typeof fixture>>
const field = (body: unknown, name: string): string => { if (!body || typeof body !== "object" || typeof Reflect.get(body, name) !== "string") throw new Error("Invalid fixture result"); return Reflect.get(body, name) as string }
async function publish(db: Tx | PrismaClient, factory: Factory, f: Fixture) {
  const api = factory(db), draft = await api.createPolicy(f.ctx, `${f.prefix}:draft`, policy())
  const id = field(draft.body, "id")
  await api.publish(f.ctx, `${f.prefix}:publish`, id, { expectedPublishedRevision: 0 })
  return id
}
async function inventory(db: Tx | PrismaClient, tenant: string) {
  const where = { barbershopId: tenant }
  return { policies: await db.cashbackPolicyRevision.count({ where }), targets: await db.cashbackPolicyTarget.count({ where }), accounts: await db.cashbackAccount.count({ where }), lots: await db.cashbackLot.count({ where }), entries: await db.cashbackEntry.count({ where }), actors: await db.checkoutActor.count({ where }), audit: await db.checkoutAuditEvent.count({ where }), idempotency: await db.checkoutIdempotency.count({ where }), customers: await db.barbershopCustomer.count({ where }), memberships: await db.barbershopUser.count({ where }), tenants: await db.barbershop.count({ where: { id: tenant } }) }
}
async function safeFailure(error: unknown, stage: string): Promise<never> {
  const { sqlstate } = await import("@/lib/agenda/errors")
  const record = error && typeof error === "object" ? error as Record<string, unknown> : {}
  const code = typeof record.code === "string" && /^P\d{4}$/.test(record.code) ? record.code : "UNEXPECTED"
  throw new Error(`Benefits PostgreSQL failure; stage=${stage}; prisma=${code}; sqlstate=${sqlstate(error) ?? "none"}`)
}
// Diagnostic only: preserve the original exception before the generic wrapper.
// Messages are selected from static RAISE literals, never printed from raw SQL.
function expiryDiagnostic() {
  const sql = readFileSync(`prisma/migrations/${migration}/migration.sql`, "utf8")
  const messages = new Map<string, string>()
  for (const block of sql.matchAll(/CREATE FUNCTION (cashback_[a-z_]+)\([^]*?AS \$([a-z]+)\$([^]*?)\$\2\$;/g)) {
    for (const raised of block[3].matchAll(/RAISE EXCEPTION '([^']+)'/g)) messages.set(raised[1], block[1])
  }
  const symbols = [...sql.matchAll(/(?:CONSTRAINT|TRIGGER) "([A-Za-z0-9_]+)"/g)].map(m => m[1])
  let phase = "fixtures", first = false, original: Record<string, unknown> | null = null
  const completedCheckpoints: string[] = []
  const step = (name: string) => { phase = name; console.info("BENEFITS_EXPIRY_STEP", JSON.stringify({ phase, isolation: "Serializable" })) }
  const capture = async (error: unknown, operation: string, table: string | null) => {
    if (first) return
    first = true
    const record = error && typeof error === "object" ? error as Record<string, unknown> : {}
    const meta = record.meta && typeof record.meta === "object" ? record.meta as Record<string, unknown> : {}
    const raw = [record.message, meta.message, meta.database_error].filter((v): v is string => typeof v === "string").join("\n")
    const message = [...messages.keys()].find(m => raw.includes(m))
    const object = symbols.find(name => raw.includes(name)) ?? null
    const responsible = message ? messages.get(message) : null
    original = { phase, operation, table,
      kind: error instanceof Error ? error.constructor.name : "Unknown",
      prismaCode: typeof record.code === "string" && /^P\d{4}$/.test(record.code) ? record.code : null,
      sqlstate: (await import("@/lib/agenda/errors")).sqlstate(error) ?? null,
      metaCode: typeof meta.code === "string" && /^[0-9A-Z]{5}$/.test(meta.code) ? meta.code : null,
      message: message ?? (object ? "PostgreSQL constraint violation (details omitted)" : "Original message outside diagnostic allowlist"),
      function: responsible, constraint: object?.endsWith("check") ? object : null,
      trigger: object?.endsWith("guard") || object?.endsWith("consistency") ? object : responsible === "cashback_guard" && table ? `${table}_guard` : null,
      isolation: "Serializable", checkpoint: phase.includes("checkpoint"), replay: phase.includes("replay"), completedCheckpoints: [...completedCheckpoints] }
    console.info("BENEFITS_EXPIRY_FIRST_FAILURE", JSON.stringify(original))
  }
  const tables: Record<string, string> = { cashbackLot: "CashbackLot", cashbackEntry: "CashbackEntry", cashbackAccount: "CashbackAccount", cashbackPolicyRevision: "CashbackPolicyRevision", checkoutActor: "CheckoutActor", checkoutAuditEvent: "CheckoutAuditEvent", checkoutIdempotency: "CheckoutIdempotency" }
  const wrap = (tx: Tx): Tx => new Proxy(tx, { get(target, key, receiver) {
    const value = Reflect.get(target, key, receiver)
    if (typeof key === "string" && key.startsWith("$") && typeof value === "function") return async (...args: unknown[]) => {
      try { return await Reflect.apply(value, target, args) } catch (error) { await capture(error, key, null); throw error }
    }
    if (typeof key === "string" && tables[key] && value && typeof value === "object") return new Proxy(value, { get(delegate, method) {
      const call = Reflect.get(delegate, method)
      return typeof call !== "function" ? call : async (...args: unknown[]) => {
        try { return await Reflect.apply(call, delegate, args) } catch (error) { await capture(error, `${key}.${String(method)}`, tables[key]); throw error }
      }
    } })
    return value
  } })
  const checkpoint = async (tx: Tx, name: string) => {
    step(`${name}_checkpoint`)
    await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE")
    await tx.$executeRawUnsafe("SET CONSTRAINTS ALL DEFERRED")
    completedCheckpoints.push(name)
    console.info("BENEFITS_EXPIRY_CHECKPOINT_PASS", name)
  }
  return { step, wrap, checkpoint, get original() { return original } }
}
const scenarios = ["grant_snapshot_balance", "same_key_replay", "divergent_payload", "tenant_isolation", "owner_only", "immutable_ledger", "immutable_policy", "projection_protected", "missing_audit", "publication_version", "expiry_and_duplicate", "rollback_after_grant"] as const
runtime("Benefits Phase 1 PostgreSQL opt-in: migration prerequisite, no DDL", () => {
  it.each(scenarios)("%s rolls back every fixture", async scenario => {
    const { a, b, factory } = await clients(); let tenant: string | undefined, user: string | undefined, passed = false, stage = "prerequisite"
    const additional: Fixture[] = []
    const diagnostic = scenario === "expiry_and_duplicate" ? expiryDiagnostic() : null
    try {
      await prerequisite(a)
      await a.$transaction(async rawTx => {
        const tx = diagnostic ? diagnostic.wrap(rawTx) : rawTx
        await tx.$executeRawUnsafe("SET LOCAL statement_timeout='12000ms'"); await tx.$executeRawUnsafe("SET LOCAL lock_timeout='5000ms'")
        stage = "fixtures"; const f = await fixture(tx); tenant = f.tenant; user = f.user
        const policyId = await publish(tx, factory, f), api = factory(tx)
        await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE"); await tx.$executeRawUnsafe("SET CONSTRAINTS ALL DEFERRED")
        stage = scenario
        const payload = { amountCents: 500, validityDays: 90, reason: f.prefix }
        if (scenario === "owner_only") {
          await expect(api.grant({ ...f.ctx, session: { ...f.ctx.session, tenantRole: "ASSISTANT" } }, `${f.prefix}:denied`, f.customer, payload)).rejects.toMatchObject({ status: 403 })
          expect(await tx.cashbackLot.count({ where: { barbershopId: f.tenant } })).toBe(0)
        } else if (scenario === "tenant_isolation") {
          const other = await fixture(tx)
          additional.push(other)
          await expect(api.grant(f.ctx, `${f.prefix}:foreign`, other.customer, payload)).rejects.toMatchObject({ status: 404 })
          await expect(api.statement(f.ctx, other.customer, {})).rejects.toMatchObject({ status: 404 })
          // All additional fixtures still belong to this outer rollback.
          tenant = f.tenant
        } else {
          diagnostic?.step("initial_grant")
          const first = await api.grant(f.ctx, `${f.prefix}:grant`, f.customer, payload)
          if (diagnostic) await diagnostic.checkpoint(tx, "initial_grant")
          const account = await tx.cashbackAccount.findUniqueOrThrow({ where: { barbershopId_customerId: { barbershopId: f.tenant, customerId: f.customer } } })
          if (scenario === "same_key_replay") expect(await api.grant(f.ctx, `${f.prefix}:grant`, f.customer, payload)).toEqual(first)
          if (scenario === "divergent_payload") {
            const before = await inventory(tx, f.tenant)
            await expect(api.grant(f.ctx, `${f.prefix}:grant`, f.customer, { ...payload, amountCents: 600 })).rejects.toMatchObject({ status: 409 })
            expect(await inventory(tx, f.tenant)).toEqual(before)
          }
          if (scenario === "grant_snapshot_balance") {
            expect(await api.statement(f.ctx, f.customer, {})).toMatchObject({ availableCents: 500, postedBalanceCents: 500 })
            expect(first.body).toMatchObject({ ruleSnapshot: expect.objectContaining({ basisPoints: 300, cashbackReducesCommission: false }) })
          }
          if (scenario === "publication_version") await expect(api.publish(f.ctx, `${f.prefix}:stale`, policyId, { expectedPublishedRevision: 0 })).rejects.toMatchObject({ status: 409 })
          const invalid = async (work: () => Promise<unknown>) => {
            await tx.$executeRawUnsafe("SAVEPOINT invalid_benefit")
            let failed = false, state: string | undefined
            try { await work(); await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE") } catch (error) { failed = true; state = (await import("@/lib/agenda/errors")).sqlstate(error) }
            await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT invalid_benefit"); await tx.$executeRawUnsafe("RELEASE SAVEPOINT invalid_benefit")
            expect(failed).toBe(true)
            expect(state).toBe("23514")
          }
          if (scenario === "immutable_ledger") await invalid(() => tx.cashbackEntry.updateMany({ where: { barbershopId: f.tenant }, data: { amountCents: 1 } }))
          if (scenario === "immutable_policy") await invalid(() => tx.cashbackPolicyRevision.update({ where: { id: policyId }, data: { basisPoints: 999 } }))
          if (scenario === "projection_protected") await invalid(() => tx.cashbackAccount.update({ where: { id: account.id }, data: { postedBalanceCents: 999 } }))
          if (scenario === "missing_audit") await invalid(async () => {
            const old = await tx.cashbackLot.findFirstOrThrow({ where: { barbershopId: f.tenant } })
            const fresh = await tx.cashbackLot.create({ data: { barbershopId: f.tenant, accountId: account.id, policyId, actorId: old.actorId, amountCents: 100, reason: f.prefix, expiresAt: new Date(Date.now() + 86400000), ruleSnapshot: old.ruleSnapshot as Prisma.InputJsonObject } })
            await tx.cashbackEntry.create({ data: { barbershopId: f.tenant, accountId: account.id, lotId: fresh.id, actorId: old.actorId, kind: "GRANT", amountCents: 100, reason: f.prefix } })
          })
          if (scenario === "expiry_and_duplicate") {
            // A short-lived, exclusive fixture exercises PostgreSQL's real clock.
            // Use the same injected mutation/audit coordinator, not mutable dates.
            const { benefitMutation } = await import("@/lib/benefits/transaction")
            const source = await tx.cashbackLot.findFirstOrThrow({ where: { barbershopId: f.tenant } })
            let databaseNow = 0
            const expiryApi = factory(tx, () => databaseNow)
            const refreshDatabaseClock = async () => {
              const rows = await tx.$queryRawUnsafe<{ now: Date }[]>('SELECT clock_timestamp() AS "now"')
              databaseNow = rows[0].now.getTime()
              return databaseNow
            }
            let deadline = 0
            diagnostic!.step("short_grant_first_request")
            const short = await benefitMutation(tx, f.ctx, "cashback.grant", `${f.prefix}:short`, {}, async (db, actorId) => {
              diagnostic!.step("short_grant_lot_create")
              const timing = await db.$queryRaw<{ now: Date; expiresAt: Date }[]>`SELECT clock_timestamp() AS "now", clock_timestamp() + interval '2 seconds' AS "expiresAt"`
              databaseNow = timing[0].now.getTime()
              const l = await db.cashbackLot.create({ data: { barbershopId: f.tenant, accountId: account.id, policyId, actorId, amountCents: 100, reason: f.prefix, expiresAt: timing[0].expiresAt, ruleSnapshot: source.ruleSnapshot as Prisma.InputJsonObject } })
              deadline = l.expiresAt.getTime()
              expect(deadline).toBeGreaterThan(l.createdAt.getTime())
              diagnostic!.step("short_grant_ledger_create")
              await db.cashbackEntry.create({ data: { barbershopId: f.tenant, accountId: account.id, lotId: l.id, actorId, kind: "GRANT", amountCents: 100, reason: f.prefix } })
              diagnostic!.step("short_grant_audit_idempotency")
              return { body: { id: l.id }, entity: "CashbackLot", entityId: l.id }
            })
            await diagnostic!.checkpoint(tx, "short_grant")
            diagnostic!.step("wait_for_expiry")
            const waitStarted = await refreshDatabaseClock()
            let expiredByDatabase = false
            // Both the deadline and timeout use PostgreSQL, not the local clock.
            // A poll cap plus the outer transaction timeout bounds even a clock jump.
            for (let attempt = 0; attempt < 60; attempt++) {
              await refreshDatabaseClock()
              if (databaseNow >= deadline) { expiredByDatabase = true; break }
              if (databaseNow - waitStarted >= 8000) break
              await tx.$queryRawUnsafe("SELECT 1::integer AS waited FROM pg_sleep(0.1)")
            }
            expect(expiredByDatabase).toBe(true)
            diagnostic!.step("expired_available_balance")
            expect(await expiryApi.statement(f.ctx, f.customer, {})).toMatchObject({ availableCents: 500, expiredAwaitingPostingCents: 100 })
            diagnostic!.step("expiration_first_request")
            await refreshDatabaseClock()
            const expired = await expiryApi.expire(f.ctx, `${f.prefix}:expire`, f.customer, field(short.body, "id"))
            await diagnostic!.checkpoint(tx, "expiration")
            diagnostic!.step("expiration_ledger_projection_audit_check")
            const expiryWhere = { barbershopId: f.tenant, lotId: field(short.body, "id"), kind: "EXPIRATION" as const }
            expect(await tx.cashbackEntry.count({ where: expiryWhere })).toBe(1)
            expect(await tx.cashbackAccount.findUniqueOrThrow({ where: { id: account.id } })).toMatchObject({ postedBalanceCents: 500 })
            expect(await tx.checkoutAuditEvent.count({ where: { barbershopId: f.tenant, action: "cashback.expire", entityId: field(short.body, "id") } })).toBe(1)
            expect(await tx.checkoutIdempotency.count({ where: { barbershopId: f.tenant, operation: "cashback.expire", key: `${f.prefix}:expire` } })).toBe(1)
            const beforeReplay = await inventory(tx, f.tenant)
            diagnostic!.step("expiration_same_intent_replay")
            await refreshDatabaseClock()
            expect(await expiryApi.expire(f.ctx, `${f.prefix}:expire`, f.customer, field(short.body, "id"))).toEqual(expired)
            expect(await inventory(tx, f.tenant)).toEqual(beforeReplay)
            await diagnostic!.checkpoint(tx, "replay")
            diagnostic!.step("expiration_divergent_intent")
            await refreshDatabaseClock()
            await expect(expiryApi.expire(f.ctx, `${f.prefix}:expire`, f.customer, field(first.body, "id"))).rejects.toMatchObject({ status: 409 })
            expect(await inventory(tx, f.tenant)).toEqual(beforeReplay)
            await diagnostic!.checkpoint(tx, "divergent_intent")
            diagnostic!.step("final_balance")
            await refreshDatabaseClock()
            expect(await expiryApi.statement(f.ctx, f.customer, {})).toMatchObject({ availableCents: 500, postedBalanceCents: 500, expiredAwaitingPostingCents: 0 })
          }
        }
        await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE")
        passed = true; throw rollback
      }, { isolationLevel: "Serializable", timeout: 30000, maxWait: 5000 })
    } catch (error) {
      if (error !== rollback) {
        if (diagnostic?.original) throw new Error(`BENEFITS_EXPIRY_FIRST_FAILURE ${JSON.stringify(diagnostic.original)}`)
        await safeFailure(error, stage)
      }
    }
    finally {
      try {
        if (tenant) expect(Object.values(await inventory(a, tenant)).every(n => n === 0)).toBe(true)
        if (user) expect(await a.user.count({ where: { id: user } })).toBe(0)
        for (const other of additional) { expect(Object.values(await inventory(a, other.tenant)).every(n => n === 0)).toBe(true); expect(await a.user.count({ where: { id: other.user } })).toBe(0) }
      } finally { await Promise.allSettled([a.$disconnect(), b.$disconnect()]) }
    }
    expect(passed).toBe(true)
  }, 45000)
  it.skipIf(process.env.BENEFITS_POSTGRES_ALLOW_RETAINED !== "YES")("two independent clients grant concurrently without duplicate or lost balance; retains exclusive fixtures", async () => {
    const { a, b, factory } = await clients(); let f: Fixture | undefined
    try {
      await prerequisite(a)
      f = await a.$transaction(async tx => { const value = await fixture(tx); await publish(tx, factory, value); return value }, { isolationLevel: "Serializable", timeout: 30000 })
      const payload = { amountCents: 500, validityDays: 90, reason: f.prefix }
      const first = await Promise.all([factory(a).grant(f.ctx, `${f.prefix}:same`, f.customer, payload), factory(b).grant(f.ctx, `${f.prefix}:same`, f.customer, payload)])
      expect(first[0]).toEqual(first[1]); expect(await a.cashbackLot.count({ where: { barbershopId: f.tenant } })).toBe(1)
      await Promise.all([factory(a).grant(f.ctx, `${f.prefix}:one`, f.customer, payload), factory(b).grant(f.ctx, `${f.prefix}:two`, f.customer, payload)])
      expect(await factory(a).statement(f.ctx, f.customer, {})).toMatchObject({ availableCents: 1500, postedBalanceCents: 1500 })
      const drafts = await Promise.all([factory(a).createPolicy(f.ctx, `${f.prefix}:next-a`, policy()), factory(b).createPolicy(f.ctx, `${f.prefix}:next-b`, policy())])
      const outcomes = await Promise.allSettled([factory(a).publish(f.ctx, `${f.prefix}:publish-a`, field(drafts[0].body, "id"), { expectedPublishedRevision: 1 }), factory(b).publish(f.ctx, `${f.prefix}:publish-b`, field(drafts[1].body, "id"), { expectedPublishedRevision: 1 })])
      expect(outcomes.filter(o => o.status === "fulfilled")).toHaveLength(1)
      const rejected = outcomes.find(o => o.status === "rejected")
      expect(rejected?.status === "rejected" ? rejected.reason : null).toMatchObject({ status: 409 })
    } catch (error) { await safeFailure(error, "concurrent_grants") }
    finally {
      try {
        if (f) {
          const records: Record<string, string[]> = {}
          // Explicit delegates preserve their generated types; no dynamic union casts.
          const queries = {
            cashbackPolicyRevision: a.cashbackPolicyRevision.findMany({ where: { barbershopId: f.tenant }, select: { id: true } }),
            cashbackPolicyTarget: a.cashbackPolicyTarget.findMany({ where: { barbershopId: f.tenant }, select: { id: true } }),
            cashbackAccount: a.cashbackAccount.findMany({ where: { barbershopId: f.tenant }, select: { id: true } }),
            cashbackLot: a.cashbackLot.findMany({ where: { barbershopId: f.tenant }, select: { id: true } }),
            cashbackEntry: a.cashbackEntry.findMany({ where: { barbershopId: f.tenant }, select: { id: true } }),
            checkoutActor: a.checkoutActor.findMany({ where: { barbershopId: f.tenant }, select: { id: true } }),
            checkoutAuditEvent: a.checkoutAuditEvent.findMany({ where: { barbershopId: f.tenant }, select: { id: true } }),
            checkoutIdempotency: a.checkoutIdempotency.findMany({ where: { barbershopId: f.tenant }, select: { id: true } }),
            barbershopCustomer: a.barbershopCustomer.findMany({ where: { barbershopId: f.tenant }, select: { id: true } }),
            barbershopUser: a.barbershopUser.findMany({ where: { barbershopId: f.tenant }, select: { id: true } }),
          }
          for (const [name, query] of Object.entries(queries)) records[name] = (await query).map(r => r.id)
          records.barbershop = [f.tenant]; records.user = [f.user]
          console.info("BENEFITS_RETAINED", JSON.stringify({ prefix: f.prefix, counts: await inventory(a, f.tenant), records }))
        }
      } finally { await Promise.allSettled([a.$disconnect(), b.$disconnect()]) }
    }
  }, 60000)
})
