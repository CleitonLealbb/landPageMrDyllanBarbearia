import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { customerRelationship } from "@/features/customers/relationship"
import { CustomerRelationship } from "@/features/customers/components/customer-relationship"
const timezone = "America/Sao_Paulo"
it.each([
  ["2026-11-21T15:00Z", "2026-11-24T15:00Z", "há 3 dias"],
  ["2026-09-24T15:00Z", "2026-11-24T15:00Z", "há 2 meses"],
  ["2025-07-24T15:00Z", "2026-11-24T15:00Z", "há 1 ano e 4 meses"],
  ["2026-01-31T15:00Z", "2026-02-28T15:00Z", "há 1 mês"],
  ["2026-11-24T02:00Z", "2026-11-24T03:00Z", "há 1 dia"],
  ["2026-11-24T03:00Z", "2026-11-24T04:00Z", "hoje"],
])("calendar elapsed time uses operational timezone: %s", (created, now, elapsed) => {
  expect(customerRelationship(created, timezone, Date.parse(now)).elapsed).toBe(elapsed)
})
it("near UTC midnight retains real local registration date", () => {
  expect(customerRelationship("2026-11-24T02:00Z", timezone, Date.parse("2026-11-24T15:00Z")).since).toBe("Cliente desde 23/11/2026")
})
it("read-only compact list and detailed panel show the original relationship", () => {
  const props = { createdAt: "2025-07-24T15:00Z", timezone, now: Date.parse("2026-11-24T15:00Z") }
  const full = renderToStaticMarkup(createElement(CustomerRelationship, props))
  expect(full).toContain("Cliente desde 24/07/2025"); expect(full).toContain("há 1 ano e 4 meses"); expect(full).not.toContain("input")
  expect(renderToStaticMarkup(createElement(CustomerRelationship, { ...props, compact: true }))).not.toContain("há 1 ano")
})
