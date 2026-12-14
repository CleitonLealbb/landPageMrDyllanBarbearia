import { previewAppointment } from "@/lib/agenda/production"
import { read } from "@/lib/agenda/http"
import { previewSchema } from "@/lib/agenda/validation"
import { check } from "@/lib/agenda/errors"
import { assertOverlapIntent } from "@/lib/agenda/overlap"

export const POST = read(async (ctx, request) => {
  check(Number(request.headers.get("content-length") ?? 0) <= 65536, 413, "Corpo da requisição muito grande.")
  const text = await request.text()
  check(new TextEncoder().encode(text).length <= 65536, 413, "Corpo da requisição muito grande.")
  const input = previewSchema.parse(JSON.parse(text))
  assertOverlapIntent(input, ctx.session.tenantRole)
  if (ctx.session.tenantRole === "BARBER") check(input.mode === "CREATE" && ctx.session.type === "USER", 403, "Operação não permitida.")
  return previewAppointment(ctx, input)
})
