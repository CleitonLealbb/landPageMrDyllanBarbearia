import { createAppointment, listAppointments } from "@/lib/agenda/production"
import { read, write } from "@/lib/agenda/http"
import { createSchema, querySchema } from "@/lib/agenda/validation"
export const GET = read((ctx, request) => listAppointments(ctx, querySchema.parse(Object.fromEntries(new URL(request.url).searchParams))))
export const POST = write("create", createSchema, (ctx, key, input) => createAppointment(ctx, key, input))
