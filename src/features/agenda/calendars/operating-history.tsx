import { Button } from "@/components/ui/button"
import { publishedHistory } from "./operating-helpers"
import { WeekPreview } from "./week-editor"
import type { OperatingHoursController } from "./operating-controller"
import type { HoursState, CalendarRow } from "./operating-types"
const when = (at: string, zone: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: zone }).format(new Date(at))
export function historyState(row: CalendarRow, now: Date) { return row.state === "DRAFT" ? row.draftCompatible ? "Rascunho" : "Rascunho histórico" : row.effectiveUntil && Date.parse(row.effectiveUntil) <= now.getTime() ? "Encerrada" : Date.parse(row.effectiveFrom) > now.getTime() ? "Publicada · início futuro" : "Publicada" }
export function OperatingHistory({ state: s, controller: c, now }: { state: HoursState; controller: OperatingHoursController; now: Date }) {
  const publications = publishedHistory(s.records)
  const drafts = s.records.filter(row => row.state === "DRAFT")
  const rows = publications.slice((s.historyPage - 1) * 12, s.historyPage * 12), detail = s.historyDetail
  const scope = (row: CalendarRow) => row.scope === "SHOP" ? "Horário geral" : s.data?.professionals.find(p => p.id === row.professionalId)?.name ?? "Profissional histórico"
  const entry = (row: CalendarRow) => <div key={row.id} data-highlighted={s.highlightedCalendarId === row.id} className={`flex flex-wrap items-center justify-between gap-3 p-4 ${s.highlightedCalendarId === row.id ? "border-l-2 border-primary bg-primary/10" : ""}`}>
    <div className="min-w-0">{s.highlightedCalendarId === row.id && <p className="mb-1 text-xs font-semibold text-primary">Publicação futura que impede o retorno ao horário geral</p>}
      <p className="text-sm font-medium">{row.publishedAt ? `Horário publicado em ${when(row.publishedAt, row.timezone)}` : "Alteração salva, não publicada"}</p>
      <p className="mt-1 text-xs text-muted-foreground">{scope(row)} · {historyState(row, now)}</p>
      <p className="mt-1 text-xs text-muted-foreground">Vigência: {when(row.effectiveFrom, row.timezone)}{row.effectiveUntil ? ` até ${when(row.effectiveUntil, row.timezone)}` : " em diante"}</p>
      {row.publishedAt && <p className="mt-1 text-xs text-muted-foreground">Publicado por: {row.publishedByName ?? "Autoria não disponível neste registro"}</p>}
    </div><Button variant="ghost" size="sm" disabled={c.locked()} onClick={() => { void c.history(row.id) }}>Ver detalhes</Button>
  </div>
  return <section aria-label="Histórico e auditoria" className="min-w-0 space-y-5">
    <section aria-label="Configurações publicadas" className="divide-y divide-border/40 rounded-xl border border-border/60">{rows.map(entry)}{!rows.length && <p className="p-6 text-sm text-muted-foreground">Nenhuma configuração publicada.</p>}</section>
    {publications.length > 12 && <div className="flex justify-between gap-2"><Button variant="outline" size="sm" disabled={c.locked() || s.historyPage <= 1} onClick={() => c.historyPage(s.historyPage - 1)}>Anterior</Button><span className="self-center text-xs text-muted-foreground">Página {s.historyPage}</span><Button variant="outline" size="sm" disabled={c.locked() || s.historyPage * 12 >= publications.length} onClick={() => c.historyPage(s.historyPage + 1)}>Próxima</Button></div>}
    <details className="rounded-xl border border-border/60"><summary className="cursor-pointer p-4 text-sm font-medium">Rascunhos antigos ({drafts.length})</summary><div className="divide-y divide-border/40">{drafts.map(entry)}{!drafts.length && <p className="p-4 text-sm text-muted-foreground">Nenhum rascunho salvo.</p>}</div></details>
    {detail && <section aria-label="Detalhes históricos" className="space-y-4 rounded-xl bg-muted/40 p-4"><h2 className="font-semibold">Revisão {detail.revision} · {historyState(detail, now)}</h2><p className="text-sm text-muted-foreground">Motivo: {detail.reason}</p><p className="text-sm text-muted-foreground">Vigência: {when(detail.effectiveFrom, detail.timezone)}{detail.effectiveUntil ? ` até ${when(detail.effectiveUntil, detail.timezone)}` : " em diante"}</p>{detail.publishedAt && <p className="text-sm text-muted-foreground">Publicado por: {detail.publishedByName ?? "Autoria não disponível neste registro"} · {when(detail.publishedAt, detail.timezone)}</p>}<WeekPreview week={detail.week} /><ul className="space-y-1 text-sm text-muted-foreground">{detail.exceptions.map(e => <li key={e.date}>{e.date} · {e.kind === "CLOSED" ? "Fechado" : "Horários especiais"} · {e.reason}</li>)}</ul><Button variant="outline" className="h-auto min-h-9 whitespace-normal" disabled={c.locked() || detail.scope === "PROFESSIONAL" && !s.data?.professionals.some(p => p.id === detail.professionalId)} onClick={() => c.useHistory()}>{detail.state === "PUBLISHED" ? "Criar nova alteração baseada nesta configuração" : "Continuar a partir desta revisão"}</Button></section>}
  </section>
}
