import { appointmentEditReason } from "./authorization"
import { z } from "zod"
import { NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import type { Context, Operation } from "./authorization"
import { check, agendaErrorResponse } from "./errors"
import { identifier, idempotencyKey } from "@/lib/checkout/validation"
import { assertOverlapIntent, type OverlapIntent } from "./overlap"

export async function authorize(operation: Operation): Promise<Context> {
  const session = await getSession()
  check(session, 401, "Não autenticado.")
  check(session.globalRole === null && session.barbershopId && session.tenantRole && ["BARBERSHOP_OWNER", "ASSISTANT", "BARBER"].includes(session.tenantRole), 403, "Acesso negado.")
  if (operation === "calendar") check(session.tenantRole === "BARBERSHOP_OWNER", 403, "Somente o proprietário administra horários.")
  if (session.tenantRole === "BARBER") {
    check(!["edit", "cancel", "no-show"].includes(operation), 403, "Operação exige proprietário ou assistente.")
    if (operation === "create") check(session.type === "USER", 403, "Criação exige usuário vinculado ao perfil profissional.")
  }
  return { session: session as Context["session"], barbershopId: session.barbershopId }
}
type Result = { status: number; body: unknown }
type Route = { params: Promise<{ id: string }> }
const response = (result: Result) => NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "private, no-store" } })
type ReadWork = (ctx: Context, request: Request, id: string) => Promise<Result>
type WriteWork<T extends z.ZodType> = (ctx: Context, key: string, input: z.output<T>, id: string) => Promise<Result>
export function read(work: ReadWork, withId: true): (request: Request, route: Route) => Promise<NextResponse>
export function read(work: ReadWork, withId?: false): (request: Request) => Promise<NextResponse>
export function read(work: (ctx: Context, request: Request, id: string) => Promise<Result>, withId = false) {
  return async (request: Request, route?: Route) => {
    try { const ctx = await authorize("read"); const id = withId ? identifier.parse((await route!.params).id) : ""; return response(await work(ctx, request, id)) } catch (error) { return agendaErrorResponse(error) }
  }
}
export function calendarRead(work: ReadWork, withId: true): (request: Request, route: Route) => Promise<NextResponse>
export function calendarRead(work: ReadWork, withId?: false): (request: Request) => Promise<NextResponse>
export function calendarRead(work: ReadWork, withId = false) {
  return async (request: Request, route?: Route) => {
    try { const ctx = await authorize("calendar"); const id = withId ? identifier.parse((await route!.params).id) : ""; return response(await work(ctx, request, id)) } catch (error) { return agendaErrorResponse(error) }
  }
}
export function write<T extends z.ZodType>(operation: Operation, schema: T, work: WriteWork<T>, withId: true): (request: Request, route: Route) => Promise<NextResponse>
export function write<T extends z.ZodType>(operation: Operation, schema: T, work: WriteWork<T>, withId?: false): (request: Request) => Promise<NextResponse>
export function write<T extends z.ZodType>(operation: Operation, schema: T, work: (ctx: Context, key: string, input: z.output<T>, id: string) => Promise<Result>, withId = false) {
  return async (request: Request, route?: Route) => {
    try {
      const ctx = await authorize(operation)
      const id = withId ? identifier.parse((await route!.params).id) : ""
      const key = idempotencyKey.parse(request.headers.get("Idempotency-Key"))
      check(Number(request.headers.get("content-length") ?? 0) <= 65536, 413, "Corpo da requisição muito grande.")
      const text = await request.text()
      check(new TextEncoder().encode(text).length <= 65536, 413, "Corpo da requisição muito grande.")
      const input = schema.parse(JSON.parse(text))
      if ((operation === "create" || operation === "edit") && input && typeof input === "object") assertOverlapIntent(input as OverlapIntent, ctx.session.tenantRole)
      if (operation === "edit") appointmentEditReason(ctx.session.tenantRole, (input as { reason?: string }).reason)
      return response(await work(ctx, key, input, id))
    } catch (error) { return agendaErrorResponse(error) }
  }
}
