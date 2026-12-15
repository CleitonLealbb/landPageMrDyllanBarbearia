import type { Prisma, PrismaClient } from "@prisma/client"
import type { CheckoutDatabase } from "@/lib/checkout/client"
export type BenefitsDatabase = CheckoutDatabase & Pick<Prisma.TransactionClient, "cashbackPolicyRevision" | "cashbackPolicyTarget" | "cashbackUsageTarget" | "cashbackAccount" | "cashbackLot" | "cashbackEntry">
export type BenefitsClient = BenefitsDatabase & Partial<Pick<PrismaClient, "$transaction">>
