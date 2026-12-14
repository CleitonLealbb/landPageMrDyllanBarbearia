import type { Prisma, PrismaClient } from "@prisma/client"
import type { CheckoutDatabase } from "@/lib/checkout/client"

export type AgendaDatabase = CheckoutDatabase & Pick<Prisma.TransactionClient,
  "$executeRaw" | "appointment" | "appointmentItem" | "appointmentServiceComponent" |
  "scheduleEntry" | "scheduleCalendar" | "scheduleWeeklyWindow" | "scheduleDateException" | "scheduleExceptionWindow">
export type AgendaClient = AgendaDatabase & Partial<Pick<PrismaClient, "$transaction">>
