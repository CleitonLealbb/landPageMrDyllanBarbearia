import { createHash } from "node:crypto"
import { Prisma } from "@prisma/client"
import type { Context } from "@/lib/checkout/authorization"
import { identity } from "@/lib/checkout/authorization"
import { check, isConflict } from "@/lib/checkout/errors"
import { json } from "@/lib/checkout/presentation"
import { idempotencyKey } from "@/lib/checkout/validation"
import { canAccess } from "@/lib/permissions"
import { retryTransient } from "@/lib/agenda/retry"
import type { BenefitsClient, BenefitsDatabase } from "./client"

export function authorizeBenefits(ctx: Context, write = false, grant = false) {
  check(ctx.session.type === "USER" && ctx.session.globalRole === null && ctx.barbershopId === ctx.session.barbershopId && canAccess(ctx.session.tenantRole, grant ? "benefits:grant" : write ? "benefits:configure" : "benefits:read"), 403, "Acesso negado aos benefícios do cliente.")
}
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  if (value && typeof value === "object") return `{${Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`
  return JSON.stringify(value) ?? "null"
}
type WorkResult = { body: Prisma.InputJsonObject; entity: string; entityId: string; status?: number; before?: Prisma.InputJsonObject }
export async function benefitMutation(client: BenefitsClient, ctx: Context, operation: string, key: string, payload: unknown, work: (tx: BenefitsDatabase, actorId: string) => Promise<WorkResult>) {
  authorizeBenefits(ctx, true, operation === "cashback.grant" || operation === "cashback.expire"); idempotencyKey.parse(key)
  const requestHash = createHash("sha256").update(canonical({ operation, payload, userId: ctx.session.type === "USER" ? ctx.session.userId : null })).digest("hex")
  const where = { barbershopId_operation_key: { barbershopId: ctx.barbershopId, operation, key } }
  const run = async (tx: BenefitsDatabase) => {
    const locked = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT id FROM "Barbershop" WHERE id=${ctx.barbershopId} AND status='ACTIVE' FOR UPDATE`)
    check(locked.length === 1, 403, "Barbearia indisponível.")
    const who = await identity(tx, ctx)
    const previous = await tx.checkoutIdempotency.findUnique({ where })
    if (previous) {
      check(previous.requestHash === requestHash, 409, "Chave de idempotência já utilizada com outro conteúdo ou operador.")
      return { body: json(previous.result), status: previous.responseStatus }
    }
    const actor = await tx.checkoutActor.create({ data: { barbershopId: ctx.barbershopId, identityType: who.identityType, userId: who.userId, professionalId: who.professionalId, nameSnapshot: who.nameSnapshot, roleSnapshot: who.roleSnapshot }, select: { id: true } })
    const result = await work(tx, actor.id), body = json(result.body), status = result.status ?? 200
    await tx.checkoutAuditEvent.create({ data: { barbershopId: ctx.barbershopId, actorId: actor.id, action: operation, entity: result.entity, entityId: result.entityId, metadata: { idempotencyKey: key, before: result.before ?? {}, after: body } } })
    await tx.checkoutIdempotency.create({ data: { barbershopId: ctx.barbershopId, actorId: actor.id, operation, key, requestHash, saleId: null, responseStatus: status, result: body } })
    return { body, status }
  }
  if (!client.$transaction) return run(client)
  try {
    return await retryTransient(() => client.$transaction!(tx => run(tx), { isolationLevel: "Serializable", maxWait: 5000, timeout: 20000 }))
  } catch (error) {
    if (isConflict(error)) {
      // Winner replay occurs in a fresh transaction, never inside an aborted one.
      const replay = await client.$transaction(async tx => {
        await identity(tx, ctx)
        const row = await tx.checkoutIdempotency.findUnique({ where })
        if (!row) return null
        check(row.requestHash === requestHash, 409, "Chave de idempotência já utilizada com outro conteúdo ou operador.")
        return { status: row.responseStatus, body: json(row.result) }
      }, { isolationLevel: "Serializable", maxWait: 5000, timeout: 5000 })
      if (replay) return replay
    }
    throw error
  }
}
