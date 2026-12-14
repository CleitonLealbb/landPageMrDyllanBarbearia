import { defaults, type PolicyInput } from "@/lib/benefits/validation"
import { decimalText, decimalUnits, money, type PolicyResponse } from "./api"
export type Revision = PolicyResponse["revisions"][number]
export type PolicyForm = { percent: string; cap: string; minimum: string; days: string; reason: string; scope: PolicyInput["scope"]; targets: PolicyInput["targets"]; usageMode: NonNullable<PolicyInput["usageScope"]> | "LEGACY"; usageTargets: PolicyInput["usageTargets"]; example: string; available: string; item: string }
export type Field = keyof PolicyForm
export type FormErrors = Partial<Record<Field, string>>
export const fieldLabels: Record<Field, string> = { percent: "Cashback", cap: "Utilização máxima", minimum: "Compra mínima", days: "Validade do crédito", reason: "Motivo da configuração", scope: "Elegibilidade de geração", targets: "Itens de geração", usageMode: "Abrangência de utilização", usageTargets: "Itens permitidos", example: "Valor da simulação", available: "Saldo anterior", item: "Item da simulação" }
export function suggestedForm(): PolicyForm { return { percent: decimalText(defaults.basisPoints), cap: decimalText(defaults.maximumUseBasisPoints), minimum: decimalText(defaults.minimumPurchaseCents), days: String(defaults.validityDays), scope: defaults.scope, targets: [], usageMode: "ALL", usageTargets: [], reason: "", example: "100,00", available: "50,00", item: "" } }
export function revisionForm(p: Revision, draft = !p.publishedAt): PolicyForm { return { ...suggestedForm(), percent: decimalText(p.basisPoints), cap: decimalText(p.maximumUseBasisPoints), minimum: decimalText(p.minimumPurchaseCents), days: String(p.validityDays), scope: p.scope, targets: p.targets.map(t => ({ ...t })), usageMode: p.usageScope ?? "LEGACY", usageTargets: (p.usageTargets ?? []).map(t => ({ ...t })), reason: draft ? p.reason : "" } }
export function initialRevision(data: Pick<PolicyResponse, "current" | "revisions">) { return [...data.revisions].filter(p => !p.publishedAt && p.revision > (data.current?.revision ?? 0)).sort((a, b) => b.revision - a.revision || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))[0] ?? data.current }
export function validateForm(form: PolicyForm, action: "preview" | "save") {
  const errors: FormErrors = {}, basisPoints = decimalUnits(form.percent), maximumUseBasisPoints = decimalUnits(form.cap), minimumPurchaseCents = decimalUnits(form.minimum)
  if (basisPoints === null || basisPoints > 10000) errors.percent = "Informe um percentual entre 0 e 100%."
  if (maximumUseBasisPoints === null || maximumUseBasisPoints > 10000) errors.cap = "Informe um percentual entre 0 e 100%."
  if (minimumPurchaseCents === null) errors.minimum = "Informe um valor não negativo em reais."
  const validityDays = /^\d+$/.test(form.days) ? Number(form.days) : 0
  if (!Number.isSafeInteger(validityDays) || validityDays < 1 || validityDays > 3650) errors.days = "Informe um número inteiro entre 1 e 3650 dias."
  if (action === "save" && !form.reason.trim()) errors.reason = "Informe o motivo para salvar ou publicar."
  if (form.reason.trim().length > 500) errors.reason = "Use no máximo 500 caracteres."
  if (action === "save" && form.usageMode === "LEGACY") errors.usageMode = "Configure a utilização independente para a nova revisão."
  if (form.usageMode === "SELECTED" && !form.usageTargets.length) errors.usageTargets = "Selecione ao menos um item permitido."
  if (action === "preview") {
    if (decimalUnits(form.example) === null) errors.example = "Informe um valor não negativo em reais."
    if (decimalUnits(form.available) === null) errors.available = "Informe um valor não negativo em reais."
    if (!form.item && form.targets.some(t => t.mode === "INCLUDE")) errors.item = "Selecione um item incluído para simular."
    if (!form.item && form.usageMode === "SELECTED") errors.item = "Selecione um item para conferir a permissão de uso."
  }
  const payload: PolicyInput = { basisPoints: basisPoints ?? -1, maximumUseBasisPoints: maximumUseBasisPoints ?? -1, minimumPurchaseCents: minimumPurchaseCents ?? -1, validityDays, scope: form.scope, targets: form.targets, usageScope: form.usageMode === "LEGACY" ? null : form.usageMode, usageTargets: form.usageMode === "SELECTED" ? form.usageTargets : [], reason: form.reason.trim() }
  return { errors, payload, valid: Object.keys(errors).length === 0 }
}
export function simulationFingerprint(form: PolicyForm) {
  const { reason: _reason, ...policy } = validateForm(form, "preview").payload; void _reason
  return JSON.stringify({ policy, example: form.example, available: form.available, item: form.item })
}
export function visibleErrors(errors: FormErrors, touched: Partial<Record<Field, boolean>>, attempted: boolean): FormErrors { return Object.fromEntries(Object.entries(errors).filter(([key]) => attempted || touched[key as Field])) }
export function usageSummary(form: PolicyForm) {
  if (form.usageMode === "ALL") return "Utilizável em todos os produtos e serviços."
  if (form.usageMode === "SERVICES") return "Utilizável somente em serviços e combos."
  if (form.usageMode === "PRODUCTS") return "Utilizável somente em produtos."
  if (form.usageMode === "LEGACY") return "Revisão histórica: geração e utilização compartilham a regra original. Configure a utilização ao criar uma nova revisão."
  const services = form.usageTargets.filter(t => t.kind !== "PRODUCT").length, products = form.usageTargets.filter(t => t.kind === "PRODUCT").length
  return `Utilizável em ${services} ${services === 1 ? "serviço" : "serviços"} e ${products} ${products === 1 ? "produto selecionado" : "produtos selecionados"}.`
}
export function validityText(validity: { grantedAt: string; expiresAt: string; timezone: string }) {
  const date = new Intl.DateTimeFormat("pt-BR", { timeZone: validity.timezone, day: "2-digit", month: "2-digit", year: "numeric" })
  return `Crédito gerado em ${date.format(new Date(validity.grantedAt))} e válido até ${date.format(new Date(validity.expiresAt))}.`
}
export function policySummary(form: PolicyForm) {
  const { errors, payload } = validateForm(form, "preview")
  if (["percent", "cap", "minimum", "days"].some(k => errors[k as Field])) return "Confira os valores para visualizar o resumo da política."
  const percent = decimalText(payload.basisPoints).replace(/,00$/, ""), cap = decimalText(payload.maximumUseBasisPoints).replace(/,00$/, "")
  return `${percent}% de cashback em compras a partir de ${money(payload.minimumPurchaseCents)}. O crédito vence em ${payload.validityDays} dias, contados da concessão. ${usageSummary(form)} Limitado a ${cap}% do valor permitido da próxima compra.`
}
