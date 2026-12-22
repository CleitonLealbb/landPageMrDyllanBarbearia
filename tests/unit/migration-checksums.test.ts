import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import manifest from "../fixtures/migration-head-blobs.json"
import { lineEnding, matchesPrismaChecksum, migrationFile, migrationNames, prismaChecksumCandidates, sha256 } from "../helpers/migration-checksums"

// Reference: SHA-256 of each migration blob in Git HEAD (not of the bytes a
// particular checkout produced). Windows autocrlf and Linux checkouts must pass.
const head = manifest as Record<string, { sha256: string; lineEnding: "LF" | "CRLF" }>

describe("Prisma 6.6 checksum compatibility helper", () => {
  const lf = "CREATE TABLE a (id INT);\nSELECT 1;\n"
  const crlf = lf.replaceAll("\n", "\r\n")
  it("accepts the raw script, CRLF -> LF and LF -> CRLF, like script_matches_checksum", () => {
    expect(prismaChecksumCandidates(lf)).toEqual([sha256(lf), sha256(lf), sha256(crlf)])
    expect(matchesPrismaChecksum(lf, sha256(crlf))).toBe(true)
    expect(matchesPrismaChecksum(crlf, sha256(lf))).toBe(true)
    expect(matchesPrismaChecksum(crlf, sha256(crlf))).toBe(true)
  })
  it("rejects content, trailing newline and BOM differences", () => {
    expect(matchesPrismaChecksum(lf.replace("1", "2"), sha256(lf))).toBe(false)
    expect(matchesPrismaChecksum(lf.trimEnd(), sha256(lf))).toBe(false)
    expect(matchesPrismaChecksum(`\uFEFF${lf}`, sha256(lf))).toBe(false)
  })
  it("resolves names and Windows/POSIX fixture paths to the same file", () => {
    const expected = migrationFile("0_init")
    expect(migrationFile("prisma\\migrations\\0_init\\migration.sql")).toBe(expected)
    expect(migrationFile("prisma/migrations/0_init/migration.sql")).toBe(expected)
    expect(() => migrationFile("prisma/migrations/0_init/other.sql")).toThrow()
  })
  it("classifies line endings without preferring LF or CRLF", () => {
    expect(lineEnding(Buffer.from(lf))).toBe("LF")
    expect(lineEnding(Buffer.from(crlf))).toBe("CRLF")
    expect(lineEnding(Buffer.from("a\r\nb\n"))).toBe("MIXED")
    expect(lineEnding(Buffer.from("a\rb"))).toBe("MIXED")
    expect(lineEnding(Buffer.from("a"))).toBe("NONE")
  })
})

describe("migrations versus Git HEAD blobs", () => {
  const names = migrationNames()
  it("covers exactly the 27 migration directories, including the latest cashback repair", () => {
    expect(names).toHaveLength(27)
    expect(Object.keys(head).sort()).toEqual(names)
    expect(names).toContain("20261204130000_cashback_sale_close_current_state")
  })
  it.each(names)("%s matches its HEAD blob under Prisma checksum rules", name => {
    expect(head[name], name).toBeDefined()
    expect(matchesPrismaChecksum(readFileSync(migrationFile(name), "utf8"), head[name].sha256), name).toBe(true)
  })
  it.each(names)("%s has uniform line endings", name => {
    const actual = lineEnding(readFileSync(migrationFile(name)))
    expect(["LF", "CRLF"], name).toContain(actual)
    expect(head[name].lineEnding, name).not.toBe("MIXED")
  })
  it.each(Object.entries(head).filter(([, entry]) => entry.lineEnding === "CRLF").map(([name]) => name))("%s is byte-identical (protected by -text)", name => {
    expect(sha256(readFileSync(migrationFile(name))), name).toBe(head[name].sha256)
  })
})
