import type { readCompanyLocation, previewCompanyLocation } from "@/lib/agenda/company-location"
import type { LocationInput } from "@/lib/tenant-location"
import { stateUF } from "@/lib/brazil-states"
import { operationalTimezones, operationalTimezoneLabel } from "@/lib/operational-timezones"
export type Profile = Awaited<ReturnType<typeof readCompanyLocation>>["body"]
export type Impact = Awaited<ReturnType<typeof previewCompanyLocation>>["body"]
export type Selection = LocationInput & { address: string; operationalTimezone: string }
export const selectionFrom = (row: Profile): Selection => ({ city: row.location?.city ?? "", region: stateUF(row.location?.region ?? ""), country: "BR", address: row.address ?? "", operationalTimezone: row.operationalTimezoneConfirmed && operationalTimezones.some(zone => zone === row.timezone) ? row.timezone : "" })
export function brazilSelection(selection: Selection): Selection {
  const uf = stateUF(selection.region)
  if (!uf) throw new Error("Selecione um estado brasileiro.")
  if (!operationalTimezones.some(zone => zone === selection.operationalTimezone)) throw new Error("Escolha o horário utilizado pela barbearia.")
  return { ...selection, region: uf, country: "BR" }
}
export function friendlyTimezone(timezone: string) {
  return operationalTimezoneLabel(timezone)
}
// The server remains authoritative. Automatic persistence uses the exact same
// impact fingerprint and write contract as an explicitly confirmed change.
export async function afterLocationLookup(impact: Impact, save: (impact: Impact) => Promise<void>, confirm: (impact: Impact) => void) {
  if (impact.requiresConfirmation) confirm(impact)
  else await save(impact)
}
