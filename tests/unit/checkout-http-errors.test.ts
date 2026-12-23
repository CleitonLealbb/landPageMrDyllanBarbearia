import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { describe, expect, it, vi } from "vitest"
import { CheckoutHttp, CheckoutRequestError, GENERIC_CHECKOUT_ERROR, controlledMessage } from "@/features/checkout/http"

const failing = (status: number, body: string, contentType = "application/json") =>
  new CheckoutHttp(vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { status, headers: { "Content-Type": contentType } })))
async function errorOf(http: CheckoutHttp) {
  const error = await http.get("sales/sale").then(() => null, cause => cause)
  expect(error).toBeInstanceOf(CheckoutRequestError)
  return error as CheckoutRequestError
}
const technical = [
  ["Prisma error name and code", "PrismaClientKnownRequestError P2002: Unique constraint failed on the fields"],
  ["raw constraint", 'duplicate key value violates unique constraint "Sale_one_active_appointment"'],
  ["SQLSTATE", "SQLSTATE 40P01 deadlock detected"],
  ["bare SQLSTATE code", "Falha 23505 ao gravar"],
  ["stack trace", "TypeError: x is undefined\n    at finalize (finalization.ts:10:3)"],
  ["SQL statement", 'INSERT INTO "Payment" VALUES ($1)'],
  ["connection URL", "postgresql://user:secret@host:5432/db"],
  ["Prisma meta", "meta: { target: [\"phoneNormalized\"] }"],
  ["raw identifier", "SECRET_SQL_QUERY_stack"],
  ["single raw token", "SECRET"],
  ["JSON payload", "{\"code\":\"P2002\"}"],
] as const

describe("Checkout client error messages", () => {
  it.each([400, 401, 403, 404, 409, 422])("status %i shows the controlled API message", async status => {
    const error = await errorOf(failing(status, JSON.stringify({ message: "Estoque insuficiente." })))
    expect(error.status).toBe(status)
    expect(error.message).toBe("Estoque insuficiente.")
  })
  it.each([
    ["500 with a message", 500, JSON.stringify({ message: "Erro interno detalhado do servidor." }), GENERIC_CHECKOUT_ERROR],
    ["503 with a message", 503, JSON.stringify({ message: "Banco fora do ar em host-x." }), "Serviço temporariamente indisponível. Tente novamente."],
    ["409 with invalid JSON", 409, "{not json", "Os dados mudaram ou há um conflito. Atualize o catálogo e confira estoque, caixa e pagamentos."],
    ["409 with unexpected text", 409, "<html>Bad gateway</html>", "Os dados mudaram ou há um conflito. Atualize o catálogo e confira estoque, caixa e pagamentos."],
    ["422 without message", 422, JSON.stringify({ error: "x" }), GENERIC_CHECKOUT_ERROR],
    ["400 with non-string message", 400, JSON.stringify({ message: { detail: "x" } }), "Confira os dados informados."],
    ["400 with empty message", 400, JSON.stringify({ message: "   " }), "Confira os dados informados."],
    ["409 with oversized message", 409, JSON.stringify({ message: "a".repeat(501) }), "Os dados mudaram ou há um conflito. Atualize o catálogo e confira estoque, caixa e pagamentos."],
  ] as const)("%s uses the generic message", async (_case, status, body, expected) => {
    const error = await errorOf(failing(status, body, body.startsWith("{") ? "application/json" : "text/html"))
    expect(error.message).toBe(expected)
  })
  it.each(technical)("4xx with %s never reaches the client", async (_case, message) => {
    const error = await errorOf(failing(409, JSON.stringify({ message, stack: "at x", meta: { code: "23505" } })))
    expect(error.message).toBe("Os dados mudaram ou há um conflito. Atualize o catálogo e confira estoque, caixa e pagamentos.")
    expect(error.message).not.toContain(message)
  })
  it("every controlled message the Checkout/benefit/customer services emit passes the client filter", () => {
    const sources = (directory: string): string[] => readdirSync(directory).flatMap(name => {
      const full = path.join(directory, name)
      return statSync(full).isDirectory() ? sources(full) : full.endsWith(".ts") ? [full] : []
    })
    const messages = new Set<string>()
    for (const file of ["src/lib/checkout", "src/lib/benefits", "src/lib/customers"].flatMap(sources)) {
      for (const match of readFileSync(file, "utf8").matchAll(/(?:\bcheck\(|new CheckoutError\()[^\n]*?\b[1-4]\d\d, "([^"\n]+)"\)/g)) messages.add(match[1])
    }
    expect(messages.size).toBeGreaterThan(50)
    expect([...messages].filter(message => controlledMessage(409, { message }) !== message)).toEqual([])
  })
})
