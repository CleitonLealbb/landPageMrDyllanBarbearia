"use client"
import { operationalTimezoneName } from "@/lib/operational-timezones"
import Link from "next/link"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { AgendaController } from "../controller"
import { HOURS_CHANGED } from "../calendars/operating-types"
import { AgendaToolbar } from "./toolbar"
import { AgendaFeedback } from "./feedback"
import { AgendaGrid } from "./agenda-grid"
import { DayList, visibleAppointments } from "./agenda-list"
import { AppointmentForm } from "./appointment-form"
import { BlockForm } from "./block-form"
import { AgendaDetails } from "./details"
import styles from "./agenda.module.css"
import { observeAgendaClock } from "../current-time"

export function AgendaScreen({ controller: provided }: { controller?: AgendaController }) {
  const [controller] = useState(() => provided ?? new AgendaController())
  const sheetReturnFocus = useRef<HTMLElement | null>(null)
  const restoreSheetFocus = useRef(false)
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  useEffect(() => {
    if (!state.panel && !state.busy && !state.loading && !state.confirmingAppointment && restoreSheetFocus.current) {
      sheetReturnFocus.current?.focus({ preventScroll: true }); restoreSheetFocus.current = false
    }
  }, [state.panel, state.busy, state.loading, state.confirmingAppointment])
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { if (!provided) void controller.load(undefined, undefined, true) }, [controller, provided])
  useEffect(() => {
    const stop = observeAgendaClock(setNow), refresh = () => setNow(Date.now())
    window.addEventListener("focus", refresh); document.addEventListener("visibilitychange", refresh)
    return () => { stop(); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh) }
  }, [])
  useEffect(() => {
    const refresh = () => { const snapshot = controller.getSnapshot(); if (snapshot.days.length && !snapshot.backgroundRefreshing && !snapshot.loading) void controller.load() }
    const poll = setInterval(() => { if (document.visibilityState === "visible") refresh() }, 30000)
    window.addEventListener("focus", refresh)
    return () => { clearInterval(poll); window.removeEventListener("focus", refresh) }
  }, [controller])
  useEffect(() => {
    const changed = () => controller.hoursChanged()
    const stored = (event: StorageEvent) => { if (event.key === HOURS_CHANGED) changed() }
    window.addEventListener(HOURS_CHANGED, changed); window.addEventListener("storage", stored)
    return () => { window.removeEventListener(HOURS_CHANGED, changed); window.removeEventListener("storage", stored) }
  }, [controller])
  useEffect(() => { if (!state.uncertain) return; const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = "" }; window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn) }, [state.uncertain])
  const day = state.days.find(day => day.date === state.date), titles = { create: "Novo atendimento", edit: "Editar atendimento", details: "Detalhes do atendimento", block: "Bloquear horário", "block-details": "Detalhes do bloqueio" }
  return <div className="mx-auto min-w-0 max-w-[1920px] bg-background text-foreground">
    <AgendaToolbar state={state} controller={controller} now={now} />
    <main className="min-w-0 space-y-4 p-3 sm:p-5">{!state.panel && <AgendaFeedback state={state} controller={controller} />}
      {(state.initialLoading || state.contextLoading) && <div aria-busy="true" role="status" className="space-y-3"><span className="sr-only">Carregando agenda…</span><Skeleton className="h-12 w-full" /><Skeleton className="h-64 w-full" /></div>}
      {state.backgroundRefreshing && <p role="status" className="sr-only">Atualizando agenda em segundo plano...</p>}
      {state.backgroundError && <p role="alert" className="text-sm text-destructive">{state.backgroundError} <button type="button" className="underline focus-visible:ring-2 focus-visible:ring-ring" onClick={() => { void controller.load() }}>Atualizar agenda</button></p>}
      {!state.loading && !state.days.length && !state.error && <p className="p-8 text-sm text-muted-foreground">Nenhuma agenda disponível.</p>}
      {day && !state.loading && <>
        {!day.availability.some(a => a.segments?.some(s => s.published) ?? a.published) && <div role="status" className="space-y-2 rounded-lg bg-muted p-4 text-sm"><p>Sem calendário publicado. Configure os horários antes de agendar.</p>{day.permissions.adjustDuration && <Link className="text-primary underline" href="/dashboard/configuracoes/horarios-agenda">Configurar horários</Link>}</div>}
        <div aria-label="Legenda da agenda" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"><span>Disponível · validar ao salvar</span><span>Área hachurada · fora da jornada ou ocupada</span><span>Bloqueios e atendimentos têm estado identificado</span></div>
        {state.mode === "day" && <><div className="hidden md:block"><AgendaGrid day={day} state={state} controller={controller} now={now} /></div><div className="md:hidden"><p className="mb-3 text-xs text-muted-foreground">No celular, a agenda é apresentada em lista. Use o filtro de profissional para focar sua operação.</p><DayList day={day} state={state} controller={controller} now={now} /></div>{visibleAppointments(day, state).some(a => ["CANCELED", "NO_SHOW"].includes(a.status)) && <details className="hidden rounded-lg border border-border/50 p-3 md:block"><summary className="cursor-pointer text-sm">Cancelados e não comparecimentos — não ocupam horário</summary><div className="mt-3"><DayList day={{ ...day, blocks: [], appointments: { ...day.appointments, items: day.appointments.items.filter(a => ["CANCELED", "NO_SHOW"].includes(a.status)) } }} state={state} controller={controller} now={now} /></div></details>}</>}
        {state.mode === "list" && <DayList day={day} state={state} controller={controller} now={now} />}
        {state.mode === "week" && <div aria-label="Agenda semanal" className="grid min-w-0 items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">{state.days.map(day => <DayList key={day.date} day={day} state={state} controller={controller} now={now}><AgendaGrid day={day} state={state} controller={controller} now={now} /></DayList>)}</div>}
        <p className="text-xs text-muted-foreground">A disponibilidade segue os calendários publicados. Horários adjacentes são permitidos. A confirmação do horário ocorre somente ao salvar.</p>
      </>}
    </main>
    <Sheet modal={false} open={state.panel !== null} onOpenChange={open => { if (!open) controller.close() }}><SheetContent onOpenAutoFocus={() => { restoreSheetFocus.current = true; sheetReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null }} onCloseAutoFocus={event => { if (sheetReturnFocus.current?.isConnected) { event.preventDefault(); sheetReturnFocus.current.focus({ preventScroll: true }) } }} onEscapeKeyDown={event => { if (state.overlapConfirmation || state.confirmingAppointment || state.busy || state.uncertain) event.preventDefault() }} onInteractOutside={event => { if (state.overlapConfirmation || state.confirmingAppointment || state.busy || state.uncertain) event.preventDefault() }} className={`${styles.scroll} w-full sm:max-w-xl ${state.panel === "create" || state.panel === "edit" ? "flex h-dvh flex-col overflow-hidden p-0 sm:p-0" : ""}`}><SheetHeader className="mb-4 shrink-0 border-b border-border/60 px-4 py-5 pr-10 sm:px-6"><SheetTitle>{state.panel ? titles[state.panel] : "Agenda"}</SheetTitle><SheetDescription>Horários conforme o funcionamento da barbearia — {day ? operationalTimezoneName(day.timezone) : "carregando"}. Confirmação pelo servidor.</SheetDescription></SheetHeader>{state.panel !== "create" && state.panel !== "edit" && <div className="mb-3 shrink-0 px-4"><AgendaFeedback state={state} controller={controller} /></div>}
      {(state.panel === "create" || state.panel === "edit") && <AppointmentForm key={`${state.panel}:${state.detail?.id ?? "new"}`} state={state} controller={controller} />}
      {state.panel === "block" && <BlockForm state={state} controller={controller} />}
      {(state.panel === "details" || state.panel === "block-details") && <AgendaDetails key={`${state.panel}:${state.detail?.id ?? state.block?.id}`} state={state} controller={controller} now={new Date(now)} />}
    </SheetContent></Sheet>
  </div>
}
