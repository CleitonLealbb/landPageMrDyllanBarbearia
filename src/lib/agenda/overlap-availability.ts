import type { AgendaDatabase } from "./client"
import { assertAvailable } from "./availability"
import { CheckoutError } from "@/lib/checkout/errors"
import { confirmOverlap, inspectOverlap, OverlapConflictError, type OverlapIntent } from "./overlap"

export async function appointmentAvailability(db: AgendaDatabase, tenant: string, professionalId: string, startsAt: Date, endsAt: Date, timezone: string, input: OverlapIntent, excludeAppointmentId?: string) {
  try { await assertAvailable(db, tenant, professionalId, startsAt, endsAt, timezone, excludeAppointmentId, input.allowOverlap === true) }
  catch (error) {
    if (error instanceof CheckoutError && error.status === 409 && error.message === "Horário ocupado por outro atendimento.") {
      throw new OverlapConflictError(await inspectOverlap(db, tenant, professionalId, startsAt, endsAt, excludeAppointmentId))
    }
    throw error
  }
  if (!input.allowOverlap) return null
  const info = await inspectOverlap(db, tenant, professionalId, startsAt, endsAt, excludeAppointmentId)
  confirmOverlap(info, input)
  return info
}
