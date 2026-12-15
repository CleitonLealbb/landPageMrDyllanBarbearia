import type { Appointment } from "./types"
import { currentEntry } from "./helpers"

// Interval partitioning per professional. Adjacent [start,end) cards share a
// lane; connected overlap groups use a common width so no card covers another.
export function appointmentLanes(rows: Appointment[], extra: { id: string; professionalId: string; startsAt: string; endsAt: string }[] = []) {
  const result = new Map<string, { lane: number; columns: number }>()
  for (const professionalId of new Set([...rows, ...extra].map(row => row.professionalId))) {
    const sorted = rows.filter(row => row.professionalId === professionalId && !["CANCELED", "NO_SHOW"].includes(row.status) && currentEntry(row)?.releasedAt === null)
      .map(row => ({ id: row.id, start: Date.parse(currentEntry(row)!.startsAt), end: Date.parse(currentEntry(row)!.endsAt) }))
      .concat(extra.filter(row => row.professionalId === professionalId).map(row => ({ id: row.id, start: Date.parse(row.startsAt), end: Date.parse(row.endsAt) })))
      .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id))
    let group: { id: string; lane: number }[] = [], ends: number[] = [], groupEnd = 0
    const flush = () => { for (const item of group) result.set(item.id, { lane: item.lane, columns: ends.length }); group = []; ends = [] }
    for (const row of sorted) {
      if (row.start >= groupEnd) flush()
      let lane = ends.findIndex(end => end <= row.start)
      if (lane < 0) lane = ends.length
      ends[lane] = row.end
      group.push({ id: row.id, lane }); groupEnd = Math.max(groupEnd, row.end)
    }
    flush()
  }
  return result
}
