import type { AgendaClient } from "./client"
import { allow, principal, type Context } from "./authorization"
import { previewSchema, type PreviewInput } from "./validation"
import { snapshots } from "./snapshots"
import { instant } from "./dates"
import { appointmentAvailability } from "./overlap-availability"
import { assertOverlapIntent } from "./overlap"
import { check } from "./errors"
import { multiply, sum } from "@/lib/checkout/calculations"

// Advisory read only. No mutate(), locks, actor, audit, reservation or key row.
// The definitive write re-reads catalog, authorization, version and occupation.
export async function previewAppointment(client: AgendaClient, ctx: Context, raw: PreviewInput) {
  const input = previewSchema.parse(raw), who = await principal(client, ctx)
  assertOverlapIntent(input, who.roleSnapshot)
  allow(ctx, who, input.mode === "EDIT" ? "edit" : "create", input.professionalId)
  if (input.mode === "EDIT") {
    const parent = await client.appointment.findFirst({ where: { barbershopId: ctx.barbershopId, id: input.appointmentId } })
    check(parent, 404, "Agendamento não encontrado.")
    allow(ctx, who, "edit", parent.professionalId)
    check(parent.version === input.expectedVersion && ["SCHEDULED", "CONFIRMED"].includes(parent.status), 409, "Estado ou versão do agendamento incompatível.")
    check(parent.timezoneSnapshot === who.timezone, 409, "O fuso da barbearia mudou; preserve o histórico e recrie o agendamento.")
    if (parent.adjustedDurationMinutes !== null) check(who.roleSnapshot === "BARBERSHOP_OWNER", 403, "Revisão de duração ajustada exige proprietário.")
    check(await client.scheduleEntry.findFirst({ where: { barbershopId: ctx.barbershopId, appointmentId: parent.id, releasedAt: null }, select: { id: true } }), 409, "Reserva ativa não encontrada.")
  }
  const selection = await snapshots(client, ctx, who, input)
  const startsAt = instant(input.date, input.time, who.timezone, input.offsetMinutes)
  const endsAt = new Date(startsAt.getTime() + selection.plannedDurationMinutes * 60000)
  await appointmentAvailability(client, ctx.barbershopId, input.professionalId, startsAt, endsAt, who.timezone, input, input.mode === "EDIT" ? input.appointmentId : undefined)
  const items = selection.items.map(item => ({
    kind: item.kind, catalogId: item.serviceId ?? item.packageId!, name: item.nameSnapshot, quantity: item.quantity,
    unitPriceCents: item.priceCentsSnapshot, durationMinutes: item.durationMinutesSnapshot,
    subtotalCents: multiply(item.priceCentsSnapshot, item.quantity),
    components: item.components.map(component => ({ serviceId: component.serviceId, name: component.serviceNameSnapshot, professionalId: component.professionalId, priceCents: component.priceCentsSnapshot, durationMinutes: component.durationMinutesSnapshot, ordinal: component.ordinal })),
  }))
  const subtotalCents = sum(items.map(item => item.subtotalCents))
  return { status: 200, body: {
    mode: input.mode, ...(input.mode === "EDIT" ? { appointmentId: input.appointmentId, expectedVersion: input.expectedVersion } : {}),
    professionalId: input.professionalId, professionalName: selection.professionalNameSnapshot, timezone: who.timezone,
    startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), durationMinutes: selection.plannedDurationMinutes,
    subtotalCents, totalCents: subtotalCents, items, available: true as const,
  } }
}
