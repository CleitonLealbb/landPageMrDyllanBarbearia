import { createHash } from "node:crypto"

export const LEGACY_EVIDENCE_ALGORITHM = "json-insertion-order-sha256-utf8-v1"
export const CANONICAL_EVIDENCE_ALGORITHM = "canonical-json-sha256-utf8-v2"

// Exact historical command: preserve driver column order, JSON.toJSON() for
// Date/Decimal, and decimal strings for BigInt. Never silently sort v1 keys.
export function legacyEvidenceJson(value: unknown): string {
  const json = JSON.stringify(value, (_, item) => typeof item === "bigint" ? String(item) : item)
  if (json === undefined) throw new TypeError("Evidence must have a JSON representation")
  return json
}
export function canonicalEvidenceJson(value: unknown): string {
  const sort = (item: unknown): unknown => Array.isArray(item) ? item.map(sort)
    : item !== null && typeof item === "object"
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, child]) => [key, sort(child)]))
      : item
  // Normalize to the JSON boundary BEFORE traversing: Date/Decimal must not
  // become empty objects or expose their implementation fields. Object
  // undefined is omitted; undefined array positions become null, as in v1.
  return JSON.stringify(sort(JSON.parse(legacyEvidenceJson(value))))
}
const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex")
export const legacyEvidenceHash = (value: unknown) => sha256(legacyEvidenceJson(value))
export const canonicalEvidenceHash = (value: unknown) => sha256(canonicalEvidenceJson(value))

// Array order is meaningful. Row collections must explicitly declare their
// stable primary key; no locale-dependent sort or implicit array reordering.
export function orderedEvidenceRows<T extends Record<string, unknown>>(rows: readonly T[], primaryKey: readonly string[]): T[] {
  if (!primaryKey.length) throw new TypeError("Evidence primary key required")
  const key = (row: T) => canonicalEvidenceJson(primaryKey.map(field => {
    if (row[field] === undefined || row[field] === null) throw new TypeError("Evidence primary key missing")
    return row[field]
  }))
  const seen = new Set<string>()
  for (const row of rows) { const value = key(row); if (seen.has(value)) throw new TypeError("Duplicate evidence primary key"); seen.add(value) }
  return [...rows].sort((a, b) => key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0)
}

export function compareHistoricalEvidence(value: unknown, expectedLegacyHash: string) {
  if (!/^[a-f0-9]{64}$/.test(expectedLegacyHash)) throw new TypeError("Historical SHA-256 required")
  const legacyHash = legacyEvidenceHash(value), canonicalHash = canonicalEvidenceHash(value)
  // Compatibility is an explicit v1 comparison, never acceptance of any hash
  // variant. The historical baseline remains unchanged.
  return { legacyAlgorithm: LEGACY_EVIDENCE_ALGORITHM, canonicalAlgorithm: CANONICAL_EVIDENCE_ALGORITHM, expectedLegacyHash, legacyHash, canonicalHash, matchesHistorical: legacyHash === expectedLegacyHash }
}
