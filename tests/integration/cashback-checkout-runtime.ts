import { createHash, randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import type { Prisma, PrismaClient } from "@prisma/client"
import type { Context } from "@/lib/checkout/authorization"
import { expect } from "vitest"
export const enabled = process.env.CASHBACK_CHECKOUT_POSTGRES_CONFIRM === "DISPOSABLE_NEON"
const marker = new Error("CASHBACK_CHECKOUT_ROLLBACK")
export type Tx = Prisma.TransactionClient
function explicitUrl() {
  const raw = process.env.CASHBACK_CHECKOUT_POSTGRES_URL, host = process.env.CASHBACK_CHECKOUT_POSTGRES_HOST
  if (!enabled || !raw || !host || !/^ep-[a-z0-9-]+\.[a-z0-9-]+\.aws\.neon\.tech$/.test(host)) throw new Error("Explicit disposable host authorization required")
  let url: URL
  try { url = new URL(raw) } catch { throw new Error("Invalid disposable URL") }
  if (url.hostname !== host || !["postgres:", "postgresql:"].includes(url.protocol) || url.port && url.port !== "5432" || url.hash || !url.pathname || url.pathname === "/") throw new Error("Unauthorized target")
  for (const [key, value] of url.searchParams) if (!["sslmode", "channel_binding", "connection_limit", "connect_timeout", "pool_timeout", "pgbouncer", "schema"].includes(key) || key === "schema" && value !== "public") throw new Error("Unsupported connection option")
  return raw
}
export async function clients() {
  const url = explicitUrl() // Before Prisma/factory imports; no dotenv or .env.
  const { PrismaClient } = await import("@prisma/client")
  const make = () => new PrismaClient({ datasources: { db: { url } }, errorFormat: "minimal", __internal: { configOverride: (c: Record<string, unknown>) => ({ ...c, relativeEnvPaths: {}, injectableEdgeEnv: undefined }) } } as ConstructorParameters<typeof PrismaClient>[0])
  return { a: make(), b: make(), make }
}
export async function prerequisite(db: PrismaClient) {
  const migration = "20261128120000_cashback_checkout"
  const rows = await db.$queryRaw<{ checksum: string }[]>`SELECT checksum FROM _prisma_migrations WHERE migration_name=${migration} AND finished_at IS NOT NULL AND rolled_back_at IS NULL`
  expect(rows).toHaveLength(1)
  expect(rows[0].checksum).toBe(createHash("sha256").update(readFileSync(`prisma/migrations/${migration}/migration.sql`)).digest("hex"))
}
export async function databaseTime(tx: Tx) { return (await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`)[0].now }

// Complete allowlist of tables these fixtures or their domain services can
// write. Scope by literal prefix, including after an uncertain commit reply.
const idTables = ["Professional", "Service", "Product", "ProductCategory", "InventoryBalance", "InventoryMovement", "BarbershopCustomer", "CashRegister", "CashSession", "CashMovement", "Sale", "SaleItem", "SaleServiceComponent", "SaleTip", "Payment", "CommissionEntry", "CheckoutActor", "CheckoutAuditEvent", "CheckoutIdempotency", "CashbackPolicyRevision", "CashbackPolicyTarget", "CashbackUsageTarget", "CashbackAccount", "CashbackLot", "CashbackEntry", "CashbackSale", "CashbackRecoveryEntry"] as const
export async function inventory(db: PrismaClient, prefix: string) {
  const tables: Record<string, { count: number; ids?: string[]; keys?: unknown[] }> = {}
  for (const table of idTables) {
    const rows = await db.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM "${table}" WHERE left("barbershopId",length($1))=$1 ORDER BY id`, prefix)
    tables[table] = { count: rows.length, ids: rows.map(r => r.id) }
  }
  for (const table of ["Barbershop", "User"] as const) {
    const rows = await db.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM "${table}" WHERE left(id,length($1))=$1 OR left(name,length($1))=$1 ORDER BY id`, prefix)
    tables[table] = { count: rows.length, ids: rows.map(r => r.id) }
  }
  const accounts = await db.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM "CustomerAccount" WHERE left(name,length($1))=$1 ORDER BY id`, prefix)
  tables.CustomerAccount = { count: accounts.length, ids: accounts.map(r => r.id) }
  const memberships = await db.$queryRawUnsafe<{ barbershopId: string; userId: string }[]>(`SELECT "barbershopId","userId" FROM "BarbershopUser" WHERE left("barbershopId",length($1))=$1 ORDER BY "barbershopId","userId"`, prefix)
  tables.BarbershopUser = { count: memberships.length, keys: memberships }
  const links = await db.$queryRawUnsafe<{ barbershopId: string; professionalId: string; serviceId: string }[]>(`SELECT "barbershopId","professionalId","serviceId" FROM "ProfessionalService" WHERE left("barbershopId",length($1))=$1 ORDER BY "barbershopId","professionalId","serviceId"`, prefix)
  tables.ProfessionalService = { count: links.length, keys: links }
  return { prefix, tables, totalRecords: Object.values(tables).reduce((n, t) => n + t.count, 0) }
}
export async function assertNoFixtures(db: PrismaClient, prefix: string) {
  const observed = await inventory(db, prefix)
  console.log("[cashback-checkout-rollback]", JSON.stringify({ prefix, totalRecords: observed.totalRecords, counts: Object.fromEntries(Object.entries(observed.tables).map(([name, row]) => [name, row.count])) }))
  expect(observed.totalRecords).toBe(0)
}
export async function safeFailure(error: unknown, stage: string): Promise<Error> {
  const { sqlstate } = await import("@/lib/agenda/errors")
  const code = error && typeof error === "object" && "code" in error && /^P\d{4}$/.test(String(error.code)) ? String(error.code) : null
  return new Error(`Cashback PostgreSQL failure; stage=${stage}; kind=${error instanceof Error ? error.constructor.name : "Unknown"}; prisma=${code}; sqlstate=${sqlstate(error) ?? null}`)
}
export function hasPostgresReason(error: unknown, reason: string) {
  if (error instanceof Error && error.message.includes(reason)) return true
  if (!error || typeof error !== "object" || !("meta" in error) || !error.meta || typeof error.meta !== "object") return false
  return Object.values(error.meta).some(v => typeof v === "string" && v.includes(reason))
}
export async function expectRejected(tx: Tx, state: string, reason: string | undefined, work: () => Promise<unknown>) {
  await tx.$executeRawUnsafe("SAVEPOINT cashback_negative_case")
  let failure: unknown
  try { await work(); await checkpoint(tx) } catch (e) { failure = e }
  finally { await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT cashback_negative_case"); await tx.$executeRawUnsafe("RELEASE SAVEPOINT cashback_negative_case") }
  const { sqlstate } = await import("@/lib/agenda/errors")
  expect(sqlstate(failure)).toBe(state)
  if (reason) expect(hasPostgresReason(failure, reason)).toBe(true)
}
export async function checkpoint(tx: Tx) { await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE"); await tx.$executeRawUnsafe("SET CONSTRAINTS ALL DEFERRED") }
const fixtureDiagnostics = new WeakMap<Tx, (name: string) => void>()
export async function fixture(tx: Tx, prefix: string, trace: (name: string) => void = name => fixtureDiagnostics.get(tx)?.(`${prefix.endsWith("_OTHER") ? "second" : "first"}_tenant_${name}`)) {
  const tenant = `${prefix}:tenant`, user = `${prefix}:owner`
  trace("fixture_tenant")
  await tx.barbershop.create({ data: { id: tenant, name: prefix, slug: prefix.toLowerCase(), timezone: "America/Sao_Paulo" } })
  trace("fixture_actor_and_membership")
  await tx.user.create({ data: { id: user, name: prefix, email: `${prefix}@example.invalid`, password: "!disabled", role: "BARBERSHOP_OWNER" } })
  await tx.barbershopUser.create({ data: { userId: user, barbershopId: tenant, role: "BARBERSHOP_OWNER" } })
  trace("fixture_customer_professional_service_and_link")
  const customer = await tx.barbershopCustomer.create({ data: { barbershopId: tenant, name: prefix, phone: "66999991234", phoneNormalized: "5566999991234" } })
  const pro = await tx.professional.create({ data: { barbershopId: tenant, name: prefix, role: "Test", permissionLevel: "BARBER", commission: 40, specialties: [], status: "ACTIVE" } })
  const service = await tx.service.create({ data: { barbershopId: tenant, name: prefix, durationMinutes: 30, priceCents: 10000 } })
  await tx.professionalService.create({ data: { barbershopId: tenant, professionalId: pro.id, serviceId: service.id } })
  const ctx: Context = { barbershopId: tenant, session: { type: "USER", userId: user, barbershopId: tenant, tenantRole: "BARBERSHOP_OWNER", globalRole: null, sessionVersion: 0 } }
  const { createBenefitServices } = await import("@/lib/benefits/services")
  const { createCheckoutServices } = await import("@/lib/checkout/factory")
  const [{ now }] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`
  const benefits = createBenefitServices(tx, () => now.getTime()), checkout = createCheckoutServices(tx)
  trace("fixture_cashback_policy_create_and_publish")
  const draft = await benefits.createPolicy(ctx, `${prefix}:draft`, { basisPoints: 300, maximumUseBasisPoints: 10000, minimumPurchaseCents: 3000, validityDays: 365, scope: "BOTH", targets: [], usageScope: "ALL", usageTargets: [], reason: prefix })
  await benefits.publish(ctx, `${prefix}:publish`, String(draft.body.id), { expectedPublishedRevision: 0 })
  trace("fixture_cashback_account_lot_and_ledger")
  await benefits.grant(ctx, `${prefix}:grant`, customer.id, { amountCents: 10000, validityDays: 365, reason: prefix })
  trace("fixture_cash_register_and_session")
  const register = await checkout.createRegister(ctx, `${prefix}:register`, { name: prefix })
  const opened = await checkout.openCash(ctx, `${prefix}:open`, { cashRegisterId: String(field(register.body, "id")), shift: prefix, openingBalanceCents: 0 })
  trace("fixture_deferred_constraint_checkpoint")
  await checkpoint(tx)
  return { ctx, tenant, grantTime: now, customer: customer.id, pro: pro.id, service: service.id, cash: String(field(opened.body, "id")), checkout, prefix }
}
export type Fixture = Awaited<ReturnType<typeof fixture>>
export function field(body: unknown, key: string): unknown { if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid runtime DTO"); return Reflect.get(body,key) }
export async function pending(f: Fixture, suffix: string, customer = true) {
  const row = await f.checkout.createSale(f.ctx, `${f.prefix}:create:${suffix}`, { ...(customer ? { customerId: f.customer } : {}), items: [{ kind: "SERVICE", catalogId: f.service, professionalId: f.pro, quantity: 1 }], tips: [] })
  return String(field(row.body, "id"))
}
export async function pay(f: Fixture, id: string, suffix: string, use: number) {
  const preview = await f.checkout.previewCashback(f.ctx, id, use)
  const input = { cashSessionId: f.cash, expectedVersion: 0, cashback: { amountCents: use, fingerprint: String(preview.body.fingerprint) }, payments: use === 10000 ? [] : [{ method: "PIX" as const, appliedCents: 10000 - use, confirmed: true as const }] }
  return { input, response: await f.checkout.finalizeSale(f.ctx, `${f.prefix}:pay:${suffix}`, id, input) }
}
export async function rollbackCase(work: (tx: Tx, f: Fixture, stage: (name: string) => void) => Promise<void>, timeout = 60000, diagnose: boolean | "5" | "6" | "7" = false) {
  const { a, b } = await clients(), prefix = `CASHBACK_CHECKOUT_TEST_${randomUUID()}`
  let rolledBack = false
  let failure: unknown
  let stage = "prerequisite", operation = "migration_lookup", posting: string | null = null, effectiveIsolation: string | null = null
  let assertion: string | null = null
  const mark = (name: string) => { stage = name; assertion = name.startsWith("assert_") ? name : null }
  const property = (value: unknown, key: string): unknown => value && typeof value === "object" ? Reflect.get(value, key) : undefined
  const url = new URL(process.env.CASHBACK_CHECKOUT_POSTGRES_URL!)
  const secrets = [url.href, url.hostname, url.username, url.password, decodeURIComponent(url.username), decodeURIComponent(url.password)].filter(Boolean).sort((x, y) => y.length - x.length)
  const sanitize = (value: unknown): unknown => {
    if (value == null) return null
    if (typeof value === "string") {
      let text = value
      for (const secret of secrets) text = text.split(secret).join("[REDACTED]")
      return text.replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, "[CONNECTION_REDACTED]")
        .replace(/ep-[a-z0-9-]+(?:\.[a-z0-9-]+)*\.neon\.tech/gi, "[HOST_REDACTED]")
        .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[EMAIL_REDACTED]")
        .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[ID_REDACTED]")
        .replace(/\bc[a-z0-9]{24,}\b/g, "[ID_REDACTED]")
        .replace(/CASHBACK_CHECKOUT_[A-Za-z0-9_:\-]+/g, "[FIXTURE_REDACTED]")
        .replace(/\b\d{10,14}\b/g, "[NUMBER_REDACTED]")
        .split("\n").map(line => /^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER)\b/i.test(line) ? "[SQL_REDACTED]" : line).join("\n")
    }
    if (typeof value === "number" || typeof value === "boolean") return value
    if (typeof value === "bigint") return value.toString()
    return { type: value instanceof Error ? value.constructor.name : typeof value }
  }
  const diagnostic = async (error: unknown, event: string) => {
    if (!diagnose) return
    const { sqlstate } = await import("@/lib/agenda/errors")
    const meta = property(error, "meta"), message = property(error, "message")
    const context = property(meta, "where") ?? property(error, "where")
    const combined = [message, property(meta, "message"), context].filter(v => typeof v === "string").join("\n")
    const assertionValue = (value: unknown, depth = 0): unknown => {
      if (!value || typeof value !== "object") return sanitize(value)
      if (depth >= 5) return { type: "object", truncated: true }
      if (value instanceof Date) return value.toISOString()
      if (Array.isArray(value)) return value.slice(0, 50).map(item => assertionValue(item, depth + 1))
      return Object.fromEntries(Object.entries(value).slice(0, 50).map(([key, item]) => [String(sanitize(key)), assertionValue(item, depth + 1)]))
    }
    const postgresMessage = property(meta, "message") ?? property(meta, "database_error") ?? combined.match(/PostgresError \{[\s\S]*?message: "([^"]*)"/)?.[1]
    const record = JSON.stringify({
      event, stage, operation, posting, assertion, kind: error instanceof Error ? error.constructor.name : typeof error,
      message: sanitize(message), databaseMessage: sanitize(postgresMessage),
      prismaCode: sanitize(property(error, "code") ?? property(error, "errorCode")), sqlstate: sqlstate(error) ?? null,
      metaCode: sanitize(property(meta, "code")), constraint: sanitize(property(meta, "constraint") ?? property(error, "constraint") ?? property(meta, "field_name")),
      responsibleObject: [...new Set(combined.match(/\b(?:cashback|checkout|agenda)_[a-z0-9_]+\b/g) ?? [])], context: sanitize(context),
      expected: assertionValue(property(error, "expected")), actual: assertionValue(property(error, "actual")), operator: sanitize(property(error, "operator")),
      configuredIsolation: "Serializable", effectiveIsolation,
    })
    if (diagnose === "5") process.stderr.write("[cashback-scenario-5-diagnostic] " + record + "\n")
    else if (diagnose === "6") process.stderr.write("[cashback-scenario-6-diagnostic] " + record + "\n")
    else if (diagnose === "7") process.stderr.write("[cashback-scenario-7-diagnostic] " + record + "\n")
    else process.stderr.write("[cashback-scenario-3-diagnostic] " + record + "\n")
  }
  if (diagnose) a.$use(async (params, next) => {
    operation = `${params.model ?? "raw"}.${params.action}`
    const kind = property(property(params.args, "data"), "kind")
    posting = params.model === "CashbackEntry" && typeof kind === "string" && ["REDEMPTION", "GRANT", "REVOKE", "RESTORATION", "EXPIRATION"].includes(kind) ? kind : null
    try { return await next(params) }
    catch (error) { await diagnostic(error, "original_operation_exception"); throw error }
  })
  try {
    await prerequisite(a)
    try { await a.$transaction(async tx => {
      if (diagnose) effectiveIsolation = (await tx.$queryRaw<{ isolation: string }[]>`SELECT current_setting('transaction_isolation') AS isolation`)[0].isolation
      if (diagnose === "5" || diagnose === "6" || diagnose === "7") fixtureDiagnostics.set(tx, mark)
      mark("fixture"); const f = await fixture(tx, prefix)
      await work(tx, f, mark)
      mark("final_deferred_constraint_checkpoint"); await checkpoint(tx); throw marker
    }, { isolationLevel: "Serializable", maxWait: 5000, timeout }) }
    catch (e) { if (e === marker) rolledBack = true; else throw e }
    expect(rolledBack).toBe(true)
  } catch (e) {
    await diagnostic(e, "original_exception_before_wrapper")
    failure = diagnose ? e : await safeFailure(e, "rollback_case")
  } finally {
    try { await assertNoFixtures(b, prefix) }
    catch (e) { const diagnostic = await safeFailure(e, "rollback_inventory"); console.error(diagnostic.message); failure ??= diagnostic }
    finally { await Promise.allSettled([a.$disconnect(), b.$disconnect()]) }
  }
  if (failure) throw failure
}
