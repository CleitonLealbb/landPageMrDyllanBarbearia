import { NextResponse } from "next/server"
import { ZodError } from "zod"
import { getCurrentBarbershop, getSession } from "@/lib/auth/session"
import { prisma } from "@/lib/prisma"
import { ProfessionalError, requireProfessionalOwner, verifyProfessionalOwner } from "./management"

export async function professionalOwner() {
  const session = requireProfessionalOwner(await getSession())
  const shop = await getCurrentBarbershop()
  if (!shop || shop.id !== session.barbershopId) throw new ProfessionalError(404, "Barbearia nao vinculada ao usuario.")
  await verifyProfessionalOwner(prisma, session)
  return { session, shop }
}
export function professionalErrorResponse(error: unknown) {
  const status = error instanceof ProfessionalError ? error.status : error instanceof ZodError || error instanceof SyntaxError ? 400 : 500
  const message = error instanceof ProfessionalError ? error.message : status === 400 ? "Dados do profissional inválidos." : "Erro interno do servidor."
  return NextResponse.json({ message }, { status })
}
