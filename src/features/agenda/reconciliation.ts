import type { Appointment, Bootstrap } from "./types"
import { civil, currentEntry } from "./helpers"

export function newestAppointment(current: Appointment | undefined, incoming: Appointment) {
  if (!current) return incoming
  if (current.version > incoming.version) return current
  if (current.version === incoming.version && current.updatedAt > incoming.updatedAt) return current
  return JSON.stringify(current) === JSON.stringify(incoming) ? current : incoming
}
export function belongsToDay(row: Appointment, day: Bootstrap) {
  const entry = currentEntry(row)
  return !!entry && civil(entry.startsAt, day.timezone).date === day.date
}
// Complete, paginated server snapshots own removals. Writes confirmed after a
// read started are retained even if that older read does not contain them yet.
export function reconcileDay(incoming: Bootstrap, current: Bootstrap | undefined, protectedRows: Appointment[]) {
  const previous = new Map(current?.appointments.items.map(row => [row.id, row]))
  const rows = new Map(incoming.appointments.items.map(row => [row.id, newestAppointment(previous.get(row.id), row)]))
  for (const row of protectedRows) rows.set(row.id, newestAppointment(rows.get(row.id), row))
  const items = [...rows.values()].filter(row => belongsToDay(row, incoming))
  return { ...incoming, appointments: { ...incoming.appointments, items } }
}
export function upsertAppointment(day: Bootstrap, row: Appointment) {
  const previous = day.appointments.items.find(item => item.id === row.id)
  const chosen = newestAppointment(previous, row)
  const items = day.appointments.items.filter(item => item.id !== row.id)
  if (belongsToDay(chosen, day)) items.push(chosen)
  if (!previous && items.length === day.appointments.items.length) return day
  return { ...day, appointments: { ...day.appointments, items } }
}
