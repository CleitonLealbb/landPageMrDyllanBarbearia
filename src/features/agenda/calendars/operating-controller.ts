import { browserDraftSession, type DraftSession } from "./draft-session"
import { AgendaHttp, AgendaRequestError } from "../http"
import { calendarSchema } from "@/lib/agenda/calendar-validation"
import { activePublication, copyDays, draftFrom, inputFrom, lastPublication, pendingDrafts, publishedHistory } from "./operating-helpers"
import { HOURS_CHANGED, type CalendarRow, type HoursState, type HoursTab } from "./operating-types"
import type { CalendarDetail, CalendarInput, CalendarList } from "./types"

type CalendarWriteRow = Omit<CalendarRow, "createdAt" | "sourceCalendarId" | "basePublicationId" | "draftCompatible" | "publishedByName">

export function notifyHoursChanged() {
  if (typeof window === "undefined") return
  window.dispatchEvent(new Event(HOURS_CHANGED))
  try { window.localStorage.setItem(HOURS_CHANGED, String(Date.now())) } catch { /* Same-tab notification remains available without storage. */ }
}
export class OperatingHoursController {
  private state: HoursState
  private listeners = new Set<() => void>()
  private generation = 0
  private retryWork: (() => Promise<void>) | null = null
  private expectedRevision = 0
  private ignoredDrafts = new Set<string>()
  constructor(private http = new AgendaHttp(), data?: CalendarList, private clock = () => new Date(), private notify = notifyHoursChanged, private session: DraftSession = browserDraftSession) {
    this.state = { data: data ?? null, records: data?.items ?? [], tab: "general", professionalId: null, editor: data ? this.publicationEditor(data.items, data, null) : null, savedDraftId: null, dirty: false, loading: !data, busy: false, uncertain: false, error: null, status: null, notice: null, approval: null, reasonOpen: false, publicationReason: "", acknowledge: false, discardOpen: false, historySwitch: null, candidates: data ? pendingDrafts(data.items) : [], historyDetail: null, historyPage: 1, inheritance: null, inheritanceConflict: null, highlightedCalendarId: null }
    if (data) { this.expectedRevision = lastPublication(data.items, null)?.revision ?? 0; this.chooseInitialDrafts() }
  }
  getSnapshot = () => this.state
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  private patch(change: Partial<HoursState>) { this.state = { ...this.state, ...change }; this.listeners.forEach(fn => fn()) }
  locked() { return this.state.loading || this.state.busy || this.state.uncertain || [401, 403].includes(this.state.status ?? 0) }
  private fail(error: unknown) {
    const status = error instanceof AgendaRequestError ? error.status : null
    if ([401, 403].includes(status ?? 0)) this.session.write({ activeId: null, publishedId: null })
    this.patch({ status, error: error instanceof AgendaRequestError ? error.message : "Não foi possível confirmar a resposta. Repita a mesma operação com segurança.", ...([401, 403].includes(status ?? 0) ? { data: null, records: [], editor: null, approval: null, candidates: [], historySwitch: null, inheritance: null, inheritanceConflict: null, highlightedCalendarId: null } : {}) })
  }
  private publicationEditor(records: CalendarRow[], data: CalendarList, professionalId: string | null) {
    const row = activePublication(records, professionalId, this.clock()) ?? lastPublication(records, professionalId)
    return row ? draftFrom(row) : inputFrom(null, data, professionalId, records)
  }
  private rememberDraft(activeId: string | null) { this.session.write({ ...this.session.read(), activeId }) }
  private chooseInitialDrafts(activeId = this.state.savedDraftId) {
    const session = this.session.read(), remembered = this.state.records.find(r => r.id === session.publishedId && r.state === "PUBLISHED")
    const published = remembered && lastPublication(this.state.records, remembered.professionalId)?.id === remembered.id && (!remembered.effectiveUntil || Date.parse(remembered.effectiveUntil) > this.clock().getTime()) ? remembered : undefined
    if (session.publishedId && !published) this.session.write({ ...session, publishedId: null })
    const candidates = pendingDrafts(this.state.records).filter(r => !this.ignoredDrafts.has(r.id) && (!r.professionalId || this.state.data?.professionals.some(p => p.id === r.professionalId)))
    const selected = candidates.find(r => r.id === activeId) ?? candidates.find(r => r.id === session.activeId) ?? candidates.find(r => !published || Date.parse(r.createdAt ?? "") > Date.parse(published.publishedAt ?? ""))
    this.patch({ candidates })
    if (selected) this.useDraft(selected)
    else {
      this.rememberDraft(null)
      if (published) { this.expectedRevision = lastPublication(this.state.records, published.professionalId)?.revision ?? published.revision; this.patch({ professionalId: published.professionalId, editor: draftFrom(published), tab: published.scope === "SHOP" ? "general" : "professionals", savedDraftId: null }) }
    }
  }
  private useDraft(row: CalendarRow) {
    this.expectedRevision = row.expectedRevision
    this.rememberDraft(row.id)
    this.patch({ professionalId: row.professionalId, editor: draftFrom(row), savedDraftId: row.id, dirty: false, historySwitch: null, tab: row.scope === "SHOP" ? "general" : "professionals", error: null })
  }
  async load(preserve = false) {
    if (this.state.busy || this.state.uncertain) return
    const generation = ++this.generation
    this.patch({ loading: true, error: null, status: null })
    try {
      const first = await this.http.get<CalendarList>("calendars?page=1&pageSize=50"), records = [...first.items]
      let page = first
      while (page.hasMore) { if (generation !== this.generation) return; page = await this.http.get<CalendarList>(`calendars?page=${page.page + 1}&pageSize=50`); records.push(...page.items) }
      if (generation !== this.generation) return
      const unique = [...new Map(records.map(r => [r.id, r])).values()]
      this.patch({ data: first, records: unique, loading: false, candidates: pendingDrafts(unique) })
      if (!preserve && !this.state.dirty) {
        const activeDraft = this.state.savedDraftId
        const selected = this.state.professionalId
        this.expectedRevision = lastPublication(unique, selected)?.revision ?? 0
        this.patch({ editor: this.publicationEditor(unique, first, selected), savedDraftId: null })
        this.chooseInitialDrafts(activeDraft)
      }
    } catch (error) { if (generation === this.generation) this.fail(error) }
    finally { if (generation === this.generation) this.patch({ loading: false }) }
  }
  tab(tab: HoursTab) {
    if (this.locked()) return
    if (tab === "history") { this.patch({ tab, historyDetail: null, historyPage: 1, highlightedCalendarId: null }); return }
    if (tab === "general" && this.state.professionalId !== null) {
      if (this.state.dirty) { this.patch({ error: "Salve ou descarte as alterações antes de trocar de configuração." }); return }
      this.selectScope(null)
    }
    this.patch({ tab })
  }
  private selectScope(professionalId: string | null) {
    const data = this.state.data
    if (!data) return
    const source = activePublication(this.state.records, professionalId, this.clock()) ?? lastPublication(this.state.records, professionalId)
    this.expectedRevision = lastPublication(this.state.records, professionalId)?.revision ?? 0
    this.patch({ professionalId, editor: source ? draftFrom(source) : inputFrom(null, data, professionalId, this.state.records), savedDraftId: null, dirty: false, approval: null, notice: null, error: null })
  }
  personalize(professionalId: string) {
    if (this.locked()) return
    if (this.state.dirty) { this.patch({ error: "Salve ou descarte as alterações antes de trocar de configuração." }); return }
    const data = this.state.data
    if (!data?.professionals.some(p => p.id === professionalId)) return
    const source = activePublication(this.state.records, professionalId, this.clock()) ?? lastPublication(this.state.records, professionalId) ?? activePublication(this.state.records, null, this.clock()) ?? lastPublication(this.state.records, null)
    this.expectedRevision = lastPublication(this.state.records, professionalId)?.revision ?? 0
    this.patch({ professionalId, editor: inputFrom(source, data, professionalId, this.state.records), savedDraftId: null, tab: "professionals", dirty: true, approval: null, error: null, notice: null })
  }
  async beginInheritance(professionalId: string) {
    if (this.locked()) return
    if (this.state.dirty) { this.patch({ error: "Salve ou descarte as alterações locais antes de voltar ao horário geral." }); return }
    this.patch({ busy: true, error: null, notice: null, inheritanceConflict: null })
    try {
      await this.refreshAfterPublication()
      const now = this.clock(), general = activePublication(this.state.records, null, now), professional = this.state.data?.professionals.find(p => p.id === professionalId)
      if (!general || !professional) throw new AgendaRequestError(409, "Confira o horário geral publicado e o profissional antes de continuar.")
      this.http.newIntent()
      this.patch({ inheritance: { professionalId, professionalName: professional.name, expectedRevision: lastPublication(this.state.records, professionalId)?.revision ?? 0, general, requestedAt: now.toISOString(), reason: "" } })
    } catch (error) { this.fail(error) } finally { this.patch({ busy: false }) }
  }
  inheritanceReason(reason: string) { if (!this.locked() && this.state.inheritance) this.patch({ inheritance: { ...this.state.inheritance, reason } }) }
  dismissInheritance() { if (!this.locked()) this.patch({ inheritance: null }) }
  async confirmInheritance() {
    const intent = this.state.inheritance
    if (this.locked() || !intent?.reason.trim()) return
    const payload = { expectedRevision: intent.expectedRevision, expectedShopRevision: intent.general.revision, reason: intent.reason.trim() }
    await this.mutation(async () => {
      try {
        const result = await this.http.mutate<{ inherited: boolean; effectiveAt: string }>(`calendars/professionals/${encodeURIComponent(intent.professionalId)}/inherit`, payload)
        if (!result.inherited) throw new Error("Inheritance not confirmed")
        this.patch({ inheritance: null, inheritanceConflict: null })
        this.notify()
        // Once the server confirmed success, never repeat a write for a read error.
        try { await this.refreshAfterPublication(); this.selectScope(null); this.patch({ tab: "professionals" }) } catch (error) { this.fail(error) }
        this.patch({ notice: "Profissional voltou a usar o horário geral. O histórico foi preservado." })
      } catch (error) {
        if (error instanceof AgendaRequestError && error.status === 409) {
          this.patch({ inheritance: null, inheritanceConflict: intent.professionalId })
          try { await this.refreshAfterPublication() } catch { /* Keep original conflict and existing configuration. */ }
        }
        throw error
      }
    })
  }
  async showInheritanceConflict() {
    const row = this.state.records.find(r => r.professionalId === this.state.inheritanceConflict && r.state === "PUBLISHED" && Date.parse(r.effectiveFrom) > this.clock().getTime())
    if (!row || this.locked()) return
    this.patch({ highlightedCalendarId: row.id, historyPage: Math.floor(publishedHistory(this.state.records).findIndex(r => r.id === row.id) / 12) + 1 })
    await this.history(row.id)
  }
  edit(change: Partial<CalendarInput>) {
    if (this.locked() || !this.state.editor) return
    const source = this.state.records.find(r => r.id === this.state.editor?.sourceCalendarId && r.state === "PUBLISHED")
    const editor = !this.state.dirty && !this.state.savedDraftId && source && this.state.data ? inputFrom(source, this.state.data, this.state.professionalId, this.state.records) : this.state.editor
    this.patch({ editor: { ...editor, ...change }, dirty: true, savedDraftId: null, approval: null, notice: null })
  }
  week(week: CalendarInput["week"]) { this.edit({ week }) }
  copy(source: number, targets: number[]) { if (this.state.editor) this.week(copyDays(this.state.editor.week, source, targets)) }
  reason(value: string) { if (!this.state.busy && !this.state.uncertain) this.patch({ publicationReason: value }) }
  acknowledge(value: boolean) { if (!this.state.busy && !this.state.uncertain) this.patch({ acknowledge: value }) }
  dismissReason() { if (!this.state.busy && !this.state.uncertain) this.patch({ reasonOpen: false }) }
  dismissApproval() { if (!this.state.busy && !this.state.uncertain) this.patch({ approval: null }) }
  async continueDraft(id: string) {
    if (this.locked() || this.state.dirty) { if (this.state.dirty) this.patch({ error: "Descarte a edição local antes de continuar outra alteração." }); return }
    this.patch({ busy: true, error: null })
    try { this.useDraft(await this.http.get<CalendarDetail>(`calendars/${encodeURIComponent(id)}`)) } catch (error) { this.fail(error) } finally { this.patch({ busy: false }) }
  }
  discardRequest() { if (!this.locked()) this.patch({ discardOpen: true }) }
  discardCancel() { if (!this.state.busy && !this.state.uncertain) this.patch({ discardOpen: false }) }
  discard() {
    if (this.locked()) return
    if (this.state.savedDraftId) this.ignoredDrafts.add(this.state.savedDraftId)
    this.rememberDraft(null)
    this.selectScope(this.state.professionalId)
    this.patch({ discardOpen: false, notice: "Alterações locais descartadas. As configurações salvas permanecem no histórico." })
  }
  async beginSave() {
    if (this.locked() || !this.state.editor) return
    const parsed = calendarSchema.safeParse({ ...this.state.editor, reason: this.state.editor.reason || "Alteração dos horários" })
    if (!parsed.success) { this.patch({ error: "Confira os horários, intervalos, datas e motivos das exceções. As janelas não podem se sobrepor." }); return }
    this.patch({ reasonOpen: true, publicationReason: this.state.editor.reason, error: null, notice: null })
  }
  async preparePublication() {
    if (this.locked() || !this.state.editor || !this.state.publicationReason.trim()) return
    const parsed = calendarSchema.safeParse({ ...this.state.editor, reason: this.state.publicationReason.trim() })
    if (!parsed.success) { this.patch({ error: "Confira os horários e os motivos antes de salvar." }); return }
    const payload = parsed.data, expectedRevision = this.expectedRevision
    let savedId = !this.state.dirty ? this.state.savedDraftId : null
    this.patch({ reasonOpen: false })
    await this.mutation(async () => {
      if (!savedId) {
        const created = await this.http.mutate<CalendarWriteRow>("calendars", payload)
        savedId = created.id
        this.rememberDraft(savedId)
        this.patch({ savedDraftId: savedId, dirty: false, records: [{ ...created, createdAt: null, sourceCalendarId: null, basePublicationId: null, draftCompatible: false, publishedByName: null }, ...this.state.records.filter(row => row.id !== created.id)] })
      }
      const id = savedId
      const detail = await this.http.get<CalendarDetail>(`calendars/${encodeURIComponent(id)}`)
      if (detail.expectedRevision !== expectedRevision) throw new AgendaRequestError(409, "A configuração publicada mudou durante a edição. O rascunho foi preservado. Atualize os dados e continue esse rascunho para revisar a configuração antes de publicar.")
      this.rememberDraft(id)
      this.patch({ savedDraftId: id, dirty: false, editor: draftFrom(detail), approval: detail, acknowledge: false })
    })
  }
  async confirmPublication() {
    const detail = this.state.approval
    if (this.locked() || !detail || !this.state.acknowledge || !this.state.publicationReason.trim()) return
    const id = detail.id, payload = { expectedRevision: detail.expectedRevision, acknowledgeImpact: true, reason: this.state.publicationReason.trim() }
    await this.mutation(async () => {
      await this.http.mutate(`calendars/${encodeURIComponent(id)}/publish`, payload)
      const official = await this.http.get<CalendarDetail>(`calendars/${encodeURIComponent(id)}`)
      if (official.state !== "PUBLISHED") throw new Error("Publication not confirmed")
      this.expectedRevision = official.revision
      this.session.write({ activeId: null, publishedId: official.id })
      this.patch({ approval: null, savedDraftId: null, dirty: false, editor: draftFrom(official), records: [official, ...this.state.records.filter(r => r.id !== official.id)], notice: Date.parse(official.effectiveFrom) > this.clock().getTime() ? "Horários publicados. A mudança entrará em vigor na data informada." : "Horários de funcionamento atualizados com sucesso." })
      this.notify()
      // Read failure after confirmed publication must never repeat the write.
      try { await this.refreshAfterPublication() } catch (error) { this.fail(error) }
    })
  }
  private async refreshAfterPublication() {
    const first = await this.http.get<CalendarList>("calendars?page=1&pageSize=50"), records = [...first.items]
    let page = first
    while (page.hasMore) { page = await this.http.get<CalendarList>(`calendars?page=${page.page + 1}&pageSize=50`); records.push(...page.items) }
    this.patch({ data: first, records, candidates: pendingDrafts(records) })
  }
  private async mutation(work: () => Promise<void>) {
    if (this.state.busy) return
    this.patch({ busy: true, error: null, status: null, uncertain: false, notice: null })
    try { await work(); this.retryWork = null }
    catch (error) {
      this.fail(error)
      if (!(error instanceof AgendaRequestError) || error.status >= 500) { this.retryWork = work; this.patch({ uncertain: true }) }
      else { this.retryWork = null; if (error.status === 409) this.patch({ approval: null }) }
    } finally { this.patch({ busy: false }) }
  }
  async retry() { if (!this.state.busy && this.retryWork) await this.mutation(this.retryWork) }
  async history(id: string) {
    if (this.locked()) return
    this.patch({ busy: true, error: null })
    try { this.patch({ historyDetail: await this.http.get<CalendarDetail>(`calendars/${encodeURIComponent(id)}`), tab: "history" }) } catch (error) { this.fail(error) } finally { this.patch({ busy: false }) }
  }
  closeHistory() { if (!this.locked()) this.patch({ tab: this.state.professionalId ? "professionals" : "general" }) }
  historyPage(page: number) { if (!this.locked()) this.patch({ historyPage: page }) }
  useHistory() {
    const row = this.state.historyDetail
    if (!row || this.locked()) return
    if (this.state.dirty) { this.patch({ historySwitch: row }); return }
    this.continueRevision(row)
  }
  cancelHistorySwitch() { if (!this.locked()) this.patch({ historySwitch: null }) }
  confirmHistorySwitch() { const row = this.state.historySwitch; if (row && !this.locked()) this.continueRevision(row) }
  private continueRevision(row: CalendarDetail) {
    const data = this.state.data
    if (!data) return
    this.http.newIntent()
    if (pendingDrafts([row, ...this.state.records.filter(r => r.id !== row.id)]).some(r => r.id === row.id)) { this.useDraft(row); return }
    this.rememberDraft(null)
    this.expectedRevision = lastPublication(this.state.records, row.professionalId)?.revision ?? 0
    this.patch({ historySwitch: null, editor: inputFrom(row, data, row.professionalId, this.state.records), professionalId: row.professionalId, tab: row.scope === "SHOP" ? "general" : "professionals", dirty: true, savedDraftId: null, notice: "Revisão histórica carregada como nova alteração local. O histórico permanece preservado." })
  }
  currentPublication() { return activePublication(this.state.records, this.state.professionalId, this.clock()) }
  latestPublication() { return lastPublication(this.state.records, this.state.professionalId) }
}
