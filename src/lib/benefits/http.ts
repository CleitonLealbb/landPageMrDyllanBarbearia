import { NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { prisma } from "@/lib/prisma"
import { check, errorResponse } from "@/lib/checkout/errors"
import type { Context } from "@/lib/checkout/authorization"
import { idempotencyKey } from "@/lib/checkout/validation"
import { authorizeBenefits } from "./transaction"
import { createBenefitServices } from "./services"

export const benefits = createBenefitServices(prisma)
export async function benefitContext(write = false): Promise<Context> {
  const session = await getSession(); check(session, 401, "Não autenticado.")
  check(session.globalRole === null && session.barbershopId, 403, "Acesso negado.")
  const ctx = { session, barbershopId: session.barbershopId } as Context
  authorizeBenefits(ctx, write); return ctx
}
export const benefitResponse = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } })
export const benefitError = errorResponse
export async function benefitBody(request: Request, mutation = true) {
  check(request.headers.get("content-type")?.includes("application/json"), 400, "Envie os dados em JSON.")
  const text = await request.text(); check(new TextEncoder().encode(text).length <= 32768, 413, "Solicitação muito grande.")
  return { raw: JSON.parse(text) as unknown, key: mutation ? idempotencyKey.parse(request.headers.get("Idempotency-Key")) : "" }
}
