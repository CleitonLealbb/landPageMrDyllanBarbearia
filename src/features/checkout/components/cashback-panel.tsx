"use client"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Field } from "./fields"
import { amount, money } from "../helpers"
import { formatPaymentCents } from "../payment-draft"
import type { CheckoutController, CheckoutState } from "../controller"

export function CashbackPanel({ state, controller }: { state: CheckoutState; controller: CheckoutController }) {
  const [value, setValue] = useState(""), [inputError, setInputError] = useState("")
  const sale = state.sale, q = state.cashback
  useEffect(() => { void controller.loadCashback() }, [controller, sale?.id, sale?.version])
  if (!sale?.customerId) return <p className="text-xs text-muted-foreground">Vincule um cliente cadastrado para conferir o cashback.</p>
  if (!sale.cashbackEnabled || state.editing) return null
  const date = (iso: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: state.data!.timezone, dateStyle: "short" }).format(new Date(iso))
  if (sale.status === "PAID" && sale.cashbackSettlement) return <section aria-label="Cashback confirmado" className="space-y-1 rounded-lg border p-3 text-xs"><p>Cashback utilizado: {money(sale.cashbackSettlement.usedCents)}</p><p>Crédito concedido: {money(sale.cashbackSettlement.grantedCents)}{sale.cashbackSettlement.grantedCents > 0 && sale.cashbackSettlement.snapshot.expiresAt ? ` — válido até ${date(sale.cashbackSettlement.snapshot.expiresAt)}` : ""}</p>{sale.cashbackSettlement.recoveredCents > 0 && <p>Recuperação compensada com cashback: {money(sale.cashbackSettlement.recoveredCents)}</p>}</section>
  if (sale.status !== "PENDING") return null
  const locked = state.busy || state.retry || state.cashbackBusy
  return <section aria-label="Cashback" aria-busy={!!state.cashbackBusy} className="space-y-3 rounded-lg border bg-muted/20 p-3 text-xs">
    <h3 className="font-semibold">Cashback</h3>
    {q && <dl className="space-y-1"><div>Saldo disponível: {money(q.availableCents)}</div>{q.nextExpiry && <div>Próximo vencimento: {date(q.nextExpiry)}</div>}<div>Base elegível para uso: {money(q.usageBaseCents)}</div><div>Máximo permitido: {money(q.maximumUseCents)}</div><div>Cashback utilizado (previsão): {money(q.usedCents)}</div><div>Saldo restante estimado: {money(q.estimatedBalanceCents)}</div><div>Valor restante a pagar: {money(q.remainingCents)}</div><div>Cashback previsto após pagamento: {money(q.grantedCents)}</div></dl>}
    <p className="text-muted-foreground">A parte paga com cashback não gera novo cashback. Os valores são uma previsão; o servidor revalidará saldo, validade e política na confirmação.</p>
    {q && <><Field label="Cashback a utilizar (R$)" inputMode="decimal" value={value} disabled={locked} onChange={e => { setValue(e.target.value); setInputError("") }} /><div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant="outline" disabled={locked || q.maximumUseCents === 0} onClick={() => { setInputError(""); setValue(formatPaymentCents(q.maximumUseCents)); void controller.loadCashback(q.maximumUseCents) }}>Usar cashback</Button><Button type="button" size="sm" variant="outline" disabled={locked || !value} onClick={() => { try { const cents = amount(value); if (cents > q.maximumUseCents) throw new Error("Valor acima do máximo permitido."); setInputError(""); void controller.loadCashback(cents) } catch (e) { setInputError(e instanceof Error ? e.message : "Confira o valor.") } }}>Aplicar valor</Button><Button type="button" size="sm" variant="ghost" disabled={locked} onClick={() => { setInputError(""); setValue(""); void controller.loadCashback(0) }}>Não usar</Button></div></>}
    {(inputError || state.cashbackError) && <p role="alert" className="text-destructive">{inputError || state.cashbackError}</p>}
    <Button type="button" variant="link" size="sm" disabled={locked} onClick={() => { void controller.loadCashback(0) }}>{state.cashbackBusy ? "Conferindo cashback…" : "Atualizar saldo e conferir cashback"}</Button>
  </section>
}
