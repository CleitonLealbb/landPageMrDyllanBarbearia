import type { CheckoutDatabase } from "./client"
import type { Context, Identity } from "./authorization"
import type { EditSaleInput } from "./validation"
import { check } from "./errors"
import { snapshots, priceItems, type ItemSnapshot } from "./snapshots"
import { sum } from "./calculations"

export async function agendaEditSnapshots(db: CheckoutDatabase, ctx: Context, who: Identity, id: string, input: EditSaleInput) {
  const sale = await db.sale.findFirst({ where: { barbershopId: ctx.barbershopId, id }, select: { appointmentId: true } })
  if (!sale?.appointmentId) return snapshots(db, ctx, who, input) // Legacy unlinked AGENDA.
  const parent = await db.appointment.findFirst({ where: { barbershopId: ctx.barbershopId, id: sale.appointmentId }, select: { customerId: true, status: true, items: { where: { removedAt: null }, select: { id: true } } } })
  check(parent?.status === "IN_PROGRESS" && parent.customerId === (input.customerId ?? null), 409, "Cliente ou estado incompatível com o atendimento reservado.")
  const reserved = await db.saleItem.findMany({ where: { barbershopId: ctx.barbershopId, saleId: id, removedAt: null, appointmentItemId: { not: null } }, include: { saleServiceComponent_saleItem: { orderBy: [{ unitOrdinal: "asc" }, { componentOrdinal: "asc" }] } } })
  check(parent.items.length > 0 && parent.items.every(item => reserved.some(r => r.appointmentItemId === item.id)), 409, "Comanda não cobre os itens reservados.")
  const consumed = new Set<number>()
  const preserved: ItemSnapshot[] = reserved.map(row => {
    const components = row.saleServiceComponent_saleItem
    const index = input.items.findIndex((i, index) => !consumed.has(index) && i.kind === row.kind && i.catalogId === (row.serviceId ?? row.packageId) && i.quantity === row.quantity &&
      (i.kind === "SERVICE" ? components.every(c => c.professionalId === i.professionalId) : i.kind === "PACKAGE" && new Set(components.map(c => c.serviceId)).size === i.components.length && components.every(c => i.components.some(assignment => assignment.serviceId === c.serviceId && assignment.professionalId === c.professionalId))))
    check(index >= 0, 409, "Itens reservados não podem ser removidos ou alterados após o início. Itens extras continuam editáveis.")
    consumed.add(index)
    return { appointmentItemId: row.appointmentItemId, kind: row.kind, serviceId: row.serviceId, packageId: row.packageId, productId: row.productId, nameSnapshot: row.nameSnapshot, durationMinutesSnapshot: row.durationMinutesSnapshot, unitPriceCents: row.unitPriceCents, originalUnitPriceCents: row.originalUnitPriceCents, quantity: row.quantity, subtotalCents: row.subtotalCents, discountCents: 0, totalCents: row.subtotalCents,
      components: components.map(c => ({ serviceId: c.serviceId, professionalId: c.professionalId, serviceNameSnapshot: c.serviceNameSnapshot, professionalNameSnapshot: c.professionalNameSnapshot, durationMinutesSnapshot: c.durationMinutesSnapshot, unitOrdinal: c.unitOrdinal, componentOrdinal: c.componentOrdinal, originalPriceCents: c.originalPriceCents, allocationWeightCents: c.allocationWeightCents, allocatedGrossCents: c.allocatedGrossCents, allocatedDiscountCents: 0, commissionBaseCents: c.allocatedGrossCents, commissionBasisPoints: c.commissionBasisPoints, commissionCents: c.commissionCents })) }
  })
  const extra = await snapshots(db, ctx, who, { ...input, items: input.items.filter((_, index) => !consumed.has(index)), discount: undefined }, preserved.flatMap(i => i.components))
  const { netCents, ...priced } = priceItems([...preserved, ...extra.items], input.discount)
  return { ...priced, tips: extra.tips, tipCents: extra.tipCents, totalCents: sum([netCents, extra.tipCents]) }
}
