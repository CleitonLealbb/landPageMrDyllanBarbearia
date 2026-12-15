import { appointmentCheckout } from "@/lib/agenda/production"
import { checkoutSchema } from "@/lib/agenda/checkout"
import { write } from "@/lib/agenda/http"
export const POST = write("checkout", checkoutSchema, (ctx, key, input, id) => appointmentCheckout(ctx, key, id, input), true)
