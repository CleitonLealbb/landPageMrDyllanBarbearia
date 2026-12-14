import { appointmentCheckoutView } from "./appointment-checkout"
import { GRID_LABEL_MINUTES } from "./grid-geometry"
import type { Appointment, Bootstrap, Status, Action } from "./types"
export const statusNames: Record<Status, string> = { SCHEDULED: "Agendado", CONFIRMED: "Confirmado", IN_PROGRESS: "Em atendimento", COMPLETED: "Concluído", CANCELED: "Cancelado", NO_SHOW: "Não compareceu" }
export const blockNames = { LUNCH: "Almoço", ABSENCE: "Ausência", PERSONAL: "Pessoal", MAINTENANCE: "Manutenção", MANUAL: "Manual", OTHER: "Outro" }
export const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100)
export const addDays = (date: string, count: number) => new Date(Date.parse(`${date}T12:00Z`) + count * 86400000).toISOString().slice(0, 10)
export const dateLabel = (date: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "full", timeZone: "UTC" }).format(new Date(`${date}T12:00Z`))
export function civil(at: Date | string | number, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(at))
  const part = (key: string) => parts.find(p => p.type === key)!.value
  return { date: `${part("year")}-${part("month")}-${part("day")}`, time: `${part("hour")}:${part("minute")}`, minute: Number(part("hour")) * 60 + Number(part("minute")) }
}
export const currentEntry = (appointment: Appointment) => appointment.entries.find(e => e.releasedAt === null) ?? appointment.entries[0]
export const clock = (at: string, timezone: string) => civil(at, timezone).time
export function appointmentActions(row: Appointment, p: Bootstrap["permissions"], now = new Date()): Action[] {
  const result: Action[] = [], early = row.status === "SCHEDULED" || row.status === "CONFIRMED"
  if (row.status === "SCHEDULED" && p.confirm) result.push("confirm")
  if (early && p.start) result.push("start")
  if ((early || row.status === "IN_PROGRESS") && p.cancel && !row.sales.some(s => s.status === "PAID")) result.push("cancel")
  const entry = currentEntry(row)
  if (early && p.noShow && entry && new Date(entry.startsAt) <= now) result.push("no-show")
  if (["send", "resend"].includes(appointmentCheckoutView(row, p.checkout).kind)) result.push("checkout")
  return result
}
export type Slot = { at: string; end: string; time: string; minute: number; offset: number; label: string }
// Enumerate real instants, not fabricated local hours. Gaps vanish; folds have
// two distinct rows and explicit offsets. No browser/machine timezone is used.
export function daySlots(date: string, timezone: string, from = 480, to = 1200, stepMinutes = GRID_LABEL_MINUTES): Slot[] {
  const anchor = Date.parse(`${date}T00:00Z`), slots: Slot[] = []
  const format = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
  for (let at = anchor - 15 * 3600000; at < anchor + 40 * 3600000; at += stepMinutes * 60000) {
    const parts = format.formatToParts(new Date(at)), part = (key: string) => parts.find(p => p.type === key)!.value
    if (`${part("year")}-${part("month")}-${part("day")}` !== date) continue
    const minute = Number(part("hour")) * 60 + Number(part("minute"))
    if (minute < from || minute >= to) continue
    const time = `${part("hour")}:${part("minute")}`, offset = (Date.parse(`${date}T${time}:00Z`) - at) / 60000
    slots.push({ at: new Date(at).toISOString(), end: new Date(at + stepMinutes * 60000).toISOString(), minute, time, offset, label: time })
  }
  return slots.map(slot => ({ ...slot, label: slots.filter(other => other.time === slot.time).length > 1 ? `${slot.time} (UTC${slot.offset >= 0 ? "+" : ""}${slot.offset / 60})` : slot.time }))
}
export function slotAvailable(day: Bootstrap, professionalId: string, slot: Slot) {
  const availability = day.availability.find(a => a.professionalId === professionalId)
  const segment = availability?.segments?.find(s => Date.parse(s.startsAt) <= Date.parse(slot.at) && Date.parse(slot.end) <= Date.parse(s.endsAt))
  if (availability?.segments?.length && !segment) return false
  const windows = segment?.windows ?? availability?.windows
  if (!(segment?.published ?? availability?.published) || !windows?.some(w => w.startMinute <= slot.minute && slot.minute + (Date.parse(slot.end) - Date.parse(slot.at)) / 60000 <= w.endMinute) || !segment && availability?.validUntil && new Date(slot.end) > new Date(availability.validUntil)) return false
  const overlap = (entry: { startsAt: string; endsAt: string }) => Date.parse(entry.startsAt) < Date.parse(slot.end) && Date.parse(entry.endsAt) > Date.parse(slot.at)
  return !day.blocks.some(b => b.professionalId === professionalId && overlap(b)) && !day.appointments.items.some(a => a.professionalId === professionalId && a.entries.some(e => e.releasedAt === null && overlap(e)))
}

export function selectionIssue(day: Bootstrap, professionalId: string, at: Date, minutes: number, excludeId?: string) {
  const a = day.availability.find(a => a.professionalId === professionalId), end = new Date(at.getTime() + minutes * 60000)
  const segment = a?.segments?.find(s => Date.parse(s.startsAt) <= at.getTime() && at.getTime() < Date.parse(s.endsAt))
  if (a?.segments?.length && !segment) return "Sem calendário publicado para este horário."
  if (!(segment?.published ?? a?.published)) return "Sem calendário publicado para este horário."
  const windows = segment?.windows ?? a!.windows, start = civil(at, day.timezone)
  if (start.date !== day.date || !windows.some(w => w.startMinute <= start.minute && start.minute < w.endMinute)) return "Horário fora da jornada publicada."
  if (segment && end > new Date(segment.endsAt) || !segment && a?.validUntil && end > new Date(a.validUntil)) return "O serviço ultrapassa a vigência da janela publicada."
  for (let t = at.getTime(); t < end.getTime(); t += 60000) { const p = civil(new Date(t), day.timezone); if (p.date !== day.date || !windows.some(w => w.startMinute <= p.minute && p.minute < w.endMinute)) return "O serviço ultrapassa a janela disponível ou atravessa um intervalo."
  }
  const overlaps = (e: { startsAt: string; endsAt: string }) => Date.parse(e.startsAt) < end.getTime() && Date.parse(e.endsAt) > at.getTime()
  if (day.blocks.some(b => b.professionalId === professionalId && overlaps(b))) return "Horário bloqueado."
  if (day.appointments.items.some(row => row.id !== excludeId && row.professionalId === professionalId && row.entries.some(e => e.releasedAt === null && overlaps(e)))) return "Horário ocupado por outro atendimento."
  return null
}
