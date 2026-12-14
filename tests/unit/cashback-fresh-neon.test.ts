import { describe, expect, it } from "vitest"
import { assertEmpty, target } from "../../scripts/cashback-fresh-neon.mjs"

const host = "ep-test-fresh-ab123.sa-east-1.aws.neon.tech"
const environment = () => ({ CASHBACK_FRESH_NEON_EXPECTED_HOST: host, CASHBACK_FRESH_NEON_CONFIRM: "FRESH_DISPOSABLE_NEON", CASHBACK_FRESH_NEON_EXPECTED_DATABASE: "cashback_fase2_validation", DATABASE_URL: `postgresql://fixture:fixture@${host}/cashback_fase2_validation?sslmode=require&schema=public` })
describe("Fresh Neon guards without connections", () => {
  it("accepts only the explicitly confirmed host, database and public schema", () => {
    expect(target(environment())).toMatchObject({ host, database: "cashback_fase2_validation", schema: "public" })
  })
  it.each(["localhost", "127.0.0.1", "::1", "192.168.1.1", "10.0.0.1", "other.example", "ep-fixture.neon.tech.example", "EP-test-fresh-ab123.sa-east-1.aws.neon.tech"])("refuses forbidden or noncanonical host %s", forbidden => {
    expect(() => target({ ...environment(), CASHBACK_FRESH_NEON_EXPECTED_HOST: forbidden })).toThrow("HOST_NOT_ALLOWED")
  })
  it("requires URL from environment and an independent exact host confirmation", () => {
    expect(() => target({ ...environment(), DATABASE_URL: undefined })).toThrow("DATABASE_URL_MISSING")
    expect(() => target({ ...environment(), CASHBACK_FRESH_NEON_CONFIRM: undefined })).toThrow("CONFIRMATION_REQUIRED")
    expect(() => target({ ...environment(), CASHBACK_FRESH_NEON_EXPECTED_HOST: undefined })).toThrow("HOST_NOT_ALLOWED")
    expect(() => target({ ...environment(), CASHBACK_FRESH_NEON_EXPECTED_DATABASE: undefined })).toThrow("DATABASE_NOT_CONFIRMED")
    expect(() => target({ ...environment(), DATABASE_URL: environment().DATABASE_URL.replace(host, "ep-other-ab123.sa-east-1.aws.neon.tech") })).toThrow("TARGET_MISMATCH")
  })
  it.each(["?sslmode=require&schema=private", "?sslmode=require&options=x", "?sslmode=require&schema=public&schema=private", "?schema=public"])("refuses unsafe connection parameters %s", query => {
    expect(() => target({ ...environment(), DATABASE_URL: environment().DATABASE_URL.split("?")[0] + query })).toThrow()
  })
  it("requires matching database name", () => {
    expect(() => target({ ...environment(), DATABASE_URL: environment().DATABASE_URL.replace("/cashback_fase2_validation", "/different") })).toThrow("DATABASE_MISMATCH")
  })
  it.each(["neondb", "postgres", "template0", "different"])("refuses other expected databases: %s", database => {
    expect(() => target({ ...environment(), CASHBACK_FRESH_NEON_EXPECTED_DATABASE: database })).toThrow("DATABASE_NOT_CONFIRMED")
  })
  it.each(["ep-fixture-ab123.c-2.sa-east-1.aws.neon.tech", "ep-fixture-ab123.eastus2.azure.neon.tech"])("accepts confirmed routing/provider labels: %s", endpoint => {
    expect(target({ ...environment(), CASHBACK_FRESH_NEON_EXPECTED_HOST: endpoint, DATABASE_URL: environment().DATABASE_URL.replace(host, endpoint) }).host).toBe(endpoint)
  })
  it.each(["ep-crimson-lake-acey2nro.sa-east-1.aws.neon.tech", "ep-crimson-lake-acey2nro-pooler.sa-east-1.aws.neon.tech"])("allows only the validation database on the confirmed shared endpoint %s", endpoint => {
    const shared = { ...environment(), CASHBACK_FRESH_NEON_EXPECTED_HOST: endpoint, DATABASE_URL: environment().DATABASE_URL.replace(host, endpoint) }
    expect(target(shared)).toMatchObject({ host: endpoint, database: "cashback_fase2_validation" })
    expect(() => target({ ...shared, DATABASE_URL: shared.DATABASE_URL.replace("/cashback_fase2_validation", "/neondb") })).toThrow("FORBIDDEN_HOST_DATABASE_PAIR")
    expect(() => target({ ...shared, DATABASE_URL: shared.DATABASE_URL.replace("/cashback_fase2_validation", "/postgres") })).toThrow("DATABASE_MISMATCH")
    expect(() => target({ ...shared, CASHBACK_FRESH_NEON_CONFIRM: undefined })).toThrow("CONFIRMATION_REQUIRED")
  })
  it("old variable names cannot bypass the required explicit confirmation", () => {
    expect(() => target({ DATABASE_URL: environment().DATABASE_URL, CASHBACK_FRESH_NEON_HOST: host, CASHBACK_FRESH_NEON_CONFIRMED_HOST: host, CASHBACK_FRESH_NEON_DATABASE: "cashback_fase2_validation" })).toThrow("HOST_NOT_ALLOWED")
    expect(() => target({ ...environment(), CASHBACK_FRESH_NEON_CONFIRM: "true" })).toThrow("CONFIRMATION_REQUIRED")
  })
  it("accepts an empty catalog without migrations", () => {
    expect(() => assertEmpty({ migrationsPresent: false, relations: 0, functions: 0, types: 0 })).not.toThrow()
  })
  it("refuses even an empty migration table", () => {
    expect(() => assertEmpty({ migrationsPresent: true, relations: 1, functions: 0, types: 0 })).toThrow("PREEXISTING_MIGRATION_TABLE")
  })
  it.each(["relations", "functions", "types"])("refuses preexisting application %s", field => {
    expect(() => assertEmpty({ migrationsPresent: false, relations: 0, functions: 0, types: 0, [field]: 1 })).toThrow("DATABASE_NOT_EMPTY")
  })
})
