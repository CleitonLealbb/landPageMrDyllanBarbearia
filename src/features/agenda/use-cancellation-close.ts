import { useEffect } from "react"
import type { AgendaController } from "./controller"
import type { State } from "./types"

export const CANCELLATION_FEEDBACK_MS = 2000

export function useCancellationClose(state: State, controller: AgendaController) {
  const completion = state.cancellationFeedback
  const panel = state.panel, id = state.detail?.id, status = state.detail?.status
  useEffect(() => {
    // An existing historical CANCELED status alone must never start this timer.
    if (!completion || panel !== "details" || id !== completion.appointmentId || status !== "CANCELED") return
    const timer = setTimeout(() => controller.closeCancelledDetails(completion), CANCELLATION_FEEDBACK_MS)
    return () => clearTimeout(timer)
  }, [completion, panel, id, status, controller])
}
