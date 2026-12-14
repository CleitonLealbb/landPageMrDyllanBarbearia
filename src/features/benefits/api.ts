import type { createBenefitServices } from "@/lib/benefits/services"
type Services = ReturnType<typeof createBenefitServices>
export type PolicyResponse = Awaited<ReturnType<Services["policies"]>>
export type StatementResponse = Awaited<ReturnType<Services["statement"]>>
export type Simulation = Awaited<ReturnType<Services["preview"]>>
export async function benefitRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, { credentials: "same-origin", cache: "no-store", ...init })
  const body: unknown = await response.json()
  if (!response.ok) throw new Error(body && typeof body === "object" && "message" in body && typeof body.message === "string" ? body.message : "Não foi possível concluir a operação.")
  return body as T
}
export const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100)
// Decimal text becomes integers directly; never multiply floating-point money.
export function decimalUnits(text: string): number | null {
  if (!/^\d{1,8}(?:[,.]\d{1,2})?$/.test(text.trim())) return null
  const [whole, fraction = ""] = text.trim().replace(",", ".").split(".")
  const n = Number(whole) * 100 + Number(fraction.padEnd(2, "0"))
  return Number.isSafeInteger(n) && n <= 2147483647 ? n : null
}
export const decimalText = (value: number) => `${Math.floor(value / 100)},${String(value % 100).padStart(2, "0")}`
export class BenefitIntentKeys {
  private keys = new Map<string, string>()
  forIntent(operation: string, payload: unknown) {
    const intent = JSON.stringify([operation, payload])
    let key = this.keys.get(intent)
    if (!key) { key = crypto.randomUUID(); this.keys.set(intent, key) }
    return key
  }
}
export function mutation(key: string, body: unknown): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": key }, body: JSON.stringify(body) }
}
