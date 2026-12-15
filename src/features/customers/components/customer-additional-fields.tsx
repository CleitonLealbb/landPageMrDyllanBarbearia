import { useEffect, useRef } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { CustomerCpfField } from "./customer-cpf-field"
import type { CpfDraft } from "../cpf"
import type { CustomerFormErrors } from "../form"
import styles from "./customer-form.module.css"

export type AdditionalValues = CpfDraft & { email: string; birthDate: string; notes: string; preferredProfessionalId: string; marketingConsent: boolean }
export function CustomerFieldError({ id, message }: { id: string; message?: string }) {
  return message ? <p id={id} role="alert" className="text-xs leading-relaxed text-destructive">{message}</p> : null
}
export function CustomerAdditionalFields({ values, onChange, professionals, currentCpf, currentPreferred, today, editing = false, errors = {} }: {
  values: AdditionalValues; onChange: (change: Partial<AdditionalValues>) => void
  professionals: { id: string; name: string }[]; currentCpf?: string | null; currentPreferred?: { id: string; name: string } | null; today?: string; editing?: boolean; errors?: CustomerFormErrors
}) {
  const section = useRef<HTMLDetailsElement>(null)
  useEffect(() => { if ([errors.email, errors.cpf, errors.birthDate, errors.preferredProfessionalId, errors.notes].some(Boolean) && section.current) section.current.open = true }, [errors])
  return <details ref={section} className="rounded-lg border border-border p-3 sm:p-4">
    <summary className="cursor-pointer rounded-sm text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Informações adicionais</summary>
    <div className={`${styles.columns} mt-4`}>
      <div className="min-w-0 space-y-1.5"><Label htmlFor="customer-email">E-mail (opcional)</Label><Input id="customer-email" type="email" autoComplete="email" maxLength={254} value={values.email} aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? "customer-email-error" : undefined} onChange={e => onChange({ email: e.target.value })} /><CustomerFieldError id="customer-email-error" message={errors.email} /></div>
      <CustomerCpfField draft={values} onChange={onChange} editing={editing} currentCpf={currentCpf} error={errors.cpf} />
      <div className="min-w-0 space-y-1.5"><Label htmlFor="customer-birth-date">Data de nascimento (opcional)</Label><Input id="customer-birth-date" type="date" max={today} value={values.birthDate} aria-invalid={Boolean(errors.birthDate)} aria-describedby={errors.birthDate ? "customer-birth-error" : undefined} onChange={e => onChange({ birthDate: e.target.value })} /><CustomerFieldError id="customer-birth-error" message={errors.birthDate} /></div>
      <div className="min-w-0 space-y-1.5"><Label htmlFor="customer-preferred">Barbeiro preferido (opcional)</Label><select id="customer-preferred" className="h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring md:text-sm" value={values.preferredProfessionalId} aria-invalid={Boolean(errors.preferredProfessionalId)} aria-describedby={errors.preferredProfessionalId ? "customer-preferred-error" : undefined} onChange={e => onChange({ preferredProfessionalId: e.target.value })}>
        <option value="">Sem preferência</option>
        {currentPreferred && !professionals.some(p => p.id === currentPreferred.id) && <option value={currentPreferred.id}>{currentPreferred.name} (indisponível para nova seleção)</option>}
        {professionals.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select><CustomerFieldError id="customer-preferred-error" message={errors.preferredProfessionalId} /></div>
      <div className={`${styles.wide} space-y-1.5`}><Label htmlFor="customer-notes">Observações (opcional)</Label><Textarea id="customer-notes" className={styles.textarea} maxLength={2000} rows={3} value={values.notes} aria-invalid={Boolean(errors.notes)} aria-describedby={errors.notes ? "customer-notes-error" : undefined} onChange={e => onChange({ notes: e.target.value })} /><CustomerFieldError id="customer-notes-error" message={errors.notes} /></div>
      <label htmlFor="customer-marketing" className={`${styles.wide} flex cursor-pointer items-start gap-3 rounded-md border border-border bg-muted/30 p-3`}>
        <input id="customer-marketing" type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" checked={values.marketingConsent} onChange={event => onChange({ marketingConsent: event.target.checked })} />
        <span className="space-y-1"><span className="block text-sm font-medium leading-snug">O cliente autorizou receber comunicações e promoções.</span><span className="block text-xs leading-relaxed text-muted-foreground">Marque somente após consentimento explícito. Não é obrigatório para o cadastro.</span></span>
      </label>
    </div>
  </details>
}
