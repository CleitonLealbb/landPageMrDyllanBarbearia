import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const forbiddenHost = "ep-crimson-lake-acey2nro.sa-east-1.aws.neon.tech"
export function target(environment) {
  const host = environment.CASHBACK_FRESH_NEON_EXPECTED_HOST
  const database = environment.CASHBACK_FRESH_NEON_EXPECTED_DATABASE
  // Neon can include routing labels (e.g. c-N) and different providers. The
  // exact endpoint still comes exclusively from the owner's environment.
  if (!host || !/^ep-[a-z0-9]+(?:-[a-z0-9]+)*\.(?:[a-z0-9]+(?:-[a-z0-9]+)*\.)*neon\.tech$/.test(host)) throw new Error("HOST_NOT_ALLOWED")
  if (environment.CASHBACK_FRESH_NEON_CONFIRM !== "FRESH_DISPOSABLE_NEON") throw new Error("CONFIRMATION_REQUIRED")
  if (database !== "cashback_fase2_validation") throw new Error("DATABASE_NOT_CONFIRMED")
  if (!environment.DATABASE_URL) throw new Error("DATABASE_URL_MISSING")
  let url
  try { url = new URL(environment.DATABASE_URL) } catch { throw new Error("INVALID_DATABASE_URL") }
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== host || url.hash || url.port && url.port !== "5432") throw new Error("TARGET_MISMATCH")
  let name
  try { name = decodeURIComponent(url.pathname.slice(1)) } catch { throw new Error("INVALID_DATABASE_NAME") }
  if (url.hostname.replace("-pooler.", ".") === forbiddenHost && name === "neondb") throw new Error("FORBIDDEN_HOST_DATABASE_PAIR")
  if (name !== database || name.includes("/")) throw new Error("DATABASE_MISMATCH")
  const allowed = new Set(["schema", "sslmode", "channel_binding", "connection_limit", "connect_timeout", "pool_timeout"])
  for (const [key] of url.searchParams) if (!allowed.has(key) || url.searchParams.getAll(key).length !== 1) throw new Error("UNSUPPORTED_CONNECTION_OPTION")
  if (url.searchParams.has("schema") && url.searchParams.get("schema") !== "public") throw new Error("SCHEMA_NOT_ALLOWED")
  if (!["require", "verify-full"].includes(url.searchParams.get("sslmode"))) throw new Error("TLS_REQUIRED")
  return { host, database, schema: "public", url: environment.DATABASE_URL }
}

export function assertEmpty(catalog) {
  if (catalog.migrationsPresent) throw new Error("PREEXISTING_MIGRATION_TABLE")
  if (catalog.relations !== 0 || catalog.functions !== 0 || catalog.types !== 0) throw new Error("DATABASE_NOT_EMPTY")
}

function localMigrations() {
  const root = resolve(fileURLToPath(new URL("..", import.meta.url)))
  if (resolve(process.cwd()) !== root) throw new Error("RUN_FROM_PROJECT_ROOT")
  const names = readdirSync("prisma/migrations", { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort()
  if (names.length !== 25 || names[0] !== "0_init" || names.at(-1) !== "20261128120000_cashback_checkout") throw new Error("EXPECTED_25_LOCAL_MIGRATIONS")
  const checksums = Object.fromEntries(names.map(name => [name, createHash("sha256").update(readFileSync(`prisma/migrations/${name}/migration.sql`)).digest("hex")]))
  const previous = JSON.parse(readFileSync("tests/fixtures/cashback-checkout-migrations-before.json", "utf8"))
  if (Object.keys(previous).length !== 24 || Object.entries(previous).some(([name, hash]) => checksums[name] !== hash)) throw new Error("PREVIOUS_MIGRATION_BYTES_CHANGED")
  return checksums
}

export async function main(mode, environment = process.env) {
  if (!["check-empty", "verify-applied"].includes(mode)) throw new Error("MODE_REQUIRED")
  const destination = target(environment) // Before importing Prisma; no dotenv, .env or production singleton.
  const expected = localMigrations()
  console.log(JSON.stringify({ stage: "target_confirmed", hostConfirmed: true, database: destination.database, schema: destination.schema }))
  const { PrismaClient } = await import("@prisma/client")
  const db = new PrismaClient({ datasources: { db: { url: destination.url } }, errorFormat: "minimal", __internal: { configOverride: c => ({ ...c, relativeEnvPaths: {}, injectableEdgeEnv: undefined }) } })
  try {
    await db.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY")
      await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '10s'")
      const [identity] = await tx.$queryRawUnsafe('SELECT current_database() AS database, current_schema() AS schema, current_setting(\'transaction_read_only\') AS readonly')
      if (identity.database !== destination.database || identity.schema !== "public" || identity.readonly !== "on") throw new Error("EFFECTIVE_TARGET_MISMATCH")
      const [catalog] = await tx.$queryRawUnsafe(`SELECT
        EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema' AND c.relname='_prisma_migrations') AS "migrationsPresent",
        (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','v','m','f','S')) AS relations,
        (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema' AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')) AS functions,
        (SELECT count(*)::int FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema' AND t.typtype IN ('e','d') AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_type'::regclass AND d.objid=t.oid AND d.deptype='e')) AS types`)
      if (mode === "check-empty") {
        assertEmpty(catalog)
        console.log(JSON.stringify({ stage: "empty_database_confirmed", ...catalog, previousLocalHashes: "24/24", localMigrations: 25 }))
      } else {
        if (!catalog.migrationsPresent) throw new Error("MIGRATIONS_MISSING")
        const rows = await tx.$queryRawUnsafe('SELECT migration_name,checksum,finished_at IS NOT NULL AS finished,rolled_back_at IS NOT NULL AS "rolledBack",logs IS NOT NULL AND length(logs)>0 AS "hasLogs" FROM public._prisma_migrations ORDER BY migration_name')
        if (rows.length !== 25 || rows.some(r => !r.finished || r.rolledBack || r.hasLogs || expected[r.migration_name] !== r.checksum) || new Set(rows.map(r => r.migration_name)).size !== 25) throw new Error("MIGRATION_HISTORY_MISMATCH")
        for (const row of rows) console.log(JSON.stringify({ migration: row.migration_name, checksum: row.checksum, match: true }))
        console.log(JSON.stringify({ stage: "applied_checksums_confirmed", count: 25 }))
      }
    }, { isolationLevel: "ReadCommitted", maxWait: 5000, timeout: 30000 })
  } finally { await db.$disconnect() }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv[2]).catch(error => {
    const reason = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : "SANITIZED_FAILURE"
    const code = /^P\d{4}$/.test(error?.code) ? error.code : null
    const sqlstate = /^[0-9A-Z]{5}$/.test(error?.meta?.code) ? error.meta.code : null
    console.error(JSON.stringify({ stage: process.argv[2], kind: error?.constructor?.name ?? "Unknown", reason, prismaCode: code, sqlstate }))
    process.exitCode = 1
  })
}
