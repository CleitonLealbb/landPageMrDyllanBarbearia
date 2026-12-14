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
export type Operation = "read" | "create" | "edit" | "confirm" | "start" | "cancel" | "no-show" | "checkout" | "block" | "release" | "calendar"
export function allow(ctx: Context, who: Principal, operation: Operation, professionalId?: string) {
  if (operation === "calendar") check(ctx.session.tenantRole === "BARBERSHOP_OWNER", 403, "Somente o proprietário administra horários.")
  if (ctx.session.tenantRole !== "BARBER") return
  check(who.ownProfessionalId && (!professionalId || professionalId === who.ownProfessionalId), 403, "Profissional acessa somente a própria agenda.")
  check(!["edit", "cancel", "no-show"].includes(operation), 403, "Operação exige proprietário ou assistente.")
  if (operation === "create") check(who.identityType === "USER", 403, "Criação exige usuário vinculado ao próprio perfil profissional.")
}
export function permissions(ctx: Context, who: Principal) {
  const barber = ctx.session.tenantRole === "BARBER"
  return { scope: barber ? "OWN" : "TENANT", create: !barber || who.identityType === "USER", edit: !barber, createCustomer: ctx.session.type === "USER" && ["BARBERSHOP_OWNER", "ASSISTANT"].includes(ctx.session.tenantRole), editReasonRequired: ctx.session.tenantRole !== "BARBERSHOP_OWNER", confirm: true, start: true, cancel: !barber, noShow: !barber, block: true, checkout: true, adjustDuration: ctx.session.tenantRole === "BARBERSHOP_OWNER", ...(ctx.session.tenantRole === "BARBERSHOP_OWNER" ? { authorizeOverlap: true as const } : {}) }
}

// The role comes from the authenticated session and is revalidated by principal.
export function appointmentEditReason(role: string, supplied?: string) {
  if (role === "BARBERSHOP_OWNER") return "Alteração realizada pelo proprietário"
  const normalized = supplied?.trim() ?? ""
  check(normalized.length > 0, 400, "Informe o motivo da alteração para salvar as alterações.")
  return normalized
}
