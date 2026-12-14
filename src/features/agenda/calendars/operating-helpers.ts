import { addDays, civil } from "../helpers"
import type { CalendarInput, CalendarList } from "./types"
import type { CalendarRow } from "./operating-types"
export const weekOrder = [1, 2, 3, 4, 5, 6, 0]
export const scopeMatches = (row: CalendarRow, professionalId: string | null) => professionalId === null ? row.scope === "SHOP" : row.scope === "PROFESSIONAL" && row.professionalId === professionalId
export function lastPublication(records: CalendarRow[], professionalId: string | null) { return records.filter(r => scopeMatches(r, professionalId) && r.state === "PUBLISHED").sort((a, b) => b.revision - a.revision)[0] ?? null }
export function activePublication(records: CalendarRow[], professionalId: string | null, now: Date) { return records.find(r => scopeMatches(r, professionalId) && r.state === "PUBLISHED" && Date.parse(r.effectiveFrom) <= now.getTime() && (!r.effectiveUntil || now.getTime() < Date.parse(r.effectiveUntil))) ?? null }
export function pendingDrafts(records: CalendarRow[]) {
  return records.filter(r => { const latest = lastPublication(records, r.scope === "SHOP" ? null : r.professionalId); return r.state === "DRAFT" && r.draftCompatible && r.revision > (latest?.revision ?? 0) && r.basePublicationId === (latest?.id ?? null) }).sort((a, b) => b.revision - a.revision || (Date.parse(b.createdAt ?? "") || 0) - (Date.parse(a.createdAt ?? "") || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}
export function inputFrom(row: CalendarRow | null, data: CalendarList, professionalId: string | null, records: CalendarRow[]): CalendarInput {
  const previous = lastPublication(records, professionalId), lastDate = previous ? civil(previous.effectiveFrom, data.timezone).date : null
  const date = previous ? addDays(lastDate && lastDate > data.today ? lastDate : data.today, 1) : data.today
  return { scope: professionalId ? "PROFESSIONAL" : "SHOP", professionalId, ...(row && scopeMatches(row, professionalId) ? { sourceCalendarId: row.id } : {}), date, time: "00:00", reason: "", week: row ? row.week.map(d => ({ ...d, windows: d.windows.map(w => ({ ...w })) })) : Array.from({ length: 7 }, (_, weekday) => ({ weekday, windows: [] })), exceptions: row ? row.exceptions.map(e => ({ ...e, windows: e.windows.map(w => ({ ...w })) })) : [] }
}
export function draftFrom(row: CalendarRow): CalendarInput {
  const start = civil(row.effectiveFrom, row.timezone), offset = (Date.parse(`${start.date}T${start.time}:00Z`) - Date.parse(row.effectiveFrom)) / 60000
  return { scope: row.scope, professionalId: row.professionalId, sourceCalendarId: row.id, date: start.date, time: start.time, offsetMinutes: offset, reason: row.reason, week: row.week.map(d => ({ ...d, windows: d.windows.map(w => ({ ...w })) })), exceptions: row.exceptions.map(e => ({ ...e, windows: e.windows.map(w => ({ ...w })) })) }
}
export function breaks(windows: CalendarInput["week"][number]["windows"]) { const ordered = [...windows].sort((a, b) => a.startMinute - b.startMinute); return ordered.slice(0, -1).flatMap((w, i) => w.endMinute < ordered[i + 1].startMinute ? [{ startMinute: w.endMinute, endMinute: ordered[i + 1].startMinute }] : []) }
export function withBreaks(start: number, end: number, pauses: { startMinute: number; endMinute: number }[]): CalendarInput["week"][number]["windows"] {
  const ordered = [...pauses].sort((a, b) => a.startMinute - b.startMinute)
  if (start >= end || start < 0 || end > 1440 || ordered.some((p, i) => p.startMinute <= start || p.endMinute >= end || p.startMinute >= p.endMinute || i > 0 && ordered[i - 1].endMinute >= p.startMinute)) throw new Error("Confira os intervalos: precisam estar dentro do expediente e não podem se sobrepor.")
  const result: CalendarInput["week"][number]["windows"] = []; let cursor = start
  for (const p of ordered) { result.push({ startMinute: cursor, endMinute: p.startMinute }); cursor = p.endMinute }
  result.push({ startMinute: cursor, endMinute: end }); return result
}
export function copyDays(week: CalendarInput["week"], source: number, targets: number[]) { const row = week.find(d => d.weekday === source); if (!row) return week; return week.map(d => targets.includes(d.weekday) && d.weekday !== source ? { ...d, windows: row.windows.map(w => ({ ...w })) } : d) }

export const publishedHistory = (records: CalendarRow[]) => records.filter(row => row.state === "PUBLISHED").sort((a, b) => Date.parse(b.publishedAt!) - Date.parse(a.publishedAt!) || b.revision - a.revision || a.id.localeCompare(b.id))
