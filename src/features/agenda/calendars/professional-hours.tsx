import { UserRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { OperatingHoursController } from "./operating-controller"
import type { HoursState } from "./operating-types"
import { activePublication } from "./operating-helpers"
import { CompactWeek } from "./compact-week"

export function ProfessionalHours({ state: s, controller: c, now }: { state: HoursState; controller: OperatingHoursController; now: Date }) {
  const selected = s.data?.professionals.find(p => p.id === s.professionalId)
  return <section className="space-y-5" aria-label="Horários dos profissionais"><p className="text-sm text-muted-foreground">Por padrão, todos seguem o horário geral. Personalizações somente restringem esse horário; exceções, bloqueios e atendimentos continuam sendo considerados pelo servidor.</p>
    <div className="divide-y divide-border/40 rounded-xl border border-border/60 bg-card/30">{s.data?.professionals.map(p => { const publication = activePublication(s.records, p.id, now), inherits = publication === null, future = s.records.find(r => r.professionalId === p.id && r.state === "PUBLISHED" && Date.parse(r.effectiveFrom) > now.getTime())
      return <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-4"><div className="flex min-w-0 items-center gap-3"><span className="rounded-lg bg-muted p-2 text-muted-foreground"><UserRound className="size-4" aria-hidden="true" /></span><div><h2 className="text-sm font-semibold">{p.name}</h2><p className="text-xs text-muted-foreground">{inherits ? "Segue o horário geral" : `Horário personalizado · ${publication!.week.filter(d => d.windows.length).length} dias abertos`}</p>{future && <p className="mt-1 text-xs text-primary">Personalização futura publicada</p>}</div></div><div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={c.locked()} onClick={() => c.personalize(p.id)}>{inherits ? "Personalizar horário" : "Editar horário"}</Button>{(publication || future) && <Button variant="ghost" size="sm" disabled={c.locked()} onClick={() => { void c.beginInheritance(p.id) }}>Voltar a usar o horário geral</Button>}</div></div>
    })}{!s.data?.professionals.length && <p className="p-6 text-sm text-muted-foreground">Nenhum profissional ativo disponível.</p>}</div>
    <p className="text-xs text-muted-foreground">Voltar ao horário geral encerra a personalização vigente com auditoria. Se houver uma publicação individual futura, será preciso revisá-la antes. Fechar todos os dias torna o profissional indisponível; não restaura a herança.</p>
    {selected && s.editor && <section className="space-y-3"><h2 className="font-semibold">Horários de {selected.name}</h2><p className="text-xs text-muted-foreground">A personalização será aplicada na data escolhida ao salvar e publicar.</p><CompactWeek week={s.editor.week} disabled={c.locked()} onChange={week => c.week(week)} /></section>}
  </section>
}
