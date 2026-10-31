import { Prisma } from "@prisma/client"
import type { CheckoutDatabase } from "@/lib/checkout/client"
import type { Context } from "@/lib/checkout/authorization"
import { check } from "@/lib/checkout/errors"
import { json } from "@/lib/checkout/presentation"

// Called by the real Checkout finalization BEFORE its transaction commits.
// No root client, singleton, nested transaction or public completion endpoint.
export async function completePaidAppointment(db: CheckoutDatabase, ctx: Context, actor: string, saleId: string) {
  const sale = await db.sale.findFirst({ where: { barbershopId: ctx.barbershopId, id: saleId }, select: { id: true, appointmentId: true, customerId: true, status: true, finalizedAt: true } })
  check(sale, 409, "Venda indisponível para conclusão do atendimento.")
  if (!sale.appointmentId) return // Preserve unlinked historical AGENDA rows.
  const locked = await db.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT "id" FROM "Appointment" WHERE "barbershopId"=${ctx.barbershopId} AND "id"=${sale.appointmentId} FOR UPDATE`)
  check(locked.length === 1, 409, "Atendimento indisponível para conclusão.")
  const before = await db.appointment.findFirst({ where: { barbershopId: ctx.barbershopId, id: sale.appointmentId }, include: { items: { where: { removedAt: null }, select: { id: true } } } })
  check(before && before.status === "IN_PROGRESS" && sale.status === "PAID" && sale.finalizedAt && before.customerId === sale.customerId, 409, "Venda incompatível com a conclusão do atendimento.")
  const sold = await db.saleItem.findMany({ where: { barbershopId: ctx.barbershopId, saleId, removedAt: null }, select: { appointmentItemId: true } })
  check(before.items.length > 0 && before.items.every(item => sold.some(s => s.appointmentItemId === item.id)), 409, "Venda não cobre todos os itens reservados.")
  const { items: _items, ...beforeImage } = before
  void _items
  const after = await db.appointment.update({ where: { barbershopId_id: { barbershopId: ctx.barbershopId, id: before.id } }, data: { status: "COMPLETED", version: { increment: 1 }, updatedById: actor, completedAt: new Date(Math.max(Date.now(), sale.finalizedAt.getTime(), before.startedAt?.getTime() ?? 0)) } })
  await db.checkoutAuditEvent.create({ data: { barbershopId: ctx.barbershopId, actorId: actor, action: "agenda.complete", entity: "Appointment", entityId: before.id, metadata: json({ before: beforeImage, after, version: after.version, reason: "Finalização da venda vinculada" }) } })
}
