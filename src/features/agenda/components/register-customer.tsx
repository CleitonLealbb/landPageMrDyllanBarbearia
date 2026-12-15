import { useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Field } from "@/features/checkout/components/fields"
import { customerRequest } from "@/features/customers/api"
import type { CustomerProfile } from "@/features/customers/types"
import type { AgendaController } from "../controller"

export function RegisterCustomer({ controller }: { controller: AgendaController }) {
  const [open, setOpen] = useState(false), [name, setName] = useState(""), [phone, setPhone] = useState(""), [email, setEmail] = useState("")
  const [error, setError] = useState<string | null>(null), [saving, setSaving] = useState(false)
  const writing = useRef(false), intent = useRef<{ signature: string; key: string } | null>(null)
  if (!open) return <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>Cadastrar cliente</Button>
  const save = async () => {
    if (writing.current || !name.trim() || !phone.trim()) return
    writing.current = true; setSaving(true); setError(null)
    const scope = controller.customerCreationScope(), payload = { name: name.trim(), phone: phone.trim(), email: email.trim() }
    const signature = JSON.stringify(payload)
    if (intent.current?.signature !== signature) intent.current = { signature, key: crypto.randomUUID() }
    try {
      const customer = await customerRequest<CustomerProfile>("", { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": intent.current.key }, body: signature })
      controller.selectCreatedCustomer(scope, { id: customer.id, name: customer.name, phone: customer.phone })
      setOpen(false); intent.current = null
    } catch (error) { setError(error instanceof Error ? error.message : "Não foi possível cadastrar o cliente.") }
    finally { writing.current = false; setSaving(false) }
  }
  return <section aria-label="Cadastrar cliente durante atendimento" className="space-y-3 rounded-lg border border-border p-3">
    <p className="text-xs text-muted-foreground">Cadastro na barbearia, sem criar conta de acesso. A data de cadastro é registrada automaticamente.</p>
    <fieldset disabled={saving} className="space-y-2"><legend className="sr-only">Dados do novo cliente</legend>
      <Field label="Nome do novo cliente" value={name} maxLength={200} onChange={e => setName(e.target.value)} />
      <Field label="Telefone com DDD" type="tel" value={phone} maxLength={40} onChange={e => setPhone(e.target.value)} />
      <Field label="E-mail (opcional)" type="email" value={email} maxLength={254} onChange={e => setEmail(e.target.value)} />
    </fieldset>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    <div className="flex gap-2"><Button type="button" size="sm" disabled={saving || !name.trim() || !phone.trim()} onClick={() => { void save() }}>{saving ? "Cadastrando..." : "Cadastrar e selecionar"}</Button><Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => setOpen(false)}>Voltar</Button></div>
  </section>
}
