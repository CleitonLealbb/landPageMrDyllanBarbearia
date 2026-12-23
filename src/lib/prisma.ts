import { PrismaClient } from "@prisma/client"

// Query logging is opt-in for local diagnosis only. It is enabled exclusively
// when PRISMA_LOG_QUERIES is exactly "1" outside production builds and outside
// Vercel (preview/production). Only the SQL text with placeholders is written:
// parameters, datasource URL, credentials and personal data are never logged.
export const PRISMA_QUERY_LOG_FLAG = "PRISMA_LOG_QUERIES"

export function prismaQueryLoggingEnabled(env: NodeJS.ProcessEnv = process.env) {
  return env[PRISMA_QUERY_LOG_FLAG] === "1" && env.NODE_ENV !== "production" && !env.VERCEL && !env.VERCEL_ENV
}

function createPrismaClient(): PrismaClient {
  if (!prismaQueryLoggingEnabled()) return new PrismaClient({ log: [] })
  const client = new PrismaClient({ log: [{ emit: "event", level: "query" }] })
  client.$on("query", event => { console.debug(`prisma:query ${event.query}`) })
  return client as unknown as PrismaClient
}

const globalForPrisma = global as unknown as {
  prisma: PrismaClient
}

export const prisma = globalForPrisma.prisma || createPrismaClient()

if (process.env.NODE_ENV !== "production")
  globalForPrisma.prisma = prisma
