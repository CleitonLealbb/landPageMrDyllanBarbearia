import { customerName, customerPhone, customerContactSelect } from "@/lib/customers/profile"
import type { AgendaDatabase } from "./client"
import type { Context, Principal } from "./authorization"
import { check } from "./errors"
import { durationMinutes } from "./foundation"
import type { CreateInput } from "./validation"

export async function snapshots(db: AgendaDatabase, ctx: Context, who: Principal, input: Pick<CreateInput, "professionalId" | "customer" | "items" | "adjustment">) {
  const barbershopId = ctx.barbershopId
  const professional = await db.professional.findFirst({ where: { barbershopId, id: input.professionalId, status: "ACTIVE" }, select: { id: true, name: true, services: { select: { serviceId: true } } } })
  check(professional, 409, "Profissional indisponível.")
  if (input.adjustment) check(who.roleSnapshot === "BARBERSHOP_OWNER", 403, "Ajuste de duração exige proprietário e motivo.")
  const customer = input.customer.kind === "REGISTERED" ? await db.barbershopCustomer.findFirst({ where: { barbershopId, id: input.customer.id, status: "ACTIVE" }, select: customerContactSelect }) : null
  if (input.customer.kind === "REGISTERED") check(customer, 400, "Cliente inválido para esta barbearia.")
  const ids = input.items.map(i => i.catalogId)
  const [services, packages] = await Promise.all([
    db.service.findMany({ where: { barbershopId, id: { in: ids }, status: "ACTIVE" }, select: { id: true, name: true, priceCents: true, durationMinutes: true } }),
    db.servicePackage.findMany({ where: { barbershopId, id: { in: ids }, status: "ACTIVE" }, select: { id: true, name: true, priceCents: true, durationMinutes: true, items: { orderBy: [{ displayOrder: "asc" }, { serviceId: "asc" }], select: { service: { select: { id: true, name: true, priceCents: true, durationMinutes: true, status: true } } } } } }),
  ])
  const items = input.items.map(i => {
    const catalog = i.kind === "SERVICE" ? services.find(s => s.id === i.catalogId) : packages.find(p => p.id === i.catalogId)
    check(catalog, 400, "Serviço ou combo inválido/inativo.")
    const source = i.kind === "SERVICE" ? [services.find(s => s.id === i.catalogId)!] : packages.find(p => p.id === i.catalogId)!.items.map(row => row.service)
    check(source.length >= (i.kind === "SERVICE" ? 1 : 2) && source.length <= 50, 409, "Composição inválida.")
    check(source.every(s => (!("status" in s) || s.status === "ACTIVE") && professional.services.some(link => link.serviceId === s.id)), 409, "Profissional não habilitado para todos os componentes.")
    check([catalog, ...source].every(s => Number.isInteger(s.durationMinutes) && s.durationMinutes > 0 && Number.isInteger(s.priceCents) && s.priceCents >= 0), 409, "Catálogo inválido.")
    return { kind: i.kind, serviceId: i.kind === "SERVICE" ? i.catalogId : null, packageId: i.kind === "PACKAGE" ? i.catalogId : null, professionalId: professional.id, professionalNameSnapshot: professional.name, nameSnapshot: catalog.name, priceCentsSnapshot: catalog.priceCents, durationMinutesSnapshot: catalog.durationMinutes, quantity: i.quantity, componentCountSnapshot: source.length,
      components: source.map((s, index) => ({ professionalId: professional.id, professionalNameSnapshot: professional.name, serviceId: s.id, serviceNameSnapshot: s.name, priceCentsSnapshot: s.priceCents, durationMinutesSnapshot: s.durationMinutes, ordinal: index + 1 })) }
  })
  const plannedDurationMinutes = durationMinutes(items)
  check(plannedDurationMinutes <= 1440 && items.reduce((sum, item) => sum + item.quantity * item.components.length, 0) <= 1000, 400, "Agendamento excede o limite operacional.")
  const walkIn = input.customer.kind === "WALK_IN" ? input.customer : null
  const contact = walkIn ? [walkIn.phone, walkIn.email].filter(Boolean).join(" · ") || null : null
  const customerContactSnapshot = (customer ? customerPhone(customer) : contact)?.trim() || null
  check(customerContactSnapshot === null || customerContactSnapshot.length <= 100, 409, "Contato cadastrado excede o limite do snapshot.")
  return { professionalNameSnapshot: professional.name, customerId: customer?.id ?? null, customerNameSnapshot: customer ? customerName(customer) : walkIn!.name, customerContactSnapshot, plannedDurationMinutes, items }
}
