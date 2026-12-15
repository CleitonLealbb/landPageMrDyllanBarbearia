import { useRef, type RefObject } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { AgendaController } from "../controller"
import type { State } from "../types"
import { clock } from "../helpers"
import { AgendaFeedback } from "./feedback"

export function OverlapConfirmation({ state: s, controller: c, returnFocus }: { state: State; controller: AgendaController; returnFocus: RefObject<HTMLButtonElement | null> }) {
  const backButton = useRef<HTMLButtonElement>(null)
  const info = s.overlap, data = s.days[0]
  if (!info || !data?.permissions.authorizeOverlap || !info.eligible) return null
  const pending = c.locked() || !!s.confirmingAppointment || s.previewing
  const customer = s.draft.customerKind === "REGISTERED" ? s.customers.find(row => row.id === s.draft.customerId)?.name ?? s.detail?.customerName ?? "Cliente cadastrado" : s.draft.name
  return <Dialog open={!!s.overlapConfirmation} onOpenChange={open => { if (!open) c.cancelOverlap() }}>
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      onOpenAutoFocus={event => { event.preventDefault(); backButton.current?.focus() }}
      onCloseAutoFocus={event => { event.preventDefault(); returnFocus.current?.focus() }}
      onInteractOutside={event => event.preventDefault()}
      onEscapeKeyDown={event => { event.preventDefault(); event.stopPropagation(); if (!pending) c.cancelOverlap() }}>
      <DialogHeader><DialogTitle>Confirmar encaixe</DialogTitle><DialogDescription>Este atendimento irá sobrepor outro horário. Deseja continuar?</DialogDescription></DialogHeader>
      <div className="space-y-3 rounded-lg bg-muted/40 p-3 text-sm">
        <p><span className="text-muted-foreground">Novo atendimento:</span> {clock(info.startsAt, data.timezone)}–{clock(info.endsAt, data.timezone)} · {customer}</p>
        {info.conflicts.map(conflict => <p key={conflict.entryId}><span className="text-muted-foreground">Horário ocupado:</span> {conflict.customerName} · {clock(conflict.startsAt, data.timezone)}–{clock(conflict.endsAt, data.timezone)} · {conflict.overlapMinutes} min sobrepostos</p>)}
      </div>
      <AgendaFeedback state={s} controller={c} actions={false} />
      <DialogFooter><Button type="button" ref={backButton} variant="outline" disabled={pending} onClick={() => c.cancelOverlap()}>Voltar</Button><Button type="button" disabled={pending} onClick={() => { void c.saveOverlap() }}>{s.confirmingAppointment || s.busy ? "Confirmando…" : "Aceitar encaixe"}</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}
