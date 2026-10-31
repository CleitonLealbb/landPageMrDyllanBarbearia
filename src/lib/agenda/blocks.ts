import { Prisma } from "@prisma/client"
import type { AgendaClient } from "./client"
import { allow, type Context } from "./authorization"
import { audit, lockProfessionals, mutate } from "./transaction"
import { blockSchema, closeSchema, type BlockInput } from "./validation"
import { instant } from "./dates"
import { assertInterval } from "./foundation"
import { check } from "./errors"
import { releaseEntry } from "./appointments"

function present(row: { id: string; professionalId: string; startsAt: Date; endsAt: Date; releasedAt: Date | null; version: number; blockReason: string | null; reason: string | null }) {
  return { id: row.id, professionalId: row.professionalId, startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString(), releasedAt: row.releasedAt?.toISOString() ?? null, version: row.version, blockReason: row.blockReason, reason: row.reason }
}
export function createBlock(client: AgendaClient, ctx: Context, key: string, raw: BlockInput) {
  const input = blockSchema.parse(raw)
  const reason = input.reason ?? input.blockReason
  return mutate(client, ctx, "block.create", key, input, async (db, actor, who) => {
    allow(ctx, who, "block", input.professionalId)
    await lockProfessionals(db, ctx.barbershopId, [input.professionalId])
    const startsAt = instant(input.date, input.time, who.timezone, input.offsetMinutes), endsAt = instant(input.endDate, input.endTime, who.timezone, input.endOffsetMinutes)
    assertInterval({ startsAt, endsAt })
    check(endsAt.getTime() - startsAt.getTime() <= 31 * 86400000, 400, "Bloqueio excede o limite de 31 dias.")
    if (ctx.session.tenantRole === "BARBER") check(startsAt > new Date(), 403, "Profissional pode bloquear somente horário futuro próprio.")
    const conflict = await db.scheduleEntry.findFirst({ where: { barbershopId: ctx.barbershopId, professionalId: input.professionalId, releasedAt: null, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } }, select: { id: true } })
    check(!conflict, 409, "Horário indisponível.")
    const row = await db.scheduleEntry.create({ data: { barbershopId: ctx.barbershopId, professionalId: input.professionalId, kind: "BLOCK", blockReason: input.blockReason, reason, startsAt, endsAt, createdById: actor } })
    await audit(db, ctx, actor, "ScheduleEntry", null, row, row.version, reason)
    return { status: 201, body: present(row) }
  })
}
export function releaseBlock(client: AgendaClient, ctx: Context, key: string, id: string, raw: { expectedVersion: number; reason: string }) {
  const input = closeSchema.parse(raw)
  return mutate(client, ctx, "block.release", key, { id, ...input }, async (db, actor, who) => {
    const observed = await db.scheduleEntry.findFirst({ where: { barbershopId: ctx.barbershopId, id, kind: "BLOCK" } })
    check(observed, 404, "Bloqueio não encontrado.")
    allow(ctx, who, "release", observed.professionalId)
    await lockProfessionals(db, ctx.barbershopId, [observed.professionalId])
    await db.$queryRaw(Prisma.sql`SELECT "id" FROM "ScheduleEntry" WHERE "barbershopId"=${ctx.barbershopId} AND "id"=${id} FOR UPDATE`)
    const before = await db.scheduleEntry.findFirst({ where: { barbershopId: ctx.barbershopId, id, kind: "BLOCK" } })
    check(before && before.releasedAt === null && before.version === input.expectedVersion, 409, "Bloqueio já liberado ou versão desatualizada.")
    allow(ctx, who, "release", before.professionalId)
    if (ctx.session.tenantRole === "BARBER") check(before.startsAt > new Date(), 403, "Profissional pode liberar somente bloqueio próprio futuro.")
    await releaseEntry(db, ctx, actor, before, input.reason)
    const after = await db.scheduleEntry.findFirstOrThrow({ where: { barbershopId: ctx.barbershopId, id } })
    return { status: 200, body: present(after) }
  })
}
