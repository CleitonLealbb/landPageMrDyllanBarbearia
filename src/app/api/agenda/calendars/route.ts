import { listCalendars, createCalendar } from "@/lib/agenda/production"
import { calendarRead, write } from "@/lib/agenda/http"
import { calendarSchema, calendarQuerySchema } from "@/lib/agenda/calendar-validation"
import { check } from "@/lib/agenda/errors"
export const GET = calendarRead((ctx, request) => {
  check(ctx.session.tenantRole === "BARBERSHOP_OWNER", 403, "Somente o proprietário administra horários.")
  return listCalendars(ctx, calendarQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams)))
})
export const POST = write("calendar", calendarSchema, (ctx, key, input) => {
  check(ctx.session.tenantRole === "BARBERSHOP_OWNER", 403, "Somente o proprietário administra horários.")
  return createCalendar(ctx, key, input)
})
