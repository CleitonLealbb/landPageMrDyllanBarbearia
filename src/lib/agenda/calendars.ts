import { storedLocation } from "@/lib/tenant-location"
import { Prisma } from "@prisma/client"
import type { z } from "zod"
import type { AgendaClient, AgendaDatabase } from "./client"
import { principal, type Context } from "./authorization"
import { check } from "./errors"
import { instant, localParts } from "./dates"
import { calendarSchema, calendarQuerySchema, publishCalendarSchema, inheritCalendarSchema, type CalendarInput } from "./calendar-validation"
import { mutate } from "./transaction"
import { json } from "@/lib/checkout/presentation"
import { draftMetadataReader } from "./calendar-draft-metadata"
import { availableWindows, type CalendarRevision } from "./foundation"

const include = { weeklyWindows: { orderBy: [{ weekday: "asc" }, { startMinute: "asc" }, { endMinute: "asc" }, { validFrom: "asc" }, { validUntil: "asc" }] }, dateExceptions: { orderBy: { date: "asc" }, include: { windows: { orderBy: [{ startMinute: "asc" }, { endMinute: "asc" }] } } } } satisfies Prisma.ScheduleCalendarInclude
type Calendar = Prisma.ScheduleCalendarGetPayload<{ include: typeof include }>
export async function calendarOwner(db: AgendaDatabase, ctx: Context) {
  check(ctx.session.tenantRole === "BARBERSHOP_OWNER", 403, "Somente o proprietário administra horários.")
  return principal(db, ctx)
}
const scopeWhere = (row: { scope: "SHOP" | "PROFESSIONAL"; professionalId?: string | null }) => ({ scope: row.scope, professionalId: row.scope === "SHOP" ? null : row.professionalId })
const day = (value: Date) => value.toISOString().slice(0, 10)
// Shared by publication and the atomic tenant location change. Same scope key
// as the database guard; callers always lock SHOP before professional scopes.
export const lockCalendarScope = lock

export async function republishTimezone(db: AgendaDatabase, ctx: Context, actor: string, timezone: string, at: Date) {
  const rows = await db.scheduleCalendar.findMany({ where: { barbershopId: ctx.barbershopId, publishedAt: { not: null }, effectiveFrom: { lte: at }, OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: at } }] }, include, orderBy: [{ scope: "asc" }, { professionalId: "asc" }] })
  for (const before of rows) {
    check(before.effectiveUntil === null && before.effectiveFrom < at, 409, "Há uma vigência já delimitada. Revise os horários antes de alterar o fuso.")
    await activeProfessional(db, ctx.barbershopId, scopeWhere(before))
    const last = await db.scheduleCalendar.findFirst({ where: { barbershopId: ctx.barbershopId, ...scopeWhere(before) }, orderBy: { version: "desc" }, select: { version: true } })
    const reason = "Mudança confirmada da localização e do fuso da barbearia"
    const created = await db.scheduleCalendar.create({ data: { barbershopId: ctx.barbershopId, ...scopeWhere(before), timezoneSnapshot: timezone, version: (last?.version ?? before.version) + 1, effectiveFrom: at, createdById: actor, changeReason: reason } })
    for (const window of before.weeklyWindows) await db.scheduleWeeklyWindow.create({ data: { barbershopId: ctx.barbershopId, calendarId: created.id, weekday: window.weekday, startMinute: window.startMinute, endMinute: window.endMinute, validFrom: window.validFrom, validUntil: window.validUntil } })
    for (const exception of before.dateExceptions) {
      const copy = await db.scheduleDateException.create({ data: { barbershopId: ctx.barbershopId, calendarId: created.id, date: exception.date, kind: exception.kind, reason: exception.reason } })
      for (const window of exception.windows) await db.scheduleExceptionWindow.create({ data: { barbershopId: ctx.barbershopId, exceptionId: copy.id, startMinute: window.startMinute, endMinute: window.endMinute } })
    }
    const draft = await record(db, ctx.barbershopId, created.id)
    await evidence(db, ctx, actor, "revision", null, draft, reason, undefined, before.id)
    const closed = { ...before, effectiveUntil: at, supersededById: actor }
    await evidence(db, ctx, actor, "supersede", before, closed, reason)
    await db.scheduleCalendar.update({ where: { barbershopId_id: { barbershopId: ctx.barbershopId, id: before.id } }, data: { effectiveUntil: at, supersededById: actor } })
    const published = { ...draft, publishedAt: at }
    await evidence(db, ctx, actor, "publish", draft, published, reason, before.version)
    await db.scheduleCalendar.update({ where: { barbershopId_id: { barbershopId: ctx.barbershopId, id: draft.id } }, data: { publishedAt: at } })
  }
  return rows.length
}
export function calendarContent(row: Calendar) {
  return { week: Array.from({ length: 7 }, (_, weekday) => ({ weekday, windows: row.weeklyWindows.filter(w => w.weekday === weekday).map(w => ({ startMinute: w.startMinute, endMinute: w.endMinute, validFrom: day(w.validFrom), validUntil: w.validUntil ? day(w.validUntil) : null })) })), exceptions: row.dateExceptions.map(e => ({ date: day(e.date), kind: e.kind, reason: e.reason, windows: e.windows.map(w => ({ startMinute: w.startMinute, endMinute: w.endMinute })) })) }
}
function dto(row: Calendar, expectedRevision: number) {
  return { id: row.id, scope: row.scope, professionalId: row.professionalId, revision: row.version, state: row.publishedAt ? "PUBLISHED" as const : "DRAFT" as const, timezone: row.timezoneSnapshot, effectiveFrom: row.effectiveFrom.toISOString(), effectiveUntil: row.effectiveUntil?.toISOString() ?? null, publishedAt: row.publishedAt?.toISOString() ?? null, reason: row.changeReason, expectedRevision, ...calendarContent(row) }
}
// Publication authorship comes from the immutable publication event, not the current user.
async function publicationAuthor(db: AgendaDatabase, tenant: string, row: Calendar) {
  if (!row.publishedAt) return null
  const event = await db.checkoutAuditEvent.findFirst({ where: { barbershopId: tenant, entity: "ScheduleCalendar", entityId: row.id, action: "agenda.calendar.publish" }, select: { actor: { select: { nameSnapshot: true } } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] })
  return event?.actor?.nameSnapshot ?? null
}
async function published(db: AgendaDatabase, tenant: string, scope: ReturnType<typeof scopeWhere>) { return db.scheduleCalendar.findFirst({ where: { barbershopId: tenant, ...scope, publishedAt: { not: null } }, orderBy: { version: "desc" }, include }) }
async function record(db: AgendaDatabase, tenant: string, id: string) { const row = await db.scheduleCalendar.findFirst({ where: { barbershopId: tenant, id }, include }); check(row, 404, "Calendário não encontrado."); return row }
async function lock(db: AgendaDatabase, tenant: string, scope: ReturnType<typeof scopeWhere>) {
  const key = [tenant, scope.scope, scope.professionalId ?? ""].join("\u001f")
  await db.$queryRaw(Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${key}::text,0::bigint))`)
}
async function evidence(db: AgendaDatabase, ctx: Context, actorId: string, action: string, before: Calendar | null, after: Calendar, reason: string, expectedRevision?: number, sourceCalendarId?: string) {
  const header = (row: Calendar | null) => { if (!row) return null; const { weeklyWindows: _weekly, dateExceptions: _dates, ...header } = row; void _weekly; void _dates; return header }
  await db.checkoutAuditEvent.create({ data: { barbershopId: ctx.barbershopId, actorId, entity: "ScheduleCalendar", entityId: after.id, action: `agenda.calendar.${action}`, metadata: json({ before: header(before), after: header(after), version: after.version, reason, calendarContent: calendarContent(after), ...(expectedRevision === undefined ? {} : { expectedRevision }), ...(sourceCalendarId ? { sourceCalendarId } : {}) }) } })
}
async function activeProfessional(db: AgendaDatabase, tenant: string, input: ReturnType<typeof scopeWhere>) {
  if (input.scope === "PROFESSIONAL") check(await db.professional.findFirst({ where: { barbershopId: tenant, id: input.professionalId!, status: "ACTIVE" }, select: { id: true } }), 409, "Profissional inativo ou indisponível.")
}
export async function listCalendars(client: AgendaClient, ctx: Context, raw: z.input<typeof calendarQuerySchema>) {
  const who = await calendarOwner(client, ctx), input = calendarQuerySchema.parse(raw)
  const rows = await client.scheduleCalendar.findMany({ where: { barbershopId: ctx.barbershopId }, include, orderBy: [{ effectiveFrom: "desc" }, { version: "desc" }, { id: "desc" }], skip: (input.page - 1) * input.pageSize, take: input.pageSize + 1 })
  const professionals = await client.professional.findMany({ where: { barbershopId: ctx.barbershopId, status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { name: "asc" }, take: 101 })
  check(professionals.length <= 100, 409, "Equipe excede o limite operacional.")
  const readMetadata = draftMetadataReader(client, ctx.barbershopId, who.timezone, new Date())
  const activeIds = new Set(professionals.map(p => p.id))
  const publications = new Map<string, ReturnType<typeof published>>()
  const items = await Promise.all(rows.slice(0, input.pageSize).map(async row => {
    const key = JSON.stringify([row.scope, row.professionalId])
    let publication = publications.get(key)
    if (!publication) { publication = published(client, ctx.barbershopId, scopeWhere(row)); publications.set(key, publication) }
    const latest = await publication, metadata = await readMetadata(row, latest)
    if (row.professionalId && !activeIds.has(row.professionalId)) metadata.draftCompatible = false
    return { ...dto(row, latest?.version ?? 0), ...metadata, publishedByName: await publicationAuthor(client, ctx.barbershopId, row) }
  }))
  return { status: 200, body: { timezone: who.timezone, city: (await storedLocation(client, ctx.barbershopId))?.city ?? null, today: localParts(new Date(), who.timezone).date, professionals, items, hasMore: rows.length > input.pageSize, page: input.page } }
}
function revision(row: Calendar): CalendarRevision { return { effectiveFrom: row.effectiveFrom, effectiveUntil: row.effectiveUntil, weekly: row.weeklyWindows.map(w => ({ ...w, validFrom: day(w.validFrom), validUntil: w.validUntil ? day(w.validUntil) : null })), exceptions: row.dateExceptions.map(e => ({ ...e, date: day(e.date) })) } }
async function impact(db: AgendaDatabase, ctx: Context, row: Calendar) {
  const appointments = await db.appointment.findMany({ where: { barbershopId: ctx.barbershopId, ...(row.scope === "PROFESSIONAL" ? { professionalId: row.professionalId! } : {}), status: { in: ["SCHEDULED", "CONFIRMED", "IN_PROGRESS"] }, entries: { some: { releasedAt: null, endsAt: { gt: new Date(Math.max(Date.now(), row.effectiveFrom.getTime())) } } } }, select: { professionalId: true, entries: { where: { releasedAt: null }, select: { startsAt: true, endsAt: true } } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 201 })
  let outside = 0
  for (const appointment of appointments.slice(0, 200)) {
    const e = appointment.entries[0]; if (!e || e.endsAt <= row.effectiveFrom) continue
    const other = await db.scheduleCalendar.findFirst({ where: { barbershopId: ctx.barbershopId, scope: row.scope === "SHOP" ? "PROFESSIONAL" : "SHOP", professionalId: row.scope === "SHOP" ? appointment.professionalId : null, publishedAt: { not: null }, effectiveFrom: { lte: e.startsAt }, OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: e.startsAt } }] }, include })
    const windows = availableWindows(row.scope === "SHOP" ? revision(row) : other ? revision(other) : null, row.scope === "PROFESSIONAL" ? revision(row) : other ? revision(other) : null, localParts(e.startsAt, row.timezoneSnapshot).date)
    let fits = true
    for (let at = Math.max(e.startsAt.getTime(), row.effectiveFrom.getTime()); at < e.endsAt.getTime(); at += 60000) { const local = localParts(new Date(at), row.timezoneSnapshot); if (!windows.some(w => w.startMinute <= local.minute && local.minute < w.endMinute)) { fits = false; break } }
    if (!fits) outside++
  }
  return { checked: Math.min(appointments.length, 200), outsideWindows: outside, incomplete: appointments.length > 200, message: "Atendimentos existentes serão preservados; não há cancelamento automático." }
}
export async function readCalendar(client: AgendaClient, ctx: Context, id: string) {
  const who = await calendarOwner(client, ctx), row = await record(client, ctx.barbershopId, id)
  const latest = await published(client, ctx.barbershopId, scopeWhere(row)), metadata = await draftMetadataReader(client, ctx.barbershopId, who.timezone, new Date())(row, latest)
  return { status: 200, body: { ...dto(row, latest?.version ?? 0), ...metadata, publishedByName: await publicationAuthor(client, ctx.barbershopId, row), impact: await impact(client, ctx, row) } }
}
export async function createCalendar(client: AgendaClient, ctx: Context, key: string, raw: CalendarInput) {
  await calendarOwner(client, ctx); const input = calendarSchema.parse(raw)
  return mutate(client, ctx, "calendar.create", key, input, async (db, actor, who) => {
    check(who.roleSnapshot === "BARBERSHOP_OWNER", 403, "Acesso negado.")
    const scope = scopeWhere(input); await lock(db, ctx.barbershopId, scope); await activeProfessional(db, ctx.barbershopId, scope)
    if (input.sourceCalendarId) { const source = await record(db, ctx.barbershopId, input.sourceCalendarId); check(source.scope === scope.scope && source.professionalId === scope.professionalId, 400, "Origem da revisão incompatível.") }
    const previous = await db.scheduleCalendar.findFirst({ where: { barbershopId: ctx.barbershopId, ...scope }, orderBy: { version: "desc" }, select: { id: true, version: true } })
    const parent = await db.scheduleCalendar.create({ data: { barbershopId: ctx.barbershopId, ...scope, timezoneSnapshot: who.timezone, version: (previous?.version ?? 0) + 1, effectiveFrom: instant(input.date, input.time, who.timezone, input.offsetMinutes), createdById: actor, changeReason: input.reason } })
    for (const weekday of input.week) for (const w of weekday.windows) await db.scheduleWeeklyWindow.create({ data: { barbershopId: ctx.barbershopId, calendarId: parent.id, weekday: weekday.weekday, startMinute: w.startMinute, endMinute: w.endMinute, validFrom: new Date(`${w.validFrom ?? input.date}T00:00Z`), validUntil: w.validUntil ? new Date(`${w.validUntil}T00:00Z`) : null } })
    for (const e of input.exceptions) {
      const exception = await db.scheduleDateException.create({ data: { barbershopId: ctx.barbershopId, calendarId: parent.id, date: new Date(`${e.date}T00:00Z`), kind: e.kind, reason: e.reason } })
      for (const w of e.windows) await db.scheduleExceptionWindow.create({ data: { barbershopId: ctx.barbershopId, exceptionId: exception.id, ...w } })
    }
    const after = await record(db, ctx.barbershopId, parent.id)
    await evidence(db, ctx, actor, previous ? "revision" : "draft", null, after, input.reason, undefined, input.sourceCalendarId ?? previous?.id)
    return { status: 201, body: dto(after, (await published(db, ctx.barbershopId, scope))?.version ?? 0) }
  })
}
export async function publishCalendar(client: AgendaClient, ctx: Context, key: string, id: string, raw: z.infer<typeof publishCalendarSchema>) {
  await calendarOwner(client, ctx); const input = publishCalendarSchema.parse(raw)
  return mutate(client, ctx, "calendar.publish", key, { id, ...input }, async (db, actor, who) => {
    check(who.roleSnapshot === "BARBERSHOP_OWNER", 403, "Acesso negado.")
    const observed = await record(db, ctx.barbershopId, id), scope = scopeWhere(observed)
    await lock(db, ctx.barbershopId, scope)
    const row = await record(db, ctx.barbershopId, id), previous = await published(db, ctx.barbershopId, scope)
    await activeProfessional(db, ctx.barbershopId, scope)
    check(row.publishedAt === null && row.timezoneSnapshot === who.timezone && input.expectedRevision === (previous?.version ?? 0) && row.version > (previous?.version ?? 0), 409, "Revisão alterada ou já publicada. Atualize antes de publicar.")
    const [{ now }] = await db.$queryRaw<{ now: Date }[]>(Prisma.sql`SELECT date_trunc('milliseconds',clock_timestamp()) AS now`)
    check(!previous || row.effectiveFrom > previous.effectiveFrom && row.effectiveFrom >= now && (!previous.effectiveUntil || row.effectiveFrom >= previous.effectiveUntil), 409, "A vigência deve avançar a publicação atual e não pode ser retroativa.")
    const affected = await impact(db, ctx, row)
    check(input.acknowledgeImpact || !affected.outsideWindows && !affected.incomplete, 409, "Há atendimentos futuros a conferir. Confirme o alerta antes de publicar.")
    if (previous && previous.effectiveUntil === null) {
      const after = { ...previous, effectiveUntil: row.effectiveFrom, supersededById: actor }
      await evidence(db, ctx, actor, "supersede", previous, after, input.reason)
      await db.scheduleCalendar.update({ where: { barbershopId_id: { barbershopId: ctx.barbershopId, id: previous.id } }, data: { effectiveUntil: row.effectiveFrom, supersededById: actor } })
    }
    const after = { ...row, publishedAt: now }
    await evidence(db, ctx, actor, "publish", row, after, input.reason, input.expectedRevision)
    await db.scheduleCalendar.update({ where: { barbershopId_id: { barbershopId: ctx.barbershopId, id } }, data: { publishedAt: now } })
    return { status: 200, body: { ...dto(after, row.version), impact: affected } }
  })
}

export const FUTURE_CALENDAR_CONFLICT = "Existe uma configuração individual futura para este profissional. Revise essa publicação antes de voltar ao horário geral."
export async function inheritCalendar(client: AgendaClient, ctx: Context, key: string, professionalId: string, raw: z.infer<typeof inheritCalendarSchema>) {
  await calendarOwner(client, ctx)
  const input = inheritCalendarSchema.parse(raw), scope = { scope: "PROFESSIONAL" as const, professionalId }
  let prepared: { before: Calendar | null; general: Calendar; now: Date } | undefined
  return mutate(client, ctx, "calendar.inherit", key, { professionalId, ...input }, async (db, actor) => {
    check(prepared, 409, "Não foi possível conferir a configuração.")
    const { before, general, now } = prepared
    if (before) {
      const after = { ...before, effectiveUntil: now, supersededById: actor }
      await evidence(db, ctx, actor, "inherit", before, after, input.reason, input.expectedRevision)
      await db.scheduleCalendar.update({ where: { barbershopId_id: { barbershopId: ctx.barbershopId, id: before.id } }, data: { effectiveUntil: now, supersededById: actor } })
    }
    return { status: 200, body: { professionalId, inherited: true as const, changed: before !== null, effectiveAt: now.toISOString(), timezone: general.timezoneSnapshot, general: dto(general, general.version), calendar: before ? dto({ ...before, effectiveUntil: now, supersededById: actor }, before.version) : null } }
  }, async (db, who) => {
    // Runs AFTER replay validation but BEFORE actor, audit or idempotency INSERT.
    // Same ordering for all attempts; both locks are held through commit.
    check(who.roleSnapshot === "BARBERSHOP_OWNER", 403, "Acesso negado.")
    await lock(db, ctx.barbershopId, { scope: "SHOP", professionalId: null })
    await lock(db, ctx.barbershopId, scope)
    await activeProfessional(db, ctx.barbershopId, scope)
    const [{ now }] = await db.$queryRaw<{ now: Date }[]>(Prisma.sql`SELECT date_trunc('milliseconds',clock_timestamp()) AS now`)
    const future = await db.scheduleCalendar.findFirst({ where: { barbershopId: ctx.barbershopId, ...scope, publishedAt: { not: null }, effectiveFrom: { gt: now } }, select: { id: true } })
    check(!future, 409, FUTURE_CALENDAR_CONFLICT)
    const latest = await published(db, ctx.barbershopId, scope)
    check(input.expectedRevision === (latest?.version ?? 0), 409, "A configuração individual mudou. Atualize antes de voltar ao horário geral.")
    const before = await db.scheduleCalendar.findFirst({ where: { barbershopId: ctx.barbershopId, ...scope, publishedAt: { not: null }, effectiveFrom: { lte: now }, OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: now } }] }, include })
    check(!before || before.effectiveUntil === null && before.effectiveFrom < now && before.timezoneSnapshot === who.timezone, 409, "A publicação individual vigente já está delimitada ou é incompatível. Revise seu histórico.")
    const general = await db.scheduleCalendar.findFirst({ where: { barbershopId: ctx.barbershopId, scope: "SHOP", professionalId: null, publishedAt: { not: null }, effectiveFrom: { lte: now }, OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: now } }] }, include })
    check(general && general.version === input.expectedShopRevision && general.timezoneSnapshot === who.timezone, 409, "O horário geral está ausente ou mudou. Atualize e confira a configuração antes de continuar.")
    prepared = { before, general, now }
  })
}
