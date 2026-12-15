import { vi } from "vitest"
import type { PrismaClient, Prisma } from "@prisma/client"
import { db as checkout, setupCheckout, owner, role } from "./checkout"
import { createBenefitServices, ruleSnapshot } from "@/lib/benefits/services"
export { owner, role }
const delegate = () => ({ findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), createMany: vi.fn(), update: vi.fn(), upsert: vi.fn() })
export const db = { ...checkout, cashbackPolicyRevision: delegate(), cashbackPolicyTarget: delegate(), cashbackUsageTarget: delegate(), cashbackAccount: delegate(), cashbackLot: delegate(), cashbackEntry: delegate() }
export const now = Date.parse("2026-11-26T12:00:00Z")
export const policy = () => ({ id: "policy", revision: 1, basisPoints: 300, maximumUseBasisPoints: 5000, minimumPurchaseCents: 3000, validityDays: 90, scope: "BOTH" as const, reason: "Política inicial", createdAt: new Date(now), publishedAt: new Date(now), targets: [], usageScope: "ALL" as const, usageTargets: [] })
export const input = () => ({ basisPoints: 300, maximumUseBasisPoints: 5000, minimumPurchaseCents: 3000, validityDays: 90, scope: "BOTH", reason: "Configuração autorizada", targets: [], usageScope: "ALL", usageTargets: [] })
export const lot = () => ({ id: "lot", accountId: "account", amountCents: 500, reason: "Concessão interna", createdAt: new Date(now), expiresAt: new Date(now + 90 * 86400000), ruleSnapshot: ruleSnapshot(policy()), entries: [{ kind: "GRANT", amountCents: 500 }] })
export const api = createBenefitServices(db as unknown as PrismaClient, () => now)
export function setupBenefits() {
  setupCheckout()
  db.cashbackRecoveryEntry.findMany.mockResolvedValue([])
  checkout.$transaction.mockImplementation(async (...args: unknown[]) => (args[0] as (tx: Prisma.TransactionClient) => Promise<unknown>)(db as unknown as Prisma.TransactionClient))
  db.cashbackPolicyRevision.findFirst.mockResolvedValue(policy())
  db.cashbackPolicyRevision.findMany.mockResolvedValue([policy()])
  db.cashbackPolicyRevision.create.mockResolvedValue({ id: "policy" })
  db.cashbackPolicyRevision.update.mockResolvedValue(policy())
  db.cashbackPolicyTarget.createMany.mockResolvedValue({ count: 1 })
  db.cashbackUsageTarget.createMany.mockResolvedValue({ count: 1 })
  db.cashbackAccount.upsert.mockResolvedValue({ id: "account", postedBalanceCents: 0 })
  db.cashbackAccount.create.mockResolvedValue({ id: "account", postedBalanceCents: 0 })
  db.cashbackAccount.findUnique.mockResolvedValue({ id: "account", postedBalanceCents: 500 })
  db.barbershopCustomer.findFirst.mockResolvedValue({ id: "customer", status: "ACTIVE" })
  db.cashbackLot.create.mockResolvedValue(lot()); db.cashbackLot.findFirst.mockResolvedValue(lot()); db.cashbackLot.findMany.mockResolvedValue([lot()])
  db.cashbackEntry.create.mockResolvedValue({ id: "entry" })
  db.cashbackEntry.findMany.mockResolvedValue([{ id: "entry", kind: "GRANT", amountCents: 500, createdAt: new Date(now), reason: "Concessão interna", lot: { id: "lot", expiresAt: lot().expiresAt } }])
}
