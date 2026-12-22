import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"
import { CheckoutController } from "@/features/checkout/controller"
import { CheckoutHttp } from "@/features/checkout/http"
import { CashbackPanel } from "@/features/checkout/components/cashback-panel"
import { financialTotal, type CashbackQuote } from "@/features/checkout/cashback"
import type { Bootstrap, Sale } from "@/features/checkout/types"
const data: Bootstrap = { timezone: "America/Sao_Paulo", city: null, operator: { id: "o", name: "Operador", role: "ASSISTANT", professionalId: null, permissions: { sell: true, cash: true, discount: false, cancel: false } }, services: [], packages: [], products: [], professionals: [], customers: [], cashRegisters: [{ id: "r", name: "Caixa" }], openSessions: [{ id: "c", cashRegisterId: "r", status: "OPEN" }] }
const sale: Sale = { id: "sale", status: "PENDING", cashbackEnabled: true, version: 0, customerId: "customer", servicesSubtotalCents: 10000, productsSubtotalCents: 0, discountCents: 0, tipCents: 0, totalCents: 10000, createdAt: "2026-11-28T12:00:00Z", finalizedAt: null, canceledAt: null, items: [], tips: [], payments: [] }
const quote = (usedCents = 0): CashbackQuote => ({ availableCents: 5000, nextExpiry: "2027-11-28T12:00:00Z", usageBaseCents: 10000, maximumUseCents: 5000, usedCents, remainingCents: 10000 - usedCents, grantedCents: usedCents === 4000 ? 180 : 300, recoveredCents: 0, estimatedBalanceCents: 5000 - usedCents, estimatedExpiresAt: "2027-11-28T12:00:00Z", fingerprint: "a".repeat(64), informationalOnly: true })
async function setup() {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    if (String(url).includes("/cashback?")) return Response.json(quote(Number(new URL(String(url), "http://localhost").searchParams.get("amountCents"))))
    if (init?.method === "POST" && String(url).endsWith("/finalize")) return Response.json({ ...sale, status: "PAID", version: 1 })
    if (String(url).includes("bootstrap")) return Response.json(data)
    return Response.json(sale)
  })
  const controller = new CheckoutController(new CheckoutHttp(fetcher), data)
  await controller.resume("sale")
  return { controller, fetcher }
}
it("server quote is localized, informative, and does not expose sensitive customer fields", async () => {
  const { controller } = await setup()
  await controller.loadCashback(4000)
  const state = controller.getSnapshot()
  const html = renderToStaticMarkup(createElement(CashbackPanel, { state, controller })).replace(/\u00a0/g, " ")
  for (const text of ["Saldo disponível: R$ 50,00", "Máximo permitido: R$ 50,00", "Cashback previsto após pagamento: R$ 1,80", "Valor restante a pagar: R$ 60,00", "A parte paga com cashback não gera novo cashback."]) expect(html).toContain(text)
  expect(html).not.toMatch(/CPF|password|skeleton/)
  expect(state.loading).toBe(false)
})
it("anonymous sale does not read balance and asks for a registered customer", async () => {
  const { controller } = await setup()
  const state = { ...controller.getSnapshot(), sale: { ...sale, customerId: null } }
  const html = renderToStaticMarkup(createElement(CashbackPanel, { state, controller }))
  expect(html).toContain("Vincule um cliente cadastrado")
  expect(html).not.toContain("Usar cashback")
})
it("applying benefit invalidates confirmed financial drafts and updates only the remaining total", async () => {
  const { controller } = await setup()
  controller.addPayment("PIX")
  const id = controller.getSnapshot().payments[0].id
  controller.payment(id, { confirmed: true })
  await controller.loadCashback(4000)
  expect(controller.getSnapshot().payments[0]).toMatchObject({ confirmed: false, reviewRequired: true, amount: "60,00" })
  expect(financialTotal(controller.getSnapshot())).toBe(6000)
  expect(controller.getSnapshot().sale?.totalCents).toBe(10000)
})
it("final payload separates promotional tender from PIX and protects double click", async () => {
  const { controller, fetcher } = await setup()
  await controller.loadCashback(4000)
  controller.addPayment("PIX")
  controller.payment(controller.getSnapshot().payments[0].id, { confirmed: true })
  await Promise.all([controller.finalize(), controller.finalize()])
  const calls = fetcher.mock.calls.filter(([url]) => String(url).endsWith("/finalize"))
  expect(calls).toHaveLength(1)
  expect(JSON.parse(String(calls[0][1]?.body))).toMatchObject({ expectedVersion: 0, cashback: { amountCents: 4000, fingerprint: "a".repeat(64) }, payments: [{ method: "PIX", appliedCents: 6000 }] })
  expect(calls[0][1]?.headers).toHaveProperty("Idempotency-Key")
})
it("balance conflict preserves sale and drafts, displays local error and blocks stale use", async () => {
  const { controller, fetcher } = await setup()
  await controller.loadCashback(4000)
  const before = controller.getSnapshot().sale
  fetcher.mockResolvedValueOnce(Response.json({ message: "Confira novamente" }, { status: 409 }))
  await controller.loadCashback(3000)
  expect(controller.getSnapshot().sale).toBe(before)
  expect(controller.getSnapshot().cashbackError).toBeTruthy()
  expect(controller.getSnapshot().loading).toBe(false)
  await controller.finalize()
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/finalize"))).toHaveLength(0)
})
it("quote failure without requested usage does not block a fully financial finalization", async () => {
  const { controller, fetcher } = await setup()
  await controller.loadCashback(0)
  fetcher.mockResolvedValueOnce(Response.json({ message: "Cliente indisponível para cashback." }, { status: 409 }))
  await controller.loadCashback(0)
  expect(controller.getSnapshot().cashbackError).toBeTruthy()
  controller.addPayment("PIX")
  controller.payment(controller.getSnapshot().payments[0].id, { confirmed: true })
  await controller.finalize()
  const calls = fetcher.mock.calls.filter(([url]) => String(url).endsWith("/finalize"))
  expect(calls).toHaveLength(1)
  expect(JSON.parse(String(calls[0][1]?.body))).toMatchObject({ cashback: { amountCents: 0 }, payments: [{ method: "PIX", appliedCents: 10000 }] })
})
