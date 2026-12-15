import { useEffect, useRef, type FormEvent } from "react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { CustomerForm, CustomerFormErrors } from "../form"
import { useCustomerDialogViewport } from "../use-dialog-viewport"
import { CustomerAdditionalFields, CustomerFieldError } from "./customer-additional-fields"
import styles from "./customer-form.module.css"

export type CustomerFormDialogProps = {
  open: boolean; onOpenChange: (open: boolean) => void; form: CustomerForm; onChange: (change: Partial<CustomerForm>) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void; saving: boolean; errors: CustomerFormErrors; error?: string | null
  editing?: { code: string; cpfMasked: string | null; preferredProfessional: { id: string; name: string } | null } | null
  today?: string; professionals: { id: string; name: string }[]
}
export function CustomerFormDialog({ open, onOpenChange, form, onChange, onSubmit, saving, errors, error, editing, today, professionals }: CustomerFormDialogProps) {
  const content = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  useCustomerDialogViewport(content, open)
  useEffect(() => {
    if (!open || !Object.values(errors).some(Boolean)) return
    const frame = requestAnimationFrame(() => {
      const field = content.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
      field?.scrollIntoView({ block: "nearest", inline: "nearest" }); field?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [open, errors])
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent ref={content} closeLabel="Fechar modal de cliente" closeDisabled={saving} className={`${styles.dialog} flex min-h-0 flex-col gap-0 overflow-hidden rounded-lg p-0 sm:p-0`} onOpenAutoFocus={event => { opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; event.preventDefault(); content.current?.querySelector<HTMLInputElement>("#customer-name")?.focus({ preventScroll: true }) }} onCloseAutoFocus={event => { event.preventDefault(); const target = opener.current?.isConnected ? opener.current : document.querySelector<HTMLElement>("[data-customer-new-trigger]"); target?.focus({ preventScroll: true }) }} onEscapeKeyDown={event => { if (saving) event.preventDefault() }} onInteractOutside={event => { if (saving) event.preventDefault() }}>
      <DialogHeader data-region="customer-dialog-header" className="shrink-0 border-b border-border px-4 py-4 pr-12 text-left sm:px-5 sm:pr-12">
        <DialogTitle>{editing ? "Editar cliente" : "Novo cliente"}</DialogTitle>
        <DialogDescription>{editing ? "Atualize os dados deste cliente." : "Cadastre um cliente nesta barbearia."}</DialogDescription>
        <p className="text-xs text-muted-foreground">{editing ? `${editing.code} · Código e data de criação preservados.` : "O código do cliente será gerado automaticamente"}</p>
      </DialogHeader>
      <form id="customer-form" noValidate onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-busy={saving}>
        <div data-region="customer-dialog-body" className={`${styles.body} flex-1 px-4 py-4 sm:px-5`}>
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <legend className="sr-only">Dados do cliente</legend>
            <section aria-labelledby="customer-main-heading" className="space-y-3">
              <h3 id="customer-main-heading" className="text-sm font-semibold">Dados principais</h3>
              <div className={styles.columns}>
                <div className={`${styles.wide} space-y-1.5`}><Label htmlFor="customer-name">Nome completo *</Label><Input id="customer-name" autoComplete="name" required maxLength={200} value={form.name} aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? "customer-name-error" : undefined} onChange={e => onChange({ name: e.target.value })} /><CustomerFieldError id="customer-name-error" message={errors.name} /></div>
                <div className="min-w-0 space-y-1.5"><Label htmlFor="customer-phone">Telefone/WhatsApp *</Label><Input id="customer-phone" type="tel" autoComplete="tel" required maxLength={40} value={form.phone} aria-invalid={Boolean(errors.phone)} aria-describedby={errors.phone ? "customer-phone-error" : undefined} onChange={e => onChange({ phone: e.target.value })} /><CustomerFieldError id="customer-phone-error" message={errors.phone} /></div>
                <div className="min-w-0 space-y-1.5"><Label htmlFor="customer-status">Status</Label><Select value={form.status} onValueChange={(value: CustomerForm["status"]) => onChange({ status: value })}><SelectTrigger id="customer-status" aria-invalid={Boolean(errors.status)} aria-describedby={errors.status ? "customer-status-error" : undefined}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="ACTIVE">Ativo</SelectItem><SelectItem value="BLOCKED">Inativo</SelectItem></SelectContent></Select><CustomerFieldError id="customer-status-error" message={errors.status} /></div>
              </div>
            </section>
            <CustomerAdditionalFields values={form} onChange={onChange} professionals={professionals} currentCpf={editing?.cpfMasked} currentPreferred={editing?.preferredProfessional} today={today} editing={Boolean(editing)} errors={errors} />
          </fieldset>
          {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter data-region="customer-dialog-footer" className={`${styles.footer} shrink-0 flex-row gap-2 border-t border-border bg-background p-4 sm:space-x-0 sm:px-5`}>
          <Button type="button" variant="outline" disabled={saving} className="h-auto min-h-9 min-w-0 flex-1 whitespace-normal py-2" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button type="submit" form="customer-form" disabled={saving} className="h-auto min-h-9 min-w-0 flex-1 whitespace-normal py-2">{saving ? "Salvando..." : editing ? "Salvar alterações" : "Cadastrar cliente"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
