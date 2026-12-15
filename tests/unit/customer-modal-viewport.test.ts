import { afterEach, expect, it, vi } from "vitest"
import { customerDialogViewport, useCustomerDialogViewport } from "@/features/customers/use-dialog-viewport"
const hook = vi.hoisted(() => ({ effect: undefined as (() => void | (() => void)) | undefined }))
vi.mock("react", async original => ({ ...await original<typeof import("react")>(), useEffect: (effect: () => void | (() => void)) => { hook.effect = effect } }))
afterEach(() => { vi.unstubAllGlobals(); hook.effect = undefined })
it("keyboard and zoom use visible viewport dimensions and pan offsets", () => {
  expect(customerDialogViewport({ width: 320, height: 280, offsetTop: 70, offsetLeft: 40 })).toEqual({ "--customer-dialog-width": "320px", "--customer-dialog-height": "280px", "--customer-dialog-top": "210px", "--customer-dialog-left": "200px" })
})
it("resize/scroll update only the modal; cleanup removes every viewport listener", () => {
  const viewport = Object.assign(new EventTarget(), { width: 390, height: 700, offsetTop: 0, offsetLeft: 0 })
  const win = Object.assign(new EventTarget(), { visualViewport: viewport, innerWidth: 390, innerHeight: 700 })
  vi.stubGlobal("window", win)
  const setProperty = vi.fn(), ref = { current: { style: { setProperty } } as unknown as HTMLDivElement }
  useCustomerDialogViewport(ref, true)
  const cleanup = hook.effect?.()
  expect(setProperty).toHaveBeenCalledWith("--customer-dialog-height", "700px")
  viewport.height = 300; viewport.offsetTop = 100; viewport.dispatchEvent(new Event("resize"))
  expect(setProperty).toHaveBeenCalledWith("--customer-dialog-top", "250px")
  if (cleanup) cleanup()
  setProperty.mockClear(); viewport.dispatchEvent(new Event("scroll")); win.dispatchEvent(new Event("resize"))
  expect(setProperty).not.toHaveBeenCalled()
})
it("closed modal registers nothing; browsers without VisualViewport retain a safe fallback", () => {
  const win = Object.assign(new EventTarget(), { innerWidth: 768, innerHeight: 600 })
  vi.stubGlobal("window", win)
  const setProperty = vi.fn(), ref = { current: { style: { setProperty } } as unknown as HTMLDivElement }
  useCustomerDialogViewport(ref, false); expect(hook.effect?.()).toBeUndefined(); expect(setProperty).not.toHaveBeenCalled()
  useCustomerDialogViewport(ref, true); const cleanup = hook.effect?.()
  expect(setProperty).toHaveBeenCalledWith("--customer-dialog-width", "768px")
  if (cleanup) cleanup()
})
