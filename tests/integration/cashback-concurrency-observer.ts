import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import type { Prisma, PrismaClient } from "@prisma/client"
import { canonicalEvidenceHash, legacyEvidenceHash } from "./cashback-evidence-fingerprint"
import { target } from "../../scripts/cashback-fresh-neon.mjs"

export function assertConcurrencyTarget(environment: Record<string, string | undefined>) {
  if (environment.CASHBACK_CHECKOUT_POSTGRES_CONFIRM !== "DISPOSABLE_NEON" || environment.CASHBACK_CHECKOUT_RETAIN_FIXTURES !== "AUTHORIZED_DISPOSABLE") throw new Error("CONCURRENCY_RETENTION_NOT_AUTHORIZED")
  const destination = target({ ...environment, DATABASE_URL: environment.CASHBACK_CHECKOUT_POSTGRES_URL })
  if (environment.CASHBACK_CHECKOUT_POSTGRES_HOST !== destination.host) throw new Error("CONCURRENCY_HOST_MISMATCH")
  return destination
}

export function canonicalReply(value: unknown): string {
  const sort = (item: unknown): unknown => Array.isArray(item) ? item.map(sort) : item && typeof item === "object"
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, v]) => [key, sort(v)])) : item
  // Exactly the JSON boundary used by the HTTP contract. BigInt is an error,
  // not silently converted into a different public response type.
  return JSON.stringify(sort(JSON.parse(JSON.stringify(value))))
}
export const evidenceHash = canonicalEvidenceHash
export function expectedRetainedCounts(generated: 0 | 150): Record<string, number> {
  return {
    Barbershop: 1, User: 1, BarbershopUser: 1, BarbershopCustomer: 1,
    Professional: 1, Service: 1, ProfessionalService: 1, CashRegister: 1, CashSession: 1, CashMovement: 1,
    CashbackPolicyRevision: 1, CashbackAccount: 1, CashbackLot: generated ? 4 : 3,
    CashbackEntry: generated ? 7 : 6, CashbackSale: 3, Sale: 4, SaleItem: 4,
    SaleServiceComponent: 4, CommissionEntry: 3, Payment: generated ? 1 : 0,
    CheckoutActor: 14, CheckoutAuditEvent: 14, CheckoutIdempotency: 14,
  }
}
const property = (value: unknown, key: string): unknown => value && typeof value === "object" ? Reflect.get(value, key) : undefined
export type DiagnosticContext = { stage: string; operation: string; assertion: string | null; client?: string; configuredIsolation?: "Serializable" | "ReadCommitted"; effectiveIsolation: string | null }
export function concurrencyDiagnostic(error: unknown, context: DiagnosticContext, rawUrl: string) {
  const url = new URL(rawUrl)
  const secrets = [rawUrl, url.href, url.hostname, url.host, url.username, url.password, decodeURIComponent(url.username), decodeURIComponent(url.password)].filter(Boolean).sort((a, b) => b.length - a.length)
  const clean = (value: unknown, depth = 0): unknown => {
    if (value == null) return null
    if (typeof value === "string") {
      let text = value
      for (const secret of secrets) text = text.split(secret).join("[REDACTED]")
      return text.replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, "[CONNECTION_REDACTED]")
        .replace(/ep-[a-z0-9-]+(?:\.[a-z0-9-]+)*\.neon\.tech/gi, "[HOST_REDACTED]")
        .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[EMAIL_REDACTED]")
        .replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, "[ID_REDACTED]")
        .replace(/\bc[a-z0-9]{24,}\b/g, "[ID_REDACTED]")
        .replace(/CASHBACK_CHECKOUT_RACE_[A-Za-z0-9_:\-]+/g, "[FIXTURE_REDACTED]")
        .replace(/\b\d{10,14}\b/g, "[NUMBER_REDACTED]")
        .split("\n").filter(line => !/^\s*(?:SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|SQL statement|at\s)/i.test(line)).join("\n")
    }
    if (typeof value === "number" || typeof value === "boolean") return value
    if (typeof value === "bigint") return value.toString()
    if (depth >= 5) return { truncated: true }
    if (Array.isArray(value)) return value.slice(0, 50).map(v => clean(v, depth + 1))
    if (value instanceof Date) return value.toISOString()
    if (typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([key]) => !/stack|sql|query|parameters|password|token|cookie|email|phone/i.test(key)).slice(0, 50).map(([key, v]) => [String(clean(key)), clean(v, depth + 1)]))
    return typeof value
  }
  const code = property(error, "code"), meta = property(error, "meta"), message = property(error, "message")
  const pgMessage = property(meta, "message") ?? property(meta, "database_error") ?? (typeof message === "string" ? /PostgresError \{[\s\S]*?message: "([^"]*)"/.exec(message)?.[1] : undefined)
  const sqlstate = property(meta, "code") ?? (code === "P2034" ? "40001" : code === "P2003" ? "23503" : code === "P2002" ? "23505" : typeof message === "string" ? /PostgresError \{ code: "([A-Z0-9]{5})"/.exec(message)?.[1] : undefined)
  const where = property(meta, "where") ?? property(error, "where")
  const combined = [message, pgMessage, where].filter(v => typeof v === "string").join("\n")
  return {
    ...context, configuredIsolation: context.configuredIsolation ?? "Serializable", kind: error instanceof Error ? error.constructor.name : typeof error,
    message: clean(message), databaseMessage: clean(pgMessage), prismaCode: typeof code === "string" && /^P\d{4}$/.test(code) ? code : null,
    sqlstate: typeof sqlstate === "string" && /^[A-Z0-9]{5}$/.test(sqlstate) ? sqlstate : null, metaCode: clean(property(meta, "code")),
    constraint: clean(property(meta, "constraint") ?? property(error, "constraint") ?? property(meta, "field_name")),
    responsibleObjects: [...new Set(String(clean(combined)).match(/\b(?:cashback|checkout|agenda)_[a-z0-9_]+\b/g) ?? [])],
    expected: clean(property(error, "expected")), actual: clean(property(error, "actual")), operator: clean(property(error, "operator")),
  }
}

export type CommitObservation = { client: string; transaction: number; committed: boolean }
export function synchronizeFinancialClient(client: PrismaClient, hooks: {
  client: string
  beforeTenantLock: (tx: Prisma.TransactionClient) => Promise<void>
  isolation: (value: string) => void
  commit: (value: CommitObservation) => void
  error: (error: unknown, phase: "callback" | "commit") => void
  stage?: () => string
}) {
  let sequence = 0
  let initialLockObserved = false
  return new Proxy(client, { get(target, key) {
    if (key === "$transaction") return async (work: (tx: Prisma.TransactionClient) => Promise<unknown>, options: { isolationLevel?: Prisma.TransactionIsolationLevel; maxWait?: number; timeout?: number }) => {
      if (options?.isolationLevel !== "Serializable") throw new Error("Financial concurrency requires Serializable")
      const transaction = ++sequence
      let callbackReturned = false
      try {
        const result = await target.$transaction(async tx => {
          const [isolation] = await tx.$queryRawUnsafe<{ isolation: string; pid: number; xid: string }[]>("SELECT current_setting('transaction_isolation') AS isolation, pg_backend_pid() AS pid, txid_current()::text AS xid")
          hooks.isolation(isolation.isolation)
          if (isolation.isolation !== "serializable") throw new Error("Unexpected effective transaction isolation")
          const trace = (event: string, object?: string) => {
            if (process.env.CASHBACK_CHECKOUT_RUNTIME_TRACE === "AUTHORIZED") process.stderr.write("[cashback-concurrency-trace] " + JSON.stringify({ stage: hooks.stage?.(), client: hooks.client, transaction, event, object, isolation: isolation.isolation, pid: isolation.pid, xid: isolation.xid }) + "\n")
          }
          trace("transaction_started")
          const injected = new Proxy(tx, { get(connection, method) {
            if (method === "$queryRaw") return async (query: Prisma.Sql) => {
              const locked = query.sql.includes("FOR UPDATE") ? query.sql.match(/FROM "(Barbershop|CashSession|Sale)"/)?.[1] : undefined
              if (!initialLockObserved && query.sql.includes('FROM "Barbershop"') && query.sql.includes("FOR UPDATE")) {
                // One barrier arrival per contender, not per retry transaction.
                initialLockObserved = true
                trace("initial_barrier")
                await hooks.beforeTenantLock(tx)
              }
              if (locked) trace("lock_requested", locked)
              const result = await connection.$queryRaw(query)
              if (locked) trace("lock_acquired", locked)
              return result
            }
            if (method === "checkoutActor") return new Proxy(connection.checkoutActor, { get(delegate, action) {
              if (action === "create") return async (...args: Parameters<typeof delegate.create>) => {
                trace("actor_create")
                return delegate.create(...args)
              }
              const value = Reflect.get(delegate, action)
              return typeof value === "function" ? value.bind(delegate) : value
            } })
            const value = Reflect.get(connection, method)
            return typeof value === "function" ? value.bind(connection) : value
          } })
          const value = await work(injected)
          callbackReturned = true
          return value
        }, { ...options, timeout: 60000 })
        // A returned callback is insufficient: acknowledge only after Prisma
        // has resolved the root transaction's COMMIT (or a fresh replay tx).
        hooks.commit({ client: hooks.client, transaction, committed: true })
        return result
      } catch (error) {
        hooks.commit({ client: hooks.client, transaction, committed: false })
        hooks.error(error, callbackReturned ? "commit" : "callback")
        throw error
      }
    }
    const value = Reflect.get(target, key)
    return typeof value === "function" ? value.bind(target) : value
  } })
}

export type DatabaseEvidence = { counts: Record<string, number>; externalCounts: Record<string, number>; historyHash: string; bootstrapHash: string; legacyHistoryHash?: string; legacyBootstrapHash?: string }
type PreservedInventory = { tenant: string; totalRetained: number; after: Pick<DatabaseEvidence, "counts" | "historyHash" | "bootstrapHash"> }
export function assertConcurrencyBaseline(baseline: DatabaseEvidence, authorizedTenant?: string, saved?: PreservedInventory) {
  if (!authorizedTenant) {
    if (baseline.counts.Barbershop !== 1 || Object.entries(baseline.counts).some(([table, count]) => table !== "Barbershop" && count !== 0)) throw new Error("Unexpected preexisting fixtures")
    return
  }
  // The archived command used insertion-order JSON v1. Never compare its
  // digests with canonical v2, nor accept an arbitrary matching hash variant.
  if (!/^CASHBACK_CHECKOUT_RACE_[0-9a-f-]{36}:tenant$/.test(authorizedTenant) || !saved || saved.tenant !== authorizedTenant || saved.totalRetained !== 64 || Object.values(saved.after.counts).reduce((a, b) => a + b, 0) !== 65 || canonicalReply(baseline.counts) !== canonicalReply(saved.after.counts) || baseline.legacyHistoryHash !== saved.after.historyHash || baseline.legacyBootstrapHash !== saved.after.bootstrapHash || !/^[a-f0-9]{64}$/.test(baseline.historyHash) || !/^[a-f0-9]{64}$/.test(baseline.bootstrapHash)) throw new Error("Preserved historical inventory mismatch")
}
export async function readDatabaseEvidence(db: PrismaClient, tenant?: string): Promise<DatabaseEvidence> {
  if (tenant && !/^CASHBACK_CHECKOUT_RACE_[0-9a-f-]{36}:tenant$/.test(tenant)) throw new Error("Invalid exclusive fixture tenant")
  return db.$transaction(async tx => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY")
    const [identity] = await tx.$queryRawUnsafe<{ database: string }[]>("SELECT current_database() AS database")
    if (identity.database !== "cashback_fase2_validation") throw new Error("Effective database mismatch")
    const history = await tx.$queryRawUnsafe<{ migration_name: string; checksum: string; finished_at: Date | null; rolled_back_at: Date | null }[]>("SELECT * FROM public._prisma_migrations ORDER BY id")
    const active = history.filter(r => r.finished_at && !r.rolled_back_at)
    const local = readdirSync("prisma/migrations", { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)
    if (local.length !== 27 || active.length !== 27 || new Set(active.map(r => r.migration_name)).size !== 27 || history.some(r => !r.finished_at && !r.rolled_back_at) || active.some(r => !local.includes(r.migration_name) || createHash("sha256").update(readFileSync(`prisma/migrations/${r.migration_name}/migration.sql`)).digest("hex") !== r.checksum)) throw new Error("Migration/checksum precondition mismatch")
    const tables = await tx.$queryRawUnsafe<{ tablename: string; tenant_column: boolean }[]>("SELECT t.tablename, EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema='public' AND c.table_name=t.tablename AND c.column_name='barbershopId') AS tenant_column FROM pg_tables t WHERE t.schemaname='public' AND t.tablename<>'_prisma_migrations' ORDER BY t.tablename")
    const counts: Record<string, number> = {}, externalCounts: Record<string, number> = {}
    for (const table of tables) {
      if (!/^[A-Za-z0-9_]+$/.test(table.tablename)) throw new Error("Unexpected table name")
      const quoted = `public."${table.tablename}"`
      counts[table.tablename] = Number((await tx.$queryRawUnsafe<{ count: bigint }[]>(`SELECT count(*) AS count FROM ${quoted}`))[0].count)
      if (!tenant) externalCounts[table.tablename] = counts[table.tablename]
      else if (table.tenant_column) externalCounts[table.tablename] = Number((await tx.$queryRawUnsafe<{ count: bigint }[]>(`SELECT count(*) AS count FROM ${quoted} WHERE "barbershopId" IS DISTINCT FROM $1`, tenant))[0].count)
      else if (table.tablename === "Barbershop") externalCounts.Barbershop = Number((await tx.$queryRawUnsafe<{ count: bigint }[]>('SELECT count(*) AS count FROM public."Barbershop" WHERE id IS DISTINCT FROM $1', tenant))[0].count)
      else if (table.tablename === "User") externalCounts.User = Number((await tx.$queryRawUnsafe<{ count: bigint }[]>('SELECT count(*) AS count FROM public."User" WHERE NOT (left(id,length($1))=$1 OR left(name,length($1))=$1)', tenant.replace(/:tenant$/, "")))[0].count)
      else externalCounts[table.tablename] = counts[table.tablename]
    }
    const bootstrap = await tx.$queryRawUnsafe<{ id: string; name: string; status: string }[]>('SELECT * FROM public."Barbershop" WHERE left(id,length($1)) = $1 ORDER BY id', "BOOTSTRAP_CASHBACK_FASE2_")
    if (bootstrap.length !== 1 || bootstrap[0].name !== "Mr Dyllan Barbearia" || bootstrap[0].status !== "ACTIVE") throw new Error("Bootstrap precondition mismatch")
    return { counts, externalCounts, historyHash: evidenceHash(history), bootstrapHash: evidenceHash(bootstrap), legacyHistoryHash: legacyEvidenceHash(history), legacyBootstrapHash: legacyEvidenceHash(bootstrap) }
  }, { isolationLevel: "ReadCommitted", maxWait: 5000, timeout: 60000 })
}

export function sanitizedInventory<T extends { prefix: string; tables: Record<string, { count: number; ids?: string[]; keys?: unknown[] }>; totalRecords: number }>(observed: T) {
  const abbreviate = (value: unknown): unknown => typeof value === "string" ? value.length > 16 ? `${value.slice(0, 8)}…${value.slice(-6)}` : value
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, abbreviate(item)])) : value
  return { prefix: observed.prefix, tenant: `${observed.prefix}:tenant`, totalRecords: observed.totalRecords, tables: Object.fromEntries(Object.entries(observed.tables).map(([table, row]) => [table, { count: row.count, ids: row.ids?.map(abbreviate), keys: row.keys?.map(abbreviate) }])) }
}
