import type { AgendaClient } from "./client"
import { createAppointment, editAppointment } from "./appointments"
import { transition } from "./transitions"
import { createBlock, releaseBlock } from "./blocks"
import { appointmentCheckout } from "./checkout"
import { bootstrap, listAppointments, readAppointment } from "./queries"
export function createAgendaServices(client: AgendaClient) {
  return { createAppointment: createAppointment.bind(null, client), editAppointment: editAppointment.bind(null, client), transition: transition.bind(null, client), createBlock: createBlock.bind(null, client), releaseBlock: releaseBlock.bind(null, client), appointmentCheckout: appointmentCheckout.bind(null, client), bootstrap: bootstrap.bind(null, client), listAppointments: listAppointments.bind(null, client), readAppointment: readAppointment.bind(null, client) }
}
