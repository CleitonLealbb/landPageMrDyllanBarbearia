import type { Prisma } from "@prisma/client"
import { customerSearch } from "./profile"
import { cpfDigits } from "./details"

// Administrative scope only; Agenda/Checkout keep their minimal masked lookups.
export function administrativeCustomerSearch(query: string): Prisma.BarbershopCustomerWhereInput {
  const base = customerSearch(query, true), digits = cpfDigits(query)
  const match = /^CLI-([0-9]+)$/i.exec(query)
  const code = match ? Number(match[1]) : 0
  return { OR: [...(base.OR ?? []), { email: { contains: query, mode: "insensitive" } }, ...(digits.length === 11 && /^[0-9.\-\s]+$/.test(query) ? [{ cpf: digits }] : []), ...(Number.isSafeInteger(code) && code > 0 && code <= 2147483647 ? [{ codeNumber: code }] : [])] }
}
