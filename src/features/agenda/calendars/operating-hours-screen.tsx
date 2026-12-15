"use client"
import { operationalTimezoneName } from "@/lib/operational-timezones"
import { CivilTimeChoice } from "../components/civil-time-choice"
import Link from "next/link"
import { useEffect, useState, useSyncExternalStore } from "react"
import { CalendarDays, Check, MoreHorizontal, RefreshCw, UsersRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet"
import { Field } from "@/features/checkout/components/fields"
import { OperatingHoursController } from "./operating-controller"
import { CompactWeek } from "./compact-week"
import { ProfessionalHours } from "./professional-hours"
import { OperatingSummary } from "./operating-summary"
import { OperatingHistory } from "./operating-history"
import { OperatingDialogs } from "./operating-dialogs"
import { ExceptionsEditor } from "./exceptions-editor"
import type { HoursTab } from "./operating-types"
import { HOURS_CHANGED } from "./operating-types"

export function OperatingHoursScreen({ controller: provided }: { controller?: OperatingHoursController }) {
  const [controller] = useState(() => provided ?? new OperatingHoursController())
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { if (!provided) void controller.load() }, [controller, provided])
  useEffect(() => {
    const refresh = () => { if (!controller.locked()) void controller.load() }
    const stored = (event: StorageEvent) => { if (event.key === HOURS_CHANGED) refresh() }
    window.addEventListener(HOURS_CHANGED, refresh); window.addEventListener("storage", stored)
    return () => { window.removeEventListener(HOURS_CHANGED, refresh); window.removeEventListener("storage", stored) }
  }, [controller])
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(timer) }, [])
  useEffect(() => { if (!state.uncertain && !state.dirty) return; const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = "" }; window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn) }, [state.uncertain, state.dirty])
  const s = state, c = controller, active = c.currentPublication(), future = c.latestPublication(), editor = s.editor
  const label = s.dirty || s.savedDraftId ? "Alterações não publicadas" : active || future ? "Configuração publicada" : "Sem configuração"
  const forbidden = s.status === 401 || s.status === 403
  const scopeName = s.professionalId ? s.data?.professionals.find(p => p.id === s.professionalId)?.name ?? "Profissional" : "Horário geral da barbearia"
  return <div className="min-w-0 space-y-6" aria-busy={s.busy || s.loading}>
    <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border/60 pb-6"><div className="flex min-w-0 items-start gap-3"><SidebarTrigger className="mt-1" /><div className="min-w-0"><div className="mb-2 flex flex-wrap items-center gap-2"><Badge variant="outline" className="border-primary/30 bg-primary/5 text-primary">{s.loading ? "Carregando configuração…" : label}</Badge>{s.data && <span className="text-[11px] text-muted-foreground">{`Horários conforme o funcionamento da barbearia — ${operationalTimezoneName(s.data.timezone)}`}</span>}</div><h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Horários de funcionamento</h1><p className="mt-2 text-sm text-muted-foreground">Configure os dias de abertura, intervalos e exceções da agenda.</p></div></div>{s.data && !forbidden && <div className="flex flex-wrap items-center gap-2">{(!s.savedDraftId || s.dirty) && <Button variant="ghost" disabled={c.locked() || s.tab === "history" || !s.dirty && !s.savedDraftId} onClick={() => c.discardRequest()}>Descartar alterações locais</Button>}<Button disabled={c.locked() || s.tab === "history" || !s.dirty && !s.savedDraftId && !!future} onClick={() => { void c.beginSave() }}><Check aria-hidden="true" />{s.busy ? "Processando…" : "Salvar e publicar"}</Button><DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" disabled={c.locked()}><MoreHorizontal aria-hidden="true" />Mais opções</Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem onSelect={() => c.tab("history")}>Histórico e auditoria</DropdownMenuItem></DropdownMenuContent></DropdownMenu></div>}</header>
    {s.error && <div role="alert" className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm"><p>{s.error}</p>{s.uncertain ? <><p>Não altere os dados enquanto a resposta estiver incerta. A repetição preserva o mesmo conteúdo e a mesma chave.</p><Button variant="outline" size="sm" disabled={s.busy} onClick={() => { void c.retry() }}>Repetir a mesma operação</Button></> : s.status === 401 ? <Button asChild variant="outline" size="sm"><Link href="/login">Entrar novamente</Link></Button> : forbidden ? <Button asChild variant="outline" size="sm"><Link href="/dashboard">Voltar ao painel</Link></Button> : <Button variant="outline" size="sm" disabled={s.busy || s.loading} onClick={() => { void c.load(true) }}><RefreshCw />Atualizar / tentar novamente</Button>}</div>}
    {s.inheritanceConflict && s.records.some(r => r.professionalId === s.inheritanceConflict && r.state === "PUBLISHED" && Date.parse(r.effectiveFrom) > now.getTime()) && <Button variant="outline" disabled={c.locked()} onClick={() => { void c.showInheritanceConflict() }}>Ver publicação futura no histórico</Button>}
    {s.notice && <p role="status" className="rounded-lg bg-muted p-3 text-sm">{s.notice}</p>}
    {s.loading && <div role="status" className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]"><span className="sr-only">Carregando horários…</span><Skeleton className="h-80" /><Skeleton className="h-44" /></div>}
    {s.data && editor && !s.loading && !forbidden && <>
      {s.dirty && <p role="status" className="text-xs text-muted-foreground">Alterações somente locais: ainda não foram salvas nem publicadas.</p>}
      {s.savedDraftId && !s.dirty && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/50 p-3 text-sm"><p>Continuando alterações salvas</p><div className="flex flex-wrap gap-2"><Button variant="ghost" size="sm" disabled={c.locked()} onClick={() => c.discardRequest()}>Descartar alterações locais</Button><Button variant="ghost" size="sm" disabled={c.locked()} onClick={() => c.tab("history")}>Ver histórico</Button></div></div>}
      {future && Date.parse(future.effectiveFrom) > now.getTime() && <p className="text-xs text-muted-foreground">Há uma configuração publicada com início futuro: {new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: future.timezone }).format(new Date(future.effectiveFrom))}. Ela será aplicada somente nessa data.</p>}
      <Tabs value={s.tab === "history" ? (s.professionalId ? "professionals" : "general") : s.tab} onValueChange={value => c.tab(value as HoursTab)}><TabsList className="h-auto w-full flex-wrap justify-start gap-1 border-b border-border/40 bg-transparent p-0 pb-3"><TabsTrigger disabled={c.locked()} value="general" className="gap-2 data-[state=active]:bg-primary/10 data-[state=active]:text-primary"><CalendarDays className="size-4" />Horário geral</TabsTrigger><TabsTrigger disabled={c.locked()} value="professionals" className="gap-2 data-[state=active]:bg-primary/10 data-[state=active]:text-primary"><UsersRound className="size-4" />Horários dos profissionais</TabsTrigger><TabsTrigger disabled={c.locked()} value="exceptions" className="gap-2 data-[state=active]:bg-primary/10 data-[state=active]:text-primary"><CalendarDays className="size-4" />Feriados e exceções</TabsTrigger></TabsList>
        <div className={`mt-6 grid min-w-0 items-start gap-6 ${s.tab === "history" ? "" : "lg:grid-cols-[minmax(0,2.2fr)_minmax(260px,1fr)]"}`}><div className="min-w-0 space-y-5">{s.tab !== "history" && (s.tab !== "professionals" || s.professionalId) && <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-sm font-semibold">{scopeName}</h2><p className="mt-1 text-xs text-muted-foreground">As alterações respeitam a data de aplicação escolhida.</p></div><div className="flex flex-wrap gap-2"><Field label="Aplicar a partir de" type="date" required disabled={c.locked()} value={editor.date} onChange={e => c.edit({ date: e.target.value, offsetMinutes: undefined })} /><Field label="Horário local" type="time" required disabled={c.locked()} value={editor.time} onChange={e => c.edit({ time: e.target.value, offsetMinutes: undefined })} /></div></div>}
          <TabsContent value="general" className="mt-0"><CompactWeek week={editor.week} disabled={c.locked()} onChange={week => c.week(week)} /></TabsContent>
          <TabsContent value="professionals" className="mt-0"><ProfessionalHours state={s} controller={c} now={now} /></TabsContent>
          <TabsContent value="exceptions" className="mt-0"><p className="mb-4 text-sm text-muted-foreground">Exceções de {scopeName.toLocaleLowerCase("pt-BR")}. Alterações valem somente depois de salvar e publicar.</p><ExceptionsEditor exceptions={editor.exceptions} disabled={c.locked()} onChange={exceptions => c.edit({ exceptions })} /></TabsContent>
          {s.tab !== "history" && <CivilTimeChoice timezone={s.data.timezone} date={editor.date} time={editor.time} value={editor.offsetMinutes === undefined ? "" : String(editor.offsetMinutes)} disabled={c.locked()} onChange={value => c.edit({ offsetMinutes: value ? Number(value) : undefined })} />}
        </div>{s.tab !== "history" && <OperatingSummary state={s} />}</div>
      </Tabs>
      <Sheet open={s.tab === "history"} onOpenChange={open => { if (!open) c.closeHistory() }}><SheetContent className="w-full min-w-0 sm:max-w-3xl"><SheetHeader className="mb-6 pr-8"><SheetTitle>Histórico e auditoria</SheetTitle><SheetDescription>Publicações preservadas para consulta. Uma configuração anterior pode servir de base para uma nova alteração.</SheetDescription></SheetHeader><OperatingHistory state={s} controller={c} now={now} /></SheetContent></Sheet>
    </>}
    <OperatingDialogs state={s} controller={c} />
  </div>
}
