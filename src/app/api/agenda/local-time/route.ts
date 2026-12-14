import { resolveLocalTime } from "@/lib/agenda/production"
import { read } from "@/lib/agenda/http"
import { check } from "@/lib/agenda/errors"
import { localTimeSchema } from "@/lib/agenda/local-time"
export const POST = read(async (ctx, request) => {
  const text = await request.text()
  check(new TextEncoder().encode(text).length <= 1024, 413, "Seleção muito grande.")
  return resolveLocalTime(ctx, localTimeSchema.parse(JSON.parse(text)))
})
