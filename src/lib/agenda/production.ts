import { prisma } from "@/lib/prisma"
import { createAgendaServices } from "./factory"
export const { createAppointment, editAppointment, transition, createBlock, releaseBlock, appointmentCheckout, bootstrap, listAppointments, readAppointment } = createAgendaServices(prisma)
