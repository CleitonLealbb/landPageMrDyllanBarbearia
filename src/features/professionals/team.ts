export type Professional = {
  id: string; name: string; email: string | null; accessEmail: string | null
  identityType: "LINKED_USER" | "INDEPENDENT_PROFESSIONAL"
  role: string; permissionLevel?: string; commission: number; specialties: string[]; photoUrl?: string | null; status: string
}
export type TeamSummary = { total: number; active: number; averageCommission: number | null }
export type TeamResponse = { items: Professional[]; summary: TeamSummary }
export type IdentityMode = "INVITE" | "LINK_EXISTING" | "ALREADY_LINKED"
export const normalizedProfessionalEmail = (email: string) => email.trim().toLowerCase()
export function professionalJsonRequest(method: "POST" | "PUT", payload: Record<string, unknown>): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }
}
export function professionalApiMessage(body: unknown) {
  return body && typeof body === "object" && "message" in body && typeof body.message === "string" && body.message.trim() ? body.message : "Não foi possível concluir o cadastro."
}
export async function lookupProfessionalIdentity(transport: typeof fetch, email: string): Promise<IdentityMode> {
  const response = await transport("/api/professionals/identity", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: normalizedProfessionalEmail(email) }), cache: "no-store" })
  if (!response.ok) throw new Error("Não foi possível verificar o vínculo.")
  const body: { mode: IdentityMode } = await response.json()
  if (!["INVITE", "LINK_EXISTING", "ALREADY_LINKED"].includes(body.mode)) throw new Error("Resposta inválida.")
  return body.mode
}
// List and indicators are one server response. Never derive a second, divergent
// set of team metrics in the browser, including after a mutation or a search.
export class TeamController {
  private state: TeamResponse & { authorized: boolean; loading: boolean; error: string | null; search: string } = { items: [], summary: { total: 0, active: 0, averageCommission: null }, authorized: false, loading: true, error: null, search: "" }
  private listeners = new Set<() => void>()
  private revision = 0
  constructor(private readonly transport: typeof fetch = (...args) => fetch(...args)) {}
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  getSnapshot = () => this.state
  private update(patch: Partial<typeof this.state>) { this.state = { ...this.state, ...patch }; this.listeners.forEach(listener => listener()) }
  async load(search = this.state.search) {
    const revision = ++this.revision
    this.update({ loading: true, error: null, search })
    try {
      const response = await this.transport(`/api/professionals?${new URLSearchParams({ summary: "true", search })}`, { cache: "no-store" })
      if (!response.ok) throw new Error("Não foi possível carregar a equipe.")
      const data: TeamResponse = await response.json()
      if (revision === this.revision) this.update({ items: data.items, summary: data.summary, authorized: true, loading: false })
    } catch {
      if (revision === this.revision) this.update({ authorized: false, loading: false, error: "Não foi possível carregar a equipe. Tente novamente." })
    }
  }
}
