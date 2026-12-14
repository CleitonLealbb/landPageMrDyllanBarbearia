import type { PendingAppointment } from "../types"
import type { AgendaController } from "../controller"
import { pendingLabel } from "../pending-presentation"
export function PendingAppointmentCard({ pending, controller }: { pending: PendingAppointment; controller: AgendaController }) {
  const label = pendingLabel(pending)
  return <div role="status" aria-busy="true" data-pending-appointment={pending.key} className="h-full overflow-hidden rounded-lg border border-dashed border-primary/50 bg-muted text-xs text-foreground motion-safe:animate-pulse">
    {pending.uncertain ? <button type="button" className="h-full w-full p-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" aria-label={label} onClick={() => { void controller.retryAppointment(pending.key) }}>{label}</button> : <p className="p-1">{label}</p>}
  </div>
}
