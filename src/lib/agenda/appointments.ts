import type { AgendaClient, AgendaDatabase } from "./client"
import type { Context } from "./authorization"
import { allow } from "./authorization"
import { snapshots } from "./snapshots"
import { audit, lockAppointment, lockProfessionals, mutate } from "./transaction"
import { createSchema, editSchema, type CreateInput, type EditInput } from "./validation"
import { instant } from "./dates"
import { assertAvailable } from "./availability"
import { detail } from "./queries"
import { check } from "./errors"

async function items(db: AgendaDatabase, ctx: Context, actor: string, parent: { id: string; version: number }, source: Awaited<ReturnType<typeof snapshots>>["items"], ordinal: number, reason: string) {
  for (const { components, ...snapshot } of source) {
    const row = await db.appointmentItem.create({ data: { ...snapshot, barbershopId: ctx.barbershopId, appointmentId: parent.id, ordinal: ++ordinal, createdById: actor } })
    await audit(db, ctx, actor, "AppointmentItem", null, row, parent.version, reason)
    for (const component of components) {
      const created = await db.appointmentServiceComponent.create({ data: { ...component, barbershopId: ctx.barbershopId, appointmentItemId: row.id } })
      await audit(db, ctx, actor, "AppointmentServiceComponent", null, created, parent.version, reason)
    }
  }
}
export async function releaseEntry(db: AgendaDatabase, ctx: Context, actor: string, entry: NonNullable<Awaited<ReturnType<AgendaDatabase["scheduleEntry"]["findFirst"]>>>, reason: string) {
  const after = await db.scheduleEntry.update({ where: { barbershopId_id: { barbershopId: ctx.barbershopId, id: entry.id } }, data: { releasedAt: new Date(), releasedById: actor, releaseReason: reason, version: { increment: 1 } } })
  await audit(db, ctx, actor, "ScheduleEntry", entry, after, after.version, reason)
}
export function createAppointment(client: AgendaClient, ctx: Context, key: string, raw: CreateInput) {
  const input = createSchema.parse(raw)
  return mutate(client, ctx, "appointment.create", key, input, async (db, actor, who) => {
    allow(ctx, who, "create", input.professionalId)
    await lockProfessionals(db, ctx.barbershopId, [input.professionalId])
    const { items: source, ...snapshot } = await snapshots(db, ctx, who, input)
    const startsAt = instant(input.date, input.time, who.timezone, input.offsetMinutes), endsAt = new Date(startsAt.getTime() + (input.adjustment?.minutes ?? snapshot.plannedDurationMinutes) * 60000)
    await assertAvailable(db, ctx.barbershopId, input.professionalId, startsAt, endsAt, who.timezone)
    const parent = await db.appointment.create({ data: { ...snapshot, barbershopId: ctx.barbershopId, professionalId: input.professionalId, timezoneSnapshot: who.timezone, origin: input.origin, internalNotes: input.notes, adjustedDurationMinutes: input.adjustment?.minutes, durationAdjustmentReason: input.adjustment?.reason, durationAdjustedById: input.adjustment ? actor : null, createdById: actor, updatedById: actor } })
    await items(db, ctx, actor, parent, source, 0, "Criação do agendamento")
    const entry = await db.scheduleEntry.create({ data: { barbershopId: ctx.barbershopId, professionalId: input.professionalId, appointmentId: parent.id, kind: "APPOINTMENT", startsAt, endsAt, createdById: actor } })
    await audit(db, ctx, actor, "Appointment", null, parent, parent.version, "Criação do agendamento")
    await audit(db, ctx, actor, "ScheduleEntry", null, entry, entry.version, "Criação do agendamento")
    return { status: 201, body: await detail(db, ctx, parent.id, who) }
  })
}
export function editAppointment(client: AgendaClient, ctx: Context, key: string, id: string, raw: EditInput) {
  const input = editSchema.parse(raw)
  return mutate(client, ctx, "appointment.edit", key, { id, ...input }, async (db, actor, who) => {
    allow(ctx, who, "edit", input.professionalId)
    // Read only to establish ordered professional locks. Version is checked
    // only AFTER the actual Appointment row lock.
    const observed = await db.appointment.findFirst({ where: { barbershopId: ctx.barbershopId, id }, select: { professionalId: true } })
    check(observed, 404, "Agendamento não encontrado.")
    await lockProfessionals(db, ctx.barbershopId, [observed.professionalId, input.professionalId])
    const before = await lockAppointment(db, ctx.barbershopId, id)
    check(before.version === input.expectedVersion && ["SCHEDULED", "CONFIRMED"].includes(before.status), 409, "Agendamento encerrado, iniciado ou versão desatualizada.")
    check(before.timezoneSnapshot === who.timezone, 409, "O fuso da barbearia mudou; preserve o histórico e recrie o agendamento.")
    if (before.adjustedDurationMinutes !== null) check(who.roleSnapshot === "BARBERSHOP_OWNER", 403, "Revisão de duração ajustada exige proprietário.")
    const { items: source, ...snapshot } = await snapshots(db, ctx, who, input)
    const startsAt = instant(input.date, input.time, who.timezone, input.offsetMinutes), endsAt = new Date(startsAt.getTime() + (input.adjustment?.minutes ?? snapshot.plannedDurationMinutes) * 60000)
    await assertAvailable(db, ctx.barbershopId, input.professionalId, startsAt, endsAt, who.timezone, id)
    const oldItems = await db.appointmentItem.findMany({ where: { barbershopId: ctx.barbershopId, appointmentId: id }, orderBy: { ordinal: "desc" } })
    const entry = await db.scheduleEntry.findFirst({ where: { barbershopId: ctx.barbershopId, appointmentId: id, releasedAt: null } })
    check(entry, 409, "Reserva ativa não encontrada.")
    const after = await db.appointment.update({ where: { barbershopId_id: { barbershopId: ctx.barbershopId, id } }, data: { ...snapshot, professionalId: input.professionalId, internalNotes: input.notes ?? null, adjustedDurationMinutes: input.adjustment?.minutes ?? null, durationAdjustmentReason: input.adjustment?.reason ?? null, durationAdjustedById: input.adjustment ? actor : null, version: { increment: 1 }, updatedById: actor } })
    for (const item of oldItems.filter(row => row.removedAt === null)) {
      const retired = await db.appointmentItem.update({ where: { barbershopId_id: { barbershopId: ctx.barbershopId, id: item.id } }, data: { removedAt: new Date(), removedById: actor, removedReason: input.reason } })
      await audit(db, ctx, actor, "AppointmentItem", item, retired, after.version, input.reason)
    }
    await items(db, ctx, actor, after, source, oldItems[0]?.ordinal ?? 0, input.reason)
    await releaseEntry(db, ctx, actor, entry, input.reason)
    const reserved = await db.scheduleEntry.create({ data: { barbershopId: ctx.barbershopId, professionalId: input.professionalId, appointmentId: id, kind: "APPOINTMENT", startsAt, endsAt, createdById: actor } })
    await audit(db, ctx, actor, "Appointment", before, after, after.version, input.reason)
    await audit(db, ctx, actor, "ScheduleEntry", null, reserved, reserved.version, input.reason)
    return { status: 200, body: await detail(db, ctx, id, who) }
  })
}
