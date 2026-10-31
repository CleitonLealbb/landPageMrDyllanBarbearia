import type { Context } from "@/lib/checkout/authorization"
import { identity } from "@/lib/checkout/authorization"
import type { AgendaDatabase } from "./client"
import { check } from "./errors"
export type { Context }
export async function principal(db: AgendaDatabase, ctx: Context) {
  check(ctx.barbershopId === ctx.session.barbershopId && ["BARBERSHOP_OWNER", "ASSISTANT", "BARBER"].includes(ctx.session.tenantRole), 403, "Acesso negado.")
  const shop = await db.barbershop.findFirst({ where: { id: ctx.barbershopId, status: "ACTIVE" }, select: { timezone: true } })
  check(shop, 403, "Acesso negado.")
  return { ...await identity(db, ctx), timezone: shop.timezone }
}
export type Principal = Awaited<ReturnType<typeof principal>>
export type Operation = "read" | "create" | "edit" | "confirm" | "start" | "cancel" | "no-show" | "checkout" | "block" | "release"
export function allow(ctx: Context, who: Principal, operation: Operation, professionalId?: string) {
  if (ctx.session.tenantRole !== "BARBER") return
  check(who.ownProfessionalId && (!professionalId || professionalId === who.ownProfessionalId), 403, "Profissional acessa somente a própria agenda.")
  check(!["edit", "cancel", "no-show"].includes(operation), 403, "Operação exige proprietário ou assistente.")
  if (operation === "create") check(who.identityType === "USER", 403, "Criação exige usuário vinculado ao próprio perfil profissional.")
}
export function permissions(ctx: Context, who: Principal) {
  const barber = ctx.session.tenantRole === "BARBER"
  return { scope: barber ? "OWN" : "TENANT", create: !barber || who.identityType === "USER", edit: !barber, confirm: true, start: true, cancel: !barber, noShow: !barber, block: true, checkout: true, adjustDuration: ctx.session.tenantRole === "BARBERSHOP_OWNER" }
}
