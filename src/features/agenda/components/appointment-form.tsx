import { CivilTimeChoice } from "./civil-time-choice"
import { useEffect, useId, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Choice, Field } from "@/features/checkout/components/fields"
import type { AgendaController } from "../controller"
import type { State } from "../types"
import { money, clock, civil } from "../helpers"
import { AppointmentCatalog, appointmentCatalog } from "./appointment-catalog"
import { AppointmentCustomer } from "./appointment-customer"
import styles from "./agenda.module.css"
import { AgendaFeedback } from "./feedback"
import { OverlapConfirmation } from "./overlap-confirmation"

export function AppointmentForm({ state: s, controller: c }: { state: State; controller: AgendaController }) {
  const formId = useId()
  const selectedContainer = useRef<HTMLDivElement>(null)
  const confirmButton = useRef<HTMLButtonElement>(null)
  const wasOverlapOpen = useRef(false)
  useEffect(() => {
    if (s.overlapConfirmation) wasOverlapOpen.current = true
    else if (wasOverlapOpen.current && !s.confirmingAppointment && !s.previewing) { confirmButton.current?.focus(); wasOverlapOpen.current = false }
  }, [s.overlapConfirmation, s.confirmingAppointment, s.previewing])
  useEffect(() => {
    if (s.selectedItemId) selectedContainer.current?.querySelector('[data-selected-item="true"]')?.scrollIntoView({ block: "nearest" })
  }, [s.selectedItemId])
  const d = s.draft, data = s.days[0]
  const signature = JSON.stringify([d.professionalId, d.date, d.time, d.offset, d.customerKind, d.customerId, d.name, d.phone, d.email, d.items])
  useEffect(() => { if (c.getSnapshot().overlapConfirmation || c.getSnapshot().confirmingAppointment) return; const timer = setTimeout(() => { void c.preview() }, 350); return () => clearTimeout(timer) }, [c, signature, s.days])
  if (!data) return null
  const catalog = appointmentCatalog(s), incompatible = d.items.some(item => !catalog.some(row => row.kind === item.kind && row.id === item.catalogId && row.professionalIds.includes(d.professionalId)))
  const count = d.items.reduce((n, item) => n + item.quantity, 0), ready = c.readyForPreview()
  const canSave = !c.locked() && !s.previewing && !s.confirmingAppointment && ready && c.hasAppointmentChanges() && (s.panel !== "edit" || !c.editReasonRequired() || !!d.reason.trim())
  return <form id={formId} onSubmit={event => { event.preventDefault(); if (canSave) void c.confirmAppointment() }} className="flex min-h-0 flex-1 flex-col">
    <div ref={selectedContainer} className={`${styles.scroll} min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-5 sm:px-6`}>
      <fieldset disabled={c.locked() || s.confirmingAppointment || s.overlapConfirmation} className="space-y-5"><legend className="sr-only">Dados do atendimento</legend>
        <Choice label="Profissional do atendimento" disabled={data.permissions.scope === "OWN"} required value={d.professionalId} onChange={e => c.draft({ professionalId: e.target.value })}><option value="">Selecione</option>{data.professionals.filter(p => data.permissions.scope !== "OWN" || p.id === data.ownProfessionalId).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</Choice>
        <div className="grid grid-cols-2 gap-3"><Field label="Data" type="date" required value={d.date} onChange={e => c.draft({ date: e.target.value, offset: "" })} /><Field label="Horário" type="time" step={300} required value={d.time} onChange={e => c.draft({ time: e.target.value, offset: "" })} /></div>
        <CivilTimeChoice timezone={data.timezone} date={d.date} time={d.time} value={d.offset} disabled={c.locked()} onChange={offset => c.draft({ offset })} />
        <AppointmentCustomer state={s} controller={c} />
        {s.panel === "create" && <section aria-label="Canal de origem" className="space-y-2"><p className="text-xs text-muted-foreground">Canal de origem: {d.origin === "WALK_IN" ? "Encaixe presencial" : "Painel administrativo"}</p><Button type="button" variant="outline" size="sm" aria-pressed={d.origin === "WALK_IN"} onClick={() => c.draft({ origin: d.origin === "WALK_IN" ? "ADMIN" : "WALK_IN" })}>{d.origin === "WALK_IN" ? "Voltar ao agendamento pelo painel" : "Registrar como encaixe presencial"}</Button><p className="text-xs text-muted-foreground">O autor será registrado automaticamente pela sessão autenticada. O canal indica como o atendimento chegou à barbearia, não quem o criou.</p></section>}
        <AppointmentCatalog state={s} controller={c} />
        <section aria-label="Itens selecionados" className="space-y-3"><h3 className="text-xs font-semibold">Itens selecionados</h3>{!d.items.length && <p className="text-sm text-muted-foreground">Adicione pelo menos um serviço ou combo.</p>}{d.items.map((item, index) => { const source = catalog.find(row => row.kind === item.kind && row.id === item.catalogId), historical = s.detail?.items.find(row => (row.serviceId ?? row.packageId) === item.catalogId), valid = source?.professionalIds.includes(d.professionalId)
          return <div data-selected-item={s.selectedItemId === s.detail?.items[index]?.id || undefined} key={`${item.kind}:${item.catalogId}`} className={`space-y-2 rounded-lg border p-3 data-[selected-item=true]:ring-2 data-[selected-item=true]:ring-ring ${valid ? "border-border/50" : "border-destructive/50"}`}><div className="grid grid-cols-[minmax(0,1fr)_68px_auto] items-end gap-2"><p className="pb-2 text-sm">{source?.name ?? historical?.name ?? "Item indisponível no catálogo"}</p><Field label="Quantidade" aria-label={`Quantidade de ${source?.name ?? historical?.name ?? "item"}`} type="number" min={1} max={100} required value={item.quantity} onChange={e => c.draft({ items: d.items.map((line, position) => position === index ? { ...line, quantity: Math.max(1, Math.min(100, Number(e.target.value) || 1)) } : line) })} /><Button type="button" size="sm" variant="ghost" disabled={d.items.length <= 1} aria-label={`Remover item ${source?.name ?? historical?.name ?? "item"}`} onClick={() => c.draft({ items: d.items.filter((_, position) => position !== index) })}>Remover</Button></div>{!valid && <p role="alert" className="text-xs text-destructive">Item incompatível com o profissional. Troque o profissional ou remova este item antes de confirmar.</p>}</div>
        })}</section>
        <details className="space-y-2 text-xs text-muted-foreground"><summary className="cursor-pointer">Observações internas</summary><Textarea aria-label="Observações internas" value={d.notes} maxLength={1000} onChange={e => c.draft({ notes: e.target.value })} /></details>

        {s.panel === "edit" && s.detail?.adjustedDurationMinutes !== null && <p className="text-xs text-muted-foreground">A duração será recalculada pelos itens. O ajuste anterior permanece no histórico.</p>}
      </fieldset>
      <OverlapConfirmation key={s.overlap?.token ?? "none"} state={s} controller={c} returnFocus={confirmButton} />
      {s.preview && <p className="flex justify-between gap-3 text-sm"><span className="text-muted-foreground">Subtotal oficial</span><span>{money(s.preview.subtotalCents)}</span></p>}
      {s.preview && <section aria-label="Resumo da seleção" className="space-y-3 rounded-xl bg-muted/40 p-3"><h3 className="text-sm font-semibold">Resumo da seleção</h3><p className="text-sm">{s.preview.professionalName} · {s.preview.durationMinutes} min</p>{s.preview.items.map((item, index) => <div key={index} className="text-sm"><p>{item.quantity} × {item.name} · {money(item.unitPriceCents)} / unidade — {money(item.subtotalCents)}</p>{item.kind === "PACKAGE" && <ul className="pl-4 text-xs text-muted-foreground">{item.components.map(component => <li key={component.ordinal}>{component.name} · {component.durationMinutes} min · {money(component.priceCents)}</li>)}</ul>}</div>)}<p className="text-xs text-muted-foreground">Disponibilidade válida no momento da consulta. Disponibilidade e valores serão revalidados ao salvar. Esta consulta não reserva o horário.</p></section>}
    </div>
    <footer aria-label="Confirmação do atendimento" className="sticky bottom-0 z-10 shrink-0 space-y-3 border-t border-border bg-secondary px-4 py-4 sm:px-6">
      {s.panel === "edit" && c.editReasonRequired() && c.hasAppointmentChanges() && !d.reason.trim() && !s.error && <p role="alert" className="text-sm text-destructive">Informe o motivo da alteração para salvar as alterações.</p>}
      {!s.overlapConfirmation && <AgendaFeedback state={s} controller={c} actions={false} />}
      {s.panel === "edit" && c.editReasonRequired() && <Field label="Motivo da alteração (obrigatório)" required maxLength={500} disabled={c.locked() || s.confirmingAppointment || s.overlapConfirmation} value={d.reason} onChange={e => c.draft({ reason: e.target.value })} />}
      <div aria-live="polite" className="flex flex-wrap items-end justify-between gap-2 text-xs"><div><p>{count} item(ns){s.preview ? ` · ${s.preview.durationMinutes} min` : ""}</p><p className="mt-1 text-muted-foreground">{s.preview ? `${civil(s.preview.startsAt, s.preview.timezone).date} · Início: ${clock(s.preview.startsAt, s.preview.timezone)} · Término: ${clock(s.preview.endsAt, s.preview.timezone)}` : s.previewing ? "Conferindo duração, valores e disponibilidade…" : incompatible ? "Corrija os itens incompatíveis." : "Preencha a seleção para conferir o resumo oficial."}</p></div><div><p className="text-muted-foreground">Total previsto</p><p className="text-lg font-semibold text-primary">{s.preview ? money(s.preview.totalCents) : "A conferir"}</p></div></div>
      <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={s.busy || s.uncertain || s.confirmingAppointment} onClick={() => c.close()}>Cancelar</Button><Button ref={confirmButton} className="min-w-0 flex-1" type="submit" form={formId} disabled={!canSave}>{s.busy || s.confirmingAppointment ? s.panel === "edit" ? "Salvando..." : "Processando…" : s.panel === "edit" ? "Salvar alterações" : "Confirmar atendimento"}</Button></div>
    </footer>
  </form>
}
