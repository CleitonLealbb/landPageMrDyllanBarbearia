import { localInstant } from "./foundation"
import { check, AgendaError } from "./errors"
export function instant(date: string, time: string, timezone: string, offsetMinutes?: number) {
  try { return localInstant(date, time, timezone, offsetMinutes) } catch { throw new AgendaError(400, "Horário inexistente ou repetido no fuso da barbearia. Confira a data e, quando solicitado, escolha a ocorrência.") }
}
export function localParts(at: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at)
  const part = (type: string) => parts.find(row => row.type === type)!.value
  return { date: `${part("year")}-${part("month")}-${part("day")}`, minute: Number(part("hour")) * 60 + Number(part("minute")) }
}
export function period(from: string, to: string, timezone: string) {
  const days = (Date.parse(`${to}T00:00Z`) - Date.parse(`${from}T00:00Z`)) / 86400000
  check(days > 0 && days <= 31, 400, "O período deve conter entre 1 e 31 dias; o limite final é exclusivo.")
  return { startsAt: dayStart(from, timezone), endsAt: dayStart(to, timezone) }
}
// Some IANA zones start a civil day after 00:00 because of DST. Never silently
// shift an appointment, but date-only queries use the first valid civil minute.
function dayStart(date: string, timezone: string) {
  for (let minute = 0; minute < 180; minute++) {
    const time = `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`
    try { return localInstant(date, time, timezone) } catch (error) {
      if (error instanceof Error && error.message === "Ambiguous local time requires an explicit offset") {
        // Date-only reads cover BOTH occurrences; pick the earliest valid
        // occurrence. Mutations still require an explicit ambiguous offset.
        const candidates: Date[] = []
        for (let offset = -1440; offset <= 1440; offset++) {
          try { candidates.push(localInstant(date, time, timezone, offset)) } catch { /* Offset does not represent this civil minute. */ }
        }
        if (candidates.length) return new Date(Math.min(...candidates.map(at => at.getTime())))
      }
    }
  }
  throw new AgendaError(400, "Dia civil inexistente ou ambíguo no fuso da barbearia.")
}
export const nextDate = (date: string) => new Date(Date.parse(`${date}T00:00Z`) + 86400000).toISOString().slice(0, 10)
