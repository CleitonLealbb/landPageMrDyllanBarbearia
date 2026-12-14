import { Prisma } from "@prisma/client"
import { z } from "zod"
import type { AgendaClient, AgendaDatabase } from "./client"
import type { Context } from "./authorization"
import { calendarOwner, lockCalendarScope, republishTimezone } from "./calendars"
import { check } from "./errors"
import { mutate, requestHash } from "./transaction"
import { json } from "@/lib/checkout/presentation"
import { locationSchema, storedCompanyConfiguration, geographicResolver, type LocationResolver, type ResolvedLocation } from "@/lib/tenant-location"
import { operationalTimezones } from "@/lib/operational-timezones"
export const companyLocationSchema = locationSchema.extend({ address: z.string().trim().min(3).max(500), operationalTimezone: z.enum(operationalTimezones) }).strict()
export const saveLocationSchema = companyLocationSchema.extend({ expectedImpact: z.string().regex(/^[a-f0-9]{64}$/), acknowledge: z.literal(true) }).strict()
type Input = z.input<typeof companyLocationSchema>
const locationInput = (input: Input) => ({ city: input.city, region: input.region, country: input.country })
async function shop(db: AgendaDatabase, ctx: Context) {
  const row = await db.barbershop.findFirst({ where: { id: ctx.barbershopId, status: "ACTIVE" }, select: { name: true, address: true, timezone: true } })
  check(row, 403, "Acesso negado.")
  return row
}
async function impact(db: AgendaDatabase, ctx: Context, input: Input, location: ResolvedLocation, now: Date) {
  const before = await shop(db, ctx)
  const configuration = await storedCompanyConfiguration(db, ctx.barbershopId)
  const calendars = await db.scheduleCalendar.findMany({ where: { barbershopId: ctx.barbershopId, publishedAt: { not: null }, OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: now } }] }, select: { id: true, scope: true, professionalId: true, professional: { select: { status: true } }, version: true, effectiveFrom: true, effectiveUntil: true, timezoneSnapshot: true }, orderBy: { id: "asc" }, take: 201 })
  const appointments = await db.appointment.findMany({ where: { barbershopId: ctx.barbershopId, OR: [{ status: "IN_PROGRESS" }, { status: { in: ["SCHEDULED", "CONFIRMED"] }, entries: { some: { releasedAt: null, endsAt: { gt: now } } } }] }, select: { id: true, version: true, timezoneSnapshot: true, status: true, entries: { where: { releasedAt: null }, select: { startsAt: true, endsAt: true } } }, orderBy: { id: "asc" }, take: 1001 })
  const blocks = await db.scheduleEntry.findMany({ where: { barbershopId: ctx.barbershopId, kind: "BLOCK", releasedAt: null, endsAt: { gt: now } }, select: { id: true, version: true, startsAt: true, endsAt: true, professionalId: true }, orderBy: { id: "asc" }, take: 1001 })
  check(calendars.length <= 200 && appointments.length <= 1000 && blocks.length <= 1000, 409, "Há registros demais para conferir automaticamente a mudança. Revise os compromissos e as publicações antes de continuar.")
  const changesTimezone = before.timezone !== input.operationalTimezone
  const blockers = changesTimezone ? [
    { category: "APPOINTMENTS", label: "Atendimentos futuros", count: appointments.filter(row => row.status !== "IN_PROGRESS").length },
    { category: "IN_PROGRESS", label: "Atendimentos em andamento", count: appointments.filter(row => row.status === "IN_PROGRESS").length },
    { category: "BLOCKS", label: "Bloqueios ativos ou futuros", count: blocks.length },
    { category: "FUTURE_PUBLICATIONS", label: "Publicações futuras", count: calendars.filter(row => row.effectiveFrom > now).length },
    { category: "BOUNDED_PUBLICATIONS", label: "Publicações vigentes já delimitadas", count: calendars.filter(row => row.effectiveFrom <= now && row.effectiveUntil !== null).length },
    { category: "INACTIVE_PROFESSIONALS", label: "Publicações de profissionais inativos", count: calendars.filter(row => row.professionalId && row.professional?.status !== "ACTIVE").length },
    { category: "INCOMPATIBLE_PUBLICATIONS", label: "Publicações incompatíveis com o fuso atual", count: calendars.filter(row => row.timezoneSnapshot !== before.timezone).length },
  ].filter(row => row.count > 0) : []
  const expectedImpact = requestHash(json({ before, input, location, calendars, appointments, blocks, confirmed: configuration.operationalTimezoneConfirmed }))
  const format = (at: Date, timezone: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: timezone, dateStyle: "short", timeStyle: "short" }).format(at)
  const examples = changesTimezone ? appointments.slice(0, 5).flatMap(row => row.entries.slice(0, 1).map(entry => ({ original: format(entry.startsAt, row.timezoneSnapshot), after: format(entry.startsAt, input.operationalTimezone) }))) : []
  return { before, dto: {
    location, operationalTimezone: input.operationalTimezone, previousTimezone: before.timezone,
    requiresConfirmation: !configuration.operationalTimezoneConfirmed || changesTimezone,
    changesTimezone, futureAppointments: appointments.length, futureBlocks: blocks.length, blockers, examples,
    calendarsToRepublish: changesTimezone ? calendars.filter(row => row.effectiveFrom <= now).length : 0,
    blocked: blockers.length > 0, expectedImpact,
    message: blockers.length ? "A mudança alteraria compromissos ou publicações existentes. Nenhum atendimento ou bloqueio será reprogramado automaticamente." : changesTimezone ? "Serão criadas novas publicações de horários e exceções no fuso operacional escolhido. Instantes, snapshots e registros históricos serão preservados." : "O fuso operacional permanece o mesmo. A sugestão geográfica não substituirá a escolha do proprietário.",
  } }
}
export async function readCompanyLocation(client: AgendaClient, ctx: Context) {
  const read = async (db: AgendaDatabase) => {
    await calendarOwner(db, ctx)
    return { status: 200, body: { ...await shop(db, ctx), ...await storedCompanyConfiguration(db, ctx.barbershopId) } }
  }
  return client.$transaction ? client.$transaction(read, { isolationLevel: "RepeatableRead", maxWait: 5000, timeout: 20000 }) : read(client)
}
export async function previewCompanyLocation(client: AgendaClient, ctx: Context, raw: Input, resolve: LocationResolver = geographicResolver()) {
  await calendarOwner(client, ctx)
  const input = companyLocationSchema.parse(raw), location = await resolve(locationInput(input))
  return { status: 200, body: (await impact(client, ctx, input, location, new Date(Date.now()))).dto }
}
export async function saveCompanyLocation(client: AgendaClient, ctx: Context, key: string, raw: z.input<typeof saveLocationSchema>, resolve: LocationResolver = geographicResolver()) {
  await calendarOwner(client, ctx)
  const input = saveLocationSchema.parse(raw)
  const selection = companyLocationSchema.parse({ city: input.city, region: input.region, country: input.country, address: input.address, operationalTimezone: input.operationalTimezone })
  let prepared: Awaited<ReturnType<typeof impact>> | null = null, at: Date
  return mutate(client, ctx, "location.update", key, input, async (db, actor, who) => {
    check(who.roleSnapshot === "BARBERSHOP_OWNER" && prepared, 403, "Acesso negado.")
    const location = prepared.dto.location, timezone = input.operationalTimezone
    await db.barbershop.update({ where: { id: ctx.barbershopId }, data: { address: input.address, timezone } })
    if (prepared.dto.changesTimezone) await republishTimezone(db, ctx, actor, timezone, at)
    await db.checkoutAuditEvent.create({ data: { barbershopId: ctx.barbershopId, actorId: actor, entity: "Barbershop", entityId: ctx.barbershopId, action: "agenda.location.update", metadata: json({ before: prepared.before, after: { address: input.address, timezone }, location, suggestedTimezone: location.timezone, operationalTimezone: timezone, timezoneSelection: "OWNER", futureAppointments: prepared.dto.futureAppointments, futureBlocks: prepared.dto.futureBlocks, reason: "Fuso operacional confirmado pelo proprietário; sugestão geográfica separada; históricos preservados" }) } })
    return { status: 200, body: { address: input.address, timezone, location, operationalTimezoneConfirmed: true, message: "Localização e fuso operacional confirmados. O histórico foi preservado." } }
  }, async db => {
    const locked = await db.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT "id" FROM "Barbershop" WHERE "id"=${ctx.barbershopId} AND "status"='ACTIVE' FOR NO KEY UPDATE`)
    check(locked.length === 1, 403, "Acesso negado.")
    await lockCalendarScope(db, ctx.barbershopId, { scope: "SHOP", professionalId: null })
    const professionals = await db.professional.findMany({ where: { barbershopId: ctx.barbershopId }, select: { id: true }, orderBy: { id: "asc" } })
    for (const row of professionals) await lockCalendarScope(db, ctx.barbershopId, { scope: "PROFESSIONAL", professionalId: row.id })
    // Same row-lock domain used by reservation/block services. No actor, audit
    // or idempotency insert is allowed before this preflight succeeds.
    await db.$queryRaw(Prisma.sql`SELECT "id" FROM "Professional" WHERE "barbershopId"=${ctx.barbershopId} ORDER BY "id" FOR NO KEY UPDATE`)
    const location = await resolve(locationInput(selection))
    const [clock] = await db.$queryRaw<{ now: Date }[]>(Prisma.sql`SELECT date_trunc('milliseconds',transaction_timestamp()) AS now`)
    at = clock.now
    prepared = await impact(db, ctx, selection, location, at)
    check(!prepared.dto.blocked, 409, `Mudança de fuso bloqueada: ${prepared.dto.blockers.map(row => `${row.label} (${row.count})`).join("; ")}. Revise essas categorias antes de confirmar.`)
    check(prepared.dto.expectedImpact === input.expectedImpact, 409, "A localização, os horários ou os compromissos mudaram. Confira novamente o impacto antes de salvar.")
  })
}
