import { operationalTimezoneName } from "@/lib/operational-timezones"
import { CalendarDays, ChevronLeft, ChevronRight, Plus, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Choice, Field } from "@/features/checkout/components/fields"
import type { AgendaController } from "../controller"
import type { Mode, State, Status } from "../types"
import { addDays, dateLabel, statusNames } from "../helpers"
import { barbershopClock } from "../current-time"

export function AgendaToolbar({ state: s, controller: c, now }: { state: State; controller: AgendaController; now: number }) {
  const data = s.days[0], locked = c.gridLocked()
  const professionals = [...new Map(s.days.flatMap(day => day.professionals).map(p => [p.id, p])).values()]
  return <header data-today={!!data && barbershopClock(now, data.timezone).date === s.date} className="space-y-4 border-b border-border/60 bg-card/40 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3"><SidebarTrigger /><CalendarDays className="hidden size-5 text-primary sm:block" aria-hidden="true" /><div><h1 className="text-lg font-semibold tracking-tight">Agenda operacional</h1><p className="text-xs text-muted-foreground">{data ? `Horários conforme o funcionamento da barbearia — ${operationalTimezoneName(data.timezone)}` : "Carregando fuso da barbearia…"}{data?.permissions.scope === "OWN" ? " · Somente sua agenda" : ""}</p></div></div>
      <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={locked || s.loading} onClick={() => { void c.load() }}><RefreshCw aria-hidden="true" className={s.backgroundRefreshing ? "motion-safe:animate-spin" : undefined} />Atualizar</Button>{data?.permissions.block && <Button variant="secondary" size="sm" disabled={c.locked()} onClick={() => c.openBlock()}>Bloquear horário</Button>}{data?.permissions.create && <Button size="sm" disabled={c.gridLocked() || s.uncertain} onClick={() => c.openCreate()}><Plus aria-hidden="true" />Novo atendimento</Button>}</div>
    </div>
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex items-center gap-1"><Button variant="ghost" size="icon" aria-label="Período anterior" disabled={locked} onClick={() => c.navigate(addDays(s.date, s.mode === "week" ? -7 : -1))}><ChevronLeft /></Button><Button variant="secondary" size="sm" disabled={locked || !data} onClick={() => c.navigate(barbershopClock(Date.now(), data!.timezone).date)}>Hoje</Button><Button variant="ghost" size="icon" aria-label="Próximo período" disabled={locked} onClick={() => c.navigate(addDays(s.date, s.mode === "week" ? 7 : 1))}><ChevronRight /></Button></div>
      <Field label="Data da agenda" type="date" value={s.date} disabled={locked} onChange={event => { if (event.target.value) c.navigate(event.target.value) }} />
      <div role="group" aria-label="Visualização da agenda" className="flex gap-1 rounded-lg bg-muted p-1">{([ ["day", "Dia"], ["week", "Semana"], ["list", "Lista"] ] as [Mode, string][]).map(([mode, name]) => <Button key={mode} size="sm" variant={s.mode === mode ? "default" : "ghost"} aria-pressed={s.mode === mode} disabled={locked} onClick={() => c.navigate(s.date, mode)}>{name}</Button>)}</div>
      <Choice label="Profissional" value={s.professionalId} disabled={locked} onChange={e => c.filters({ professionalId: e.target.value })}><option value="">{data?.permissions.scope === "OWN" ? "Minha agenda" : "Todos os profissionais"}</option>{professionals.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</Choice>
      <Choice label="Estado do atendimento" value={s.statusFilter} onChange={e => c.filters({ statusFilter: e.target.value })}><option value="">Todos os estados</option>{Object.entries(statusNames).map(([key, label]) => <option key={key} value={key as Status}>{label}</option>)}</Choice>
    </div>
    <p className="text-xs text-muted-foreground">{dateLabel(s.date)}{s.mode === "week" ? ` — ${dateLabel(addDays(s.date, 6))}` : ""}</p>
  </header>
}
