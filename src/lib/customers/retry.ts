import { Prisma } from "@prisma/client"
import type { CheckoutClient } from "@/lib/checkout/client"
import { unknownPostgresState } from "@/lib/checkout/errors"

// Retry the entire customer transaction only, never a failed nested transaction.
// Unique/phone/CPF validation errors are not transient serialization failures.
export async function customerCreation<T>(client: CheckoutClient, work: () => Promise<T>) {
  for (let attempt = 1; ; attempt++) {
    try { return await work() } catch (error) {
      const retryable = error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2034" || error.code === "P2010" && ["40001", "40P01"].includes(String(error.meta?.code))) || ["40001", "40P01"].includes(unknownPostgresState(error) ?? "")
      if (!client.$transaction || !retryable || attempt >= 3) throw error
      await new Promise(resolve => setTimeout(resolve, attempt * 25))
    }
  }
}
