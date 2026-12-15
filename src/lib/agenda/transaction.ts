import { createHash } from "node:crypto"
import { Prisma } from "@prisma/client"
import { json } from "@/lib/checkout/presentation"
import type { AgendaClient, AgendaDatabase } from "./client"
import { allow, principal, type Context, type Principal } from "./authorization"
import { check, sqlstate } from "./errors"
import { serializable } from "./retry"
import { canonicalResponse } from "./presentation"
import { idempotencyKey } from "@/lib/checkout/validation"

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  if (value && typeof value === "object") return `{${Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`
  return JSON.stringify(value) ?? "null"
}
export const requestHash = (value: unknown) => createHash("sha256").update(canonical(value)).digest("hex")
export async function audit(db: AgendaDatabase, ctx: Context, actorId: string, entity: string, before: unknown, after: { id: string }, version: number, reason: string) {
  await db.checkoutAuditEvent.create({ data: { barbershopId: ctx.barbershopId, actorId, entity, entityId: after.id, action: "agenda.mutate", metadata: json({ before, after, version, reason }) } })
}
export async function mutate(client: AgendaClient, ctx: Context, operation: string, key: string, payload: unknown,
  work: (tx: AgendaDatabase, actorId: string, who: Principal) => Promise<{ status: number; body: unknown }>,
  beforeWrite?: (tx: AgendaDatabase, who: Principal) => Promise<void>) {
  idempotencyKey.parse(key)
  const principalKey = ctx.session.type === "USER" ? `USER:${ctx.session.userId}` : `PROFESSIONAL:${ctx.session.professionalId}`
  const hash = requestHash({ operation, payload, principalKey, role: ctx.session.tenantRole })
  const where = { barbershopId_operation_key: { barbershopId: ctx.barbershopId, operation: `agenda.${operation}`, key } }
  const replay = (row: { requestHash: string; result: Prisma.JsonValue; responseStatus: number }, who: Principal) => {
    check(row.requestHash === hash, 409, "Chave de idempotência utilizada com outro conteúdo ou operador.")
    if (ctx.session.tenantRole === "BARBER") {
      const body = row.result
      check(body && typeof body === "object" && !Array.isArray(body) && typeof body.professionalId === "string", 403, "Acesso negado.")
      allow(ctx, who, "read", body.professionalId)
    }
    return { status: row.responseStatus, body: canonicalResponse(row.result) }
  }
  try {
    return await serializable(client, async tx => {
      const who = await principal(tx, ctx)
      const previous = await tx.checkoutIdempotency.findUnique({ where })
      if (previous) return replay(previous, who)
      await beforeWrite?.(tx, who)
      const { timezone: _timezone, ownProfessionalId: _own, ...snapshot } = who
      void _timezone; void _own
      const actor = await tx.checkoutActor.create({ data: { ...snapshot, barbershopId: ctx.barbershopId }, select: { id: true } })
      const result = await work(tx, actor.id, who)
      const response = { status: result.status, body: canonicalResponse(result.body) }
      // Entity ID is in the explicit response DTO (id), not a fabricated Sale
      // FK or audit metadata. Agenda mutations have no obligatory saleId.
      await tx.checkoutIdempotency.create({ data: { barbershopId: ctx.barbershopId, actorId: actor.id, operation: `agenda.${operation}`, key, requestHash: hash, responseStatus: response.status, result: response.body, saleId: null } })
      return response
    })
  } catch (error) {
    // Unique-key race: read the winner, never rerun business work for 23505.
    if (sqlstate(error) === "23505" && client.$transaction) {
      const winner = await serializable(client, async tx => { const who = await principal(tx, ctx); const row = await tx.checkoutIdempotency.findUnique({ where }); return row ? replay(row, who) : null })
      if (winner) return winner
    }
    throw error
  }
}
export async function lockProfessionals(db: AgendaDatabase, tenant: string, ids: string[]) {
  for (const id of [...new Set(ids)].sort()) {
    const rows = await db.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT "id" FROM "Professional" WHERE "barbershopId"=${tenant} AND "id"=${id} AND "status"='ACTIVE' FOR UPDATE`)
    check(rows.length === 1, 409, "Profissional indisponível.")
  }
}
export async function lockAppointment(db: AgendaDatabase, tenant: string, id: string) {
  const locked = await db.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT "id" FROM "Appointment" WHERE "barbershopId"=${tenant} AND "id"=${id} FOR UPDATE`)
  check(locked.length === 1, 404, "Agendamento não encontrado.")
  const row = await db.appointment.findFirst({ where: { barbershopId: tenant, id } })
  check(row, 404, "Agendamento não encontrado.")
  return row
}
