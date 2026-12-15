import { z } from "zod"
import { date, time, reason, version } from "./validation"
import { identifier } from "@/lib/checkout/validation"
const minute = z.number().int().min(0).max(1440)
const window = z.object({ startMinute: minute, endMinute: minute }).strict().refine(w => w.startMinute < w.endMinute && w.startMinute < 1440)
const weeklyWindow = window.safeExtend({ validFrom: date.optional(), validUntil: date.nullable().optional() }).refine(w => !w.validUntil || !w.validFrom || w.validFrom < w.validUntil)
export const calendarSchema = z.object({
  scope: z.enum(["SHOP", "PROFESSIONAL"]), professionalId: identifier.nullable().optional(), sourceCalendarId: identifier.optional(),
  date, time, offsetMinutes: z.number().int().min(-1440).max(1440).optional(), reason,
  week: z.array(z.object({ weekday: z.number().int().min(0).max(6), windows: z.array(weeklyWindow).max(12) }).strict()).length(7),
  exceptions: z.array(z.object({ date, kind: z.enum(["CLOSED", "REPLACE_WINDOWS"]), reason, windows: z.array(window).max(12) }).strict()).max(100),
}).strict().superRefine((value, ctx) => {
  const invalid = () => ctx.addIssue({ code: "custom", message: "Janelas, vigência ou composição inválidas." })
  if ((value.scope === "SHOP" && value.professionalId) || (value.scope === "PROFESSIONAL" && !value.professionalId) || new Set(value.week.map(d => d.weekday)).size !== 7 || new Set(value.exceptions.map(d => d.date)).size !== value.exceptions.length) invalid()
  for (const day of value.week) for (let i = 0; i < day.windows.length; i++) {
    const a = day.windows[i], from = a.validFrom ?? value.date
    if (a.validUntil && a.validUntil <= from) invalid()
    for (const b of day.windows.slice(i + 1)) if (a.startMinute < b.endMinute && b.startMinute < a.endMinute && from < (b.validUntil ?? "9999-12-31") && (b.validFrom ?? value.date) < (a.validUntil ?? "9999-12-31")) invalid()
  }
  for (const e of value.exceptions) {
    if ((e.kind === "CLOSED") !== (e.windows.length === 0)) invalid()
    for (let i = 0; i < e.windows.length; i++) for (const b of e.windows.slice(i + 1)) if (e.windows[i].startMinute < b.endMinute && b.startMinute < e.windows[i].endMinute) invalid()
  }
})
export const publishCalendarSchema = z.object({ expectedRevision: version, acknowledgeImpact: z.boolean(), reason }).strict()
export const calendarQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(10000).default(1), pageSize: z.coerce.number().int().min(1).max(50).default(20) }).strict()
export type CalendarInput = z.infer<typeof calendarSchema>

export const inheritCalendarSchema = z.object({ expectedRevision: version, expectedShopRevision: version, reason }).strict()
