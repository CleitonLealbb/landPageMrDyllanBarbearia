import type { listCalendars, readCalendar } from "@/lib/agenda/calendars"
export type CalendarList = Awaited<ReturnType<typeof listCalendars>>["body"]
export type CalendarDetail = Awaited<ReturnType<typeof readCalendar>>["body"]
export type { CalendarInput } from "@/lib/agenda/calendar-validation"
export const weekdayNames = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"]
export const minuteLabel = (minute: number) => `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`
export const minuteValue = (value: string, end = false) => value ? end && value === "00:00" ? 1440 : Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : 0
