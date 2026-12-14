import { CalendarClock, Clock3 } from "lucide-react"
import type { HoursState } from "./operating-types"
import { breaks } from "./operating-helpers"
export function OperatingSummary({ state: s }: { state: HoursState }) {
  const editor = s.editor, approval = s.approval
  const openDays = editor?.week.filter(d => d.windows.length).length ?? 0
  const intervalCount = editor?.week.reduce((count, d) => count + breaks(d.windows).length, 0) ?? 0
  const exceptions = editor?.exceptions.filter(e => e.date >= (s.data?.today ?? "")).length ?? 0
  return <aside aria-label="Resumo dos horários" className="space-y-4 lg:sticky lg:top-5"><section className="space-y-4 rounded-xl border border-border/60 bg-card/30 p-4"><h2 className="flex items-center gap-2 text-sm font-semibold"><CalendarClock className="size-4 text-primary" aria-hidden="true" />Resumo da configuração</h2><dl className="space-y-3 text-sm"><div className="flex justify-between gap-3"><dt className="text-muted-foreground">Dias abertos</dt><dd>{openDays} de 7</dd></div><div className="flex justify-between gap-3"><dt className="text-muted-foreground">Intervalos na semana</dt><dd>{intervalCount}</dd></div><div className="flex justify-between gap-3"><dt className="text-muted-foreground">Exceções futuras</dt><dd>{exceptions}</dd></div></dl></section>

    <section className="space-y-3 rounded-xl border border-border/60 bg-card/30 p-4"><h2 className="flex items-center gap-2 text-sm font-semibold"><Clock3 className="size-4 text-primary" aria-hidden="true" />Conferência de atendimentos</h2>{approval ? <><p className="text-sm">{approval.impact.outsideWindows} fora dos novos horários entre {approval.impact.checked} conferidos.</p>{approval.impact.incomplete && <p className="text-xs text-muted-foreground">Conferência parcial: há mais de 200 atendimentos. Revise os demais na Agenda.</p>}</> : <p className="text-xs leading-5 text-muted-foreground">O impacto será conferido pelo servidor antes da confirmação. Atendimentos existentes serão preservados.</p>}</section>
  </aside>
}
