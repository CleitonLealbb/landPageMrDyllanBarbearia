import type { Prisma } from "@prisma/client"

// Fallback reads preserve existing linked fixtures/data. New administrative
// writes never create or modify a global CustomerAccount.
type Profile = { name?: string | null; phone?: string | null; email?: string | null; customerAccount?: { name: string; phone?: string | null; email?: string } | null }
export const customerName = (c: Profile) => c.name ?? c.customerAccount?.name ?? "Nome não informado"
export const customerPhone = (c: Profile) => c.phone ?? c.customerAccount?.phone ?? null
export function normalizedPhone(value: string) {
  const digits = value.replace(/[^0-9]/g, "")
  if (/^[1-9][0-9]{9,10}$/.test(digits)) return `55${digits}`
  return /^55[1-9][0-9]{9,10}$/.test(digits) ? digits : null
}
export const customerNameSelect = { id: true, name: true, customerAccount: { select: { name: true } } } satisfies Prisma.BarbershopCustomerSelect
export const customerContactSelect = { ...customerNameSelect, phone: true, customerAccount: { select: { name: true, phone: true } } } satisfies Prisma.BarbershopCustomerSelect
export function customerSearch(query: string, phone = false): Prisma.BarbershopCustomerWhereInput {
  const contains = { contains: query, mode: "insensitive" as const }
  const digits = query.replace(/[^0-9]/g, "")
  return { OR: [{ name: contains }, { name: null, customerAccount: { name: contains } }, ...(phone ? [
    { phone: { contains: query } }, ...(digits.length >= 3 ? [{ phoneNormalized: { contains: digits } }] : []),
    { phone: null, customerAccount: { OR: [{ phone: { contains: query } }, ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : [])] } },
  ] : [])] }
}
