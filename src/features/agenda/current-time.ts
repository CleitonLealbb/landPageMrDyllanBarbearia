import { civil } from "./helpers"

// The instant is an epoch timestamp, never a browser-local wall-clock value.
// civil() applies the tenant's IANA zone once. No offset is reapplied afterwards.
export const barbershopClock = (instant: number, timezone: string) => civil(instant, timezone)

export function currentTimePosition(instant: number, timezone: string, viewedDate: string, gridStart: number, gridEnd: number) {
  if (!Number.isFinite(instant) || !Number.isInteger(gridStart) || !Number.isInteger(gridEnd) || gridStart < 0 || gridEnd > 1440 || gridStart >= gridEnd) throw new RangeError("Invalid agenda clock bounds")
  const local = barbershopClock(instant, timezone)
  return {
    visible: local.date === viewedDate && local.minute >= gridStart && local.minute < gridEnd,
    elapsedMinutes: local.minute - gridStart,
    today: local.date,
    time: local.time,
  }
}

export const AGENDA_CLOCK_INTERVAL = 30000
export function observeAgendaClock(update: (instant: number) => void) {
  const timer = setInterval(() => update(Date.now()), AGENDA_CLOCK_INTERVAL)
  return () => clearInterval(timer)
}
