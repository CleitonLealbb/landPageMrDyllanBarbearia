import type { Appointment, State } from "./types"

// Read DTO wins over a cached write response for the same Sale.
export function appointmentCheckoutView(row: Appointment, allowed: boolean, linked: State["linkedSale"] = null) {
  const sales = [...row.sales, ...(linked && !row.sales.some(sale => sale.id === linked.id) ? [linked] : [])]
  if (sales.some(sale => sale.status === "PAID")) return { kind: "paid" as const }
  const pending = sales.find(sale => sale.status === "PENDING")
  if (pending) return { kind: "pending" as const, id: pending.id, canOpen: allowed && row.status === "IN_PROGRESS" }
  if (!allowed || row.status !== "IN_PROGRESS") return { kind: "none" as const }
  return { kind: sales.some(sale => ["CANCELED", "VOIDED"].includes(sale.status)) ? "resend" as const : "send" as const }
}
