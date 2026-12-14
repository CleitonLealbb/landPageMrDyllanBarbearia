import { beforeEach, expect, it, vi } from "vitest"
import { getSession } from "@/lib/auth/session"
import { GET as POLICIES, POST as CREATE } from "@/app/api/benefits/cashback/policies/route"
import { POST as PREVIEW } from "@/app/api/benefits/cashback/preview/route"
import { POST as PUBLISH } from "@/app/api/benefits/cashback/policies/[id]/publish/route"
import { GET as STATEMENT } from "@/app/api/customers/[id]/benefits/route"
import { POST as GRANT } from "@/app/api/customers/[id]/benefits/grants/route"
import { POST as EXPIRE } from "@/app/api/customers/[id]/benefits/lots/[lotId]/expire/route"
import { db, input, lot, now, owner, role, setupBenefits } from "../setup/benefits"
vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn() }))
vi.mock("@/lib/prisma", async () => ({ prisma: (await import("../setup/benefits")).db }))
const session = vi.mocked(getSession)
const route = { params: Promise.resolve({ id: "customer" }) }
const request = (raw: unknown, key = "benefits-test") => new Request("http://localhost/api/benefits", { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": key }, body: JSON.stringify(raw) })
beforeEach(() => { setupBenefits(); session.mockResolvedValue(owner.session) })
it("401 without session and 403 for unauthorized roles precede service writes", async () => {
  session.mockResolvedValue(null); expect((await POLICIES()).status).toBe(401)
  for (const who of [role("ASSISTANT"), role("BARBER")]) { session.mockResolvedValue(who.session); expect((await GRANT(request({ amountCents: 500, validityDays: 90, reason: "x" }), route)).status).toBe(403); expect((await POLICIES()).status).toBe(403) }
  expect(db.cashbackLot.create).not.toHaveBeenCalled()
})
it("catalog and publication expose explicit private DTO without account identity", async () => {
  const response = await POLICIES(), body = await response.json()
  expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toContain("no-store")
  expect(body.current).not.toHaveProperty("createdById"); expect(body.checkoutEnabled).toBe(false)
})
it("preview is read-only and supplies exact simulation", async () => {
  const response = await PREVIEW(request({ policy: input(), lines: [{ kind: "SERVICE", catalogId: "service", amountCents: 10000 }], availableCents: 5000 }))
  expect(response.status).toBe(200); expect(await response.json()).toMatchObject({ cashbackCents: 300, maximumUseCents: 5000 })
  expect(db.checkoutActor.create).not.toHaveBeenCalled(); expect(db.checkoutIdempotency.create).not.toHaveBeenCalled()
})
it("unpublished hypothetical simulation needs no reason or catalog and never writes", async () => {
  db.cashbackPolicyRevision.findFirst.mockResolvedValue(null)
  const { reason: _reason, ...configuration } = input(); void _reason
  const response = await PREVIEW(request({ policy: configuration, lines: [], hypothesis: { kind: "SERVICE", amountCents: 10000 }, availableCents: 5000 }))
  expect(response.status).toBe(200); expect(await response.json()).toMatchObject({ cashbackCents: 300, maximumUseCents: 5000, informationalOnly: true })
  expect(db.cashbackPolicyRevision.create).not.toHaveBeenCalled(); expect(db.checkoutActor.create).not.toHaveBeenCalled(); expect(db.$transaction).not.toHaveBeenCalled()
})
it("save still rejects missing reason and hypothetical mode cannot bypass whitelist", async () => {
  expect((await CREATE(request({ ...input(), reason: " " }))).status).toBe(400)
  expect(db.cashbackPolicyRevision.create).not.toHaveBeenCalled()
  const response = await PREVIEW(request({ policy: { ...input(), reason: "", targets: [{ kind: "SERVICE", catalogId: "service", mode: "INCLUDE" }] }, lines: [], hypothesis: { kind: "SERVICE", amountCents: 10000 } }))
  expect(response.status).toBe(400); expect((await response.json()).message).toContain("item incluído")
})
it("usage denial is explicit and independent from generation eligibility in the preview DTO", async () => {
  const response = await PREVIEW(request({ policy: { ...input(), reason: "", usageScope: "PRODUCTS" }, lines: [{ kind: "SERVICE", catalogId: "service", amountCents: 10000 }], availableCents: 5000 }))
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ cashbackCents: 300, maximumUseCents: 0, itemPermissions: [{ usageAllowed: false }], validity: { validityDays: 90, timezone: "America/Cuiaba" } })
  expect(db.checkoutActor.create).not.toHaveBeenCalled()
})
it("malformed JSON, forged role/tenant, missing key and invalid monetary values return 400", async () => {
  const bad = [{ ...input(), role: "BARBERSHOP_OWNER" }, { ...input(), barbershopId: "foreign" }, { ...input(), basisPoints: -1 }]
  for (const raw of bad) expect((await CREATE(request(raw))).status).toBe(400)
  expect((await GRANT(new Request("http://localhost", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" }), route)).status).toBe(400)
  expect((await GRANT(request({ amountCents: 0, validityDays: 90, reason: "x" }), route)).status).toBe(400)
  expect(db.$transaction).not.toHaveBeenCalled()
})
it("owner grant reaches injected service and returns no payment/account creation", async () => {
  const response = await GRANT(request({ amountCents: 500, validityDays: 90, reason: "Concessão autorizada" }), route)
  expect(response.status).toBe(201); expect(await response.json()).toMatchObject({ id: "lot", ruleSnapshot: expect.objectContaining({ cashbackReducesCommission: false }) })
  expect(db.cashbackEntry.create).toHaveBeenCalledOnce(); expect(db.payment.create).not.toHaveBeenCalled(); expect(db.user.create).not.toHaveBeenCalled()
})
it("assistant has read only access to the tenant customer statement", async () => {
  session.mockResolvedValue(role("ASSISTANT").session)
  const response = await STATEMENT(new Request("http://localhost/api/customers/customer/benefits?page=1&pageSize=1"), route)
  expect(response.status).toBe(200); const body = await response.json(); expect(body.canGrant).toBe(false); expect(body.items[0]).not.toHaveProperty("reason")
  session.mockResolvedValue(role("BARBER").session); expect((await STATEMENT(new Request("http://localhost"), route)).status).toBe(403)
})
it("cross-tenant customer is 404; unknown query and foreign publication cannot write", async () => {
  db.barbershopCustomer.findFirst.mockResolvedValueOnce(null)
  expect((await STATEMENT(new Request("http://localhost"), route)).status).toBe(404)
  expect((await STATEMENT(new Request("http://localhost?barbershopId=foreign"), route)).status).toBe(400)
  db.cashbackPolicyRevision.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null)
  expect((await PUBLISH(request({ expectedPublishedRevision: 0 }), { params: Promise.resolve({ id: "foreign" }) })).status).toBe(404)
  expect(db.cashbackPolicyRevision.update).not.toHaveBeenCalled()
})
it("stale publication gives safe conflict and unknown error remains generic", async () => {
  expect((await PUBLISH(request({ expectedPublishedRevision: 0 }), { params: Promise.resolve({ id: "policy" }) })).status).toBe(409)
  db.cashbackLot.create.mockRejectedValueOnce(new Error("PRIVATE SQL CREDENTIAL"))
  const response = await GRANT(request({ amountCents: 500, validityDays: 90, reason: "x" }), route)
  expect(response.status).toBe(500); expect(await response.json()).toEqual({ message: "Erro interno do servidor." })
})
it("owner expiry uses the separate posting endpoint", async () => {
  db.cashbackLot.findFirst.mockResolvedValueOnce({ ...lot(), expiresAt: new Date(now - 1) })
  // HTTP production service uses Date.now; this fixture is already in the past.
  const response = await EXPIRE(request({}), { params: Promise.resolve({ id: "customer", lotId: "lot" }) })
  expect(response.status).toBe(200)
})
