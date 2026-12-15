import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { TeamController, lookupProfessionalIdentity, type Professional } from "@/features/professionals/team"
vi.mock("@/components/ui/sidebar", () => ({ SidebarTrigger: () => createElement("button", {}, "Menu") }))
import { ProfissionaisView } from "@/features/professionals/components/professionals-view"

const row: Professional = { id: "pro", name: "Profissional", email: null, accessEmail: "owner@example.test", identityType: "LINKED_USER", role: "Barbeiro Proprietário", commission: 40, specialties: ["Corte"], status: "ACTIVE" }
const response = (items: Professional[], total: number, active: number, averageCommission: number | null) => Response.json({ items, summary: { total, active, averageCommission } })
describe("Professional team interface and refresh", () => {
  it("uses the server summary, including server filtering and empty state", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(response([row], 1, 1, 40)).mockResolvedValueOnce(response([], 0, 0, null))
    const team = new TeamController(fetcher)
    await team.load()
    let html = renderToStaticMarkup(createElement(ProfissionaisView, { controller: team }))
    expect(html).toContain("Total equipe"); expect(html).toContain("Ativos"); expect(html).toContain("40%")
    expect(html).toContain("Profissional")
    expect(html).not.toContain("NPS"); expect(html).not.toContain("38%")
    await team.load("ninguém")
    html = renderToStaticMarkup(createElement(ProfissionaisView, { controller: team }))
    expect(html).toContain("Sem dados"); expect(html).toContain("Nenhum profissional encontrado.")
    expect(fetcher).toHaveBeenLastCalledWith("/api/professionals?summary=true&search=ningu%C3%A9m", { cache: "no-store" })
  })
  it("refreshes server indicators after create, edit and deactivate", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(response([], 0, 0, null))
      .mockResolvedValueOnce(response([row], 1, 1, 40))
      .mockResolvedValueOnce(response([{ ...row, commission: 55 }], 1, 1, 55))
      .mockResolvedValueOnce(response([{ ...row, status: "INACTIVE", commission: 55 }], 1, 0, 55))
    const team = new TeamController(fetcher)
    for (const expected of [{ total: 0, active: 0, averageCommission: null }, { total: 1, active: 1, averageCommission: 40 }, { total: 1, active: 1, averageCommission: 55 }, { total: 1, active: 0, averageCommission: 55 }]) {
      await team.load()
      expect(team.getSnapshot().summary).toEqual(expected)
    }
    const source = readFileSync("src/features/professionals/components/professionals-view.tsx", "utf8")
    expect(source.match(/await team.load\(\)/g)).toHaveLength(2) // submit (create/edit), status change
    expect(source).not.toMatch(/MetricCard[^\n]*(?:value="12"|value="08"|value="38%"|NPS)/)
  })
  it("does not replace a newer search with a late response", async () => {
    let resolve!: (response: Response) => void
    const fetcher = vi.fn<typeof fetch>().mockImplementationOnce(() => new Promise(done => { resolve = done })).mockResolvedValueOnce(response([], 0, 0, null))
    const team = new TeamController(fetcher), slow = team.load("old")
    await team.load("new")
    resolve(response([row], 1, 1, 40)); await slow
    expect(team.getSnapshot()).toMatchObject({ search: "new", items: [], summary: { total: 0 } })
  })
  it("shows safe error and retry and does not enable owner actions after a denied load", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("", { status: 403 })).mockResolvedValueOnce(response([row], 1, 1, 40))
    const team = new TeamController(fetcher)
    await team.load()
    expect(team.getSnapshot().authorized).toBe(false)
    const html = renderToStaticMarkup(createElement(ProfissionaisView, { controller: team }))
    expect(html).toContain("Tentar novamente"); expect(html).not.toContain("Adicionar Novo Profissional")
    await team.load()
    expect(team.getSnapshot().authorized).toBe(true)
  })
  it("normalizes identity lookup without sending actor or tenant and offers linking without password", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ mode: "LINK_EXISTING" }))
    expect(await lookupProfessionalIdentity(fetcher, " OWNER@EXAMPLE.TEST ")).toBe("LINK_EXISTING")
    expect(fetcher).toHaveBeenCalledWith("/api/professionals/identity", expect.objectContaining({ method: "POST", body: JSON.stringify({ email: "owner@example.test" }) }))
    const source = readFileSync("src/features/professionals/components/professionals-view.tsx", "utf8")
    expect(source).toContain("Vincular usuário existente como profissional")
    expect(source).toContain("Seu acesso e sua senha serão preservados")
    expect(source).toContain('professionalApiMessage(await response.json())')
    expect(source).toContain('toast.error(message)')
    expect(source).toContain('fetch(url, professionalJsonRequest(method, {')
    expect(source).toContain('fetch("/api/upload", {')
    expect(source).toContain('formData.append("file", photoFile)')
    expect(source).toContain('photoUrl: uploadedPhotoUrl')
    expect(source).not.toContain('type="password"')
  })
})
