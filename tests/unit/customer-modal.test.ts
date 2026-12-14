import { createElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import { CustomerFormDialog, type CustomerFormDialogProps } from "@/features/customers/components/customer-form-dialog"
import { CustomerCpfField } from "@/features/customers/components/customer-cpf-field"
import { customerFormPayload, emptyCustomerForm, validateCustomerForm, submitCustomerOnce } from "@/features/customers/form"
import { formatCpfInput, keepCpf, replaceCpf, typedCpf, removeCpf } from "@/features/customers/cpf"

// SSR has no portal. Keep the real form/fields but expose its regions for layout
// and accessibility assertions; keyboard focus is delegated to the existing Radix.
vi.mock("@/components/ui/dialog", async () => {
  const { createElement: h } = await import("react")
  const wrapper = (tag: string) => ({ children, ...props }: { children?: ReactNode; [key: string]: unknown }) => h(tag, props, children)
  return { Dialog: ({ children }: { children: ReactNode }) => children,
    DialogContent: ({ children, closeLabel, closeDisabled, onOpenAutoFocus: _a, onCloseAutoFocus: _b, onEscapeKeyDown: _c, onInteractOutside: _d, ...props }: { children: ReactNode; closeLabel: string; closeDisabled: boolean; [key: string]: unknown }) => { void _a; void _b; void _c; void _d; return h("section", { ...props, role: "dialog" }, children, h("button", { type: "button", "aria-label": closeLabel, disabled: closeDisabled }, "Fechar")) },
    DialogHeader: wrapper("header"), DialogFooter: wrapper("footer"), DialogTitle: wrapper("h2"), DialogDescription: wrapper("p") }
})
const filled = () => ({ ...emptyCustomerForm, name: "Cliente teste", phone: "66999991234" })
const props = (): CustomerFormDialogProps => ({ open: true, onOpenChange: vi.fn(), form: filled(), onChange: vi.fn(), onSubmit: vi.fn(), saving: false, errors: {}, professionals: [], today: "2026-11-25" })
const markup = (changes: Partial<CustomerFormDialogProps> = {}) => renderToStaticMarkup(createElement(CustomerFormDialog, { ...props(), ...changes }))
const cpfHtml = (draft = keepCpf(), stored: string | null = "***.***.***-25", editing = true) => renderToStaticMarkup(createElement(CustomerCpfField, { draft, editing, currentCpf: stored, onChange: vi.fn() }))

describe("Cliente: modal e navegação", () => {
  it("header/footer stay outside the only scroll region; submit remains associated with the form", () => {
    const html = markup()
    expect(html.indexOf('data-region="customer-dialog-header"')).toBeLessThan(html.indexOf('data-region="customer-dialog-body"'))
    expect(html.indexOf('data-region="customer-dialog-footer"')).toBeGreaterThan(html.indexOf("Informações adicionais"))
    expect(html).toContain('id="customer-form"'); expect(html).toContain('form="customer-form"')
    expect(html).toContain("Novo cliente"); expect(html).toContain("O código do cliente será gerado automaticamente")
    expect(html).toContain('aria-label="Fechar modal de cliente"')
    expect(html.match(/required=""/g)).toHaveLength(2)
    const css = readFileSync("src/features/customers/components/customer-form.module.css", "utf8")
    expect(css.match(/overflow-y: auto/g)).toHaveLength(1)
    expect(css).toContain("820px"); expect(css).toContain("100dvh"); expect(css).toContain("scrollbar-width: thin")
    expect(css).toContain("grid-template-columns: minmax(0, 1fr)")
    expect(css).toContain("@container customer-dialog (min-width: 560px)")
    expect(css).toContain("resize: vertical")
    expect(css).toContain(".footer.footer { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }")
  })
  it("saving disables fields, close and both footer buttons; editing keeps its title and automatic code", () => {
    const html = markup({ saving: true, editing: { code: "CLI-000007", cpfMasked: "***.***.***-25", preferredProfessional: null } })
    expect(html).toContain("Editar cliente"); expect(html).toContain("CLI-000007"); expect(html).toContain("Salvando...")
    expect(html).toContain('aria-busy="true"'); expect(html).toContain('<fieldset disabled=""')
    expect(html.match(/disabled=""/g)!.length).toBeGreaterThanOrEqual(4)
    expect(html).not.toContain('type="password"')
  })
  it("labels, field errors and button types support keyboard navigation without accidental submit", () => {
    const html = markup({ errors: { phone: "Confira o telefone.", cpf: "Confira o CPF." } })
    expect(html).toContain('for="customer-phone"'); expect(html).toContain('aria-describedby="customer-phone-error"')
    expect(html).toContain('id="customer-phone-error" role="alert"')
    expect(html).toContain('for="customer-marketing"')
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Cancelar<\/button>/)
    const source = readFileSync("src/features/customers/components/customer-form-dialog.tsx", "utf8")
    expect(source).toContain("onCloseAutoFocus="); expect(source).toContain("opener.current?.isConnected")
    expect(source).toContain('querySelector<HTMLInputElement>("#customer-name")')
    expect(source).toContain("onEscapeKeyDown=")
    expect(readFileSync("src/components/ui/dialog.tsx", "utf8")).toContain('@radix-ui/react-dialog')
  })
})

describe("Cliente: CPF sem senha ou documento recebido no input", () => {
  it.each([["", ""], ["5", "5"], ["529", "529"], ["5299", "529.9"], ["529982", "529.982"], ["5299822", "529.982.2"], ["529982247", "529.982.247"], ["5299822472", "529.982.247-2"]])("progressive mask for %s", (digits, formatted) => expect(formatCpfInput(digits)).toBe(formatted))
  it("create input is text/numeric, caps 11 digits and posts digits only", () => {
    const cpf = "52998224725", draft = typedCpf("529.982.247-25", false)
    expect(formatCpfInput(cpf).replace(/\D/g, "") === cpf).toBe(true)
    expect(typedCpf(cpf + "123", false).cpf?.length).toBe(11)
    const html = cpfHtml(draft, null, false)
    expect(html).toContain('type="text"'); expect(html).toContain('inputMode="numeric"'); expect(html).not.toContain('type="password"')
    expect(customerFormPayload({ ...filled(), ...draft }).cpf === cpf).toBe(true)
    expect(customerFormPayload({ ...filled(), ...typedCpf("", false) })).not.toHaveProperty("cpf")
  })
  it("saved document is text only; untouched PATCH never contains CPF", () => {
    const html = cpfHtml()
    expect(html).toContain("***.***.***-25"); expect(html).toContain("Alterar CPF"); expect(html).not.toContain("<input")
    expect(customerFormPayload(filled(), "2026-11-25T12:00:00Z")).not.toHaveProperty("cpf")
    const raw = "52998224725"
    expect(cpfHtml(keepCpf(), raw).includes(raw)).toBe(false)
  })
  it("replacement opens empty; cancellation restores masked text and omits the document", () => {
    expect(cpfHtml(replaceCpf())).toContain('value=""'); expect(cpfHtml(replaceCpf())).toContain("Cancelar substituição")
    expect(validateCustomerForm({ ...filled(), ...replaceCpf() }).cpf).toBeTruthy()
    expect(() => customerFormPayload({ ...filled(), ...replaceCpf() })).toThrow("CPF válido")
    const replaced = { ...filled(), ...typedCpf("529.982.247-25", true) }
    expect(customerFormPayload(replaced)).toHaveProperty("cpf")
    const cancelled = { ...replaced, ...keepCpf() }
    expect(cancelled.cpf).toBeUndefined(); expect(customerFormPayload(cancelled)).not.toHaveProperty("cpf")
    expect(cpfHtml(keepCpf())).not.toContain("<input")
  })
  it("clearing a replacement cannot silently remove the old CPF; removal stays explicit", () => {
    expect(validateCustomerForm({ ...filled(), ...typedCpf("", true) }).cpf).toBeTruthy()
    expect(customerFormPayload({ ...filled(), ...removeCpf() })).toHaveProperty("cpf", "")
    expect(cpfHtml(removeCpf())).toContain("Cancelar remoção")
  })
  it("invalid values produce field messages without repeating the document", () => {
    const errors = validateCustomerForm({ ...filled(), ...typedCpf("11111111111", true), email: "invalid", birthDate: "2090-01-01" }, "2026-11-25")
    expect(Object.keys(errors)).toEqual(expect.arrayContaining(["cpf", "email", "birthDate"]))
    expect(JSON.stringify(errors).includes("11111111111")).toBe(false)
  })
})

it("one in-flight submission; failure unlocks retry and does not mutate the draft", async () => {
  const lock = { current: false }, form = { ...filled(), ...typedCpf("529.982.247-25", true) }
  const snapshot = JSON.stringify(form)
  let resolve!: () => void
  const work = vi.fn(() => new Promise<void>(done => { resolve = done }))
  const first = submitCustomerOnce(lock, work)
  expect(await submitCustomerOnce(lock, work)).toBe(false); expect(work).toHaveBeenCalledOnce()
  resolve(); expect(await first).toBe(true); expect(lock.current).toBe(false)
  await expect(submitCustomerOnce(lock, async () => { throw new Error("Conflito seguro") })).rejects.toThrow("Conflito seguro")
  expect(lock.current).toBe(false); expect(JSON.stringify(form) === snapshot).toBe(true)
})
