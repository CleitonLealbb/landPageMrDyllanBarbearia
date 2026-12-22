import { createHash } from "node:crypto"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"

// Platform-independent access to prisma/migrations. Never writes or normalizes
// migration files: line endings are compared exactly as Prisma 6.6 compares them.
export const MIGRATIONS_DIRECTORY = path.join("prisma", "migrations")

export function migrationNames() {
  return readdirSync(MIGRATIONS_DIRECTORY, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
}

// Fixtures recorded either a migration name or a Windows/POSIX relative path.
export function migrationFile(reference: string) {
  const parts = reference.split(/[\\/]+/).filter(Boolean)
  const index = parts.lastIndexOf("migrations")
  const name = parts.length === 1 ? parts[0] : index >= 0 ? parts[index + 1] : undefined
  if (!name || (parts.length > 1 && parts.at(-1) !== "migration.sql")) throw new Error(`Unsupported migration reference: ${reference}`)
  return path.join(MIGRATIONS_DIRECTORY, name, "migration.sql")
}

export const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex")

// Mirrors schema-engine `script_matches_checksum` (Prisma 6.6.0, engines
// f676762): the raw script, CRLF -> LF and LF -> CRLF are accepted candidates.
export function prismaChecksumCandidates(script: string) {
  return [sha256(script), sha256(script.replaceAll("\r\n", "\n")), sha256(script.replaceAll("\n", "\r\n"))]
}

export function matchesPrismaChecksum(script: string, checksum: string) {
  return prismaChecksumCandidates(script).includes(checksum)
}

export function readMigration(reference: string) {
  return readFileSync(migrationFile(reference), "utf8")
}

export type LineEnding = "LF" | "CRLF" | "MIXED" | "NONE"
export function lineEnding(bytes: Buffer | string): LineEnding {
  const text = typeof bytes === "string" ? bytes : bytes.toString("latin1")
  const crlf = text.split("\r\n").length - 1
  const lf = text.split("\n").length - 1 - crlf
  const loneCr = text.split("\r").length - 1 - crlf
  if (loneCr > 0 || (crlf > 0 && lf > 0)) return "MIXED"
  if (crlf > 0) return "CRLF"
  return lf > 0 ? "LF" : "NONE"
}
