"use client"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { Field, FormErrors, PolicyForm } from "../policy-form"
export type FormProps = { form: PolicyForm; errors: FormErrors; busy: boolean; change: <K extends Field>(key: K, value: PolicyForm[K]) => void; blur: (key: Field) => void }
export function PolicyField({ name, label, placeholder, ...props }: FormProps & { name: Field; label: string; placeholder?: string }) {
  const id = `benefits-${name}`, error = props.errors[name]
  return <div className="space-y-2"><Label htmlFor={id}>{label}</Label><Input id={id} inputMode={name === "reason" ? "text" : name === "days" ? "numeric" : "decimal"} value={String(props.form[name])} placeholder={placeholder} disabled={props.busy} maxLength={name === "reason" ? 500 : 30} aria-required={name === "reason" || undefined} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} onChange={e => props.change(name, e.target.value)} onBlur={() => props.blur(name)} />{error && <p id={`${id}-error`} className="text-xs text-destructive">{error}</p>}</div>
}
export function PolicyConfiguration(props: FormProps) {
  return <section aria-labelledby="benefits-configuration" className="space-y-4"><div><h2 id="benefits-configuration" className="font-semibold">Configuração</h2><p className="text-sm text-muted-foreground">Defina as condições do programa. Alterações salvas criam revisões imutáveis.</p></div><div className="grid gap-4 sm:grid-cols-2">
    <PolicyField {...props} name="percent" label="Cashback (%)" /><PolicyField {...props} name="cap" label="Utilização máxima (%)" />
    <PolicyField {...props} name="minimum" label="Compra mínima elegível para gerar cashback (R$)" /><PolicyField {...props} name="days" label="Validade do crédito (dias)" />
    <PolicyField {...props} name="reason" label="Motivo da configuração *" placeholder="Ex.: configuração inicial do programa de cashback" />
  </div><p className="text-xs text-muted-foreground">A validade começa na data e hora de cada concessão. Novas políticas não alteram a validade de créditos anteriores. O motivo é obrigatório para salvar ou publicar, mas não para simular.</p></section>
}
