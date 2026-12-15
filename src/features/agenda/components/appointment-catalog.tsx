import { useState } from "react"
import { Check, Clock3, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { AgendaController } from "../controller"
import type { State } from "../types"
import { money } from "../helpers"

export function appointmentCatalog(state: State) {
  const data = state.days[0]
  return data ? [
    ...data.services.map(row => ({ ...row, kind: "SERVICE" as const, category: row.category?.name ?? "Sem categoria", categoryKey: row.category?.id ?? "uncategorized" })),
    ...data.packages.map(row => ({ ...row, kind: "PACKAGE" as const, category: "Combo", categoryKey: "packages" })),
  ] : []
}
export function AppointmentCatalog({ state: s, controller: c }: { state: State; controller: AgendaController }) {
  const [query, setQuery] = useState(""), [category, setCategory] = useState("all")
  const catalog = appointmentCatalog(s).filter(row => row.professionalIds.includes(s.draft.professionalId))
  const categories = [...new Map(catalog.map(row => [row.categoryKey, row.category])).entries()]
  const term = query.normalize("NFKC").trim().toLocaleLowerCase("pt-BR")
  const visible = catalog.filter(row => (category === "all" || row.categoryKey === category) && row.name.toLocaleLowerCase("pt-BR").includes(term))
  return <section aria-label="Serviços e combos" className="space-y-3 border-t border-border/60 pt-5">
    <div className="flex items-center justify-between gap-3"><h3 className="text-xs font-semibold uppercase tracking-wide">Serviços e combos</h3><span className="text-xs text-muted-foreground">{s.draft.items.reduce((n, item) => n + item.quantity, 0)} selecionado(s)</span></div>
    <div className="relative"><Search aria-hidden="true" className="absolute left-3 top-3 size-4 text-muted-foreground" /><Input aria-label="Buscar serviços e combos" placeholder="Buscar serviços e combos" className="pl-9" value={query} onChange={e => setQuery(e.target.value)} /></div>
    <div role="group" aria-label="Categorias do catálogo" className="flex flex-wrap gap-1"><Button type="button" size="sm" variant={category === "all" ? "secondary" : "ghost"} aria-pressed={category === "all"} onClick={() => setCategory("all")}>Todos</Button>{categories.map(([key, name]) => <Button key={key} type="button" size="sm" variant={category === key ? "secondary" : "ghost"} aria-pressed={category === key} onClick={() => setCategory(key)}>{name}</Button>)}</div>
    <p role="status" className="text-xs text-muted-foreground">{visible.length} opções habilitadas para o profissional</p>
    <div className="space-y-2">{visible.map(item => { const selected = s.draft.items.some(line => line.kind === item.kind && line.catalogId === item.id)
      return <article key={`${item.kind}:${item.id}`} className={`flex min-w-0 items-center justify-between gap-3 rounded-xl border p-3 ${selected ? "border-primary/40 bg-primary/10" : "border-border/60 bg-card"}`}><div className="min-w-0"><h4 className="break-words text-sm font-semibold">{item.name}</h4><p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground"><span>{item.kind === "PACKAGE" ? "Combo" : "Serviço"}{item.kind === "SERVICE" ? ` · ${item.category}` : ""}</span><span className="inline-flex items-center gap-1"><Clock3 aria-hidden="true" className="size-3" />{item.durationMinutes} min</span><span>{money(item.priceCents)}</span></p>{"components" in item && <p className="mt-1 text-xs text-muted-foreground">{item.components.map(component => component.name).join(" + ")}</p>}</div><Button type="button" size="sm" variant={selected ? "secondary" : "outline"} disabled={c.locked() || !selected && s.draft.items.length >= 50} aria-label={`${selected ? "Remover" : "Adicionar"} ${item.name}`} onClick={() => { if (selected) c.draft({ items: s.draft.items.filter(line => line.kind !== item.kind || line.catalogId !== item.id) }); else c.addItem(item.kind, item.id) }}>{selected && <Check aria-hidden="true" />}{selected ? "Incluído" : "+ Adicionar"}</Button></article>
    })}</div>{!visible.length && <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">{catalog.length ? "Nenhum resultado para esta busca ou categoria." : "Nenhum serviço ou combo ativo habilitado para este profissional."}</p>}
  </section>
}
