import type { AgendaClient } from "./client"
import { createAppointment, editAppointment } from "./appointments"
import { transition } from "./transitions"
import { createBlock, releaseBlock } from "./blocks"
import { appointmentCheckout } from "./checkout"
import { bootstrap, listAppointments, readAppointment } from "./queries"
import { previewAppointment } from "./preview"
import { listCalendars, readCalendar, createCalendar, publishCalendar, inheritCalendar } from "./calendars"
import { resolveLocalTime } from "./local-time"
import { readCompanyLocation, previewCompanyLocation, saveCompanyLocation } from "./company-location"
export function createAgendaServices(client: AgendaClient) {
  return { readCompanyLocation: readCompanyLocation.bind(null, client), previewCompanyLocation: previewCompanyLocation.bind(null, client), saveCompanyLocation: saveCompanyLocation.bind(null, client), resolveLocalTime: resolveLocalTime.bind(null, client), inheritCalendar: inheritCalendar.bind(null, client), listCalendars: listCalendars.bind(null, client), readCalendar: readCalendar.bind(null, client), createCalendar: createCalendar.bind(null, client), publishCalendar: publishCalendar.bind(null, client), previewAppointment: previewAppointment.bind(null, client), createAppointment: createAppointment.bind(null, client), editAppointment: editAppointment.bind(null, client), transition: transition.bind(null, client), createBlock: createBlock.bind(null, client), releaseBlock: releaseBlock.bind(null, client), appointmentCheckout: appointmentCheckout.bind(null, client), bootstrap: bootstrap.bind(null, client), listAppointments: listAppointments.bind(null, client), readAppointment: readAppointment.bind(null, client) }
}
