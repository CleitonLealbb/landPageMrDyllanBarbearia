import { ZodError } from "zod"
import { unknownPostgresState } from "@/lib/checkout/errors"

export type ProfessionalStage = "authorize" | "parse_json" | "parse_form" | "parse_body" | "validate" | "service" | "transaction" | "authorize_transaction" | "resolve_identity" | "check_link" | "check_duplicate" | "check_global_identity" | "create_professional" | "serialize_response"
const fields = new Set(["name", "email", "role", "permissionLevel", "commission", "specialties", "photoUrl", "userId", "file", "photo"])
const kinds = new Set(["Error", "TypeError", "SyntaxError", "RangeError", "ZodError", "ProfessionalError", "PrismaClientKnownRequestError", "PrismaClientUnknownRequestError", "PrismaClientValidationError", "PrismaClientInitializationError", "PrismaClientRustPanicError"])
const record = (value: unknown): Record<string, unknown> | undefined => value !== null && typeof value === "object" ? value as Record<string, unknown> : undefined
const safeCode = (value: unknown, pattern: RegExp) => typeof value === "string" && pattern.test(value) ? value : null
export function professionalContentType(request: Request) {
  const value = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase()
  return value === "application/json" || value === "multipart/form-data" ? value : value ? "unsupported" : "missing"
}
// Temporary, server-side diagnostic. Shared across route/service wrappers so
// the first original failure is logged once, before any public error mapping.
export function professionalDiagnostic(contentType: ReturnType<typeof professionalContentType>) {
  let reported = false
  return async function step<T>(stage: ProfessionalStage, work: () => T | PromiseLike<T>): Promise<T> {
    try { return await work() } catch (error) {
      if (!reported) {
        reported = true
        try {
          const details = record(error), metaCode = safeCode(record(details?.meta)?.code, /^[0-9A-Z]{5}$/)
          const name = error instanceof Error ? kinds.has(error.constructor.name) ? error.constructor.name : error.name : "NonError"
          const invalidFields: unknown[] = error instanceof ZodError ? error.issues.map(issue => issue.path[0]) : Array.isArray(details?.fields) ? details.fields : []
          console.error("[professional-management-diagnostic]", JSON.stringify({
            stage, phase: stage.startsWith("parse_") ? "body_parse" : stage === "validate" ? "validation" : stage === "serialize_response" ? "presentation" : stage === "transaction" || stage === "authorize_transaction" ? "transaction" : "service",
            kind: kinds.has(name) ? name : error instanceof Error ? "Error" : "NonError",
            prismaCode: safeCode(details?.code, /^P\d{4}$/), sqlstate: metaCode ?? unknownPostgresState(error) ?? null, metaCode,
            invalidFields: [...new Set(invalidFields.filter((field): field is string => typeof field === "string" && fields.has(field)))].sort(),
            contentType,
          }))
        } catch { /* Diagnostics must never change the original result. */ }
      }
      throw error
    }
  }
}
export type ProfessionalDiagnostic = ReturnType<typeof professionalDiagnostic>
