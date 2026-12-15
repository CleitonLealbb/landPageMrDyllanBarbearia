import { pendingDestinations, pendingCardState } from "../pending-presentation"
import { PendingAppointmentCard } from "./pending-appointment"
import { Button } from "@/components/ui/button"
import type { Bootstrap, State } from "../types"
import type { AgendaController } from "../controller"
import { civil, currentEntry, dateLabel } from "../helpers"
import { AppointmentCard, BlockCard } from "./appointment-card"
import { barbershopClock } from "../current-time"
import type { ReactNode } from "react"

export function visibleAppointments(day: Bootstrap, state: State) {
  return day.appointments.items.filter(a => (!state.professionalId || a.professionalId === state.professionalId) && (!state.statusFilter || a.status === state.statusFilter) && (() => { const e = currentEntry(a); return e && civil(e.startsAt, day.timezone).date === day.date })()).sort((a, b) => (currentEntry(a)?.startsAt ?? "").localeCompare(currentEntry(b)?.startsAt ?? ""))
}
export function DayList({ day, state, controller, now, children }: { day: Bootstrap; state: State; controller: AgendaController; now: number; children?: ReactNode }) {
  const appointments = visibleAppointments(day, state), blocks = day.blocks.filter(b => !state.professionalId || b.professionalId === state.professionalId)
  const today = barbershopClock(now, day.timezone).date === day.date
  return <section data-today={today} aria-label={`Agenda de ${dateLabel(day.date)}`} className="min-w-0 space-y-3 rounded-xl border border-border/50 bg-card/30 p-3"><h2 className="text-sm font-medium capitalize">{today ? "Hoje · " : ""}{dateLabel(day.date)}</h2>
    {children}
    {children && appointments.some(a => ["CANCELED", "NO_SHOW"].includes(a.status)) && <details><summary className="cursor-pointer text-sm">Cancelados e não comparecimentos — não ocupam horário</summary><div className="mt-3 space-y-3">{appointments.filter(a => ["CANCELED", "NO_SHOW"].includes(a.status)).map(a => <AppointmentCard key={a.id} pending={pendingCardState(state, controller, a.id)} appointment={a} timezone={day.timezone} canEdit={controller.canEditItems(a)} onEditItem={(itemId, remove) => { void controller.editItem(a.id, itemId, remove) }} onClick={() => { void controller.openAppointment(a.id) }} />)}</div></details>}
    {!children && appointments.map(a => <AppointmentCard key={a.id} pending={pendingCardState(state, controller, a.id)} appointment={a} timezone={day.timezone} canEdit={controller.canEditItems(a)} onEditItem={(itemId, remove) => { void controller.editItem(a.id, itemId, remove) }} onClick={() => { void controller.openAppointment(a.id) }} />)}
    {!children && pendingDestinations(day, state).map(pending => <PendingAppointmentCard key={pending.key} pending={pending} controller={controller} />)}
    {!children && blocks.map(b => <BlockCard key={b.id} block={b} timezone={day.timezone} onClick={() => controller.showBlock(b)} />)}
    {!children && !appointments.length && !blocks.length && <p className="py-6 text-sm text-muted-foreground">Nenhum atendimento ou bloqueio neste filtro.</p>}
    {!day.availability.some(a => a.segments?.length ? a.segments.some(s => s.published && s.windows.length) : a.published && a.windows.length) && <p className="text-xs text-muted-foreground">Sem jornada disponível publicada para este dia.</p>}
    {state.mode === "week" && <Button variant="outline" size="sm" disabled={state.busy || state.uncertain} onClick={() => controller.navigate(day.date, "day")}>Ver grade do dia</Button>}
  </section>
}
