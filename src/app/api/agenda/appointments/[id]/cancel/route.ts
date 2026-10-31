import { transition } from "@/lib/agenda/production"
import { write } from "@/lib/agenda/http"
import { closeSchema } from "@/lib/agenda/validation"
export const POST = write("cancel", closeSchema, (ctx, key, input, id) => transition(ctx, key, id, "cancel", input), true)
