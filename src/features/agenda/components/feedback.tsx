import Link from "next/link"
import { Button } from "@/components/ui/button"
import type { State } from "../types"
import type { AgendaController } from "../controller"
export function AgendaFeedback({ state: s, controller: c, actions = true }: { state: State; controller: AgendaController; actions?: boolean }) {
  return <div className="space-y-2" aria-live="polite">{s.error && <div role="alert" className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm"><p>{s.error}</p>{s.uncertain ? <><p>A resposta não foi confirmada. A edição está bloqueada para preservar a mesma intenção e chave.</p><Button size="sm" variant="outline" disabled={s.busy} onClick={() => { void c.retry() }}>Repetir a mesma operação</Button></> : s.httpStatus === 401 ? <Button asChild size="sm" variant="outline"><Link href="/login">Entrar novamente</Link></Button> : actions ? <Button size="sm" variant="outline" disabled={s.busy || s.loading} onClick={() => { void c.load() }}>{s.httpStatus === 409 ? "Atualizar agenda" : "Tentar novamente / atualizar agenda"}</Button> : null}</div>}{s.notice && !s.error && !s.cancellationFeedback && <p role="status" className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm">{s.notice}</p>}{s.busy && <p role="status" className="text-xs text-muted-foreground">Processando… Aguarde a confirmação do servidor.</p>}</div>
}
