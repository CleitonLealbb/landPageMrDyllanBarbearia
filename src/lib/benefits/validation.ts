import { z } from "zod"
import { identifier, MAX_CENTS } from "@/lib/checkout/validation"

export const defaults = { basisPoints: 300, maximumUseBasisPoints: 5000, minimumPurchaseCents: 3000, validityDays: 90, scope: "BOTH" as const, targets: [], usageScope: "ALL" as const, usageTargets: [] }
export const target = z.object({ kind: z.enum(["SERVICE", "PACKAGE", "PRODUCT"]), catalogId: identifier, mode: z.enum(["INCLUDE", "EXCLUDE"]) }).strict()
export const usageTarget = target.omit({ mode: true })
const policyConfiguration = z.object({
  basisPoints: z.number().int().min(0).max(10000),
  maximumUseBasisPoints: z.number().int().min(0).max(10000),
  minimumPurchaseCents: z.number().int().min(0).max(MAX_CENTS),
  validityDays: z.number().int().min(1).max(3650),
  scope: z.enum(["SERVICES", "PRODUCTS", "BOTH"]),
  targets: z.array(target).max(100),
  usageScope: z.enum(["ALL", "SERVICES", "PRODUCTS", "SELECTED"]).nullable().default(null),
  usageTargets: z.array(usageTarget).max(100).default([]),
}).strict().superRefine((p, ctx) => {
  const ids = new Set<string>()
  for (const t of p.targets) {
    const key = `${t.kind}:${t.catalogId}`
    if (ids.has(key) || p.scope === "SERVICES" && t.kind === "PRODUCT" || p.scope === "PRODUCTS" && t.kind !== "PRODUCT") ctx.addIssue({ code: "custom", message: "Item duplicado ou fora da abrangência." })
    ids.add(key)
  }
  const allowed = new Set<string>()
  for (const item of p.usageTargets) {
    const key = `${item.kind}:${item.catalogId}`
    if (allowed.has(key)) ctx.addIssue({ code: "custom", path: ["usageTargets"], message: "Item permitido duplicado." })
    allowed.add(key)
  }
  if (p.usageScope === "SELECTED" && !p.usageTargets.length) ctx.addIssue({ code: "custom", path: ["usageTargets"], message: "Selecione ao menos um item permitido." })
  if (p.usageScope !== "SELECTED" && p.usageTargets.length) ctx.addIssue({ code: "custom", path: ["usageTargets"], message: "Itens permitidos exigem a abrangência selecionada." })
})
export const policyInput = policyConfiguration.safeExtend({ reason: z.string().trim().min(1).max(500) }).refine(p => p.usageScope !== null, { path: ["usageScope"], message: "Configure a abrangência de utilização da nova revisão." })
// Replay-only legacy request shape: retain the exact old request hash, without
// inserting defaults for newly introduced fields into an already saved intent.
export const legacyPolicyInput = z.object({ basisPoints: policyConfiguration.shape.basisPoints, maximumUseBasisPoints: policyConfiguration.shape.maximumUseBasisPoints, minimumPurchaseCents: policyConfiguration.shape.minimumPurchaseCents, validityDays: policyConfiguration.shape.validityDays, scope: policyConfiguration.shape.scope, targets: policyConfiguration.shape.targets, reason: z.string().trim().min(1).max(500) }).strict()
export const simulationPolicyInput = policyConfiguration.safeExtend({ reason: z.string().trim().max(500).optional().default("") })
export const publishInput = z.object({ expectedPublishedRevision: z.number().int().min(0).max(MAX_CENTS) }).strict()
export const grantInput = z.object({ amountCents: z.number().int().min(1).max(MAX_CENTS), validityDays: z.number().int().min(1).max(3650), reason: z.string().trim().min(1).max(500) }).strict()
export const previewInput = z.object({ policy: simulationPolicyInput, lines: z.array(z.object({ kind: z.enum(["SERVICE", "PACKAGE", "PRODUCT"]), catalogId: identifier, amountCents: z.number().int().min(0).max(MAX_CENTS) }).strict()).max(100), availableCents: z.number().int().min(0).max(MAX_CENTS).default(0), hypothesis: z.object({ kind: z.enum(["SERVICE", "PRODUCT"]), amountCents: z.number().int().min(0).max(MAX_CENTS) }).strict().optional() }).strict().refine(p => !p.hypothesis || p.lines.length === 0, { message: "Use itens ou hipótese, não ambos." })
export const pageInput = z.object({ page: z.coerce.number().int().min(1).max(100000).default(1), pageSize: z.coerce.number().int().min(1).max(50).default(20) }).strict()
export type PolicyInput = z.infer<typeof policyInput>
