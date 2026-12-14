import { z } from "zod"
import { getId } from "@/lib/checkout/http"
import { previewCashback } from "@/lib/checkout/production"
import { MAX_CENTS } from "@/lib/checkout/validation"

export const GET = getId("checkout:sales", async (ctx, request, id) => {
  const amount = z.coerce.number().int().min(0).max(MAX_CENTS).parse(new URL(request.url).searchParams.get("amountCents") ?? 0)
  return previewCashback(ctx, id, amount)
})
