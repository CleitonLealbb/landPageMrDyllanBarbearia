import { readCompanyLocation, saveCompanyLocation } from "@/lib/agenda/production"
import { calendarRead, write } from "@/lib/agenda/http"
import { saveLocationSchema } from "@/lib/agenda/company-location"
export const GET = calendarRead(ctx => readCompanyLocation(ctx))
export const PUT = write("calendar", saveLocationSchema, (ctx, key, input) => saveCompanyLocation(ctx, key, input))
