import type { AdditionalValues } from "./components/customer-additional-fields"
import { cpfDigits, validCpf } from "@/lib/customers/details"
import { customerFields } from "@/lib/customers/validation"
export type CustomerForm = AdditionalValues & { name: string; phone: string; status: "ACTIVE" | "BLOCKED" }
export type CustomerFormErrors = Partial<Record<keyof CustomerForm, string>>
export const emptyCustomerForm: CustomerForm = { name: "", phone: "", status: "ACTIVE", email: "", birthDate: "", notes: "", preferredProfessionalId: "", marketingConsent: false, cpf: undefined, cpfAction: "KEEP" }
export function customerFormPayload(form: CustomerForm, updatedAt?: string) {
  if (form.cpfAction === "REPLACE" && !validCpf(form.cpf ?? "")) throw new Error("Informe um CPF válido para substituir o documento.")
  return { name: form.name.trim(), phone: form.phone.trim(), status: form.status, email: form.email.trim(), birthDate: form.birthDate, notes: form.notes.trim(), preferredProfessionalId: form.preferredProfessionalId, marketingConsent: form.marketingConsent, ...(form.cpfAction === "REMOVE" ? { cpf: "" } : form.cpfAction === "REPLACE" ? { cpf: cpfDigits(form.cpf ?? "") } : {}), ...(updatedAt ? { expectedUpdatedAt: updatedAt } : {}) }
}
export function validateCustomerForm(form: CustomerForm, today?: string): CustomerFormErrors {
  const errors: CustomerFormErrors = {}
  if (form.cpfAction === "REPLACE" && !validCpf(form.cpf ?? "")) errors.cpf = "Informe os 11 números de um CPF válido."
  const messages: CustomerFormErrors = { name: "Informe o nome completo do cliente.", phone: "Informe um telefone brasileiro com DDD.", email: "Informe um e-mail válido ou deixe em branco.", birthDate: "Informe uma data de nascimento válida.", notes: "As observações devem ter até 2.000 caracteres.", preferredProfessionalId: "Selecione um barbeiro válido.", status: "Selecione um status válido.", marketingConsent: "Confira a autorização de comunicação." }
  const result = customerFields.safeParse(customerFormPayload({ ...form, cpfAction: "KEEP" }))
  if (!result.success) for (const issue of result.error.issues) { const key = String(issue.path[0]) as keyof CustomerForm; if (messages[key]) errors[key] = messages[key] }
  if (today && form.birthDate > today) errors.birthDate = "A data de nascimento não pode estar no futuro."
  return errors
}
export async function submitCustomerOnce(lock: { current: boolean }, work: () => Promise<void>) {
  if (lock.current) return false
  lock.current = true
  try { await work(); return true } finally { lock.current = false }
}
