"use client"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { usageSummary } from "../policy-form"
import type { FormProps } from "./policy-fields"
import type { CatalogItem } from "./policy-simulation"

const key = (i: { kind: string; catalogId: string }) => `${i.kind}:${i.catalogId}`
const searchable = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR")
export function PolicyUsage(props: FormProps & { catalog: CatalogItem[] }) {
  const [servicesQuery, setServicesQuery] = useState(""), [productsQuery, setProductsQuery] = useState("")
  const groups = [{ id: "services", name: "Serviços", product: false, query: servicesQuery, setQuery: setServicesQuery }, { id: "products", name: "Produtos", product: true, query: productsQuery, setQuery: setProductsQuery }]
  function toggle(item: CatalogItem, checked: boolean) {
    const target = { kind: item.kind, catalogId: item.id }
    props.change("usageTargets", checked ? [...props.form.usageTargets.filter(t => key(t) !== key(target)), target] : props.form.usageTargets.filter(t => key(t) !== key(target)))
  }
  return <section aria-labelledby="benefits-usage" className="space-y-4 border-t pt-5"><div><h2 id="benefits-usage" className="font-semibold">Abrangência de utilização</h2><p className="text-sm text-muted-foreground">Define onde o crédito poderá ser usado no Checkout na Fase 2. Não altera os itens elegíveis para gerar cashback.</p></div>
    <Label htmlFor="benefits-usage-mode">Onde o crédito poderá ser utilizado</Label>
    <select id="benefits-usage-mode" value={props.form.usageMode} disabled={props.busy} onChange={e => props.change("usageMode", e.target.value as typeof props.form.usageMode)} onBlur={() => props.blur("usageMode")} aria-invalid={!!props.errors.usageMode} aria-describedby={props.errors.usageMode ? "benefits-usage-error" : undefined} className="h-10 w-full rounded-md border bg-background px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {props.form.usageMode === "LEGACY" && <option value="LEGACY" disabled>Regra histórica compartilhada — configure a nova utilização</option>}
      <option value="ALL">Todos os produtos e serviços</option><option value="SERVICES">Somente serviços</option><option value="PRODUCTS">Somente produtos</option><option value="SELECTED">Produtos e serviços selecionados</option>
    </select>
    {props.errors.usageMode && <p id="benefits-usage-error" className="text-xs text-destructive">{props.errors.usageMode}</p>}
    <p className="text-sm text-muted-foreground">{usageSummary(props.form)}</p>
    {props.form.usageMode === "SELECTED" && <fieldset className="space-y-4 rounded-lg border p-4" aria-describedby={props.errors.usageTargets ? "benefits-permitted-error" : undefined}><legend className="px-1 font-medium">Itens permitidos</legend><p className="text-sm">{props.form.usageTargets.length} {props.form.usageTargets.length === 1 ? "item selecionado" : "itens selecionados"}</p>
      {props.errors.usageTargets && <p id="benefits-permitted-error" className="text-xs text-destructive">{props.errors.usageTargets}</p>}
      <div className="grid gap-4 md:grid-cols-2">{groups.map(g => {
        const rows = props.catalog.filter(i => (i.kind === "PRODUCT") === g.product && searchable(`${i.sku ?? ""} ${i.name}`).includes(searchable(g.query)))
        return <div key={g.id} className="space-y-2"><h3 className="text-sm font-medium">{g.name}</h3><Input type="search" aria-label={`Pesquisar ${g.name.toLowerCase()} permitidos`} value={g.query} disabled={props.busy} onChange={e => g.setQuery(e.target.value)} placeholder="Pesquisar por nome ou código" /><div className="max-h-56 space-y-2 overflow-y-auto rounded-md border p-2">{!rows.length && <p className="text-xs text-muted-foreground">Nenhum item encontrado.</p>}{rows.map(i => <label key={`${i.kind}:${i.id}`} className="flex cursor-pointer items-start gap-2 rounded-md p-2 hover:bg-muted/50"><input type="checkbox" className="mt-1 size-4 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" disabled={props.busy} checked={props.form.usageTargets.some(t => key(t) === `${i.kind}:${i.id}`)} onChange={event => toggle(i, event.target.checked)} aria-label={`Permitir cashback em ${i.name}`} /><span className="min-w-0 text-sm"><span className="block break-words">{i.sku ? `${i.sku} · ` : ""}{i.name}</span><span className="text-xs text-muted-foreground">{i.kind === "PRODUCT" ? "Produto" : i.kind === "PACKAGE" ? "Combo/pacote" : "Serviço"}</span></span></label>)}</div></div>
      })}</div>
      <ul className="space-y-1">{props.form.usageTargets.map(t => { const row = props.catalog.find(i => `${i.kind}:${i.id}` === key(t)); return <li key={key(t)} className="flex items-center justify-between gap-2 text-sm"><span>{row?.name ?? "Item indisponível no catálogo atual"}</span><Button size="sm" variant="ghost" disabled={props.busy} onClick={() => props.change("usageTargets", props.form.usageTargets.filter(i => key(i) !== key(t)))} aria-label={`Remover ${row?.name ?? "item indisponível"} dos itens permitidos`}>Remover</Button></li> })}</ul>
    </fieldset>}
  </section>
}
