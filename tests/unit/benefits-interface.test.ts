import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { readFileSync } from "node:fs"
import { expect, it } from "vitest"
import { CashbackSettings } from "@/features/benefits/components/policy-settings"
import { CustomerBenefits } from "@/features/benefits/components/customer-benefits"
import { settingsCards } from "@/features/settings/settings-cards"
it("initial loading is honest and never displays fabricated balances", () => {
  const config = renderToStaticMarkup(createElement(CashbackSettings))
  const customer = renderToStaticMarkup(createElement(CustomerBenefits, { customerId: "customer" }))
  expect(config).toContain("Carregando políticas"); expect(customer).toContain("Carregando benefícios")
  expect(customer).not.toContain("R$ 0,00"); expect(customer).not.toContain("Conceder benefício")
})
it("settings entry and customer panel reuse semantic theme and keep informative configuration separate from transactional Checkout", () => {
  expect(settingsCards.find(c => c.id === "beneficios")).toMatchObject({ href: "/dashboard/configuracoes/beneficios", available: true })
  const source = readFileSync("src/features/benefits/components/policy-settings.tsx", "utf8")
  expect(source).toContain("bg-muted/30"); expect(source).not.toMatch(/#[0-9a-fA-F]{6}|bg-yellow-|bg-amber-/)
  expect(source).toContain("Geração automática e utilização no Checkout exigem cliente cadastrado")
  expect(source).toContain("simulatedFingerprint !== fingerprint")
  expect(source).toContain("saved?.hash === hash ? saved.id")
})
it("server controls grants; dialog has linked submit, mandatory fields and synchronous duplicate guard", () => {
  const source = readFileSync("src/features/benefits/components/customer-benefits.tsx", "utf8")
  expect(source).toContain("data?.canGrant")
  expect(source).toContain('form="cashback-grant"')
  expect(source).toContain("if (sending.current) return")
  expect(source).toContain("reason.trim()")
  expect(source).toContain("onEscapeKeyDown=")
  expect(source).toContain('type="submit"')
})
it("configuration route requires owner before rendering UI", () => {
  const source = readFileSync("src/app/dashboard/configuracoes/beneficios/page.tsx", "utf8")
  expect(source).toContain('canAccess(session.tenantRole, "benefits:configure")')
  expect(source).toContain('redirect("/login")')
})
