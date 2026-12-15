import { Prisma } from "@prisma/client"
import { json } from "@/lib/checkout/presentation"
import { check } from "./errors"

// Apply JSON's Date/Decimal/toJSON semantics once, then order object keys.
// jsonb can reorder keys on storage; arrays and every defined JSON field retain
// their values. Unsupported values (such as BigInt) still fail serialization.
export function canonicalResponse(value: unknown): Prisma.InputJsonObject {
  const ordered = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(ordered)
    if (node !== null && typeof node === "object") return Object.fromEntries(Object.entries(node).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => [key, ordered(item)]))
    return node
  }
  return ordered(json(value)) as Prisma.InputJsonObject
}
export const detailSelect = { id: true, professionalId: true, customerId: true, customerNameSnapshot: true, customerContactSnapshot: true, professionalNameSnapshot: true, timezoneSnapshot: true, origin: true, status: true, version: true, plannedDurationMinutes: true, adjustedDurationMinutes: true, durationAdjustmentReason: true, internalNotes: true, createdAt: true, updatedAt: true, createdBy: { select: { nameSnapshot: true, roleSnapshot: true } }, startedAt: true, completedAt: true, canceledAt: true, cancellationReason: true, noShowAt: true, noShowReason: true,
  entries: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 101, select: { id: true, version: true, startsAt: true, endsAt: true, releasedAt: true, overlapAuthorization: true, createdBy: { select: { nameSnapshot: true } } } },
  items: { where: { removedAt: null }, orderBy: { ordinal: "asc" }, take: 51, select: { id: true, kind: true, serviceId: true, packageId: true, nameSnapshot: true, priceCentsSnapshot: true, durationMinutesSnapshot: true, quantity: true, ordinal: true, components: { orderBy: { ordinal: "asc" }, take: 51, select: { serviceId: true, professionalId: true, serviceNameSnapshot: true, durationMinutesSnapshot: true, ordinal: true } } } },
  sales: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 11, select: { id: true, status: true } },
} satisfies Prisma.AppointmentSelect
export function present(row: Prisma.AppointmentGetPayload<{ select: typeof detailSelect }>, barber: boolean) {
  check(row.items.length <= 50 && row.items.every(item => item.components.length <= 50), 409, "Agendamento excede o limite de itens/componentes da API.")
  return { id: row.id, professionalId: row.professionalId, professionalName: row.professionalNameSnapshot, customerId: row.customerId, customerName: row.customerNameSnapshot, ...(barber ? {} : { contact: row.customerContactSnapshot, notes: row.internalNotes, durationAdjustmentReason: row.durationAdjustmentReason }), timezone: row.timezoneSnapshot, origin: row.origin, status: row.status, version: row.version, plannedDurationMinutes: row.plannedDurationMinutes, adjustedDurationMinutes: row.adjustedDurationMinutes, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt?.toISOString() ?? null, createdBy: row.createdBy ? { name: row.createdBy.nameSnapshot, role: row.createdBy.roleSnapshot } : null, startedAt: row.startedAt?.toISOString() ?? null, completedAt: row.completedAt?.toISOString() ?? null, canceledAt: row.canceledAt?.toISOString() ?? null, noShowAt: row.noShowAt?.toISOString() ?? null, ...(barber ? {} : { cancellationReason: row.cancellationReason, noShowReason: row.noShowReason }),
    entries: row.entries.slice(0, 100).map(e => ({ id: e.id, version: e.version, startsAt: e.startsAt.toISOString(), endsAt: e.endsAt.toISOString(), releasedAt: e.releasedAt?.toISOString() ?? null, ...(e.overlapAuthorization ? { overlap: overlapSummary(e.overlapAuthorization, e.createdBy?.nameSnapshot ?? null, barber) } : {}) })), entriesHasMore: row.entries.length > 100,
    items: row.items.map(i => ({ id: i.id, kind: i.kind, serviceId: i.serviceId, packageId: i.packageId, name: i.nameSnapshot, priceCents: i.priceCentsSnapshot, durationMinutes: i.durationMinutesSnapshot, quantity: i.quantity, ordinal: i.ordinal, components: i.components.map(c => ({ serviceId: c.serviceId, professionalId: c.professionalId, name: c.serviceNameSnapshot, durationMinutes: c.durationMinutesSnapshot, ordinal: c.ordinal })) })), sales: row.sales.slice(0, 10).map(s => ({ id: s.id, status: s.status })), salesHasMore: row.sales.length > 10 }
}

function overlapSummary(value: Prisma.JsonValue, author: string | null, barber: boolean) {
  const object = value && typeof value === "object" && !Array.isArray(value) ? value : {}
  return { authorizedBy: author, authorizedAt: typeof object.authorizedAt === "string" ? object.authorizedAt : null, reason: !barber && typeof object.reason === "string" ? object.reason : null }
}
