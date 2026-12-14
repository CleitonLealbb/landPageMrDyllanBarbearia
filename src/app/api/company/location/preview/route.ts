import { previewCompanyLocation } from "@/lib/agenda/production"
import { calendarRead } from "@/lib/agenda/http"
import { companyLocationSchema } from "@/lib/agenda/company-location"
import { check } from "@/lib/agenda/errors"
export const POST = calendarRead(async (ctx, request) => {
  const text = await request.text()
  check(new TextEncoder().encode(text).length <= 4096, 413, "Localização muito extensa.")
  return previewCompanyLocation(ctx, companyLocationSchema.parse(JSON.parse(text)))
})
