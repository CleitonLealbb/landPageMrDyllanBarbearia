import type { AgendaClient, AgendaDatabase } from "./client"
import { allow, permissions, principal, type Context, type Principal } from "./authorization"
import { date, querySchema, type ListInput } from "./validation"
import { period, nextDate, instant } from "./dates"
import { dayAvailability } from "./availability"
import { check } from "./errors"
import { detailSelect, present } from "./presentation"

export async function detail(db: AgendaDatabase, ctx: Context, id: string, who: Principal) {
  const row = await db.appointment.findFirst({ where: { id, barbershopId: ctx.barbershopId, ...(ctx.session.tenantRole === "BARBER" ? { professionalId: who.ownProfessionalId! } : {}) }, select: detailSelect })
  check(row, 404, "Agendamento não encontrado.")
  return present(row, ctx.session.tenantRole === "BARBER")
}
export async function readAppointment(client: AgendaClient, ctx: Context, id: string) {
  const who = await principal(client, ctx)
  return { status: 200, body: await detail(client, ctx, id, who) }
}
export async function listAppointments(client: AgendaClient, ctx: Context, raw: ListInput) {
  const input = querySchema.parse(raw), who = await principal(client, ctx)
  allow(ctx, who, "read", input.professionalId)
  const range = period(input.from, input.to, who.timezone)
  const professionalId = ctx.session.tenantRole === "BARBER" ? who.ownProfessionalId! : input.professionalId
  // Historical released entries remain searchable; no appointment is hidden
  // merely because cancellation released its occupation.
  const where = { barbershopId: ctx.barbershopId, professionalId, status: input.status, entries: { some: { startsAt: { lt: range.endsAt }, endsAt: { gt: range.startsAt } } } }
  const rows = await client.appointment.findMany({ where, select: detailSelect, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (input.page - 1) * input.pageSize, take: input.pageSize + 1 })
  return { status: 200, body: { items: rows.slice(0, input.pageSize).map(row => present(row, ctx.session.tenantRole === "BARBER")), page: input.page, pageSize: input.pageSize, hasMore: rows.length > input.pageSize } }
}
export async function bootstrap(client: AgendaClient, ctx: Context, rawDate: string, customerQuery = "") {
  const day = date.parse(rawDate), who = await principal(client, ctx), barbershopId = ctx.barbershopId
  const own = ctx.session.tenantRole === "BARBER" ? who.ownProfessionalId! : undefined
  const range = period(day, nextDate(day), who.timezone)
  const professionals = await client.professional.findMany({ where: { barbershopId, status: "ACTIVE", ...(own ? { id: own } : {}) }, select: { id: true, name: true, services: { select: { serviceId: true } } }, orderBy: { name: "asc" }, take: 101 })
  check(professionals.length <= 100, 409, "Catálogo excede o limite operacional; refine a configuração.")
  const [services, packages, blocks, appointments] = await Promise.all([
    client.service.findMany({ where: { barbershopId, status: "ACTIVE", professionals: { some: { professionalId: { in: professionals.map(p => p.id) } } } }, select: { id: true, name: true, priceCents: true, durationMinutes: true }, take: 501, orderBy: [{ displayOrder: "asc" }, { id: "asc" }] }),
    client.servicePackage.findMany({ where: { barbershopId, status: "ACTIVE" }, select: { id: true, name: true, priceCents: true, durationMinutes: true, items: { orderBy: [{ displayOrder: "asc" }, { serviceId: "asc" }], select: { service: { select: { id: true, name: true, status: true } } } } }, take: 501, orderBy: [{ displayOrder: "asc" }, { id: "asc" }] }),
    client.scheduleEntry.findMany({ where: { barbershopId, professionalId: own, kind: "BLOCK", releasedAt: null, startsAt: { lt: range.endsAt }, endsAt: { gt: range.startsAt } }, select: { id: true, professionalId: true, startsAt: true, endsAt: true, blockReason: true, reason: true, version: true }, take: 501, orderBy: [{ startsAt: "asc" }, { id: "asc" }] }),
    listAppointments(client, ctx, { from: day, to: nextDate(day), page: 1, pageSize: 100 }),
  ])
  check(services.length <= 500 && packages.length <= 500 && blocks.length <= 500, 409, "Resposta excede o limite operacional.")
  const query = customerQuery.normalize("NFKC").trim().replace(/\s+/g, " ")
  const customers = query.length >= 3 && query.length <= 100 ? await client.barbershopCustomer.findMany({ where: { barbershopId, status: "ACTIVE", customerAccount: { name: { contains: query, mode: "insensitive" } } }, select: { id: true, customerAccount: { select: { name: true } } }, orderBy: { id: "asc" }, take: 20 }) : []
  const availability = await Promise.all(professionals.map(async p => ({ professionalId: p.id, ...await dayAvailability(client, barbershopId, p.id, instant(day, "12:00", who.timezone), who.timezone) })))
  return { status: 200, body: { date: day, timezone: who.timezone, permissions: permissions(ctx, who), ownProfessionalId: who.ownProfessionalId, professionals: professionals.map(p => ({ id: p.id, name: p.name })),
    services: services.map(s => ({ id: s.id, name: s.name, priceCents: s.priceCents, durationMinutes: s.durationMinutes, professionalIds: professionals.filter(p => p.services.some(link => link.serviceId === s.id)).map(p => p.id) })),
    packages: packages.flatMap(p => { const eligible = professionals.filter(pro => p.items.length >= 2 && p.items.every(i => i.service.status === "ACTIVE" && pro.services.some(link => link.serviceId === i.service.id))); return eligible.length ? [{ id: p.id, name: p.name, priceCents: p.priceCents, durationMinutes: p.durationMinutes, professionalIds: eligible.map(pro => pro.id), components: p.items.map(i => ({ id: i.service.id, name: i.service.name })) }] : [] }),
    customers: customers.map(c => ({ id: c.id, name: c.customerAccount.name })), availability, appointments: appointments.body, blocks: blocks.map(b => ({ id: b.id, professionalId: b.professionalId, startsAt: b.startsAt.toISOString(), endsAt: b.endsAt.toISOString(), blockReason: b.blockReason, ...(own ? {} : { reason: b.reason }), version: b.version })) } }
}
