import { transition } from "@/lib/agenda/production"
import { write } from "@/lib/agenda/http"
import { transitionSchema } from "@/lib/agenda/validation"
export const POST = write("start", transitionSchema, (ctx, key, input, id) => transition(ctx, key, id, "start", input), true)
