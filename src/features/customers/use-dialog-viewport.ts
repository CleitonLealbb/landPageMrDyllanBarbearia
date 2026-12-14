import { useEffect, type RefObject } from "react"

export function customerDialogViewport(viewport: { width: number; height: number; offsetTop: number; offsetLeft: number }) {
  return { "--customer-dialog-width": `${viewport.width}px`, "--customer-dialog-height": `${viewport.height}px`, "--customer-dialog-top": `${viewport.offsetTop + viewport.height / 2}px`, "--customer-dialog-left": `${viewport.offsetLeft + viewport.width / 2}px` }
}
// VisualViewport tracks the area left above a software keyboard and pinch zoom.
// No global viewport/theme mutation; listeners are removed when the modal closes.
export function useCustomerDialogViewport(ref: RefObject<HTMLDivElement | null>, open: boolean) {
  useEffect(() => {
    if (!open) return
    const viewport = window.visualViewport
    const update = () => {
      const styles = customerDialogViewport(viewport ?? { width: window.innerWidth, height: window.innerHeight, offsetTop: 0, offsetLeft: 0 })
      for (const [property, value] of Object.entries(styles)) ref.current?.style.setProperty(property, value)
    }
    update()
    viewport?.addEventListener("resize", update); viewport?.addEventListener("scroll", update); window.addEventListener("resize", update)
    return () => { viewport?.removeEventListener("resize", update); viewport?.removeEventListener("scroll", update); window.removeEventListener("resize", update) }
  }, [ref, open])
}
