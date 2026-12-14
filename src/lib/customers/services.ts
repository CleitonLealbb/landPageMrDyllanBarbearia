import { Prisma, type PrismaClient } from "@prisma/client"
import type { CheckoutClient, CheckoutDatabase } from "@/lib/checkout/client"
import type { Context } from "@/lib/checkout/authorization"
import { identity } from "@/lib/checkout/authorization"
import { check } from "@/lib/checkout/errors"
import { mutate } from "@/lib/checkout/transaction"
import { idempotencyKey, identifier } from "@/lib/checkout/validation"
import { administrativeCustomerSearch } from "./search"
import { customerCode, maskedCpf, localToday } from "./details"
import { customerCreation } from "./retry"
import { json } from "@/lib/checkout/presentation"
import { customerFields, customerUpdate, customerList, type CustomerInput, type CustomerUpdate } from "./validation"
import { customerName, customerPhone, normalizedPhone } from "./profile"

export function requireCustomerContext(ctx: Context) {
  check(ctx.session.type === "USER" && ctx.session.globalRole === null && ctx.barbershopId === ctx.session.barbershopId && ["BARBERSHOP_OWNER", "ASSISTANT"].includes(ctx.session.tenantRole), 403, "Acesso negado ao gerenciamento de clientes.")
}
const select = { codeNumber: true, cpf: true, preferredProfessionalId: true, preferredProfessional: { select: { id: true, name: true } }, marketingConsent: true, id: true, name: true, phone: true, email: true, birthDate: true, internalNotes: true, status: true, createdAt: true, updatedAt: true, customerAccount: { select: { name: true, phone: true } } } satisfies Prisma.BarbershopCustomerSelect
function present(row: Prisma.BarbershopCustomerGetPayload<{ select: typeof select }>) {
  return { code: customerCode(row.codeNumber), cpfMasked: maskedCpf(row.cpf), preferredProfessionalId: row.preferredProfessionalId, preferredProfessional: row.preferredProfessional ? { id: row.preferredProfessional.id, name: row.preferredProfessional.name } : null, marketingConsent: row.marketingConsent, id: row.id, name: customerName(row), phone: customerPhone(row) ?? "", email: row.email ?? null, birthDate: row.birthDate?.toISOString().slice(0, 10) ?? null, notes: row.internalNotes, status: row.status, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() }
}
async function shop(db: CheckoutDatabase, ctx: Context) {
  requireCustomerContext(ctx)
  const row = await db.barbershop.findFirst({ where: { id: ctx.barbershopId, status: "ACTIVE" }, select: { timezone: true } })
  check(row, 403, "Barbearia indisponível.")
  return row
}
const data = (input: CustomerInput) => ({ name: input.name, phone: input.phone, phoneNormalized: normalizedPhone(input.phone), email: input.email?.trim().toLowerCase() || null, birthDate: input.birthDate ? new Date(`${input.birthDate}T00:00:00Z`) : null, internalNotes: input.notes || null, status: input.status, cpf: input.cpf || null, preferredProfessionalId: input.preferredProfessionalId || null, marketingConsent: input.marketingConsent })
const appointmentSelect = { id: true, status: true, professionalNameSnapshot: true, items: { where: { removedAt: null }, orderBy: { ordinal: "asc" }, select: { nameSnapshot: true, priceCentsSnapshot: true, quantity: true } }, entries: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { startsAt: true } } } satisfies Prisma.AppointmentSelect
function appointmentDto(row: Prisma.AppointmentGetPayload<{ select: typeof appointmentSelect }>) { return { id: row.id, status: row.status, date: row.entries[0]?.startsAt.toISOString() ?? null, professional: row.professionalNameSnapshot, service: row.items.map(i => i.nameSnapshot).join(" · "), amount: row.items.reduce((n, i) => n + i.priceCentsSnapshot * i.quantity, 0) / 100 } }

async function validateDetails(db: CheckoutDatabase, ctx: Context, input: Partial<CustomerInput>, timezone: string, now: number, previousPreferred?: string | null) {
  check(!input.birthDate || input.birthDate <= localToday(timezone, now), 400, "A data de nascimento não pode estar no futuro.")
  if (input.preferredProfessionalId && input.preferredProfessionalId !== previousPreferred) {
    const professional = await db.professional.findFirst({ where: { id: input.preferredProfessionalId, barbershopId: ctx.barbershopId, status: "ACTIVE", permissionLevel: "BARBER" }, select: { id: true } })
    check(professional, 400, "Barbeiro preferido indisponível para esta barbearia.")
  }
}
export function createCustomerServices(client: CheckoutClient & Pick<PrismaClient, "scheduleEntry">, clock: () => number = Date.now) {
  return {
    async list(ctx: Context, raw: unknown) {
      const input = customerList.parse(raw), tenant = await shop(client, ctx); await identity(client, ctx)
      const where = { barbershopId: ctx.barbershopId, ...(input.query ? administrativeCustomerSearch(input.query) : {}) }
      const [rows, total, active, inactive, professionals] = await Promise.all([
        client.barbershopCustomer.findMany({ where, select, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: (input.page - 1) * input.pageSize, take: input.pageSize + 1 }),
        client.barbershopCustomer.count({ where: { barbershopId: ctx.barbershopId } }), client.barbershopCustomer.count({ where: { barbershopId: ctx.barbershopId, status: "ACTIVE" } }), client.barbershopCustomer.count({ where: { barbershopId: ctx.barbershopId, status: "BLOCKED" } }),
        client.professional.findMany({ where: { barbershopId: ctx.barbershopId, status: "ACTIVE", permissionLevel: "BARBER" }, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }] }),
      ])
      return { professionals: professionals.map(p => ({ id: p.id, name: p.name })), timezone: tenant.timezone, items: rows.slice(0, input.pageSize).map(present), hasMore: rows.length > input.pageSize, page: input.page, counts: { total, active, inactive } }
    },
    async detail(ctx: Context, rawId: string) {
      const id = identifier.parse(rawId), tenant = await shop(client, ctx); await identity(client, ctx)
      const row = await client.barbershopCustomer.findFirst({ where: { barbershopId: ctx.barbershopId, id }, select }); check(row, 404, "Cliente não encontrado.")
      const paid = { barbershopId: ctx.barbershopId, customerId: id, status: "PAID" as const }
      const [revenue, tenantRevenue, count, recent, next] = await Promise.all([
        client.sale.aggregate({ where: paid, _sum: { totalCents: true }, _count: { _all: true } }),
        client.sale.aggregate({ where: { barbershopId: ctx.barbershopId, status: "PAID" }, _sum: { totalCents: true } }),
        client.appointment.count({ where: { barbershopId: ctx.barbershopId, customerId: id } }),
        client.appointment.findMany({ where: { barbershopId: ctx.barbershopId, customerId: id }, select: appointmentSelect, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 10 }),
        client.scheduleEntry.findFirst({ where: { barbershopId: ctx.barbershopId, kind: "APPOINTMENT", releasedAt: null, startsAt: { gte: new Date() }, appointment: { barbershopId: ctx.barbershopId, customerId: id, status: { in: ["SCHEDULED", "CONFIRMED", "IN_PROGRESS"] } } }, orderBy: [{ startsAt: "asc" }, { id: "asc" }], select: { appointment: { select: appointmentSelect } } }),
      ])
      const cents = revenue._sum.totalCents ?? 0, all = tenantRevenue._sum.totalCents ?? 0
      return { ...present(row), timezone: tenant.timezone, totalRevenue: cents / 100, revenueShare: all ? Number(BigInt(cents) * BigInt(10000) / BigInt(all)) / 100 : 0, averageTicket: revenue._count._all ? Math.round(cents / revenue._count._all) / 100 : 0, appointmentCount: count, recentAppointments: recent.map(appointmentDto).filter(a => a.date !== null), nextAppointment: next?.appointment ? appointmentDto(next.appointment) : null }
    },
    create(ctx: Context, key: string, raw: CustomerInput) {
      requireCustomerContext(ctx); idempotencyKey.parse(key); const input = customerFields.parse(raw)
      return customerCreation(client, () => mutate(client, ctx, "customer.create", key, input, async db => {
        const tenant = await shop(db, ctx); await validateDetails(db, ctx, input, tenant.timezone, clock())
        const row = await db.barbershopCustomer.create({ data: { ...data(input), barbershopId: ctx.barbershopId, customerAccountId: null }, select })
        const body = present(row)
        return { status: 201, body: json(body), entity: "BarbershopCustomer", entityId: row.id, audit: { after: json(body) } }
      }))
    },
    update(ctx: Context, key: string, rawId: string, raw: CustomerUpdate) {
      requireCustomerContext(ctx); idempotencyKey.parse(key); const id = identifier.parse(rawId), input = customerUpdate.parse(raw)
      return mutate(client, ctx, "customer.update", key, { id, ...input }, async db => {
        const tenant = await shop(db, ctx)
        const locked = await db.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT "id" FROM "BarbershopCustomer" WHERE "barbershopId"=${ctx.barbershopId} AND "id"=${id} FOR UPDATE`)
        check(locked.length === 1, 404, "Cliente não encontrado.")
        const before = await db.barbershopCustomer.findFirst({ where: { barbershopId: ctx.barbershopId, id }, select }); check(before, 404, "Cliente não encontrado.")
        check(before.updatedAt.toISOString() === input.expectedUpdatedAt, 409, "O cliente foi alterado. Atualize os dados antes de salvar.")
        await validateDetails(db, ctx, input, tenant.timezone, clock(), before.preferredProfessionalId)
        const change: Prisma.BarbershopCustomerUncheckedUpdateInput = {}
        if (input.cpf !== undefined) change.cpf = input.cpf || null
        if (input.preferredProfessionalId !== undefined) change.preferredProfessionalId = input.preferredProfessionalId || null
        if (input.marketingConsent !== undefined) change.marketingConsent = input.marketingConsent
        if (input.name !== undefined) change.name = input.name
        if (input.phone !== undefined) { change.phone = input.phone; change.phoneNormalized = normalizedPhone(input.phone) }
        if (input.email !== undefined) change.email = input.email.trim().toLowerCase() || null
        if (input.birthDate !== undefined) change.birthDate = input.birthDate ? new Date(`${input.birthDate}T00:00:00Z`) : null
        if (input.notes !== undefined) change.internalNotes = input.notes || null
        if (input.status !== undefined) change.status = input.status
        const row = await db.barbershopCustomer.update({ where: { barbershopId_id: { barbershopId: ctx.barbershopId, id } }, data: change, select })
        return { status: 200, body: json(present(row)), entity: "BarbershopCustomer", entityId: id, audit: { before: json(present(before)), after: json(present(row)) } }
      })
    },
  }
}
