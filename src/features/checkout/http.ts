const fallbackMessages: Record<number, string> = {
  400: "Confira os dados informados.",
  401: "Sua sessão expirou. Entre novamente.",
  403: "Você não tem permissão para esta operação.",
  404: "Registro não encontrado.",
  409: "Os dados mudaram ou há um conflito. Atualize o catálogo e confira estoque, caixa e pagamentos.",
  503: "Serviço temporariamente indisponível. Tente novamente.",
};
export const GENERIC_CHECKOUT_ERROR = "Não foi possível concluir a operação. Tente novamente.";

// Technical details that must never reach the operator, even inside a 4xx body.
const technicalDetail =
  /\b(SQL|SQLSTATE|Prisma\w*|constraint|stack|password|SELECT|INSERT|UPDATE|DELETE|DROP|meta|\w*Error)\b|postgres(?:ql)?:|\bP\d{4}\b|\b\d{2}[0-9A-Z]{3}\b|[\r\n]/i;

// Controlled API messages are short human sentences; identifiers, payloads or
// raw tokens (e.g. "SECRET_SQL_QUERY", JSON, markup) are treated as unexpected.
const humanSentence = /^[\p{Lu}\d][^_{}<>[\]\\|=`#@]*[.!?…]$/u;

// Same safe pattern as the Agenda client: only a controlled API message (status
// below 500, string, short, human sentence, without technical detail) is shown.
export function controlledMessage(status: number, value: unknown): string | null {
  if (status >= 500 || !value || typeof value !== "object" || !("message" in value) || typeof value.message !== "string") return null;
  const message = value.message.trim();
  return message.length > 0 && message.length <= 500 && /\s/.test(message) && humanSentence.test(message) && !technicalDetail.test(message) ? message : null;
}

export class CheckoutRequestError extends Error {
  constructor(readonly status: number, message?: string | null) {
    super(message || (fallbackMessages[status] ?? GENERIC_CHECKOUT_ERROR));
  }
}

// One key per exact intent. An uncertain response must be retried unchanged.
export class CheckoutHttp {
  private intents = new Map<string, string>();
  constructor(
    private readonly fetcher: typeof fetch = (...args) => fetch(...args),
  ) {}
  async get<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: "GET" });
  }
  async patch<T>(path: string, body: unknown): Promise<T> {
    return this.post<T>(path, body, "PATCH");
  }
  async post<T>(path: string, body: unknown, method = "POST"): Promise<T> {
    const json = JSON.stringify(body),
      intent = `${method}:${path}:${json}`;
    let key = this.intents.get(intent);
    if (!key) {
      key = crypto.randomUUID();
      this.intents.set(intent, key);
    }
    return this.request<T>(path, {
      method,
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
      body: json,
    });
  }
  newIntent() {
    this.intents.clear();
  }
  acknowledged(path: string, body: unknown) {
    this.intents.delete(`POST:${path}:${JSON.stringify(body)}`);
  }
  private async request<T>(path: string, options: RequestInit): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);
    try {
      const response = await this.fetcher(`/api/checkout/${path}`, {
        ...options,
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) {
        let message: string | null = null;
        if (response.status < 500) {
          try {
            message = controlledMessage(response.status, await response.json());
          } catch {
            // Invalid JSON or unexpected text keeps the generic message.
          }
        }
        throw new CheckoutRequestError(response.status, message);
      }
      return (await response.json()) as T;
    } finally {
      clearTimeout(timeout);
    }
  }
}
