import { brazilStateNames as regions } from "./brazil-states"
import { z } from "zod"
import type { CheckoutDatabase } from "./checkout/client"
import { check } from "./agenda/errors"
export const locationSchema = z.object({ city: z.string().trim().min(2).max(100), region: z.string().trim().min(2).max(100), country: z.string().trim().regex(/^[A-Za-z]{2}$/).transform(value => value.toUpperCase()) }).strict()
export type LocationInput = z.input<typeof locationSchema>
export type ResolvedLocation = z.output<typeof locationSchema> & { timezone: string }
export type LocationResolver = (input: LocationInput) => Promise<ResolvedLocation>
const normalize = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR").trim().replace(/\s+/g, " ")
const places = z.object({ results: z.array(z.object({ name: z.string(), admin1: z.string(), country_code: z.string(), timezone: z.string(), feature_code: z.string() })).optional() })
export function geographicResolver(transport: typeof fetch = fetch): LocationResolver {
  return async raw => {
    const input = locationSchema.parse(raw), region = input.country === "BR" ? regions[input.region.toUpperCase()] ?? input.region : input.region
    const url = new URL("https://geocoding-api.open-meteo.com/v1/search")
    url.search = new URLSearchParams({ name: `${input.city}, ${region}`, countryCode: input.country, count: "100", language: "pt", format: "json" }).toString()
    let response: Response
    try { response = await transport(url, { signal: AbortSignal.timeout(5000), cache: "no-store", redirect: "error" }) } catch { check(false, 503, "Não foi possível confirmar a localização. Tente novamente.") }
    check(response.ok, 503, "Não foi possível confirmar a localização. Tente novamente.")
    const parsed = places.safeParse(await response.json())
    check(parsed.success, 503, "O serviço de localização retornou uma resposta inválida.")
    const matches = (parsed.data.results ?? []).filter(row => normalize(row.name) === normalize(input.city) && normalize(row.admin1) === normalize(region) && row.country_code === input.country && /^PPL/.test(row.feature_code))
    const unique = new Map(matches.map(row => [JSON.stringify([row.name, row.admin1, row.country_code, row.timezone]), row]))
    check(unique.size === 1, 400, "Não foi possível identificar uma cidade única. Confira cidade, estado e país.")
    const row = [...unique.values()][0]
    try { new Intl.DateTimeFormat("pt-BR", { timeZone: row.timezone }).format(0) } catch { check(false, 503, "Fuso da localização indisponível.") }
    return { city: row.name, region: row.admin1, country: row.country_code, timezone: row.timezone }
  }
}
// Location metadata is preserved by the existing immutable tenant audit ledger.
// Never infer a city by parsing an old free-form address or by inspecting the browser.
export async function storedCompanyConfiguration(db: Pick<CheckoutDatabase, "checkoutAuditEvent" | "barbershop">, tenant: string): Promise<{ location: ResolvedLocation | null; operationalTimezoneConfirmed: boolean }> {
  const empty = { location: null, operationalTimezoneConfirmed: false } as const
  const event = await db.checkoutAuditEvent.findFirst({ where: { barbershopId: tenant, entity: "Barbershop", entityId: tenant, action: "agenda.location.update" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { metadata: true } })
  const metadata = event?.metadata
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return empty
  const after = metadata.after
  if (!after || typeof after !== "object" || Array.isArray(after)) return empty
  const current = await db.barbershop.findFirst({ where: { id: tenant, status: "ACTIVE" }, select: { address: true, timezone: true } })
  if (!current || current.timezone !== after.timezone) return empty
  const parsed = locationSchema.extend({ timezone: z.string() }).safeParse(metadata.location)
  return { location: parsed.success && current.address === after.address ? parsed.data : null, operationalTimezoneConfirmed: metadata.timezoneSelection === "OWNER" && metadata.operationalTimezone === current.timezone }
}
export async function storedLocation(db: Pick<CheckoutDatabase, "checkoutAuditEvent" | "barbershop">, tenant: string) {
  return (await storedCompanyConfiguration(db, tenant)).location
}
