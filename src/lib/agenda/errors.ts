import { Prisma } from "@prisma/client"
import { unknownPostgresState, errorResponse } from "@/lib/checkout/errors"
import { NextResponse } from "next/server"
import { OverlapConflictError } from "./overlap"
export { check, CheckoutError as AgendaError } from "@/lib/checkout/errors"
export function sqlstate(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2034") return "40001"
    if (error.code === "P2002") return "23505"
    if (error.code === "P2003") return "23503"
    if (error.code === "P2010" && typeof error.meta?.code === "string" && /^[0-9A-Z]{5}$/.test(error.meta.code)) return error.meta.code
  }
  return unknownPostgresState(error)
}
export const agendaErrorResponse = (error: unknown) => error instanceof OverlapConflictError
  ? NextResponse.json({ message: error.message, code: "AGENDA_OVERLAP", overlap: error.overlap }, { status: 409, headers: { "Cache-Control": "private, no-store" } })
  : errorResponse(error)
