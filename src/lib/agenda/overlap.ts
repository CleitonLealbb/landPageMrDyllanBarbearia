import { createHash } from "node:crypto"
import { check, CheckoutError } from "@/lib/checkout/errors"
import type { AgendaDatabase } from "./client"

export type OverlapIntent = { allowOverlap?: true; overlapToken?: string; overlapReason?: string }
export type OverlapConflict = {
  entryId: string; appointmentId: string; entryVersion: number; appointmentVersion: number;
  startsAt: string; endsAt: string; overlapMinutes: number; customerName: string;
}
export type OverlapInfo = { token: string; eligible: boolean; professionalId: string; startsAt: string; endsAt: string; conflicts: OverlapConflict[] }
export class OverlapConflictError extends CheckoutError {
  constructor(readonly overlap: OverlapInfo) { super(409, "Este horário se sobrepõe a outro atendimento.") }
}
export function assertOverlapIntent(input: OverlapIntent, role: string) {
  if (!input.allowOverlap && !input.overlapToken && !input.overlapReason) return
  check(role === "BARBERSHOP_OWNER", 403, "Somente o proprietário pode autorizar sobreposição.")
  check(input.allowOverlap === true && !!input.overlapToken, 400, "Confira o conflito antes de confirmar o encaixe.")
}
export function exceedsTwo(startsAt: Date, endsAt: Date, entries: { startsAt: Date; endsAt: Date }[]) {
  return entries.some((a, i) => entries.slice(i + 1).some(b =>
    Math.max(startsAt.getTime(), a.startsAt.getTime(), b.startsAt.getTime()) < Math.min(endsAt.getTime(), a.endsAt.getTime(), b.endsAt.getTime())))
}
export async function inspectOverlap(db: AgendaDatabase, tenant: string, professionalId: string, startsAt: Date, endsAt: Date, excludeAppointmentId?: string): Promise<OverlapInfo> {
  const entries = await db.scheduleEntry.findMany({ where: { barbershopId: tenant, professionalId, releasedAt: null, startsAt: { lt: endsAt }, endsAt: { gt: startsAt }, ...(excludeAppointmentId ? { OR: [{ appointmentId: null }, { appointmentId: { not: excludeAppointmentId } }] } : {}) },
    orderBy: { id: "asc" }, take: 101, select: { id: true, appointmentId: true, kind: true, version: true, startsAt: true, endsAt: true, appointment: { select: { id: true, version: true, customerNameSnapshot: true } } } })
  check(entries.length <= 100, 409, "Há conflitos demais para conferir este horário.")
  check(entries.every(e => e.kind === "APPOINTMENT" && e.appointment), 409, "Horário bloqueado.")
  const conflicts = entries.map(e => ({ entryId: e.id, appointmentId: e.appointment!.id, entryVersion: e.version, appointmentVersion: e.appointment!.version,
    startsAt: e.startsAt.toISOString(), endsAt: e.endsAt.toISOString(), overlapMinutes: Math.ceil((Math.min(endsAt.getTime(), e.endsAt.getTime()) - Math.max(startsAt.getTime(), e.startsAt.getTime())) / 60000), customerName: e.appointment!.customerNameSnapshot }))
  const token = createHash("sha256").update(JSON.stringify({ professionalId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), conflicts })).digest("hex")
  return { token, professionalId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), conflicts, eligible: conflicts.length > 0 && !exceedsTwo(startsAt, endsAt, entries) }
}
export function confirmOverlap(info: OverlapInfo, input: OverlapIntent) {
  check(info.conflicts.length > 0 && info.token === input.overlapToken, 409, "O conflito mudou desde a conferência. Confira novamente antes de autorizar.")
  check(info.eligible, 409, "O encaixe excede o limite de dois atendimentos simultâneos.")
}
export function overlapAuthorization(info: OverlapInfo, input: OverlapIntent, actorId: string, targetVersion: number) {
  confirmOverlap(info, input)
  // Legacy overlapReason may still arrive, but never supplies the authorization's audit reason.
  return { schemaVersion: 1, actorId, authorizedAt: new Date().toISOString(), reason: "Encaixe confirmado manualmente pelo proprietário", targetVersion,
    startsAt: info.startsAt, endsAt: info.endsAt, conflicts: info.conflicts.map(({ customerName: _name, ...c }) => { void _name; return c }) }
}
