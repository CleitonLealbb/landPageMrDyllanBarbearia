import { Prisma } from "@prisma/client"
import { NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { prisma } from "@/lib/prisma"
import { check, errorResponse } from "@/lib/checkout/errors"
import { idempotencyKey } from "@/lib/checkout/validation"
import type { Context } from "@/lib/checkout/authorization"
import { createCustomerServices, requireCustomerContext } from "./services"
export const customers = createCustomerServices(prisma)
export async function customerContext(): Promise<Context> {
  const session = await getSession(); check(session, 401, "Não autenticado.")
  check(session.globalRole === null && session.barbershopId, 403, "Acesso negado.")
  const ctx = { session, barbershopId: session.barbershopId } as Context
  requireCustomerContext(ctx); return ctx
}
export const customerResponse = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } })
export function customerError(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && Array.isArray(error.meta?.target) && error.meta.target.includes("phoneNormalized")) return customerResponse({ message: "Já existe um cliente com este telefone nesta barbearia. Confira os cadastros ativos e inativos." }, 409)
  return errorResponse(error)
}
export async function customerBody(request: Request) {
  check(request.headers.get("content-type")?.includes("application/json"), 400, "Envie os dados em JSON.")
  const text = await request.text(); check(new TextEncoder().encode(text).length <= 16384, 413, "Cadastro muito grande.")
  return { raw: JSON.parse(text), key: idempotencyKey.parse(request.headers.get("Idempotency-Key")) }
}
