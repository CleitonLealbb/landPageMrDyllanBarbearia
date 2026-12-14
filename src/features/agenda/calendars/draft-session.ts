export type DraftSessionState = { activeId: string | null; publishedId: string | null }
export type DraftSession = { read(): DraftSessionState; write(state: DraftSessionState): void }
const key = "agenda:hours-draft-session"
export const browserDraftSession: DraftSession = {
  read() {
    try {
      if (typeof window === "undefined") return { activeId: null, publishedId: null }
      const value: unknown = JSON.parse(window.sessionStorage.getItem(key) ?? "null")
      if (value && typeof value === "object") return { activeId: "activeId" in value && typeof value.activeId === "string" ? value.activeId : null, publishedId: "publishedId" in value && typeof value.publishedId === "string" ? value.publishedId : null }
    } catch { /* Storage is optional; deterministic selection still works. */ }
    return { activeId: null, publishedId: null }
  },
  write(state) { try { if (typeof window !== "undefined") window.sessionStorage.setItem(key, JSON.stringify(state)) } catch { /* No private content is stored. */ } },
}
