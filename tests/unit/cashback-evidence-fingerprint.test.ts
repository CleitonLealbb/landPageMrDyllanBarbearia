import { Prisma } from "@prisma/client"
import { createHash } from "node:crypto"
import { expect, it } from "vitest"
import { canonicalEvidenceHash, canonicalEvidenceJson, compareHistoricalEvidence, legacyEvidenceHash, legacyEvidenceJson, orderedEvidenceRows } from "../integration/cashback-evidence-fingerprint"

it("preserves the historical insertion-order hash while v2 sorts nested object keys", () => {
  const a = [{ z: 1, a: { y: 2, b: 3 } }], b = [{ a: { b: 3, y: 2 }, z: 1 }]
  expect(legacyEvidenceHash(a)).toBe(createHash("sha256").update(JSON.stringify(a), "utf8").digest("hex"))
  expect(legacyEvidenceHash(a)).not.toBe(legacyEvidenceHash(b))
  expect(canonicalEvidenceHash(a)).toBe(canonicalEvidenceHash(b))
  expect(canonicalEvidenceJson(a)).toBe('[{"a":{"b":3,"y":2},"z":1}]')
})
it("normalizes Date to the same UTC ISO instant, without a browser offset", () => {
  const a = { createdAt: new Date("2026-12-08T15:30:00-03:00") }
  expect(JSON.parse(canonicalEvidenceJson(a))).toEqual({ createdAt: "2026-12-08T18:30:00.000Z" })
  expect(legacyEvidenceHash(a)).toBe(legacyEvidenceHash({ createdAt: "2026-12-08T18:30:00.000Z" }))
})
it("normalizes Decimal through toJSON without exposing internal fields or losing precision", () => {
  const value = { amount: new Prisma.Decimal("9007199254740993.1200") }
  expect(canonicalEvidenceJson(value)).toBe('{"amount":"9007199254740993.12"}')
  expect(legacyEvidenceJson(value)).toBe('{"amount":"9007199254740993.12"}')
})
it("normalizes BigInt as decimal text in both versions without Number conversion", () => {
  const value = { amount: BigInt("9007199254740993123") }
  expect(canonicalEvidenceJson(value)).toBe('{"amount":"9007199254740993123"}')
  expect(legacyEvidenceJson(value)).toBe(canonicalEvidenceJson(value))
})
it("preserves null, omits object undefined and uses null for undefined array positions", () => {
  expect(canonicalEvidenceJson({ omitted: undefined, value: null, array: [undefined, null] })).toBe('{"array":[null,null],"value":null}')
  expect(() => canonicalEvidenceJson(undefined)).toThrow()
  expect(canonicalEvidenceHash({ value: null })).not.toBe(canonicalEvidenceHash({}))
})
it("preserves enum text and JSON array order while normalizing JSON object order", () => {
  expect(canonicalEvidenceHash({ status: "ACTIVE", json: { b: 2, a: [1, 2] } })).toBe(canonicalEvidenceHash({ json: { a: [1, 2], b: 2 }, status: "ACTIVE" }))
  expect(canonicalEvidenceHash([1, 2])).not.toBe(canonicalEvidenceHash([2, 1]))
})
it("sorts records by an explicit primary key without mutating the original collection", () => {
  const rows = [{ id: "b", value: 2 }, { id: "a", value: 1 }]
  expect(orderedEvidenceRows(rows, ["id"])).toEqual([...rows].reverse())
  expect(rows[0].id).toBe("b")
  expect(() => orderedEvidenceRows(rows, [])).toThrow()
  expect(() => orderedEvidenceRows([{ id: "a" }, { id: "a" }], ["id"])).toThrow()
  expect(() => orderedEvidenceRows([{}], ["id"])).toThrow()
})
it("supports composite keys and retains UTF-8 content without locale-dependent transformation", () => {
  expect(orderedEvidenceRows([{ tenant: "b", id: "á" }, { tenant: "a", id: "z" }], ["tenant", "id"])[0].tenant).toBe("a")
  expect(legacyEvidenceHash("Cuiabá")).toBe(createHash("sha256").update(JSON.stringify("Cuiabá"), "utf8").digest("hex"))
})
it("requires the specific historical v1 digest, never accepts a mismatched digest because v2 matches", () => {
  const row = [{ z: 1, a: 2 }], expected = legacyEvidenceHash(row)
  expect(compareHistoricalEvidence(row, expected)).toMatchObject({ matchesHistorical: true, expectedLegacyHash: expected })
  expect(compareHistoricalEvidence(row, canonicalEvidenceHash(row)).matchesHistorical).toBe(false)
  expect(compareHistoricalEvidence([{ z: 9, a: 2 }], expected).matchesHistorical).toBe(false)
  expect(() => compareHistoricalEvidence(row, "invalid")).toThrow()
})
