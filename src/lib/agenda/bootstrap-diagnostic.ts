import { unknownPostgresState } from "@/lib/checkout/errors"

type Stage = "bootstrap" | "principal" | "range" | "professionals" | "services" | "packages" | "blocks" | "appointments" | "customers" | "availability.windows" | "availability.segments" | "location" | "presentation"
const kinds = new Set(["Error", "TypeError", "RangeError", "SyntaxError", "ZodError", "PrismaClientKnownRequestError", "PrismaClientUnknownRequestError", "PrismaClientValidationError", "PrismaClientInitializationError", "PrismaClientRustPanicError"])
const record = (value: unknown): Record<string, unknown> | undefined => value !== null && typeof value === "object" ? value as Record<string, unknown> : undefined
const code = (value: unknown, pattern: RegExp) => typeof value === "string" && pattern.test(value) ? value : null

// Temporary server-only instrumentation: one event per bootstrap invocation.
// Never inspect or forward messages, queries, arguments, IDs or stack traces.
export function bootstrapDiagnostic() {
  let reported = false
  return async function step<T>(stage: Stage, work: () => T | PromiseLike<T>): Promise<T> {
    try { return await work() } catch (error) {
      if (!reported) {
        reported = true
        try {
          const details = record(error), metaCode = code(record(details?.meta)?.code, /^[0-9A-Z]{5}$/)
          console.error("[agenda-bootstrap-diagnostic]", JSON.stringify({
            stage,
            kind: error instanceof Error ? kinds.has(error.name) ? error.name : "Error" : "NonError",
            prismaCode: code(details?.code, /^P\d{4}$/),
            sqlstate: metaCode ?? unknownPostgresState(error) ?? null,
            metaCode,
          }))
        } catch { /* Logging must never replace the original failure. */ }
      }
      throw error
    }
  }
}
