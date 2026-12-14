import { Prisma } from "@prisma/client"
import type { AgendaDatabase } from "./client"
import { availableWindows, assertInterval, revisionAt, type CalendarRevision } from "./foundation"
import { localParts } from "./dates"
import { check } from "./errors"
const calendarSelect = { id: true, scope: true, professionalId: true, timezoneSnapshot: true, effectiveFrom: true, effectiveUntil: true,
  weeklyWindows: { select: { weekday: true, startMinute: true, endMinute: true, validFrom: true, validUntil: true } },
  dateExceptions: { select: { date: true, kind: true, windows: { select: { startMinute: true, endMinute: true } } } } } satisfies Prisma.ScheduleCalendarSelect
const compatibleOrHistorical = (row: { timezoneSnapshot: string; effectiveUntil: Date | null }, timezone: string) => row.timezoneSnapshot === timezone || row.effectiveUntil !== null && row.effectiveUntil.getTime() <= Date.now()
export async function dayAvailability(db: AgendaDatabase, tenant: string, professionalId: string, at: Date, timezone: string) {
  const rows = await db.scheduleCalendar.findMany({ where: { barbershopId: tenant, publishedAt: { not: null }, effectiveFrom: { lte: at }, OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: at } }], AND: [{ OR: [{ scope: "SHOP", professionalId: null }, { scope: "PROFESSIONAL", professionalId }] }] }, select: calendarSelect, take: 3 })
  check(rows.every(row => compatibleOrHistorical(row, timezone)), 409, "Calendário publicado incompatível com o fuso atual da barbearia.")
  // A closed historical publication stays readable in its own snapshot zone.
  // Never reinterpret its civil windows as bookable slots in the new zone.
  if (rows.some(row => row.timezoneSnapshot !== timezone)) return { published: false, calendarIds: rows.map(row => row.id), windows: [], validUntil: at }
  const convert = (row: typeof rows[number]): CalendarRevision => ({ effectiveFrom: row.effectiveFrom, effectiveUntil: row.effectiveUntil, weekly: row.weeklyWindows.map(w => ({ ...w, validFrom: w.validFrom.toISOString().slice(0, 10), validUntil: w.validUntil?.toISOString().slice(0, 10) ?? null })), exceptions: row.dateExceptions.map(e => ({ ...e, date: e.date.toISOString().slice(0, 10) })) })
  const shop = revisionAt(rows.filter(row => row.scope === "SHOP").map(convert), at)
  const pro = revisionAt(rows.filter(row => row.scope === "PROFESSIONAL").map(convert), at)
  return { published: shop !== null, calendarIds: rows.map(row => row.id), windows: availableWindows(shop, pro, localParts(at, timezone).date), validUntil: rows.reduce<Date | null>((limit, row) => row.effectiveUntil && (!limit || row.effectiveUntil < limit) ? row.effectiveUntil : limit, null) }
}
export async function assertAvailable(db: AgendaDatabase, tenant: string, professionalId: string, startsAt: Date, endsAt: Date, timezone: string, excludeAppointmentId?: string, inspectAppointments = false) {
  assertInterval({ startsAt, endsAt })
  check(endsAt.getTime() - startsAt.getTime() <= 86400000, 400, "Duração excede o limite operacional.")
  const start = localParts(startsAt, timezone)
  const availability = await dayAvailability(db, tenant, professionalId, startsAt, timezone)
  check(availability.published, 409, "Sem calendário publicado para este horário.")
  check(availability.windows.some(w => w.startMinute <= start.minute && start.minute < w.endMinute), 409, "Horário fora da jornada publicada.")
  // Validate elapsed UTC minutes, including both occurrences during a DST
  // fold. Comparing only local start/end minutes incorrectly rejects a fold
  // or overlooks an unavailable minute traversed by the actual interval.
  const instants = Array.from({ length: Math.ceil((endsAt.getTime() - startsAt.getTime()) / 60000) }, (_, minute) => new Date(startsAt.getTime() + minute * 60000))
  instants.push(new Date(endsAt.getTime() - 1))
  check(instants.every(at => { const local = localParts(at, timezone); return local.date === start.date && availability.windows.some(w => w.startMinute <= local.minute && local.minute < w.endMinute) }) && (!availability.validUntil || endsAt <= availability.validUntil), 409, "A duração selecionada ultrapassa a janela disponível ou atravessa um intervalo.")
  const conflict = await db.scheduleEntry.findFirst({ where: { barbershopId: tenant, professionalId, releasedAt: null, startsAt: { lt: endsAt }, endsAt: { gt: startsAt }, ...(excludeAppointmentId ? { OR: [{ appointmentId: null }, { appointmentId: { not: excludeAppointmentId } }] } : {}) }, select: { id: true, kind: true } })
  check(!conflict || inspectAppointments && conflict.kind === "APPOINTMENT", 409, conflict?.kind === "BLOCK" ? "Horário bloqueado." : "Horário ocupado por outro atendimento.")
}

export async function daySegments(db: AgendaDatabase, tenant: string, professionalId: string, from: Date, to: Date, timezone: string) {
  const rows = await db.scheduleCalendar.findMany({ where: { barbershopId: tenant, publishedAt: { not: null }, effectiveFrom: { lt: to }, OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: from } }], AND: [{ OR: [{ scope: "SHOP", professionalId: null }, { scope: "PROFESSIONAL", professionalId }] }] }, select: calendarSelect, take: 101 })
  check(rows.length <= 100 && rows.every(row => compatibleOrHistorical(row, timezone)), 409, "Calendário incompatível ou com revisões em excesso.")
  const points = [...new Set([from.getTime(), to.getTime(), ...rows.flatMap(r => [r.effectiveFrom.getTime(), r.effectiveUntil?.getTime() ?? to.getTime()]).filter(t => t > from.getTime() && t < to.getTime())])].sort((a, b) => a - b)
  const convert = (row: typeof rows[number]): CalendarRevision => ({ effectiveFrom: row.effectiveFrom, effectiveUntil: row.effectiveUntil, weekly: row.weeklyWindows.map(w => ({ ...w, validFrom: w.validFrom.toISOString().slice(0, 10), validUntil: w.validUntil?.toISOString().slice(0, 10) ?? null })), exceptions: row.dateExceptions.map(e => ({ ...e, date: e.date.toISOString().slice(0, 10) })) })
  return points.slice(0, -1).map((start, index) => {
    const at = new Date(start), active = rows.filter(row => row.effectiveFrom <= at && (!row.effectiveUntil || row.effectiveUntil > at))
    const historical = active.some(row => row.timezoneSnapshot !== timezone)
    const shop = revisionAt(active.filter(r => r.scope === "SHOP").map(convert), at), pro = revisionAt(active.filter(r => r.scope === "PROFESSIONAL").map(convert), at)
    return { startsAt: at.toISOString(), endsAt: new Date(points[index + 1]).toISOString(), published: !historical && shop !== null, windows: historical ? [] : availableWindows(shop, pro, localParts(at, timezone).date) }
  })
}
