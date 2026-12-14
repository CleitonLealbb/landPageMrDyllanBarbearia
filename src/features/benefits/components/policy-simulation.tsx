"use client"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { money, decimalUnits, type Simulation } from "../api"
import { PolicyField, type FormProps } from "./policy-fields"
import { validityText } from "../policy-form"
export type CatalogItem = { id: string; name: string; sku?: string; kind: "SERVICE" | "PACKAGE" | "PRODUCT" }
export function PolicySimulation(props: FormProps & { catalog: CatalogItem[]; result: Simulation | null; error: string; onPreview: () => void }) {
  return <section aria-labelledby="benefits-simulation" className="space-y-4 rounded-lg border bg-muted/30 p-4"><div><h2 id="benefits-simulation" className="font-semibold">Simulação informativa</h2><p className="text-xs text-muted-foreground">Exemplo hipotético, sem concessão de crédito ou cotação de venda.</p></div>
    <div className="space-y-2"><Label htmlFor="benefits-item">Item da simulação</Label><select id="benefits-item" disabled={props.busy} value={props.form.item} aria-invalid={!!props.errors.item} aria-describedby={props.errors.item ? "benefits-item-error" : undefined} className="h-10 w-full rounded-md border bg-background px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onChange={e => props.change("item", e.target.value)} onBlur={() => props.blur("item")}><option value="">Exemplo elegível da abrangência</option>{props.catalog.map(i => <option key={`${i.kind}:${i.id}`} value={`${i.kind}:${i.id}`}>{i.name}</option>)}</select>{props.errors.item && <p id="benefits-item-error" className="text-xs text-destructive">{props.errors.item}</p>}</div>
    <div className="grid gap-4 sm:grid-cols-2"><PolicyField {...props} name="example" label="Valor da simulação (R$)" /><PolicyField {...props} name="available" label="Saldo anterior da simulação (R$)" /></div>
    <p className="text-xs text-muted-foreground">O percentual limita a parte da compra elegível que pode ser paga com cashback, não a porcentagem do saldo disponível. O uso nunca ultrapassa o saldo nem o total restante da compra e não gera troco.</p>
    <Button variant="outline" disabled={props.busy} onClick={props.onPreview}>Simular configuração</Button>
    {props.error && <p role="alert" className="text-sm text-destructive">{props.error}</p>}
    {props.result && <div role="status" className="space-y-2 text-sm"><p>Nesta venda de {money(decimalUnits(props.form.example) ?? 0)}, o cliente receberá {money(props.result.cashbackCents)} e poderá utilizar até {money(props.result.maximumUseCents)} do saldo anterior.</p><p>{validityText(props.result.validity)}</p><p>{props.result.itemPermissions.every(i => i.usageAllowed) ? "O item simulado aceita utilização de cashback." : "O item simulado não aceita utilização de cashback."} Consumo real disponível somente na Fase 2.</p><p className="text-xs text-muted-foreground">Base de geração: {money(props.result.generationEligibleCents)}. Base permitida para utilização: {money(props.result.usageEligibleCents)}.</p>{props.result.usageRule === "LEGACY_SHARED" && <p className="text-xs text-muted-foreground">Revisão histórica: a regra original de geração e utilização permanece compartilhada.</p>}{props.result.warnings.map(w => <p key={w} className="text-muted-foreground">{w}</p>)}</div>}
  </section>
}
