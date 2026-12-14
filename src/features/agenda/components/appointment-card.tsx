import { useState } from "react"
import { Clock3, Layers, Pencil, Trash2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { Appointment, Block } from "../types"
import { appointmentAppearance } from "../appointment-appearance"
import { blockNames, clock, currentEntry } from "../helpers"

type CardProps = {
  appointment: Appointment; timezone: string; onClick: () => void;
  pending?: { label: string; retry?: () => void };
  maxServices?: number; constrained?: boolean; canEdit?: boolean;
  onEditItem?: (itemId: string, remove: boolean) => void;
}

export function AppointmentCard({ pending, appointment: row, timezone, onClick, maxServices = row.items.length, constrained = false, canEdit = false, onEditItem }: CardProps) {
  const [removing, setRemoving] = useState<Appointment["items"][number] | null>(null)
  const entry = currentEntry(row), appearance = appointmentAppearance(row.status)
  const visible = row.items.slice(0, Math.max(0, maxServices)), hidden = row.items.length - visible.length
  return <article aria-busy={pending ? true : undefined} data-appointment-status={row.status} className={`relative w-full rounded-lg border text-xs shadow-sm transition-colors ${constrained ? "h-full overflow-hidden p-1" : "p-2"} ${appearance.card} ${entry?.overlap ? appearance.overlap : ""}`}>
    <button type="button" disabled={!!pending && !pending.retry} onClick={pending?.retry ?? onClick} className="absolute inset-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" aria-label={pending ? `${row.customerName} · ${pending.label}` : `Abrir atendimento de ${row.customerName} · ${appearance.label}`} />
    <div className="pointer-events-none relative flex min-w-0 items-start justify-between gap-2">
      <h3 className={`min-w-0 truncate font-semibold ${constrained ? "text-xs" : "text-sm"}`} title={row.customerName}>{row.customerName}</h3>
      <Badge variant="outline" className={`shrink-0 px-1.5 py-0 text-[10px] ${appearance.badge}`}>{pending?.label ?? appearance.label}</Badge>
    </div>
    <p className="pointer-events-none relative mt-1 flex items-center gap-1 truncate text-muted-foreground"><Clock3 aria-hidden="true" className="size-3 shrink-0" />{entry ? `${clock(entry.startsAt, timezone)}–${clock(entry.endsAt, timezone)}` : "Horário indisponível"} · {row.adjustedDurationMinutes ?? row.plannedDurationMinutes} min{!visible.length && hidden > 0 && <span className="ml-auto shrink-0">+{hidden} serviços</span>}</p>
    {entry?.overlap && <button type="button" disabled={!!pending} onClick={onClick} title="Encaixe autorizado — atendimentos simultâneos" className="relative mt-1 inline-flex rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring items-center gap-1 text-[10px] text-primary"><Layers aria-hidden="true" className="size-3" />Encaixe</button>}
    <ul className="pointer-events-none relative mt-1 space-y-0.5">{visible.map(item => <li key={item.id} className="pointer-events-none flex min-h-7 min-w-0 items-center justify-between gap-1">
      <span className="min-w-0 truncate" title={item.name}>{item.quantity > 1 ? `${item.quantity} × ` : ""}{item.name}</span>
      {!pending && canEdit && onEditItem && <span className="pointer-events-auto relative flex shrink-0 gap-0.5">
        <ServiceAction label="Editar serviço no agendamento" onAction={() => onEditItem(item.id, false)}><Pencil aria-hidden="true" className="size-3" /></ServiceAction>
        <ServiceAction label="Remover serviço do agendamento" disabled={row.items.length <= 1} onAction={() => setRemoving(item)}><Trash2 aria-hidden="true" className="size-3" /></ServiceAction>
      </span>}
    </li>)}</ul>
    {hidden > 0 && visible.length > 0 && <p className="pointer-events-none relative mt-0.5 text-muted-foreground">+{hidden} serviços</p>}
    <Dialog open={removing !== null} onOpenChange={open => { if (!open) setRemoving(null) }}><DialogContent><DialogHeader><DialogTitle>Remover serviço do agendamento?</DialogTitle><DialogDescription>{removing?.name}. A remoção será preparada para conferência. Duração, término, preço e disponibilidade serão revalidados pelo servidor antes de salvar. O histórico será preservado.</DialogDescription></DialogHeader><DialogFooter><Button type="button" variant="outline" onClick={() => setRemoving(null)}>Voltar</Button><Button type="button" variant="destructive" onClick={() => { if (removing && row.items.length > 1) onEditItem?.(removing.id, true); setRemoving(null) }}>Continuar remoção</Button></DialogFooter></DialogContent></Dialog>
  </article>
}

export function ServiceAction({ label, disabled, onAction, children }: { label: string; disabled?: boolean; onAction: () => void; children: React.ReactNode }) {
  return <Button type="button" variant="ghost" size="icon" className="!size-7" title={label} aria-label={label} aria-description={disabled ? "Mantenha pelo menos um serviço no agendamento" : undefined} disabled={disabled} onClick={event => { event.stopPropagation(); if (!disabled) onAction() }}>{children}</Button>
}
export function BlockCard({ block, timezone, onClick }: { block: Block; timezone: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="w-full rounded-lg border border-dashed border-border bg-muted p-2 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Bloqueado · ${blockNames[block.blockReason!] ?? "Bloqueio"} · ${clock(block.startsAt, timezone)}`}><p className="font-medium">Bloqueado · {blockNames[block.blockReason!] ?? "Bloqueio"}</p><p className="mt-1 text-muted-foreground">{clock(block.startsAt, timezone)}–{clock(block.endsAt, timezone)}</p></button>
}
