import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { readFileSync } from "node:fs"
import { expect, it, vi } from "vitest"
import { CustomerAdditionalFields } from "@/features/customers/components/customer-additional-fields"
import { customerFormPayload, emptyCustomerForm } from "@/features/customers/form"
it("optional details are grouped, consent unchecked and saved CPF only masked", () => {
  const html = renderToStaticMarkup(createElement(CustomerAdditionalFields, { values: emptyCustomerForm, professionals: [{ id: "pro", name: "Barbeiro" }], editing: true, currentCpf: "***.***.***-25", onChange: vi.fn(), today: "2026-11-25" }))
  expect(html).toContain("Informações adicionais"); expect(html).toContain("Barbeiro"); expect(html).toContain("***.***.***-25")
  expect(html).not.toContain('checked=""'); expect(html).not.toContain('required=""')
  expect(html).toContain('max="2026-11-25"'); expect(html).not.toContain('type="password"'); expect(html).toContain("Alterar CPF")
})
it("edit does not send saved CPF unless explicitly replaced or removed; never sends code/dates", () => {
  const form = { ...emptyCustomerForm, name: "Cliente", phone: "66999991234" }
  const unchanged = customerFormPayload(form, "2026-11-25T12:00:00Z")
  expect(unchanged).not.toHaveProperty("cpf")
  expect(customerFormPayload({ ...form, cpfAction: "REMOVE" })).toHaveProperty("cpf", "")
  for (const field of ["code", "codeNumber", "createdAt", "updatedAt"]) expect(unchanged).not.toHaveProperty(field)
  expect(unchanged.expectedUpdatedAt).toBe("2026-11-25T12:00:00Z")
})
it("list and detail display code and masked CPF; sensitive searches use JSON bodies", () => {
  const source = readFileSync("src/features/customers/components/customer-view.tsx", "utf8")
  expect(source.match(/customer\.code/g)?.length).toBeGreaterThanOrEqual(2)
  expect(source.match(/customer\.cpfMasked/g)?.length).toBeGreaterThanOrEqual(2)
  expect(source).toContain('customerRequest<CustomerPage>("/search", { method: "POST"')
  expect(source).not.toContain("encodeURIComponent(search")
})
