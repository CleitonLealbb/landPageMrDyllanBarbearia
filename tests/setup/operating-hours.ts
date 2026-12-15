import type { CalendarDetail, CalendarList } from "@/features/agenda/calendars/types"
import type { CalendarRow } from "@/features/agenda/calendars/operating-types"
export const hoursNow = () => new Date("2026-11-03T12:00:00Z")
export function hoursRow(overrides: Partial<CalendarRow> = {}): CalendarRow {
  return { publishedByName: "Proprietário histórico", createdAt: "2020-01-01T00:00:00Z", sourceCalendarId: null, basePublicationId: null, draftCompatible: false, id: "general", scope: "SHOP", professionalId: null, revision: 1, state: "PUBLISHED", timezone: "America/Cuiaba", effectiveFrom: "2020-01-01T04:00:00.000Z", effectiveUntil: null, publishedAt: "2020-01-01T04:00:00.000Z", reason: "Funcionamento", expectedRevision: 1,
    week: Array.from({ length: 7 }, (_, weekday) => ({ weekday, windows: weekday === 0 ? [] : [{ startMinute: 480, endMinute: 720, validFrom: "2020-01-01", validUntil: null }, { startMinute: 810, endMinute: 1200, validFrom: "2020-01-01", validUntil: null }] })), exceptions: [], ...overrides }
}
export function hoursData(items: CalendarRow[] = [hoursRow()]): CalendarList { return { city: "Cuiab\u00e1", timezone: "America/Cuiaba", today: "2026-11-03", professionals: [{ id: "pro", name: "Profissional A" }, { id: "second-pro", name: "Profissional B" }], items, hasMore: false, page: 1 } }
export function hoursDraft(overrides: Partial<CalendarRow> = {}) { return hoursRow({ createdAt: "2026-11-03T08:00:00Z", sourceCalendarId: "general", basePublicationId: "general", draftCompatible: true, id: "draft", state: "DRAFT", revision: 2, publishedAt: null, effectiveFrom: "2026-11-04T04:00:00.000Z", ...overrides }) }
export function hoursDetail(row: CalendarRow = hoursDraft(), outside = 0): CalendarDetail { return { ...row, impact: { checked: 3, outsideWindows: outside, incomplete: false, message: "Atendimentos preservados" } } }
