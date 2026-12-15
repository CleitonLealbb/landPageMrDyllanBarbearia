"use client"
import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogFooter, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel } from "@/components/ui/alert-dialog"
import { benefitRequest, BenefitIntentKeys, decimalText, decimalUnits, mutation, type PolicyResponse, type Simulation } from "../api"
import { fieldLabels, initialRevision, policySummary, revisionForm, simulationFingerprint, suggestedForm, validateForm, visibleErrors, type Field, type PolicyForm, type Revision } from "../policy-form"
import { PolicyConfiguration } from "./policy-fields"
import { PolicySimulation } from "./policy-simulation"
import { PolicyUsage } from "./policy-usage"
import type { PolicyInput } from "@/lib/benefits/validation"

const endpoint = "/benefits/cashback/policies"
export function CashbackSettings() {
  const [data, setData] = useState<PolicyResponse | null>(null), [form, setForm] = useState(suggestedForm)
  const [pageError, setPageError] = useState(""), [simulationError, setSimulationError] = useState(""), [notice, setNotice] = useState("")
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({}), [saveAttempted, setSaveAttempted] = useState(false), [previewAttempted, setPreviewAttempted] = useState(false)
  const [simulation, setSimulation] = useState<Simulation | null>(null), [simulatedFingerprint, setSimulatedFingerprint] = useState("")
  const [saved, setSaved] = useState<{ id: string; hash: string } | null>(null), [confirmation, setConfirmation] = useState<{ payload: PolicyInput; id?: string } | null>(null)
  const [busy, setBusy] = useState(false), sending = useRef(false), keys = useRef(new BenefitIntentKeys())
  function apply(p: Revision | null) {
    const next = p ? revisionForm(p) : suggestedForm()
    setForm(next); setSaved(p && !p.publishedAt ? { id: p.id, hash: JSON.stringify(validateForm(next, "save").payload) } : null)
    setTouched({}); setSaveAttempted(false); setPreviewAttempted(false); setSimulation(null); setPageError(""); setSimulationError("")
  }
  useEffect(() => {
    let live = true
    benefitRequest<PolicyResponse>(endpoint).then(value => { if (live) { setData(value); apply(initialRevision(value)) } }).catch(e => { if (live) setPageError(e.message) })
    return () => { live = false }
  }, [])
  const saveValidation = validateForm(form, "save"), previewValidation = validateForm(form, "preview")
  const fieldErrors = visibleErrors({ ...previewValidation.errors, ...saveValidation.errors }, touched, saveAttempted || previewAttempted)
  if (!saveAttempted && !touched.reason) delete fieldErrors.reason
  const fingerprint = simulationFingerprint(form)
  const catalog = data ? [...data.catalog.services.map(i => ({ ...i, kind: "SERVICE" as const })), ...data.catalog.packages.map(i => ({ ...i, kind: "PACKAGE" as const })), ...data.catalog.products.map(i => ({ ...i, kind: "PRODUCT" as const }))] : []
  function change<K extends Field>(key: K, value: PolicyForm[K]) { setForm(prev => ({ ...prev, [key]: value, ...(key === "scope" ? { targets: [], item: "" } : {}) })); setNotice("") }
  const blur = (key: Field) => setTouched(prev => ({ ...prev, [key]: true }))
  async function run(work: () => Promise<void>, kind: "page" | "simulation" = "page") {
    if (sending.current) return
    sending.current = true; setBusy(true); setNotice("")
    if (kind === "simulation") setSimulationError(""); else setPageError("")
    try { await work() } catch (e) { const message = e instanceof Error ? e.message : "Operação indisponível."; if (kind === "simulation") setSimulationError(message); else setPageError(message) }
    finally { sending.current = false; setBusy(false) }
  }
  async function reload() { const value = await benefitRequest<PolicyResponse>(endpoint); setData(value); return value }
  async function preview() {
    setPreviewAttempted(true); setSaveAttempted(false); setPageError(""); setSimulation(null); setSimulationError("")
    if (!previewValidation.valid) { setSimulationError(`Confira: ${Object.keys(previewValidation.errors).map(k => fieldLabels[k as Field]).join(", ")}.`); return }
    await run(async () => {
      const item = catalog.find(i => `${i.kind}:${i.id}` === form.item)
      const result = await benefitRequest<Simulation>("/benefits/cashback/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ policy: previewValidation.payload, lines: item ? [{ kind: item.kind, catalogId: item.id, amountCents: decimalUnits(form.example) }] : [], availableCents: decimalUnits(form.available), ...(!item ? { hypothesis: { kind: form.scope === "PRODUCTS" ? "PRODUCT" : "SERVICE", amountCents: decimalUnits(form.example) } } : {}) }) })
      setSimulation(result); setSimulatedFingerprint(fingerprint)
    }, "simulation")
  }
  function canSave() {
    setSaveAttempted(true); setPageError("")
    if (!saveValidation.valid) return false
    if (simulatedFingerprint !== fingerprint) { setPageError("Simule a configuração atual antes de salvar ou publicar."); return false }
    return true
  }
  async function persist(publish: boolean, candidate: { payload: PolicyInput; id?: string } = { payload: saveValidation.payload }) {
    await run(async () => {
      const payload = candidate.payload, hash = JSON.stringify(payload)
      let id = candidate.id ?? (saved?.hash === hash ? saved.id : null)
      if (!id) { const draft = await benefitRequest<Revision>(endpoint, mutation(keys.current.forIntent("draft", payload), payload)); id = draft.id; setSaved({ id, hash }) }
      if (publish) {
        const body = { expectedPublishedRevision: data?.current?.revision ?? 0 }
        await benefitRequest(`${endpoint}/${encodeURIComponent(id)}/publish`, mutation(keys.current.forIntent(`publish:${id}`, body), body))
        const value = await reload(); setConfirmation(null); apply(value.current); setNotice("Política publicada. Vendas antigas permanecem inalteradas.")
      } else { await reload(); setNotice("Rascunho salvo no servidor. Ainda não está em vigor.") }
    })
  }
  if (!data) return <div className="space-y-3">{pageError ? <><p role="alert">{pageError}</p><Button disabled={busy} onClick={() => run(async () => { const value = await reload(); apply(initialRevision(value)) })}>Tentar novamente</Button></> : <p role="status">Carregando políticas...</p>}</div>
  return <div className="space-y-6">
    <p className="text-sm text-muted-foreground">Configure o cashback, confira uma simulação e salve como rascunho ou confirme a publicação.</p>
    <p className="rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">Configuração, extrato e concessões internas preservados. Geração automática e utilização no Checkout exigem cliente cadastrado, política independente e pagamento confirmado.</p>
    <p className="text-sm">{saved ? "Continuando rascunho salvo no servidor." : data.current ? `Configuração publicada: revisão ${data.current.revision}. Alterações ainda não salvas.` : "Nenhuma política ou rascunho salvo. Os valores abaixo são apenas sugestões."}</p>
    {saveAttempted && !saveValidation.valid && <p role="alert" className="text-sm text-destructive">Corrija os campos: {Object.keys(saveValidation.errors).map(k => fieldLabels[k as Field]).join(", ")}.</p>}
    {pageError && !confirmation && <p role="alert" className="text-sm text-destructive">{pageError}</p>}{notice && <p role="status" className="text-sm">{notice}</p>}
    <Card><CardContent className="space-y-6 p-4 sm:p-6">
      <PolicyConfiguration form={form} errors={fieldErrors} busy={busy} change={change} blur={blur} />
      <PolicyUsage form={form} errors={fieldErrors} busy={busy} change={change} blur={blur} catalog={catalog} />
      <section aria-label="Resumo da política" className="rounded-lg border bg-muted/30 p-4 text-sm">{policySummary(form)}</section>
      <section aria-labelledby="benefits-eligibility" className="space-y-3 border-t pt-5"><h2 id="benefits-eligibility" className="font-semibold">Elegibilidade de geração</h2><p className="text-xs text-muted-foreground">Sem inclusões, valem os itens da abrangência menos as exclusões. Com inclusões, somente os itens incluídos são elegíveis.</p><details><summary className="cursor-pointer text-sm">Personalizar geração de cashback</summary><label className="mt-3 block space-y-2 text-sm">Abrangência para gerar cashback<select disabled={busy} value={form.scope} className="h-10 w-full rounded-md border bg-background px-3" onChange={e => change("scope", e.target.value as PolicyForm["scope"])}><option value="BOTH">Serviços e produtos</option><option value="SERVICES">Somente serviços e combos</option><option value="PRODUCTS">Somente produtos</option></select></label><div className="mt-3 max-h-64 space-y-2 overflow-y-auto">{catalog.filter(i => form.scope === "BOTH" || (form.scope === "PRODUCTS") === (i.kind === "PRODUCT")).map(i => <label key={`${i.kind}:${i.id}`} className="flex items-center justify-between gap-3 text-sm"><span>{i.name}</span><select aria-label={`Elegibilidade de ${i.name}`} disabled={busy} className="rounded-md border bg-background p-2" value={form.targets.find(t => t.kind === i.kind && t.catalogId === i.id)?.mode ?? ""} onChange={e => change("targets", [...form.targets.filter(t => !(t.kind === i.kind && t.catalogId === i.id)), ...(e.target.value ? [{ kind: i.kind, catalogId: i.id, mode: e.target.value as "INCLUDE" | "EXCLUDE" }] : [])])}><option value="">Padrão</option><option value="INCLUDE">Incluir</option><option value="EXCLUDE">Excluir</option></select></label>)}</div></details></section>
      <PolicySimulation form={form} errors={fieldErrors} busy={busy} change={change} blur={blur} catalog={catalog} result={simulatedFingerprint === fingerprint ? simulation : null} error={simulationError} onPreview={preview} />
      {saved && <p className="text-xs text-muted-foreground">O rascunho permanece no histórico. Se a publicação falhar, a mesma revisão poderá ser retomada.</p>}
      <div className="flex flex-wrap gap-3 border-t pt-4"><Button variant="outline" disabled={busy} onClick={() => { if (canSave()) void persist(false) }}>Salvar rascunho</Button><Button disabled={busy} onClick={() => { if (canSave()) setConfirmation({ payload: saveValidation.payload }) }}>{busy ? "Processando..." : "Publicar configuração"}</Button></div>
    </CardContent></Card>
    <details><summary className="cursor-pointer font-medium">Histórico de políticas</summary><ul className="mt-3 space-y-3">{data.revisions.map(p => <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"><span>Revisão {p.revision} · {p.publishedAt ? "Publicada" : "Rascunho"} · {decimalText(p.basisPoints)}%</span><Button variant="outline" disabled={busy} onClick={() => { apply(p); setNotice(p.publishedAt ? "Configuração carregada para criar uma nova revisão." : "Rascunho salvo carregado.") }}>{p.publishedAt ? "Criar nova alteração" : "Continuar rascunho"}</Button>{!p.publishedAt && <Button variant="secondary" disabled={busy} onClick={() => { const validated = validateForm(revisionForm(p), "save"); if (validated.valid) setConfirmation({ payload: validated.payload, id: p.id }); else setPageError(`Configure os campos antes de publicar: ${Object.keys(validated.errors).map(k => fieldLabels[k as Field]).join(", ")}.`) }}>Publicar rascunho salvo</Button>}</li>)}</ul></details>
    <AlertDialog open={!!confirmation} onOpenChange={open => { if (!open && !sending.current) setConfirmation(null) }}><AlertDialogContent onEscapeKeyDown={e => { if (busy) e.preventDefault() }}><AlertDialogHeader><AlertDialogTitle>Publicar configuração de cashback?</AlertDialogTitle><AlertDialogDescription>Cashback de {decimalText(confirmation?.payload.basisPoints ?? 0)}%. A configuração passará a valer para novas operações; políticas anteriores e snapshots serão preservados.</AlertDialogDescription></AlertDialogHeader>{pageError && <p role="alert" className="text-sm text-destructive">{pageError}</p>}<AlertDialogFooter><AlertDialogCancel disabled={busy}>Voltar</AlertDialogCancel><Button disabled={busy} onClick={() => { if (confirmation) void persist(true, confirmation) }}>{busy ? "Publicando..." : "Confirmar publicação"}</Button></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div>
}
