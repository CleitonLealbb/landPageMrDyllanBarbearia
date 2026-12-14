import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"
import { initialRevision, revisionForm, simulationFingerprint, suggestedForm, validateForm, visibleErrors } from "@/features/benefits/policy-form"
import { PolicyConfiguration } from "@/features/benefits/components/policy-fields"
import { PolicySimulation } from "@/features/benefits/components/policy-simulation"
import { policyInput, previewInput } from "@/lib/benefits/validation"
import { policy } from "../setup/benefits"
const revision = (revision = 1, published = false) => ({ ...policy(), id: `policy-${revision}`, revision, basisPoints: 700, maximumUseBasisPoints: 2500, minimumPurchaseCents: 4200, validityDays: 40, reason: "Rascunho preservado", targets: [], createdAt: "2026-11-27T12:00:00Z", publishedAt: published ? "2026-11-27T12:00:00Z" : null })
it.each([false, true])("preserves the owner's 365 days and 100% from a saved revision (published=%s)", published => {
  const saved = { ...revision(2, published), validityDays: 365, maximumUseBasisPoints: 10000 }
  const form = revisionForm(saved)
  expect(form).toMatchObject({ days: "365", cap: "100,00" })
  expect(validateForm(form, "preview").payload).toMatchObject({ validityDays: 365, maximumUseBasisPoints: 10000 })
})
it("suggestions are exact and no validation errors are visible before interaction", () => {
  const form = suggestedForm()
  expect(form).toMatchObject({ percent: "3,00", cap: "50,00", minimum: "30,00", days: "90", scope: "BOTH", example: "100,00", available: "50,00", reason: "" })
  expect(initialRevision({ current: null, revisions: [] })).toBeNull()
  const errors = visibleErrors(validateForm(form, "save").errors, {}, false)
  expect(errors).toEqual({})
  const html = renderToStaticMarkup(createElement(PolicyConfiguration, { form, errors, busy: false, change: () => {}, blur: () => {} }))
  expect(html).not.toContain('aria-invalid="true"'); expect(html).not.toContain('role="alert"'); expect(html).not.toContain("Parâmetros inválidos")
  expect(html).toContain("Motivo da configuração *"); expect(html).toContain("Ex.: configuração inicial do programa de cashback")
})
it.each(["3", "3,0", "3,00"])("pt-BR percentage %s converts to 300 basis points", percent => {
  expect(validateForm({ ...suggestedForm(), percent }, "preview")).toMatchObject({ valid: true, payload: { basisPoints: 300 } })
})
it.each(["30", "30,00"])("pt-BR money %s converts to 3000 cents", minimum => expect(validateForm({ ...suggestedForm(), minimum }, "preview").payload.minimumPurchaseCents).toBe(3000))
it("simulation accepts empty or absent reason, save never does", () => {
  const form = suggestedForm(), preview = validateForm(form, "preview")
  expect(preview.valid).toBe(true)
  expect(previewInput.safeParse({ policy: preview.payload, lines: [], hypothesis: { kind: "SERVICE", amountCents: 10000 } }).success).toBe(true)
  const { reason: _reason, ...withoutReason } = preview.payload; void _reason
  expect(previewInput.safeParse({ policy: withoutReason, lines: [] }).success).toBe(true)
  expect(validateForm(form, "save").errors.reason).toContain("motivo")
  expect(policyInput.safeParse({ ...preview.payload, reason: "   " }).success).toBe(false)
  expect(validateForm({ ...form, reason: "Configuração inicial" }, "save").valid).toBe(true)
})
it.each([{ percent: "100,01" }, { percent: "-1" }, { cap: "101" }, { minimum: "-0,01" }, { days: "1,5" }, { days: "0" }, { days: "" }])("invalid field is identified locally %j", change => {
  const result = validateForm({ ...suggestedForm(), ...change }, "preview")
  expect(result.valid).toBe(false); expect(Object.keys(result.errors)).toEqual(Object.keys(change))
})
it("field errors appear on blur or attempted action and are associated to inputs", () => {
  const form = { ...suggestedForm(), percent: "101" }, errors = validateForm(form, "preview").errors
  expect(visibleErrors(errors, {}, false)).toEqual({})
  expect(visibleErrors(errors, { percent: true }, false)).toEqual(errors)
  const html = renderToStaticMarkup(createElement(PolicyConfiguration, { form, errors: visibleErrors(errors, {}, true), busy: false, change: () => {}, blur: () => {} }))
  expect(html).toContain('aria-describedby="benefits-percent-error"'); expect(html).toContain('id="benefits-percent-error"'); expect(html).toContain("entre 0 e 100%")
})
it("saved draft wins over suggestions and its values and reason are preserved", () => {
  const saved = revision(3), current = revision(1, true), old = revision(0)
  expect(initialRevision({ current, revisions: [old, current, saved] })).toBe(saved)
  expect(revisionForm(saved)).toMatchObject({ percent: "7,00", cap: "25,00", minimum: "42,00", days: "40", reason: "Rascunho preservado" })
  expect(initialRevision({ current, revisions: [old, current] })).toBe(current)
  expect(revisionForm(current).reason).toBe("")
  expect(current.reason).toBe("Rascunho preservado")
})
it("adding mandatory reason after simulation does not invalidate the financial preview", () => {
  const form = suggestedForm()
  expect(simulationFingerprint({ ...form, reason: "Configuração inicial" })).toBe(simulationFingerprint(form))
  expect(simulationFingerprint({ ...form, percent: "4" })).not.toBe(simulationFingerprint(form))
})
it("simulation renders human amounts and keeps failures within its own block", () => {
  const props = { form: suggestedForm(), errors: {}, busy: false, change: () => {}, blur: () => {}, catalog: [], onPreview: vi.fn(), result: { eligibleCents: 10000, generationEligibleCents: 10000, usageEligibleCents: 10000, usageRule: "INDEPENDENT", itemPermissions: [{ kind: "SERVICE" as const, catalogId: "s", usageAllowed: true }], validity: { grantedAt: "2026-11-27T12:00:00Z", expiresAt: "2027-02-25T12:00:00Z", validityDays: 90, timezone: "America/Sao_Paulo" }, cashbackCents: 300, maximumUseCents: 5000, warnings: [], informationalOnly: true, checkoutEnabled: false } }
  const html = renderToStaticMarkup(createElement(PolicySimulation, { ...props, error: "" })).replace(/\u00a0/g, " ")
  expect(html).toContain("Nesta venda de R$ 100,00"); expect(html).toContain("receberá R$ 3,00"); expect(html).toContain("até R$ 50,00")
  expect(html).toContain("não a porcentagem do saldo disponível")
  expect(html).toContain("não gera troco")
  const failed = renderToStaticMarkup(createElement(PolicySimulation, { ...props, result: null, error: "Serviço temporariamente indisponível." }))
  expect(failed.indexOf('role="alert"')).toBeGreaterThan(failed.indexOf("Simulação informativa"))
  expect(failed).toContain("Serviço temporariamente indisponível.")
})
