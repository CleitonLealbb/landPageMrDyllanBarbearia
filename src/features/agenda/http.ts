import { overlapInfoSchema } from "./overlap-contract"
export class AgendaRequestError extends Error {
  constructor(readonly status: number, message?: string, readonly overlap?: import("@/lib/agenda/overlap").OverlapInfo) {
    super(message ?? ({ 400: "Confira os dados e o horário no fuso da barbearia.", 401: "Sua sessão expirou. Entre novamente.", 403: "Você não tem permissão para esta operação.", 404: "Registro não encontrado no seu escopo.", 409: "Não foi possível usar a seleção. Atualize os dados e confira o horário.", 413: "A seleção excede o tamanho permitido.", 503: "Serviço temporariamente indisponível. Tente novamente." } as Record<number, string>)[status] ?? "Não foi possível concluir a operação. Tente novamente.")
  }
}
export class AgendaHttp {
  private keys = new Map<string, string>()
  constructor(private fetcher: typeof fetch = (...args) => fetch(...args)) {}
  get<T>(path: string) { return this.request<T>(path, "GET") }
  preview<T>(body: unknown) { return this.request<T>("appointments/preview", "POST", body) }
  intentKey(path: string, body: unknown, method: "POST" | "PATCH" = "POST") {
    const intent = `${method}:${path}:${JSON.stringify(body)}`
    let key = this.keys.get(intent)
    if (!key) { key = crypto.randomUUID(); this.keys.set(intent, key) }
    return key
  }
  mutate<T>(path: string, body: unknown, method: "POST" | "PATCH" = "POST", fixedKey?: string) {
    return this.request<T>(path, method, body, fixedKey ?? this.intentKey(path, body, method))
  }
  newIntent() { this.keys.clear() }
  private async request<T>(path: string, method: string, body?: unknown, key?: string): Promise<T> {
    const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 25000)
    try {
      const response = await this.fetcher(`/api/agenda/${path}`, { method, credentials: "same-origin", cache: "no-store", signal: controller.signal,
        ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "Content-Type": "application/json", ...(key ? { "Idempotency-Key": key } : {}) } }) })
      if (!response.ok) {
        let message: string | undefined
        let overlap: import("@/lib/agenda/overlap").OverlapInfo | undefined
        try { const value: unknown = await response.json(); if (response.status < 500 && value && typeof value === "object" && "message" in value && typeof value.message === "string" && value.message.trim().length <= 500 && !/\b(SQL|Prisma|constraint|stack|password|SELECT|INSERT|UPDATE|DELETE|DROP)\b|postgres(?:ql)?:/i.test(value.message)) message = value.message.trim() || undefined; if (response.status === 409 && value && typeof value === "object" && "code" in value && value.code === "AGENDA_OVERLAP" && "overlap" in value) { const parsed = overlapInfoSchema.safeParse(value.overlap); if (parsed.success) overlap = parsed.data } } catch { /* Untrusted or malformed error retains a safe fallback. */ }
        throw new AgendaRequestError(response.status, message, overlap)
      }
      return await response.json() as T
    } finally { clearTimeout(timeout) }
  }
}
