import { Prisma } from "@prisma/client"
import type { Context } from "@/lib/checkout/authorization"
import { identity } from "@/lib/checkout/authorization"
import { check } from "@/lib/checkout/errors"
import { json } from "@/lib/checkout/presentation"
import { identifier, MAX_CENTS } from "@/lib/checkout/validation"
import { lotRemaining, recoveryBalance } from "./checkout-calculations"
import { balance, simulate, validityPreview } from "./calculations"
import type { BenefitsClient, BenefitsDatabase } from "./client"
import { authorizeBenefits, benefitMutation } from "./transaction"
import { defaults, grantInput, legacyPolicyInput, pageInput, policyInput, previewInput, publishInput, type PolicyInput } from "./validation"

export const policySelect = { id: true, revision: true, basisPoints: true, maximumUseBasisPoints: true, minimumPurchaseCents: true, validityDays: true, scope: true, reason: true, createdAt: true, publishedAt: true, usageScope: true, usageTargets: { select: { serviceId: true, packageId: true, productId: true } }, targets: { select: { mode: true, serviceId: true, packageId: true, productId: true } } } satisfies Prisma.CashbackPolicyRevisionSelect
type Policy = Prisma.CashbackPolicyRevisionGetPayload<{ select: typeof policySelect }>
export function configuration(p: Policy): PolicyInput {
  return { basisPoints: p.basisPoints, maximumUseBasisPoints: p.maximumUseBasisPoints, minimumPurchaseCents: p.minimumPurchaseCents, validityDays: p.validityDays, scope: p.scope, reason: p.reason, usageScope: p.usageScope ?? null, usageTargets: (p.usageTargets ?? []).map((t): PolicyInput["usageTargets"][number] => ({ kind: t.serviceId ? "SERVICE" : t.packageId ? "PACKAGE" : "PRODUCT", catalogId: t.serviceId ?? t.packageId ?? t.productId! })).sort((a, b) => `${a.kind}:${a.catalogId}` < `${b.kind}:${b.catalogId}` ? -1 : 1), targets: p.targets.map((t): PolicyInput["targets"][number] => ({ mode: t.mode, kind: t.serviceId ? "SERVICE" : t.packageId ? "PACKAGE" : "PRODUCT", catalogId: t.serviceId ?? t.packageId ?? t.productId! })).sort((a, b) => `${a.kind}:${a.catalogId}` < `${b.kind}:${b.catalogId}` ? -1 : 1) }
}
function presentPolicy(p: Policy) { return { ...configuration(p), id: p.id, revision: p.revision, createdAt: p.createdAt.toISOString(), publishedAt: p.publishedAt?.toISOString() ?? null } }
export function ruleSnapshot(p: Policy) {
  const config = configuration(p)
  return json({ policyId: p.id, revision: p.revision, basisPoints: config.basisPoints, maximumUseBasisPoints: config.maximumUseBasisPoints, minimumPurchaseCents: config.minimumPurchaseCents, validityDays: config.validityDays, scope: config.scope, targets: config.targets, cashbackReducesCommission: false, recoverySource: "FUTURE_CASHBACK_ONLY", expiredRestorationDays: 30, ...(config.usageScope == null ? {} : { ruleVersion: 2, scopePurpose: "GENERATION", usageScope: config.usageScope, usageTargets: config.usageTargets }) })
}
export async function current(db: BenefitsDatabase, tenant: string) {
  return db.cashbackPolicyRevision.findFirst({ where: { barbershopId: tenant, publishedAt: { not: null } }, orderBy: { revision: "desc" }, select: policySelect })
}
async function validateTargets(db: BenefitsDatabase, tenant: string, input: PolicyInput) {
  for (const kind of ["SERVICE", "PACKAGE", "PRODUCT"] as const) {
    const ids = input.targets.filter(t => t.kind === kind).map(t => t.catalogId)
    if (!ids.length) continue
    const where = { barbershopId: tenant, id: { in: ids }, status: "ACTIVE" as const }
    const rows = kind === "SERVICE" ? await db.service.findMany({ where, select: { id: true } }) : kind === "PACKAGE" ? await db.servicePackage.findMany({ where, select: { id: true } }) : await db.product.findMany({ where, select: { id: true } })
    check(rows.length === ids.length, 400, "Item de elegibilidade indisponível nesta barbearia.")
  }
}
async function validateUsage(db: BenefitsDatabase, tenant: string, input: PolicyInput) {
  await validateTargets(db, tenant, { ...input, scope: "BOTH", targets: input.usageTargets.map(t => ({ ...t, mode: "INCLUDE" })) })
}
async function customer(db: BenefitsDatabase, ctx: Context, id: string) {
  const row = await db.barbershopCustomer.findFirst({ where: { id, barbershopId: ctx.barbershopId }, select: { id: true, status: true } })
  check(row, 404, "Cliente não encontrado."); return row
}
const lotSelect = { id: true, amountCents: true, expiresAt: true, createdAt: true, entries: { select: { kind: true, amountCents: true } } } satisfies Prisma.CashbackLotSelect

export function createBenefitServices(client: BenefitsClient, clock: () => number = Date.now) {
  return {
    async policies(ctx: Context) {
      authorizeBenefits(ctx, true); await identity(client, ctx)
      const [rows, services, packages, products] = await Promise.all([
        client.cashbackPolicyRevision.findMany({ where: { barbershopId: ctx.barbershopId }, orderBy: { revision: "desc" }, take: 50, select: policySelect }),
        client.service.findMany({ where: { barbershopId: ctx.barbershopId, status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
        client.servicePackage.findMany({ where: { barbershopId: ctx.barbershopId, status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
        client.product.findMany({ where: { barbershopId: ctx.barbershopId, status: "ACTIVE" }, select: { id: true, name: true, sku: true }, orderBy: { name: "asc" } }),
      ])
      // Current publication is fetched separately: arbitrarily many drafts must
      // never hide the operative revision behind the history page limit.
      const published = await current(client, ctx.barbershopId)
      return { defaults, current: published ? presentPolicy(published) : null, revisions: rows.map(presentPolicy), catalog: { services, packages, products }, checkoutEnabled: false }
    },
    async preview(ctx: Context, raw: unknown) {
      authorizeBenefits(ctx, true); const input = previewInput.parse(raw); await identity(client, ctx)
      await validateTargets(client, ctx.barbershopId, input.policy)
      await validateUsage(client, ctx.barbershopId, input.policy)
      const tenant = await client.barbershop.findFirst({ where: { id: ctx.barbershopId, status: "ACTIVE" }, select: { timezone: true } }); check(tenant, 403, "Barbearia indisponível.")
      const validity = validityPreview(clock(), input.policy.validityDays, tenant.timezone)
      if (input.hypothesis) {
        check(!input.policy.targets.some(t => t.mode === "INCLUDE"), 400, "Selecione um item incluído para simular esta elegibilidade.")
        check(input.policy.usageScope !== "SELECTED", 400, "Selecione um item para conferir a permissão de uso.")
        return { ...simulate(input.policy, [{ ...input.hypothesis, catalogId: "__informational_hypothesis__" }], input.availableCents), validity }
      }
      await validateTargets(client, ctx.barbershopId, { ...input.policy, scope: "BOTH", targets: input.lines.map(l => ({ kind: l.kind, catalogId: l.catalogId, mode: "INCLUDE" })) })
      return { ...simulate(input.policy, input.lines, input.availableCents), validity }
    },
    createPolicy(ctx: Context, key: string, raw: unknown) {
      if (raw && typeof raw === "object" && !("usageScope" in raw)) {
        const legacy = legacyPolicyInput.parse(raw)
        return benefitMutation(client, ctx, "cashback.policy.create", key, legacy, async () => {
          // A completed original intent is replayed before reaching this branch.
          // A new legacy-shaped request cannot create a shared-scope revision.
          check(false, 409, "Atualize a configuração e informe a abrangência de utilização da nova revisão.")
        })
      }
      const input = policyInput.parse(raw)
      return benefitMutation(client, ctx, "cashback.policy.create", key, input, async (db, actorId) => {
        await validateTargets(db, ctx.barbershopId, input)
        await validateUsage(db, ctx.barbershopId, input)
        const last = await db.cashbackPolicyRevision.findFirst({ where: { barbershopId: ctx.barbershopId }, orderBy: { revision: "desc" }, select: { revision: true } })
        const { targets, usageTargets, ...fields } = input
        const draft = await db.cashbackPolicyRevision.create({ data: { ...fields, barbershopId: ctx.barbershopId, revision: (last?.revision ?? 0) + 1, createdById: actorId }, select: { id: true } })
        if (targets.length) await db.cashbackPolicyTarget.createMany({ data: targets.map(t => ({ barbershopId: ctx.barbershopId, policyId: draft.id, mode: t.mode, serviceId: t.kind === "SERVICE" ? t.catalogId : null, packageId: t.kind === "PACKAGE" ? t.catalogId : null, productId: t.kind === "PRODUCT" ? t.catalogId : null })) })
        if (usageTargets.length) await db.cashbackUsageTarget.createMany({ data: usageTargets.map(t => ({ barbershopId: ctx.barbershopId, policyId: draft.id, serviceId: t.kind === "SERVICE" ? t.catalogId : null, packageId: t.kind === "PACKAGE" ? t.catalogId : null, productId: t.kind === "PRODUCT" ? t.catalogId : null })) })
        const row = await db.cashbackPolicyRevision.findFirst({ where: { id: draft.id, barbershopId: ctx.barbershopId }, select: policySelect }); check(row, 409, "Rascunho indisponível.")
        return { status: 201, body: json(presentPolicy(row)), entity: "CashbackPolicyRevision", entityId: row.id }
      })
    },
    publish(ctx: Context, key: string, rawId: string, raw: unknown) {
      const id = identifier.parse(rawId), input = publishInput.parse(raw)
      return benefitMutation(client, ctx, "cashback.policy.publish", key, { id, ...input }, async (db, actorId) => {
        const before = await current(db, ctx.barbershopId)
        check((before?.revision ?? 0) === input.expectedPublishedRevision, 409, "A política foi alterada. Atualize antes de publicar.")
        const draft = await db.cashbackPolicyRevision.findFirst({ where: { id, barbershopId: ctx.barbershopId }, select: policySelect })
        check(draft, 404, "Rascunho não encontrado.")
        check(!draft.publishedAt && draft.revision > (before?.revision ?? 0), 409, "Esta revisão não pode ser publicada.")
        await validateTargets(db, ctx.barbershopId, configuration(draft))
        await validateUsage(db, ctx.barbershopId, configuration(draft))
        const row = await db.cashbackPolicyRevision.update({ where: { barbershopId_id: { barbershopId: ctx.barbershopId, id } }, data: { publishedAt: new Date(clock()), publishedById: actorId }, select: policySelect })
        return { body: json(presentPolicy(row)), before: before ? json(presentPolicy(before)) : {}, entity: "CashbackPolicyRevision", entityId: id }
      })
    },
    grant(ctx: Context, key: string, rawCustomerId: string, raw: unknown) {
      const customerId = identifier.parse(rawCustomerId), input = grantInput.parse(raw)
      return benefitMutation(client, ctx, "cashback.grant", key, { customerId, ...input }, async (db, actorId) => {
        check((await customer(db, ctx, customerId)).status === "ACTIVE", 409, "Cliente inativo não pode receber benefício.")
        const policy = await current(db, ctx.barbershopId); check(policy, 409, "Publique uma política antes de conceder cashback.")
        const accountKey = { barbershopId_customerId: { barbershopId: ctx.barbershopId, customerId } }
        // Never rely on an empty upsert UPDATE bypassing the projection guard.
        // Tenant serialization + the unique key protect first-account creation.
        const account = await db.cashbackAccount.findUnique({ where: accountKey }) ?? await db.cashbackAccount.create({ data: { barbershopId: ctx.barbershopId, customerId } })
        check(account.postedBalanceCents <= MAX_CENTS - input.amountCents, 409, "Concessão excede o limite de saldo permitido.")
        const lot = await db.cashbackLot.create({ data: { barbershopId: ctx.barbershopId, accountId: account.id, policyId: policy.id, actorId, amountCents: input.amountCents, reason: input.reason, expiresAt: new Date(clock() + input.validityDays * 86400000), ruleSnapshot: ruleSnapshot(policy) } })
        await db.cashbackEntry.create({ data: { barbershopId: ctx.barbershopId, accountId: account.id, lotId: lot.id, actorId, kind: "GRANT", amountCents: input.amountCents, reason: input.reason } })
        return { status: 201, body: json({ id: lot.id, amountCents: lot.amountCents, reason: input.reason, validityDays: input.validityDays, expiresAt: lot.expiresAt.toISOString(), ruleSnapshot: lot.ruleSnapshot }), entity: "CashbackLot", entityId: lot.id }
      })
    },
    expire(ctx: Context, key: string, rawCustomerId: string, rawLotId: string) {
      const customerId = identifier.parse(rawCustomerId), lotId = identifier.parse(rawLotId)
      return benefitMutation(client, ctx, "cashback.expire", key, { customerId, lotId }, async (db, actorId) => {
        await customer(db, ctx, customerId)
        const lot = await db.cashbackLot.findFirst({ where: { id: lotId, barbershopId: ctx.barbershopId, account: { customerId, barbershopId: ctx.barbershopId } }, select: { ...lotSelect, accountId: true } })
        check(lot, 404, "Crédito não encontrado.")
        check(lot.expiresAt.getTime() <= clock() && lotRemaining(lot.entries) > 0, 409, "Crédito não está disponível para processamento de vencimento.")
        await db.cashbackEntry.create({ data: { barbershopId: ctx.barbershopId, accountId: lot.accountId, lotId, actorId, kind: "EXPIRATION", amountCents: lotRemaining(lot.entries), reason: "Vencimento do prazo original do crédito" } })
        return { body: json({ id: lotId, expiredCents: lotRemaining(lot.entries) }), entity: "CashbackLot", entityId: lotId }
      })
    },
    async statement(ctx: Context, rawId: string, raw: unknown) {
      authorizeBenefits(ctx); const customerId = identifier.parse(rawId), page = pageInput.parse(raw); await identity(client, ctx); await customer(client, ctx, customerId)
      const activePolicy = await current(client, ctx.barbershopId)
      const account = await client.cashbackAccount.findUnique({ where: { barbershopId_customerId: { barbershopId: ctx.barbershopId, customerId } }, select: { id: true, postedBalanceCents: true } })
      const tenant = await client.barbershop.findFirst({ where: { id: ctx.barbershopId, status: "ACTIVE" }, select: { timezone: true } }); check(tenant, 403, "Barbearia indisponível.")
      if (!account) return { ...balance([], clock()), pendingRecoveryCents: 0, defaultValidityDays: activePolicy?.validityDays ?? defaults.validityDays, timezone: tenant.timezone, items: [], page: page.page, hasMore: false, canGrant: ctx.session.tenantRole === "BARBERSHOP_OWNER", expiring: [] }
      const [lots, entries] = await Promise.all([
        client.cashbackLot.findMany({ where: { barbershopId: ctx.barbershopId, accountId: account.id }, select: lotSelect }),
        client.cashbackEntry.findMany({ where: { barbershopId: ctx.barbershopId, accountId: account.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page.page - 1) * page.pageSize, take: page.pageSize + 1, select: { id: true, kind: true, amountCents: true, createdAt: true, reason: true, lot: { select: { id: true, expiresAt: true } } } }),
      ])
      const recoveries = await client.cashbackRecoveryEntry.findMany({ where: { barbershopId: ctx.barbershopId, accountId: account.id }, select: { kind: true, amountCents: true } })
      const pendingRecoveryCents = recoveryBalance(recoveries)
      const summary = balance(lots, clock())
      check(summary.postedBalanceCents === account.postedBalanceCents, 409, "Projeção de saldo inconsistente. Solicite conferência ao proprietário.")
      return { ...summary, pendingRecoveryCents, defaultValidityDays: activePolicy?.validityDays ?? defaults.validityDays, timezone: tenant.timezone, canGrant: ctx.session.tenantRole === "BARBERSHOP_OWNER", page: page.page, hasMore: entries.length > page.pageSize,
        expiring: lots.filter(l => l.expiresAt.getTime() > clock() && lotRemaining(l.entries) > 0).sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime()).slice(0, 5).map(l => ({ amountCents: lotRemaining(l.entries), expiresAt: l.expiresAt.toISOString() })),
        items: entries.slice(0, page.pageSize).map(e => ({ id: e.id, kind: e.kind, amountCents: e.amountCents, createdAt: e.createdAt.toISOString(), expiresAt: e.lot.expiresAt.toISOString(), ...(ctx.session.tenantRole === "BARBERSHOP_OWNER" ? { reason: e.reason } : {}) })),
      }
    },
  }
}
