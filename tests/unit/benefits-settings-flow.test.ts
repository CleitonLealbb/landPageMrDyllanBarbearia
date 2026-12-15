import { isValidElement, type ReactElement } from "react"
import { beforeEach, expect, it, vi } from "vitest"
import { CashbackSettings } from "@/features/benefits/components/policy-settings"
import { PolicyConfiguration, type FormProps } from "@/features/benefits/components/policy-fields"
import { PolicySimulation } from "@/features/benefits/components/policy-simulation"
import { PolicyUsage } from "@/features/benefits/components/policy-usage"
import { suggestedForm, type PolicyForm } from "@/features/benefits/policy-form"
import { benefitRequest, type PolicyResponse } from "@/features/benefits/api"
import { defaults } from "@/lib/benefits/validation"

const hooks = vi.hoisted(() => ({ values: [] as unknown[], refs: [] as { current: unknown }[], cursor: 0, refCursor: 0, effect: undefined as (() => void) | undefined, registered: false }))
vi.mock("react", async original => ({ ...await original<typeof import("react")>(),
  useState: (initial: unknown) => { const i = hooks.cursor++; if (!(i in hooks.values)) hooks.values[i] = typeof initial === "function" ? initial() : initial; return [hooks.values[i], (next: unknown) => { hooks.values[i] = typeof next === "function" ? next(hooks.values[i]) : next }] },
  useRef: (initial: unknown) => { const i = hooks.refCursor++; return hooks.refs[i] ??= { current: initial } },
  useEffect: (effect: () => void) => { if (!hooks.registered) { hooks.effect = effect; hooks.registered = true } },
}))
vi.mock("@/features/benefits/api", async original => ({ ...await original<typeof import("@/features/benefits/api")>(), benefitRequest: vi.fn() }))
const request = vi.mocked(benefitRequest)
const data = (): PolicyResponse => ({ defaults, current: null, revisions: [], catalog: { services: [], packages: [], products: [] }, checkoutEnabled: false })
const render = () => { hooks.cursor = 0; hooks.refCursor = 0; return CashbackSettings() }
function nodes(value: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(value)) return value.flatMap(nodes)
  if (!isValidElement<Record<string, unknown>>(value)) return []
  return [value, ...nodes(value.props.children)]
}
const flush = async () => { for (let i = 0; i < 15; i++) await Promise.resolve() }
const props = () => nodes(render()).find(e => e.type === PolicyConfiguration)!.props as unknown as FormProps
async function mount() { render(); hooks.effect?.(); await flush(); return render() }
function click(label: string) { const node = nodes(render()).find(e => e.props.children === label); expect(node, label).toBeDefined(); return (node!.props.onClick as () => void)() }
beforeEach(() => { hooks.values = []; hooks.refs = []; hooks.cursor = 0; hooks.refCursor = 0; hooks.registered = false; hooks.effect = undefined; request.mockResolvedValue(data()) })
it("first load shows suggested values without errors or automatic POST", async () => {
  const tree = await mount()
  expect(props().form).toMatchObject({ percent: "3,00", minimum: "30,00", reason: "" })
  expect(props().errors).toEqual({}); expect(nodes(tree).filter(e => e.props.role === "alert")).toEqual([])
  expect(request.mock.calls).toEqual([["/benefits/cashback/policies"]])
})
it("an invalid save identifies reason, while simulation without it stays local and read-only", async () => {
  await mount(); click("Salvar rascunho"); expect(props().errors.reason).toContain("motivo")
  expect(request).toHaveBeenCalledTimes(1)
  request.mockResolvedValueOnce({ eligibleCents: 10000, cashbackCents: 300, maximumUseCents: 5000, warnings: [] })
  const simulation = nodes(render()).find(e => e.type === PolicySimulation)!
  await (simulation.props.onPreview as () => Promise<void>)()
  expect(props().errors.reason).toBeUndefined()
  const [path, init] = request.mock.calls.at(-1)!
  expect(path).toBe("/benefits/cashback/preview"); expect(JSON.parse(init!.body as string)).toMatchObject({ policy: { reason: "" }, hypothesis: { amountCents: 10000 } })
})
it("publication requires explicit confirmation and a duplicate click does not duplicate requests", async () => {
  await mount()
  request.mockResolvedValueOnce({ eligibleCents: 10000, cashbackCents: 300, maximumUseCents: 5000, warnings: [] })
  await (nodes(render()).find(e => e.type === PolicySimulation)!.props.onPreview as () => Promise<void>)()
  props().change("reason", "Configuração inicial"); render()
  click("Publicar configuração"); expect(request).toHaveBeenCalledTimes(2)
  expect(nodes(render()).some(e => e.props.children === "Publicar configuração de cashback?")).toBe(true)
  request.mockImplementation(async (path) => path.endsWith("/publish") ? { id: "draft" } : path === "/benefits/cashback/policies" && request.mock.calls.at(-1)?.[1]?.method === "POST" ? { id: "draft" } : data())
  const accept = nodes(render()).find(e => e.props.children === "Confirmar publicação")!.props.onClick as () => void
  accept(); accept(); await flush()
  expect(request.mock.calls.filter(([path, init]) => path === "/benefits/cashback/policies" && init?.method === "POST")).toHaveLength(1)
  expect(request.mock.calls.filter(([path]) => path.endsWith("/publish"))).toHaveLength(1)
})
it("initial server draft retains its reason and values rather than suggestions", async () => {
  const revision = { ...defaults, targets: [], id: "draft", revision: 2, reason: "Motivo salvo", basisPoints: 750, createdAt: "2026-11-27T12:00:00Z", publishedAt: null }
  request.mockResolvedValue({ ...data(), revisions: [revision] })
  await mount()
  expect(props().form).toMatchObject({ percent: "7,50", reason: "Motivo salvo" })
  expect(props().errors).toEqual({}); expect(request).toHaveBeenCalledTimes(1)
})
it("a preview failure belongs to the simulation panel, not the page error summary", async () => {
  await mount(); request.mockRejectedValueOnce(new Error("Simulação indisponível."))
  await (nodes(render()).find(e => e.type === PolicySimulation)!.props.onPreview as () => Promise<void>)()
  const tree = render(), simulation = nodes(tree).find(e => e.type === PolicySimulation)!
  expect(simulation.props.error).toBe("Simulação indisponível.")
  expect(nodes(tree).filter(e => e.props.role === "alert")).toEqual([])
})
it("permitted items support type-specific search, multiple selection and explicit removal", () => {
  let form: PolicyForm = { ...suggestedForm(), usageMode: "SELECTED" }
  const catalog = [{ id: "s", name: "Corte Navalhado", kind: "SERVICE" as const }, { id: "p", name: "Pomada", sku: "POM-01", kind: "PRODUCT" as const }]
  const change: FormProps["change"] = (key, value) => { form = { ...form, [key]: value } }
  const usage = () => { hooks.cursor = 0; return PolicyUsage({ form, catalog, change, errors: {}, busy: false, blur: () => {} }) }
  const check = (label: string) => nodes(usage()).find(e => e.props["aria-label"] === label)!
  ;(check("Permitir cashback em Corte Navalhado").props.onChange as (e: unknown) => void)({ target: { checked: true } })
  ;(check("Permitir cashback em Pomada").props.onChange as (e: unknown) => void)({ target: { checked: true } })
  expect(form.usageTargets).toHaveLength(2)
  ;(check("Pesquisar produtos permitidos").props.onChange as (e: unknown) => void)({ target: { value: "inexistente" } })
  expect(nodes(usage()).some(e => e.props["aria-label"] === "Permitir cashback em Pomada")).toBe(false)
  expect(nodes(usage()).some(e => e.props["aria-label"] === "Permitir cashback em Corte Navalhado")).toBe(true)
  const remove = nodes(usage()).find(e => e.props["aria-label"] === "Remover Pomada dos itens permitidos")!
  ;(remove.props.onClick as () => void)()
  expect(form.usageTargets).toEqual([{ kind: "SERVICE", catalogId: "s" }])
})
