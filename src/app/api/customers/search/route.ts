import { customers, customerContext, customerError, customerResponse } from "@/lib/customers/http"
import { check } from "@/lib/checkout/errors"

// Sensitive search terms belong in a body, never in browser/access-log URLs.
export async function POST(request: Request) {
  try {
    const ctx = await customerContext()
    check(request.headers.get("content-type")?.includes("application/json"), 400, "Envie os dados em JSON.")
    const text = await request.text()
    check(new TextEncoder().encode(text).length <= 2048, 413, "Busca muito grande.")
    return customerResponse(await customers.list(ctx, JSON.parse(text)))
  } catch (error) { return customerError(error) }
}
