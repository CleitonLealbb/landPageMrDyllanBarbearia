import type { Prisma } from "@prisma/client"
import type { AgendaDatabase } from "./client"

type Header = { id: string; scope: string; professionalId: string | null; version: number; timezoneSnapshot: string; publishedAt: Date | null; effectiveFrom: Date; effectiveUntil: Date | null }
export type DraftMetadata = { createdAt: string | null; sourceCalendarId: string | null; basePublicationId: string | null; draftCompatible: boolean }
export const emptyDraftMetadata: DraftMetadata = { createdAt: null, sourceCalendarId: null, basePublicationId: null, draftCompatible: false }
function object(value: Prisma.JsonValue) { return value && typeof value === "object" && !Array.isArray(value) ? value : null }
function transaction(value: Prisma.JsonValue) { const stamp = object(value)?._agendaTransactionId; return typeof stamp === "string" && /^\d+$/.test(stamp) ? BigInt(stamp) : null }

// Read existing immutable provenance only. Unknown or ambiguous provenance is
// historical, never guessed from the application date or from revision alone.
export function draftMetadataReader(db: AgendaDatabase, tenant: string, timezone: string, now: Date) {
  const audit = (id: string, publication = false) => db.checkoutAuditEvent.findFirst({ where: { barbershopId: tenant, entity: "ScheduleCalendar", entityId: id, action: publication ? "agenda.calendar.publish" : { in: ["agenda.calendar.draft", "agenda.calendar.revision"] } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { createdAt: true, metadata: true } })
  const publications = new Map<string, ReturnType<typeof audit>>()
  const publication = (id: string) => { let result = publications.get(id); if (!result) { result = audit(id, true); publications.set(id, result) } return result }
  const births = new Map<string, ReturnType<typeof audit>>()
  const birth = (id: string) => { let result = births.get(id); if (!result) { result = audit(id); births.set(id, result) } return result }
  const headers = new Map<string, Promise<Header | null>>()
  const header = (id: string) => { let result = headers.get(id); if (!result) { result = db.scheduleCalendar.findFirst({ where: { barbershopId: tenant, id }, select: { id: true, scope: true, professionalId: true, version: true, timezoneSnapshot: true, publishedAt: true, effectiveFrom: true, effectiveUntil: true } }); headers.set(id, result) } return result }
  async function base(row: Header, visited = new Set<string>()): Promise<{ proven: boolean; id: string | null }> {
    if (visited.has(row.id)) return { proven: false, id: null }
    visited.add(row.id)
    const created = await birth(row.id), metadata = created && object(created.metadata)
    if (!created || !metadata) return { proven: false, id: null }
    const sourceId = metadata.sourceCalendarId
    if (typeof sourceId !== "string") return { proven: row.version === 1, id: null }
    const source = await header(sourceId)
    if (!source || source.scope !== row.scope || source.professionalId !== row.professionalId || source.version >= row.version) return { proven: false, id: null }
    if (source.publishedAt) {
      const published = await publication(source.id), publishedTx = published && transaction(published.metadata), createdTx = transaction(created.metadata)
      const alreadyPublished = publishedTx !== null && createdTx !== null ? publishedTx < createdTx : source.publishedAt < created.createdAt
      if (alreadyPublished) return { proven: true, id: source.id }
    }
    return base(source, visited)
  }
  return async (row: Header, latest: Header | null): Promise<DraftMetadata> => {
    if (row.publishedAt) return { ...emptyDraftMetadata }
    const created = await birth(row.id), metadata = created && object(created.metadata)
    const info = { ...emptyDraftMetadata, createdAt: created?.createdAt.toISOString() ?? null, sourceCalendarId: typeof metadata?.sourceCalendarId === "string" ? metadata.sourceCalendarId : null }
    if (row.publishedAt || row.timezoneSnapshot !== timezone || row.version <= (latest?.version ?? 0)) return info
    if (latest && (latest.effectiveFrom > now || latest.effectiveUntil && latest.effectiveUntil <= now)) return info
    if (row.scope === "PROFESSIONAL") {
      const general = await db.scheduleCalendar.findFirst({ where: { barbershopId: tenant, scope: "SHOP", professionalId: null, publishedAt: { not: null } }, orderBy: { version: "desc" }, select: { publishedAt: true, effectiveFrom: true, effectiveUntil: true } })
      if (!created || !general?.publishedAt || general.publishedAt > created.createdAt || general.effectiveFrom > now || general.effectiveUntil && general.effectiveUntil <= now) return info
    }
    const origin = await base(row)
    return { ...info, basePublicationId: origin.id, draftCompatible: origin.proven && origin.id === (latest?.id ?? null) }
  }
}
