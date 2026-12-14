// Explicit, server-validated choices. Labels are presentation only; offsets
// are never accepted as input or applied to appointment/current-clock instants.
export const operationalTimezones = [
  "America/Sao_Paulo", "America/Cuiaba", "America/Manaus", "America/Rio_Branco",
  "America/Noronha", "America/Porto_Velho", "America/Boa_Vista", "America/Belem",
  "America/Fortaleza", "America/Recife", "America/Bahia", "America/Maceio",
  "America/Santarem", "America/Araguaina", "America/Eirunepe", "America/Campo_Grande",
] as const
const names: Record<string, string> = {
  "America/Sao_Paulo": "Brasília", "America/Cuiaba": "Cuiabá", "America/Manaus": "Manaus",
  "America/Rio_Branco": "Rio Branco", "America/Noronha": "Fernando de Noronha",
  "America/Porto_Velho": "Porto Velho", "America/Boa_Vista": "Boa Vista", "America/Belem": "Belém",
  "America/Fortaleza": "Fortaleza", "America/Recife": "Recife", "America/Bahia": "Salvador",
  "America/Maceio": "Maceió", "America/Santarem": "Santarém", "America/Araguaina": "Araguaína",
  "America/Eirunepe": "Eirunepé",
  "America/Campo_Grande": "Campo Grande",
}
export const operationalTimezoneName = (zone: string) => names[zone] ?? "Horário configurado"
export function operationalTimezoneLabel(zone: string, at: Date | number = new Date()) {
  try {
    const offset = new Intl.DateTimeFormat("pt-BR", { timeZone: zone, timeZoneName: "shortOffset" }).formatToParts(at).find(part => part.type === "timeZoneName")?.value
    return `${operationalTimezoneName(zone)} — ${(offset ?? "").replace(/^(GMT|UTC)/, "UTC").replace("-", "−")}`
  } catch { return operationalTimezoneName(zone) }
}
