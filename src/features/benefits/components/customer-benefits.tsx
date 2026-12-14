"use client"
import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { benefitRequest, BenefitIntentKeys, decimalUnits, money, mutation, type StatementResponse } from "../api"

export function CustomerBenefits({ customerId }: { customerId: string }) {
  return <BenefitsForCustomer key={customerId} customerId={customerId} />
}
function BenefitsForCustomer({ customerId }: { customerId: string }) {
  const [data, setData] = useState<StatementResponse | null>(null), [page, setPage] = useState(1), [error, setError] = useState(""), [notice, setNotice] = useState("")
  const [open, setOpen] = useState(false), [amount, setAmount] = useState(""), [days, setDays] = useState("90"), [reason, setReason] = useState(""), [busy, setBusy] = useState(false)
  const keys = useRef(new BenefitIntentKeys()), sending = useRef(false), live = useRef(true)
  const endpoint = `/customers/${encodeURIComponent(customerId)}/benefits`
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  useEffect(() => {
    let active = true
    benefitRequest<StatementResponse>(`${endpoint}?page=${page}`).then(value => { if (active) { setData(value); setError("") } }).catch(e => { if (active) setError(e.message) })
    return () => { active = false }
  }, [endpoint, page])
  async function grant() {
    if (sending.current) return
    const amountCents = decimalUnits(amount), validityDays = Number(days)
    if (amountCents === null || amountCents <= 0 || !Number.isInteger(validityDays) || validityDays < 1 || validityDays > 3650 || !reason.trim()) { setError("Informe valor positivo, validade entre 1 e 3650 dias e motivo."); return }
    sending.current = true; setBusy(true); setError(""); setNotice("")
    const body = { amountCents, validityDays, reason: reason.trim() }
    try {
      await benefitRequest(`${endpoint}/grants`, mutation(keys.current.forIntent("grant", body), body))
      if (!live.current) return
      setOpen(false); setAmount(""); setReason(""); keys.current = new BenefitIntentKeys(); setNotice("Cashback concedido. Nenhum pagamento, caixa ou comissão foi alterado.")
      const value = await benefitRequest<StatementResponse>(`${endpoint}?page=${page}`)
      if (live.current) setData(value)
    } catch (e) { if (live.current) setError(e instanceof Error ? e.message : "Concessão indisponível.") }
    finally { sending.current = false; if (live.current) setBusy(false) }
  }
  const date = (iso: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: data?.timezone ?? "UTC" }).format(new Date(iso))
  return <section aria-label="Benefícios do cliente" className="space-y-4 rounded-lg border border-border p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">Benefícios do cliente</h4>{data?.canGrant && <Button variant="outline" onClick={() => { setError(""); setDays(String(data.defaultValidityDays)); setOpen(true) }}>Conceder benefício</Button>}</div>
    {data && data.pendingRecoveryCents > 0 && <p className="text-xs text-muted-foreground">Recuperação pendente: {money(data.pendingRecoveryCents)}. Compensação somente com cashback futuro, sem cobrança em dinheiro.</p>}
    <p className="text-xs text-muted-foreground">Cashback promocional. Utilização e geração no Checkout são confirmadas somente com o pagamento.</p>
    {error && !open && <p role="alert" className="text-sm text-destructive">{error}</p>}{notice && <p role="status" className="text-sm">{notice}</p>}
    {!data ? error ? <Button variant="outline" onClick={() => { benefitRequest<StatementResponse>(`${endpoint}?page=${page}`).then(setData).catch(e => setError(e.message)) }}>Tentar novamente</Button> : <p role="status">Carregando benefícios...</p> : <>
      <dl className="grid gap-3 sm:grid-cols-3"><div><dt className="text-xs text-muted-foreground">Disponível</dt><dd className="font-semibold text-primary">{money(data.availableCents)}</dd></div><div><dt className="text-xs text-muted-foreground">Pendente de pagamento</dt><dd>{money(data.pendingCents)}</dd></div><div><dt className="text-xs text-muted-foreground">Vencido, aguardando lançamento</dt><dd>{money(data.expiredAwaitingPostingCents)}</dd></div></dl>
      {!!data.expiring.length && <p className="text-sm text-muted-foreground">Próximos vencimentos: {data.expiring.map(e => `${money(e.amountCents)} em ${date(e.expiresAt)}`).join("; ")}</p>}
      <h5 className="text-sm font-medium">Extrato de cashback</h5>
      {!data.items.length ? <p className="text-sm text-muted-foreground">Nenhum lançamento nesta página.</p> : <ul className="divide-y">{data.items.map(e => <li key={e.id} className="space-y-1 py-3 text-sm"><div className="flex items-center justify-between gap-3"><span>{({ GRANT: "Crédito concedido", EXPIRATION: "Vencimento", REDEMPTION: "Utilização no Checkout", REVOKE: "Estorno da concessão" })[e.kind]} · {date(e.createdAt)}</span><strong>{e.kind === "GRANT" ? "+" : "−"} {money(e.amountCents)}</strong></div><p className="text-xs text-muted-foreground">Validade: {date(e.expiresAt)}</p>{"reason" in e && <p className="text-xs text-muted-foreground">{e.reason}</p>}</li>)}</ul>}
      <div className="flex items-center gap-2"><Button variant="outline" disabled={page === 1 || busy} onClick={() => setPage(p => p - 1)}>Anterior</Button><span className="text-xs">Página {data.page}</span><Button variant="outline" disabled={!data.hasMore || busy} onClick={() => setPage(p => p + 1)}>Próxima</Button></div>
    </>}
    <Dialog open={open} onOpenChange={value => { if (!sending.current) setOpen(value) }}><DialogContent closeDisabled={busy} className="max-h-[90dvh] overflow-y-auto sm:max-w-md" onInteractOutside={e => { if (busy) e.preventDefault() }} onEscapeKeyDown={e => { if (busy) e.preventDefault() }}>
      <DialogHeader><DialogTitle>Conceder cashback promocional</DialogTitle><DialogDescription>Concessão interna pelo proprietário, sem pagamento. O motivo e a validade serão preservados na auditoria.</DialogDescription></DialogHeader>
      <form id="cashback-grant" onSubmit={e => { e.preventDefault(); void grant() }} className="space-y-4">
        <Label className="block space-y-2">Valor (R$)<Input autoFocus inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} disabled={busy} required /></Label>
        <Label className="block space-y-2">Validade (dias)<Input type="number" min={1} max={3650} value={days} onChange={e => setDays(e.target.value)} disabled={busy} required /></Label>
        <Label className="block space-y-2">Motivo obrigatório<Input value={reason} maxLength={500} onChange={e => setReason(e.target.value)} disabled={busy} required /></Label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </form>
      <DialogFooter><Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>Cancelar</Button><Button type="submit" form="cashback-grant" disabled={busy}>{busy ? "Concedendo..." : "Confirmar concessão"}</Button></DialogFooter>
    </DialogContent></Dialog>
  </section>
}
