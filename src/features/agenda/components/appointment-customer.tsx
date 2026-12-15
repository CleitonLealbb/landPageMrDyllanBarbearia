import { RegisterCustomer } from "./register-customer"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Choice, Field } from "@/features/checkout/components/fields"
import type { AgendaController } from "../controller"
import type { State } from "../types"

export function AppointmentCustomer({ state: s, controller: c }: { state: State; controller: AgendaController }) {
  const d = s.draft, [query, setQuery] = useState("")
  useEffect(() => { if (d.customerKind !== "REGISTERED") return; const timer = setTimeout(() => { void c.searchCustomers(query) }, 300); return () => clearTimeout(timer) }, [c, query, d.customerKind])
  const selected = s.customers.find(row => row.id === d.customerId)
  return <section aria-label="Cliente do atendimento" className="space-y-3 border-t border-border/60 pt-5"><h3 className="text-xs font-semibold">Cliente</h3>
    <div role="group" aria-label="Tipo de cliente" className="flex flex-wrap rounded-lg border border-border bg-muted/30 p-1">{(["WALK_IN", "REGISTERED"] as const).map(kind => <Button key={kind} type="button" size="sm" className="flex-1" variant={d.customerKind === kind ? "secondary" : "ghost"} aria-pressed={d.customerKind === kind} onClick={() => c.draft({ customerKind: kind, customerId: "", name: "", phone: "", email: "" })}>{kind === "WALK_IN" ? "Cliente sem cadastro" : "Cliente cadastrado"}</Button>)}</div>
    {d.customerKind === "REGISTERED" && !d.customerId && s.days[0]?.permissions.createCustomer && <RegisterCustomer controller={c} />}
    {d.customerKind === "WALK_IN" ? <><Field label="Nome para o atendimento" required maxLength={200} value={d.name} onChange={e => c.draft({ name: e.target.value })} /><Field label="Telefone (opcional)" type="tel" maxLength={40} value={d.phone ?? ""} onChange={e => c.draft({ phone: e.target.value })} /><p className="text-xs text-muted-foreground">Cliente sem cadastro. O nome identifica este atendimento na Agenda.</p></> : d.customerId ? <div className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 p-3"><div className="min-w-0"><p className="break-words text-sm font-medium">{selected?.name ?? d.name ?? "Cliente vinculado"}</p>{selected?.phoneMasked && <p className="text-xs text-muted-foreground">{selected.phoneMasked}</p>}</div><Button type="button" size="sm" variant="ghost" onClick={() => { setQuery(""); c.draft({ customerId: "", name: "" }) }}>Trocar cliente</Button></div> : <><Field label="Buscar cliente por nome ou telefone" placeholder="Digite pelo menos 3 caracteres" value={query} maxLength={100} onChange={e => setQuery(e.target.value)} /><p role="status" className="text-xs text-muted-foreground">{s.searching ? "Buscando clientes…" : query.trim().length >= 3 && !s.customers.length ? "Nenhum cliente encontrado." : "Até 20 resultados do seu estabelecimento."}</p><Choice label="Cliente encontrado" required value={d.customerId} onChange={e => { const row = s.customers.find(customer => customer.id === e.target.value); c.draft({ customerId: e.target.value, name: row?.name ?? "" }) }}><option value="">Selecione um cliente</option>{s.customers.map(row => <option key={row.id} value={row.id}>{row.name}{row.phoneMasked ? ` · ${row.phoneMasked}` : ""}</option>)}</Choice></>}
  </section>
}
