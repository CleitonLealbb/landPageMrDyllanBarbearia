import type { Prisma } from "@prisma/client"
import type { AgendaClient } from "./client"
import { type Context, allow } from "./authorization"
import { check } from "./errors"
import { audit, lockAppointment, lockProfessionals, mutate, requestHash } from "./transaction"
import { closeSchema, transitionSchema } from "./validation"
import { detail } from "./queries"
import { releaseEntry } from "./appointments"
import { canTransition } from "./foundation"
import { createCheckoutServices } from "@/lib/checkout/factory"

export function transition(client: AgendaClient, ctx: Context, key: string, id: string, operation: "confirm" | "start" | "cancel" | "no-show", raw: { expectedVersion: number; reason?: string }) {
  const input = operation === "cancel" || operation === "no-show" ? closeSchema.parse(raw) : transitionSchema.parse(raw)
  const reason = "reason" in input && typeof input.reason === "string" ? input.reason : operation === "start" ? "Início do atendimento" : "Confirmação do agendamento"
  return mutate(client, ctx, `appointment.${operation}`, key, { id, ...input }, async (db, actor, who) => {
    const observed = await db.appointment.findFirst({ where: { barbershopId: ctx.barbershopId, id }, select: { professionalId: true } })
    check(observed, 404, "Agendamento não encontrado.")
    allow(ctx, who, operation, observed.professionalId)
    await lockProfessionals(db, ctx.barbershopId, [observed.professionalId])
    const before = await lockAppointment(db, ctx.barbershopId, id)
    allow(ctx, who, operation, before.professionalId)
    const status = operation === "confirm" ? "CONFIRMED" : operation === "start" ? "IN_PROGRESS" : operation === "cancel" ? "CANCELED" : "NO_SHOW"
    check(before.version === input.expectedVersion && canTransition(before.status, status), 409, "Estado ou versão do agendamento incompatível.")
    const entry = await db.scheduleEntry.findFirst({ where: { barbershopId: ctx.barbershopId, appointmentId: id, releasedAt: null } })
    check(entry, 409, "Reserva ativa não encontrada.")
    const now = new Date(Math.max(Date.now(), before.createdAt.getTime()))
    if (status === "NO_SHOW") check(entry.startsAt <= now, 409, "Falta não pode ser registrada antes do horário reservado.")
    if (operation === "cancel" && before.status === "IN_PROGRESS") {
      const sale = await db.sale.findFirst({ where: { barbershopId: ctx.barbershopId, appointmentId: id, status: { in: ["PENDING", "PAID"] } }, select: { id: true, status: true, version: true } })
      if (sale) {
        check(sale.status === "PENDING", 409, "Atendimento já possui venda finalizada.")
        // Same TransactionClient. The Checkout service cannot commit or escape.
        await createCheckoutServices(db).voidSale(ctx, `agenda-void:${requestHash({ key, id })}`, sale.id, { expectedVersion: sale.version, reason })
      }
    }
    const data: Prisma.AppointmentUncheckedUpdateInput = { status, version: { increment: 1 }, updatedById: actor }
    if (status === "IN_PROGRESS") { data.startedAt = now; data.startedById = actor }
    if (status === "CANCELED") { data.canceledAt = now; data.cancellationOrigin = "ADMIN"; data.cancellationReason = reason }
    if (status === "NO_SHOW") { data.noShowAt = now; data.noShowReason = reason }
    const after = await db.appointment.update({ where: { barbershopId_id: { barbershopId: ctx.barbershopId, id } }, data })
    await audit(db, ctx, actor, "Appointment", before, after, after.version, reason)
    if (status === "CANCELED" || status === "NO_SHOW") await releaseEntry(db, ctx, actor, entry, reason)
    return { status: 200, body: await detail(db, ctx, id, who) }
  })
}
