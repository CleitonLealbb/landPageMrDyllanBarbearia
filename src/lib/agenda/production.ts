import { prisma } from "@/lib/prisma"
import { createAgendaServices } from "./factory"
export const { readCompanyLocation, previewCompanyLocation, saveCompanyLocation, resolveLocalTime, inheritCalendar, listCalendars, readCalendar, createCalendar, publishCalendar, previewAppointment, createAppointment, editAppointment, transition, createBlock, releaseBlock, appointmentCheckout, bootstrap, listAppointments, readAppointment } = createAgendaServices(prisma)
