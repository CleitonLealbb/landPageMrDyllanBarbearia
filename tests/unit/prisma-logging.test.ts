import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// tests/setup/env.ts replaces the singleton globally; this suite loads the real
// module against a fake PrismaClient to observe only the constructor options.
vi.unmock("@/lib/prisma")
const { constructed, handlers } = vi.hoisted(() => ({ constructed: [] as unknown[], handlers: [] as { event: string; handler: (event: Record<string, unknown>) => void }[] }))
vi.mock("@prisma/client", () => ({
  PrismaClient: class {
    constructor(options: unknown) { constructed.push(options) }
    $on(event: string, handler: (event: Record<string, unknown>) => void) { handlers.push({ event, handler }) }
  },
}))

const keys = ["PRISMA_LOG_QUERIES", "NODE_ENV", "VERCEL", "VERCEL_ENV"] as const
const env = process.env as Record<string, string | undefined>
const saved = Object.fromEntries(keys.map(key => [key, env[key]]))
async function load(values: Partial<Record<(typeof keys)[number], string>>) {
  for (const key of keys) { if (values[key] === undefined) delete env[key]; else env[key] = values[key] }
  delete (globalThis as { prisma?: unknown }).prisma
  vi.resetModules()
  return import("@/lib/prisma")
}
beforeEach(() => { constructed.length = 0; handlers.length = 0 })
afterEach(() => {
  for (const key of keys) { if (saved[key] === undefined) delete env[key]; else env[key] = saved[key] }
  delete (globalThis as { prisma?: unknown }).prisma
  vi.restoreAllMocks()
})

describe("Prisma query logging", () => {
  it("logs no query by default", async () => {
    await load({ NODE_ENV: "development" })
    expect(constructed).toEqual([{ log: [] }])
    expect(handlers).toEqual([])
  })
  it.each([
    ["production build", { PRISMA_LOG_QUERIES: "1", NODE_ENV: "production" }],
    ["Vercel preview", { PRISMA_LOG_QUERIES: "1", NODE_ENV: "development", VERCEL: "1", VERCEL_ENV: "preview" }],
    ["Vercel production", { PRISMA_LOG_QUERIES: "1", NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "production" }],
    ["Vercel env without VERCEL flag", { PRISMA_LOG_QUERIES: "1", NODE_ENV: "development", VERCEL_ENV: "preview" }],
    ["non-exact flag value", { PRISMA_LOG_QUERIES: "true", NODE_ENV: "development" }],
  ] as const)("ignores the flag in %s", async (_case, values) => {
    const loaded = await load(values)
    expect(constructed).toEqual([{ log: [] }])
    expect(handlers).toEqual([])
    expect(loaded.prismaQueryLoggingEnabled()).toBe(false)
  })
  it("local flag enables only query events, writing SQL text without parameters or connection data", async () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => undefined)
    const loaded = await load({ PRISMA_LOG_QUERIES: "1", NODE_ENV: "development" })
    expect(loaded.prismaQueryLoggingEnabled()).toBe(true)
    expect(constructed).toEqual([{ log: [{ emit: "event", level: "query" }] }])
    expect(handlers.map(h => h.event)).toEqual(["query"])
    handlers[0].handler({ query: 'SELECT "id" FROM "BarbershopCustomer" WHERE "cpf" = $1', params: '["52998224725"]', duration: 3, target: "postgresql://user:secret@host/db" })
    expect(debug).toHaveBeenCalledOnce()
    const line = String(debug.mock.calls[0][0])
    expect(line).toBe('prisma:query SELECT "id" FROM "BarbershopCustomer" WHERE "cpf" = $1')
    expect(line).not.toMatch(/52998224725|secret|postgresql:\/\//)
  })
})
