import { inheritCalendar } from "@/lib/agenda/production"
import { write } from "@/lib/agenda/http"
import { inheritCalendarSchema } from "@/lib/agenda/calendar-validation"
export const POST = write("calendar", inheritCalendarSchema, (ctx, key, input, id) => inheritCalendar(ctx, key, id, input), true)
