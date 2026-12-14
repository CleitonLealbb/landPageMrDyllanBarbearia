import { publishCalendar } from "@/lib/agenda/production"
import { write } from "@/lib/agenda/http"
import { publishCalendarSchema } from "@/lib/agenda/calendar-validation"
import { check } from "@/lib/agenda/errors"
export const POST = write("calendar", publishCalendarSchema, (ctx, key, input, id) => {
  check(ctx.session.tenantRole === "BARBERSHOP_OWNER", 403, "Somente o proprietário administra horários.")
  return publishCalendar(ctx, key, id, input)
}, true)
