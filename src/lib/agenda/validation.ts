import { z } from "zod"
import { identifier } from "@/lib/checkout/validation"
export const reason = z.string().trim().min(1).max(500)
export const version = z.number().int().min(0).max(2147483647)
export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value)
export const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
const when = { date, time, offsetMinutes: z.number().int().min(-1440).max(1440).optional() }
const walkIn = z.object({ kind: z.literal("WALK_IN"), name: z.string().trim().min(1).max(200), phone: z.string().trim().min(5).max(40).optional(), email: z.email().max(100).optional() }).strict().superRefine((value, ctx) => {
  if ([value.phone, value.email].filter(Boolean).join(" · ").length > 100) ctx.addIssue({ code: "custom", message: "Contato combinado excede 100 caracteres.", path: ["email"] })
})
const customer = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("REGISTERED"), id: identifier }).strict(),
  // Optional contacts become the dedicated text snapshot, never a global
  // CustomerAccount or an invented metadata-based customer model.
  walkIn,
])
const items = z.array(z.object({ kind: z.enum(["SERVICE", "PACKAGE"]), catalogId: identifier, quantity: z.number().int().min(1).max(100) }).strict()).min(1).max(50)
const adjustment = z.object({ minutes: z.number().int().min(1).max(1440), reason }).strict().nullable().optional()
const overlapFields = { allowOverlap: z.literal(true).optional(), overlapToken: z.string().regex(/^[a-f0-9]{64}$/).optional(), overlapReason: reason.optional() }
export const createSchema = z.object({ ...when, ...overlapFields, professionalId: identifier, customer, items, origin: z.enum(["ADMIN", "WALK_IN"]).default("ADMIN"), expectedVersion: z.literal(0), adjustment, notes: z.string().trim().max(1000).optional() }).strict()
export const editSchema = createSchema.omit({ origin: true, expectedVersion: true }).extend({ expectedVersion: version, reason: z.string().trim().max(500).optional() }).strict()
export const transitionSchema = z.object({ expectedVersion: version }).strict()
export const closeSchema = transitionSchema.extend({ reason }).strict()
export const blockSchema = z.object({ professionalId: identifier, ...when, endDate: date, endTime: time, endOffsetMinutes: z.number().int().min(-1440).max(1440).optional(), blockReason: z.enum(["LUNCH", "ABSENCE", "PERSONAL", "MAINTENANCE", "MANUAL", "OTHER"]), reason: reason.optional(), expectedVersion: z.literal(0) }).strict()
export const querySchema = z.object({ from: date, to: date, professionalId: identifier.optional(), status: z.enum(["SCHEDULED", "CONFIRMED", "IN_PROGRESS", "COMPLETED", "CANCELED", "NO_SHOW"]).optional(), page: z.coerce.number().int().min(1).max(10000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(50) }).strict()
export type CreateInput = z.infer<typeof createSchema>
export type EditInput = z.infer<typeof editSchema>
export type BlockInput = z.infer<typeof blockSchema>
export type ListInput = z.infer<typeof querySchema>
const previewSelection = createSchema.pick({ professionalId: true, date: true, time: true, offsetMinutes: true, customer: true, items: true, allowOverlap: true, overlapToken: true, overlapReason: true })
export const previewSchema = z.discriminatedUnion("mode", [
  previewSelection.extend({ mode: z.literal("CREATE") }).strict(),
  previewSelection.extend({ mode: z.literal("EDIT"), appointmentId: identifier, expectedVersion: version }).strict(),
])
export type PreviewInput = z.infer<typeof previewSchema>
