import { readCalendar } from "@/lib/agenda/production"
import { calendarRead } from "@/lib/agenda/http"
import { check } from "@/lib/agenda/errors"
export const GET = calendarRead((ctx, _request, id) => {
  check(ctx.session.tenantRole === "BARBERSHOP_OWNER", 403, "Somente o proprietário administra horários.")
  return readCalendar(ctx, id)
}, true)
// PATCH/DELETE intentionally absent: editing creates a new immutable aggregate.
