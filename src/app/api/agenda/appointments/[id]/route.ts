import { editAppointment, readAppointment } from "@/lib/agenda/production"
import { read, write } from "@/lib/agenda/http"
import { editSchema } from "@/lib/agenda/validation"
export const GET = read((ctx, _request, id) => readAppointment(ctx, id), true)
export const PATCH = write("edit", editSchema, (ctx, key, input, id) => editAppointment(ctx, key, id, input), true)
