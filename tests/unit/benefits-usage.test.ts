import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, expect, it } from "vitest"
import { createHash } from "node:crypto"
import { simulate, usageAllowed, validityPreview } from "@/lib/benefits/calculations"
import { policyInput, simulationPolicyInput } from "@/lib/benefits/validation"
import { initialRevision, policySummary, revisionForm, suggestedForm, usageSummary, validateForm, validityText } from "@/features/benefits/policy-form"
import { PolicyUsage } from "@/features/benefits/components/policy-usage"
import { api, db, input, now, owner, policy, setupBenefits } from "../setup/benefits"
import { ruleSnapshot } from "@/lib/benefits/services"
import { canonical } from "@/lib/benefits/transaction"
beforeEach(setupBenefits)
const configuration = () => policyInput.parse(input())
it("validity is measured from each grant, rendered in tenant timezone without browser date drift", () => {
  const v = validityPreview(Date.parse("2026-11-27T12:00:00Z"), 90, "America/Sao_Paulo")
  expect(v.expiresAt).toBe("2027-02-25T12:00:00.000Z")
  expect(validityText(v)).toBe("Crédito gerado em 27/11/2026 e válido até 25/02/2027.")
  expect(validityText(validityPreview(Date.parse("2026-11-28T01:00:00Z"), 1, "America/Sao_Paulo"))).toBe("Crédito gerado em 27/11/2026 e válido até 28/11/2026.")
})
it("server preview uses its injected clock and the tenant timezone without writes", async () => {
  const result = await api.preview(owner, { policy: { ...input(), reason: "" }, lines: [{ kind: "SERVICE", catalogId: "service", amountCents: 10000 }] })
  expect(result.validity).toEqual(validityPreview(now, 90, "America/Cuiaba"))
  expect(db.cashbackLot.create).not.toHaveBeenCalled()
})
it.each(["ALL", "SERVICES", "PRODUCTS", "SELECTED"] as const)("usage scope %s has an explicit independent result", usageScope => {
  const p = { ...configuration(), usageScope, usageTargets: usageScope === "SELECTED" ? [{ kind: "SERVICE" as const, catalogId: "s" }] : [] }
  expect(usageAllowed(p, "SERVICE", "s")).toBe(usageScope !== "PRODUCTS")
  expect(usageAllowed(p, "PRODUCT", "p")).toBe(["ALL", "PRODUCTS"].includes(usageScope))
})
it("disallowed usage does not erase generation, and generation exclusions do not restrict independent usage", () => {
  const lines = [{ kind: "SERVICE" as const, catalogId: "s", amountCents: 10000 }]
  expect(simulate({ ...configuration(), usageScope: "PRODUCTS" }, lines, 5000)).toMatchObject({ cashbackCents: 300, maximumUseCents: 0, itemPermissions: [{ usageAllowed: false }] })
  expect(simulate({ ...configuration(), targets: [{ kind: "SERVICE", catalogId: "s", mode: "EXCLUDE" }] }, lines, 5000)).toMatchObject({ cashbackCents: 0, maximumUseCents: 5000 })
})
it("selected mixed services/products persist typed tenant-safe references and reject empty or duplicate selection", async () => {
  const targets = [{ kind: "SERVICE", catalogId: "service" }, { kind: "PRODUCT", catalogId: "product" }]
  expect(policyInput.safeParse({ ...input(), usageScope: "SELECTED", usageTargets: [] }).success).toBe(false)
  expect(policyInput.safeParse({ ...input(), usageScope: "SELECTED", usageTargets: [targets[0], targets[0]] }).success).toBe(false)
  db.cashbackPolicyRevision.findFirst.mockResolvedValueOnce({ revision: 1 }).mockResolvedValueOnce({ ...policy(), revision: 2, publishedAt: null })
  await api.createPolicy(owner, "mixed-usage", { ...input(), usageScope: "SELECTED", usageTargets: targets })
  expect(db.cashbackUsageTarget.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ barbershopId: "shop", serviceId: "service", productId: null }), expect.objectContaining({ barbershopId: "shop", serviceId: null, productId: "product" })] })
})
it("nonexistent, inactive or cross-tenant permitted IDs cannot be saved", async () => {
  db.product.findMany.mockResolvedValueOnce([])
  await expect(api.createPolicy(owner, "foreign-usage", { ...input(), usageScope: "SELECTED", usageTargets: [{ kind: "PRODUCT", catalogId: "foreign" }] })).rejects.toMatchObject({ status: 400 })
  expect(db.cashbackPolicyRevision.create).not.toHaveBeenCalled()
  expect(db.product.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ barbershopId: "shop", id: { in: ["foreign"] }, status: "ACTIVE" }) }))
})
it("new snapshots contain usage version 2, legacy snapshots retain exactly their original keys", () => {
  const p = policy(), legacy = { ...p, usageScope: null, usageTargets: [] }
  const previous = ruleSnapshot(legacy)
  expect(previous).not.toHaveProperty("usageScope"); expect(previous).not.toHaveProperty("ruleVersion")
  expect(ruleSnapshot(p)).toMatchObject({ ruleVersion: 2, scopePurpose: "GENERATION", usageScope: "ALL", usageTargets: [] })
  ruleSnapshot({ ...p, validityDays: 30 })
  expect(previous.validityDays).toBe(90); expect(p.validityDays).toBe(90)
})
it("publishing a different validity never updates existing lots, their dates or snapshots", async () => {
  const draft = { ...policy(), id: "new", revision: 2, validityDays: 30, publishedAt: null }
  db.cashbackPolicyRevision.findFirst.mockResolvedValueOnce(policy()).mockResolvedValueOnce(draft)
  db.cashbackPolicyRevision.update.mockResolvedValueOnce({ ...draft, publishedAt: new Date(now) })
  await api.publish(owner, "new-validity", "new", { expectedPublishedRevision: 1 })
  expect(db.cashbackLot.update).not.toHaveBeenCalled(); expect(db.cashbackEntry.create).not.toHaveBeenCalled()
})
it("legacy shared calculation is preserved in preview, but new revisions require explicit usage", () => {
  const p = { ...configuration(), usageScope: null, scope: "PRODUCTS" as const }
  expect(simulationPolicyInput.safeParse(p).success).toBe(true)
  expect(policyInput.safeParse(p).success).toBe(false)
  expect(simulate(p, [{ kind: "SERVICE", catalogId: "s", amountCents: 10000 }], 5000)).toMatchObject({ cashbackCents: 0, maximumUseCents: 0, usageRule: "LEGACY_SHARED" })
  const legacy = { ...policy(), usageScope: null, createdAt: new Date(now).toISOString(), publishedAt: new Date(now).toISOString() }
  expect(revisionForm(legacy).usageMode).toBe("LEGACY")
  expect(initialRevision({ current: legacy, revisions: [legacy] })).toBe(legacy)
})
it("legacy idempotent creation replays its original response, but cannot create a new shared revision", async () => {
  const { usageScope: _scope, usageTargets: _targets, ...legacy } = configuration(); void _scope; void _targets
  const hash = createHash("sha256").update(canonical({ operation: "cashback.policy.create", payload: legacy, userId: "owner" })).digest("hex")
  db.checkoutIdempotency.findUnique.mockResolvedValueOnce({ requestHash: hash, responseStatus: 201, result: { id: "historic", scope: "BOTH" } })
  expect(await api.createPolicy(owner, "historic-create", legacy)).toEqual({ status: 201, body: { id: "historic", scope: "BOTH" } })
  expect(db.cashbackPolicyRevision.create).not.toHaveBeenCalled()
  await expect(api.createPolicy(owner, "new-legacy", legacy)).rejects.toMatchObject({ status: 409 })
  expect(db.cashbackPolicyRevision.create).not.toHaveBeenCalled()
})
it("selected section opens only for SELECTED, separates types, shows SKU/name, count and removal", () => {
  const form = { ...suggestedForm(), usageMode: "SELECTED" as const, usageTargets: [{ kind: "PRODUCT" as const, catalogId: "p" }] }
  const catalog = [{ id: "s", name: "Corte", kind: "SERVICE" as const }, { id: "p", name: "Pomada", kind: "PRODUCT" as const, sku: "POM-01" }]
  const html = renderToStaticMarkup(createElement(PolicyUsage, { form, catalog, errors: {}, busy: false, change: () => {}, blur: () => {} }))
  expect(html).toContain("Itens permitidos"); expect(html).toContain("1 item selecionado"); expect(html).toContain("POM-01"); expect(html).toContain("Pomada"); expect(html).toContain("Pesquisar serviços permitidos"); expect(html).toContain("Pesquisar produtos permitidos"); expect(html).toContain("Remover Pomada")
  const all = renderToStaticMarkup(createElement(PolicyUsage, { form: suggestedForm(), catalog, errors: {}, busy: false, change: () => {}, blur: () => {} }))
  expect(all).not.toContain("<fieldset")
  expect(validateForm({ ...form, usageTargets: [] }, "save").errors.usageTargets).toBeDefined()
})
it("dynamic summary describes independent limits and selected counts", () => {
  expect(policySummary(suggestedForm()).replace(/\u00a0/g, " ")).toContain("3% de cashback em compras a partir de R$ 30,00")
  expect(policySummary(suggestedForm())).toContain("90 dias")
  expect(usageSummary({ ...suggestedForm(), usageMode: "SELECTED", usageTargets: [{ kind: "SERVICE", catalogId: "1" }, { kind: "SERVICE", catalogId: "2" }, { kind: "SERVICE", catalogId: "3" }, { kind: "PRODUCT", catalogId: "4" }, { kind: "PRODUCT", catalogId: "5" }] })).toBe("Utilizável em 3 serviços e 2 produtos selecionados.")
})
