import type { AgendaController } from "./controller"
import type { Bootstrap, PendingAppointment, State } from "./types"
import { currentEntry } from "./helpers"
export const pendingLabel = (pending: PendingAppointment) => pending.uncertain ? "Confirmação pendente — verificar" : pending.kind === "create" ? "Criando atendimento..." : pending.kind === "cancel" ? "Cancelando atendimento..." : "Atualizando..."
export function pendingDestinations(day: Bootstrap, state: State) {
  return state.pendingAppointments.filter(p => (p.kind === "create" || p.kind === "edit") && p.date === day.date && (!state.professionalId || state.professionalId === p.professionalId) && (() => {
    const row = day.appointments.items.find(row => row.id === p.appointmentId), entry = row && currentEntry(row)
    return !row || row.professionalId !== p.professionalId || !entry || Date.parse(entry.startsAt) !== Date.parse(p.startsAt) || Date.parse(entry.endsAt) !== Date.parse(p.endsAt)
  })())
}

export function pendingCardState(state: State, controller: AgendaController, id: string) {
  const pending = state.pendingAppointments.find(p => p.appointmentId === id)
  return pending ? { label: pendingLabel(pending), retry: pending.uncertain ? () => { void controller.retryAppointment(pending.key) } : undefined } : undefined
}
