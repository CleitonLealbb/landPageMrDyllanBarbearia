import { allocate, commissionPoints, multiply, percentage, sum } from "@/lib/checkout/calculations"
import { json, presentSale, saleSelect } from "@/lib/checkout/presentation"
import { snapshots as checkoutSnapshots } from "@/lib/checkout/snapshots"
import { createSaleSchema } from "@/lib/checkout/validation"
import { z } from "zod"
import type { AgendaClient } from "./client"
import { allow, type Context } from "./authorization"
import { audit, lockAppointment, lockProfessionals, mutate } from "./transaction"
import { transitionSchema } from "./validation"
import { check } from "./errors"

export const checkoutSchema = transitionSchema.extend({ extras: z.array(createSaleSchema.shape.items.element).max(100).default([]) }).strict()
export type CheckoutInput = z.infer<typeof checkoutSchema>
export function appointmentCheckout(client: AgendaClient, ctx: Context, key: string, id: string, raw: CheckoutInput) {
  const input = checkoutSchema.parse(raw)
  return mutate(client, ctx, "appointment.checkout", key, { id, ...input }, async (db, actor, who) => {
    const observed = await db.appointment.findFirst({ where: { barbershopId: ctx.barbershopId, id }, select: { professionalId: true } })
    check(observed, 404, "Agendamento não encontrado.")
    allow(ctx, who, "checkout", observed.professionalId)
    await lockProfessionals(db, ctx.barbershopId, [observed.professionalId])
    const parent = await lockAppointment(db, ctx.barbershopId, id)
    allow(ctx, who, "checkout", parent.professionalId)
    check(parent.status === "IN_PROGRESS" && parent.version === input.expectedVersion, 409, "Atendimento precisa estar em andamento na versão informada.")
    const existing = await db.sale.findFirst({ where: { barbershopId: ctx.barbershopId, appointmentId: id, status: { in: ["PENDING", "PAID"] } }, select: saleSelect })
    if (existing) {
      check(input.extras.length === 0, 409, "Comanda já existe; nova intenção não pode acrescentar itens silenciosamente.")
      return { status: 200, body: { id: existing.id, professionalId: parent.professionalId, appointmentId: id, sale: presentSale(existing) } }
    }
    const reserved = await db.appointmentItem.findMany({ where: { barbershopId: ctx.barbershopId, appointmentId: id, removedAt: null }, include: { components: { orderBy: { ordinal: "asc" } } }, orderBy: { ordinal: "asc" } })
    check(reserved.length > 0, 409, "Atendimento sem itens reservados.")
    const professional = await db.professional.findFirst({ where: { barbershopId: ctx.barbershopId, id: parent.professionalId, status: "ACTIVE" }, select: { commission: true } })
    check(professional, 409, "Profissional indisponível.")
    const points = commissionPoints(professional.commission)
    const prepared = reserved.map(item => {
      const perUnit = allocate(item.priceCentsSnapshot, item.components.map(c => c.priceCentsSnapshot))
      const components = Array.from({ length: item.quantity }, (_, unit) => item.components.map((c, i) => ({ serviceId: c.serviceId, professionalId: c.professionalId, serviceNameSnapshot: c.serviceNameSnapshot, professionalNameSnapshot: c.professionalNameSnapshot, durationMinutesSnapshot: c.durationMinutesSnapshot, unitOrdinal: unit + 1, componentOrdinal: c.ordinal, originalPriceCents: c.priceCentsSnapshot, allocationWeightCents: c.priceCentsSnapshot, allocatedGrossCents: perUnit[i], allocatedDiscountCents: 0, commissionBaseCents: perUnit[i], commissionBasisPoints: points, commissionCents: percentage(perUnit[i], points) }))).flat()
      const subtotal = multiply(item.priceCentsSnapshot, item.quantity)
      return { appointmentItemId: item.id, kind: item.kind, serviceId: item.serviceId, packageId: item.packageId, productId: null, nameSnapshot: item.nameSnapshot, durationMinutesSnapshot: item.durationMinutesSnapshot, unitPriceCents: item.priceCentsSnapshot, originalUnitPriceCents: item.kind === "SERVICE" ? item.priceCentsSnapshot : sum(item.components.map(c => c.priceCentsSnapshot)), quantity: item.quantity, subtotalCents: subtotal, discountCents: 0, totalCents: subtotal, components }
    })
    const extra = input.extras.length ? await checkoutSnapshots(db, ctx, who, { items: input.extras, tips: [], customerId: parent.customerId ?? undefined }, prepared.flatMap(item => item.components)) : null
    const items = [...prepared, ...(extra?.items.map(item => ({ ...item, appointmentItemId: null })) ?? [])]
    const servicesSubtotalCents = sum(items.filter(item => item.kind !== "PRODUCT").map(item => item.subtotalCents))
    const productsSubtotalCents = sum(items.filter(item => item.kind === "PRODUCT").map(item => item.subtotalCents))
    const row = await db.sale.create({ data: { cashbackEnabled: true, barbershopId: ctx.barbershopId, operatorId: actor, customerId: parent.customerId, origin: "AGENDA", appointmentId: id, status: "PENDING", servicesSubtotalCents, productsSubtotalCents, totalCents: sum([servicesSubtotalCents, productsSubtotalCents]) } })
    for (const { components, ...item } of items) {
      const created = await db.saleItem.create({ data: { ...item, barbershopId: ctx.barbershopId, saleId: row.id } })
      for (const component of components) await db.saleServiceComponent.create({ data: { ...component, barbershopId: ctx.barbershopId, saleItemId: created.id } })
    }
    await audit(db, ctx, actor, "Sale", null, row, row.version, "Comanda do atendimento")
    const result = await db.sale.findFirstOrThrow({ where: { barbershopId: ctx.barbershopId, id: row.id }, select: saleSelect })
    return { status: 201, body: json({ id: row.id, professionalId: parent.professionalId, appointmentId: id, sale: presentSale(result) }) }
  })
}
