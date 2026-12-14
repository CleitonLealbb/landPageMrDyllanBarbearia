import { cpfDigits } from "@/lib/customers/details"

export type CpfAction = "KEEP" | "REPLACE" | "REMOVE"
export type CpfDraft = { cpfAction: CpfAction; cpf?: string }
export const keepCpf = (): CpfDraft => ({ cpfAction: "KEEP", cpf: undefined })
export const replaceCpf = (): CpfDraft => ({ cpfAction: "REPLACE", cpf: "" })
export const removeCpf = (): CpfDraft => ({ cpfAction: "REMOVE", cpf: undefined })
export const typedCpf = (value: string, editing: boolean): CpfDraft => {
  const cpf = cpfDigits(value).slice(0, 11)
  return { cpfAction: cpf || editing ? "REPLACE" : "KEEP", cpf: cpf || (editing ? "" : undefined) }
}
export function formatCpfInput(value: string) {
  const digits = cpfDigits(value).slice(0, 11)
  return digits.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3}\.\d{3})(\d)/, "$1.$2").replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, "$1-$2")
}
export function safeStoredCpf(value: string | null | undefined) {
  return value ? /^\*{3}\.\*{3}\.\*{3}-[0-9]{2}$/.test(value) ? value : "CPF cadastrado" : null
}
