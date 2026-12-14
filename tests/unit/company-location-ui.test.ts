import { createElement } from "react"
import { renderToStaticMarkup as html } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { LocationFields, RecognizedLocation } from "@/features/company/location-fields"
import { afterLocationLookup, brazilSelection, friendlyTimezone, selectionFrom, type Impact, type Profile } from "@/features/company/location-selection"
import { brazilStates, stateUF } from "@/lib/brazil-states"
import { operationalTimezoneLabel } from "@/lib/operational-timezones"
const selection = { address: "Rua do salão, 10", city: "Cuiabá", region: "MT", country: "BR", operationalTimezone: "America/Cuiaba" }
const impact = (changesTimezone = false): Impact => ({ location: { city: "Cuiabá", region: "Mato Grosso", country: "BR", timezone: "America/Cuiaba" }, operationalTimezone: "America/Cuiaba", requiresConfirmation: changesTimezone, futureBlocks: 0, blockers: [], previousTimezone: changesTimezone ? "America/Sao_Paulo" : "America/Cuiaba", changesTimezone, futureAppointments: 2, examples: [], calendarsToRepublish: changesTimezone ? 1 : 0, blocked: false, expectedImpact: "a".repeat(64), message: "Histórico preservado." })
describe("Brazilian company location interface", () => {
  it("offers all 27 named states with UF as values, no free-text region", () => {
    const rendered = html(createElement(LocationFields, { selection, disabled: false, busy: false, onChange: vi.fn() }))
    expect(brazilStates).toHaveLength(27)
    for (const [uf, name] of brazilStates) { expect(rendered).toContain(`value="${uf}"`); expect(rendered).toContain(`${name}</option>`) }
    expect(rendered).toContain("Mato Grosso"); expect(rendered).toContain("São Paulo")
    expect(rendered).toMatch(/value="MT" selected=""/)
    expect(rendered).not.toContain("Estado / região")
  })
  it("displays Brasil and Confirmar localização without technical provider branding or country code input", () => {
    const rendered = html(createElement(LocationFields, { selection, disabled: false, busy: false, onChange: vi.fn() }))
    expect(rendered).toContain('value="Brasil"'); expect(rendered).toContain("readOnly")
    expect(rendered).toContain("Confirmar localização")
    expect(rendered).not.toMatch(/value="BR"|GeoNames|Open-Meteo|sigla de duas letras|Conferir localização e salvar/)
  })
  it("maps saved state names to UF and always sends BR in the Brazilian UI payload", () => {
    const profile: Profile = { name: "Salão", address: selection.address, timezone: "America/Cuiaba", location: impact().location, operationalTimezoneConfirmed: true }
    expect(selectionFrom(profile)).toEqual(selection)
    const payload = brazilSelection({ ...selection, region: "São Paulo", country: "Brasil" })
    expect(payload).toEqual({ ...selection, region: "SP", country: "BR" })
    expect(stateUF("sao paulo")).toBe("SP"); expect(stateUF(" mt ")).toBe("MT")
    expect(() => brazilSelection({ ...selection, region: "Desconhecido" })).toThrow("Selecione um estado brasileiro.")
  })
  it("shows recognized city/UF with a friendly timezone instead of IANA technical codes", () => {
    const rendered = html(createElement(RecognizedLocation, { location: impact().location }))
    expect(rendered).toContain("Cuiabá — MT"); expect(rendered).toContain(friendlyTimezone("America/Cuiaba"))
    expect(rendered).not.toMatch(/America\/|GeoNames|Open-Meteo/)
    expect(friendlyTimezone("America/Sao_Paulo")).toMatch(/Brasília/i)
  })
  it("unchanged timezone saves immediately with the exact server impact and no confirmation", async () => {
    const save = vi.fn<(value: Impact) => Promise<void>>(async () => {}), confirm = vi.fn(), result = impact()
    await afterLocationLookup(result, save, confirm)
    expect(save).toHaveBeenCalledExactlyOnceWith(result)
    expect(save.mock.calls[0][0].expectedImpact).toBe(result.expectedImpact)
    expect(confirm).not.toHaveBeenCalled()
  })
  it("changed timezone requires confirmation and performs no automatic write", async () => {
    const save = vi.fn(async () => {}), confirm = vi.fn(), result = impact(true)
    await afterLocationLookup(result, save, confirm)
    expect(confirm).toHaveBeenCalledExactlyOnceWith(result); expect(save).not.toHaveBeenCalled()
  })
  it("future-publication blocker is preserved for the change confirmation, with no automatic save", async () => {
    const result = { ...impact(true), blocked: true }, save = vi.fn(async () => {}), confirm = vi.fn()
    await afterLocationLookup(result, save, confirm)
    expect(confirm.mock.calls[0][0].blocked).toBe(true); expect(save).not.toHaveBeenCalled()
  })
  it("automatic save errors remain failures with their specific messages", async () => {
    const save = vi.fn(async () => { throw new Error("Serviço de localização indisponível.") }), confirm = vi.fn()
    await expect(afterLocationLookup(impact(), save, confirm)).rejects.toThrow("Serviço de localização indisponível.")
    expect(confirm).not.toHaveBeenCalled()
  })
  it("first configuration has no guessed choice and requires explicit confirmation even for the same zone", async () => {
    const profile: Profile = { name: "Salão", address: selection.address, timezone: "America/Cuiaba", location: impact().location, operationalTimezoneConfirmed: false }
    expect(selectionFrom(profile).operationalTimezone).toBe("")
    expect(() => brazilSelection(selectionFrom(profile))).toThrow("Escolha o horário utilizado")
    const save = vi.fn(async () => {}), confirm = vi.fn(), first = { ...impact(), requiresConfirmation: true }
    await afterLocationLookup(first, save, confirm)
    expect(save).not.toHaveBeenCalled(); expect(confirm).toHaveBeenCalledWith(first)
  })
  it("Nova Xavantina keeps geographical Cuiaba separate from the selected Brasilia operation", async () => {
    const location = { ...impact().location, city: "Nova Xavantina" }
    const profile: Profile = { name: "Mr Dyllan Barbearia", address: selection.address, timezone: "America/Sao_Paulo", location, operationalTimezoneConfirmed: true }
    const chosen = selectionFrom(profile)
    expect(chosen).toMatchObject({ city: "Nova Xavantina", region: "MT", operationalTimezone: "America/Sao_Paulo" })
    const rendered = html(createElement(RecognizedLocation, { location, operationalTimezone: chosen.operationalTimezone }))
    expect(rendered).toContain("Localização: Nova Xavantina — MT")
    expect(rendered).toContain("Fuso sugerido pela localização: Cuiabá — UTC−4")
    expect(rendered).toContain("Horário utilizado pela barbearia: Brasília — UTC−3")
    expect(rendered).not.toMatch(/America\/|type="number"/)
    const nextLookup = { ...impact(), location, operationalTimezone: "America/Sao_Paulo" as const, changesTimezone: false, requiresConfirmation: false }
    const save = vi.fn(async () => {}), confirm = vi.fn()
    await afterLocationLookup(nextLookup, save, confirm)
    expect(chosen.operationalTimezone).toBe("America/Sao_Paulo")
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ operationalTimezone: "America/Sao_Paulo" }))
    expect(confirm).not.toHaveBeenCalled()
  })
  it("operational choices expose friendly names and IANA payload values, never an offset input", () => {
    const rendered = html(createElement(LocationFields, { selection: { ...selection, operationalTimezone: "America/Sao_Paulo" }, disabled: false, busy: false, onChange: vi.fn() }))
    expect(rendered).toContain('value="America/Sao_Paulo" selected=""')
    expect(rendered).toContain("Horário de Brasília — UTC−3")
    expect(rendered).not.toContain('type="number"')
    expect(() => brazilSelection({ ...selection, operationalTimezone: "UTC-3" })).toThrow("Escolha o horário utilizado")
    expect(operationalTimezoneLabel("America/Cuiaba", Date.parse("2026-11-05T13:00Z"))).toBe("Cuiabá — UTC−4")
  })
})
