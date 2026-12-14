import { newestAppointment, reconcileDay, upsertAppointment } from "./reconciliation"
import { appointmentCheckoutView } from "./appointment-checkout"
import { AgendaHttp, AgendaRequestError } from "./http"
import { addDays, appointmentActions, civil, currentEntry, daySlots, slotAvailable, selectionIssue } from "./helpers"
import { localInstant } from "@/lib/agenda/foundation"
import { barbershopClock } from "./current-time"
import type { Action, Appointment, Block, Bootstrap, Draft, Page, PendingAppointment, Preview, State } from "./types"
import { previewSchema, type PreviewInput } from "@/lib/agenda/validation"

export class AgendaController {
  private state: State
  private cache = new Map<string, Bootstrap>()
  private confirmed = new Map<string, { row: Appointment; revision: number }>()
  private latest = new Map<string, Appointment>()
  private revision = 0
  private viewGeneration = 0
  private exclusiveMutation = false
  private activePendingKey: string | null = null
  private pendingRetries = new Map<string, () => Promise<void>>()
  private listeners = new Set<() => void>()
  private generation = 0
  private searchGeneration = 0
  private previewGeneration = 0
  private retryWork: (() => Promise<void>) | null = null
  private confirmationInFlight = false
  private editBaseline: string | null = null
  private editContent() { const { reason: ignored, ...content } = this.state.draft; void ignored; return JSON.stringify(content) }
  editReasonRequired() { return this.state.days[0]?.permissions.editReasonRequired !== false }
  hasAppointmentChanges() { return this.state.panel !== "edit" || this.editBaseline !== this.editContent() }
  constructor(private http = new AgendaHttp(), data?: Bootstrap) {
    const date = data?.date ?? new Date(Date.now()).toISOString().slice(0, 10), professionalId = data?.ownProfessionalId ?? data?.professionals[0]?.id ?? ""
    if (data) { this.cache.set(date, data); for (const row of data.appointments.items) this.latest.set(row.id, row) }
    this.state = { initialLoading: !data, contextLoading: false, backgroundRefreshing: false, backgroundError: null, pendingAppointments: [], cancellationFeedback: null, date, mode: "day", professionalId: "", statusFilter: "", days: data ? [data] : [], loading: !data, busy: false, error: null, httpStatus: null, notice: null, uncertain: false, panel: null, detail: null, block: null,
      draft: { professionalId, date, time: "09:00", offset: "", customerKind: "WALK_IN", customerId: "", name: "", items: [], notes: "", reason: "", origin: "ADMIN" },
      blockDraft: { professionalId, date, time: "09:00", offset: "", endDate: date, endTime: "09:30", endOffset: "", blockReason: "MANUAL", reason: "" }, preview: null, previewing: false, customers: [], searching: false, linkedSale: null }
  }
  getSnapshot = () => this.state
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  private patch(change: Partial<State>) { this.state = { ...this.state, ...change, ...(change.error ? { notice: null } : {}) }; this.listeners.forEach(listener => listener()) }
  private fail(error: unknown) { this.patch({ notice: null, cancellationFeedback: null, ...(error instanceof AgendaRequestError && [401, 403, 404, 409].includes(error.status) ? { overlapConfirmation: false } : {}), ...(error instanceof AgendaRequestError && [403, 409].includes(error.status) ? { overlapIntent: null } : {}), overlap: error instanceof AgendaRequestError ? error.overlap ?? (this.state.overlapConfirmation && ![403, 409].includes(error.status) ? this.state.overlap : null) : this.state.overlapConfirmation ? this.state.overlap : null, error: error instanceof AgendaRequestError ? error.message : "Não foi possível confirmar a resposta. Tente novamente com a mesma intenção.", httpStatus: error instanceof AgendaRequestError ? error.status : null }) }
  locked() { return this.state.busy || this.state.loading || this.state.uncertain }
  gridLocked() { return this.exclusiveMutation || this.state.loading || (this.state.busy || this.state.uncertain) && !this.state.pendingAppointments.length }
  cardLocked(id: string) { return this.exclusiveMutation || this.state.loading || this.state.pendingAppointments.some(p => p.appointmentId === id) }
  private switchView() { this.activePendingKey = null; this.viewGeneration++; this.previewGeneration++; this.confirmationInFlight = false; this.patch({ busy: false, uncertain: false, confirmingAppointment: false, overlapConfirmation: false, cancellationFeedback: null, notice: null }) }
  filters(change: Pick<Partial<State>, "professionalId" | "statusFilter">) { this.patch(change) }
  hoursChanged() { if (!this.state.busy && !this.state.uncertain) { this.previewGeneration++; this.patch({ preview: null, previewing: false }); void this.load() } }
  async load(date = this.state.date, mode = this.state.mode, initial = false) {
    const generation = ++this.generation
    const readRevision = this.revision
    const datesRequested = Array.from({ length: mode === "week" ? 7 : 1 }, (_, i) => addDays(date, i))
    const cached = datesRequested.map(day => this.cache.get(day))
    const ready = cached.every((day): day is Bootstrap => !!day)
    const initialLoading = this.cache.size === 0
    this.patch({ date, mode, initialLoading, contextLoading: !initialLoading && !ready, loading: !ready,
      backgroundRefreshing: ready, backgroundError: null, ...(ready ? { days: cached } : {}), ...(ready ? {} : { error: null }) })
    try {
      const first = await this.http.get<Bootstrap>(`bootstrap?date=${encodeURIComponent(date)}`)
      if (generation !== this.generation) return
      const today = barbershopClock(Date.now(), first.timezone).date
      if (initial && date !== today) { await this.load(today, mode); return }
      const dates = Array.from({ length: mode === "week" ? 7 : 1 }, (_, index) => addDays(date, index))
      const days = await Promise.all(dates.map(async (day, index) => {
        const data = index === 0 ? first : await this.http.get<Bootstrap>(`bootstrap?date=${day}`)
        let page = data.appointments
        const items = [...page.items]
        while (page.hasMore) {
          if (generation !== this.generation) return data
          page = await this.http.get<Page>(`appointments?from=${day}&to=${addDays(day, 1)}&page=${page.page + 1}&pageSize=100`)
          items.push(...page.items)
        }
        return { ...data, appointments: { ...data.appointments, items, hasMore: false } }
      }))
      if (generation !== this.generation) return
      const protectedRows = [...this.confirmed.values()].filter(item => item.revision > readRevision).map(item => item.row)
      const reconciled = days.map(day => {
        const items = day.appointments.items.map(row => { const chosen = newestAppointment(this.latest.get(row.id), row); this.latest.set(row.id, chosen); return chosen })
        return reconcileDay({ ...day, appointments: { ...day.appointments, items } }, this.cache.get(day.date), protectedRows)
      })
      for (const day of reconciled) this.cache.set(day.date, day)
      const refreshedDetail = this.state.panel === "details" && this.state.detail ? reconciled.flatMap(day => day.appointments.items).find(row => row.id === this.state.detail!.id) : undefined
      this.patch({ days: reconciled, loading: false, initialLoading: false, contextLoading: false, backgroundRefreshing: false, ...(refreshedDetail && this.state.detail ? { detail: newestAppointment(this.state.detail, refreshedDetail) } : {}) })
    } catch (error) { if (generation === this.generation) { if (error instanceof AgendaRequestError && [401, 403].includes(error.status)) this.fail(error); else if (this.state.days.length) this.patch({ backgroundError: error instanceof AgendaRequestError ? error.message : "Não foi possível atualizar a agenda. Os dados anteriores foram preservados." }); else this.fail(error); this.patch({ loading: false, initialLoading: false, contextLoading: false, backgroundRefreshing: false }) } }
  }
  navigate(date: string, mode = this.state.mode) { if (!this.gridLocked()) void this.load(date, mode) }
  close() { if (!this.state.busy && !this.state.uncertain && !this.confirmationInFlight && !this.state.overlapConfirmation) { this.previewGeneration++; this.patch({ panel: null, preview: null, previewing: false, error: null, ...(this.state.cancellationFeedback ? { cancellationFeedback: null, notice: null } : {}) }) } }
  closeCancelledDetails(completion: NonNullable<State["cancellationFeedback"]>) {
    if (this.state.cancellationFeedback?.key !== completion.key || this.state.panel !== "details" || this.state.detail?.id !== completion.appointmentId || this.state.detail.version !== completion.version || this.state.detail.status !== "CANCELED") return
    this.close()
  }
  openCreate(professionalId?: string, date = this.state.date, time = "09:00", offset = "") {
    if (this.state.uncertain && !professionalId) return
    if (!this.gridLocked()) this.patch({ notice: null, overlap: null, overlapIntent: null })
    const data = this.state.days.find(d => d.date === date)
    if (this.gridLocked() || !data?.permissions.create) return
    if (data.permissions.scope === "OWN" && professionalId && professionalId !== data.ownProfessionalId) { this.patch({ error: "Profissional acessa somente a própria agenda.", httpStatus: 403 }); return }
    const pro = professionalId ?? data.ownProfessionalId ?? (this.state.professionalId || data.professionals[0]?.id || "")
    const available = daySlots(date, data.timezone, 0, 1440).filter(s => slotAvailable(data, pro, s))
    if (!professionalId && available.length) { time = available[0].time; offset = String(available[0].offset) }
    let issue: string | null = null
    try { issue = selectionIssue(data, pro, localInstant(date, time, data.timezone, offset.trim() ? Number(offset) : undefined), 1) } catch { issue = "Horário inválido ou ambíguo no fuso da barbearia." }
    if (issue && (issue !== "Horário ocupado por outro atendimento." || !data.permissions.authorizeOverlap)) { this.patch({ error: issue, httpStatus: 409 }); return }
    this.switchView()
    this.http.newIntent()
    this.patch({ selectedItemId: null, panel: "create", detail: null, preview: null, previewing: false, customers: [], linkedSale: null, error: null,
      draft: { professionalId: professionalId ?? data.ownProfessionalId ?? (this.state.professionalId || data.professionals[0]?.id || ""), date, time, offset, customerKind: "WALK_IN", customerId: "", name: "", items: [], notes: "", reason: "", origin: "ADMIN" } })
  }
  async openAppointment(id: string) {
    if (this.gridLocked() || this.cardLocked(id)) return
    this.switchView()
    const view = this.viewGeneration
    this.patch({ busy: true, error: null })
    try { const response = await this.http.get<Appointment>(`appointments/${encodeURIComponent(id)}`); const detail = newestAppointment(this.latest.get(id), response); this.latest.set(id, detail); if (view === this.viewGeneration) this.patch({ detail, panel: "details", linkedSale: null }) }
    catch (error) { if (view === this.viewGeneration) this.fail(error) } finally { if (view === this.viewGeneration) this.patch({ busy: false }) }
  }
  edit() {
    const row = this.state.detail, data = this.state.days[0]
    if (!row || this.locked() || !data?.permissions.edit || !["SCHEDULED", "CONFIRMED"].includes(row.status) || row.adjustedDurationMinutes !== null && !data.permissions.adjustDuration) return
    const entry = currentEntry(row)
    if (!entry) return
    const start = civil(entry.startsAt, row.timezone), offset = (Date.parse(`${start.date}T${start.time}:00Z`) - Date.parse(entry.startsAt)) / 60000
    this.previewGeneration++
    this.patch({ notice: null, overlap: null, overlapIntent: null })
    this.patch({ selectedItemId: null, panel: "edit", preview: null, previewing: false, customers: row.customerId ? [{ id: row.customerId, name: row.customerName, phoneMasked: null }] : [], error: null,
      draft: { professionalId: row.professionalId, date: start.date, time: start.time, offset: String(offset), customerKind: row.customerId ? "REGISTERED" : "WALK_IN", customerId: row.customerId ?? "", name: row.customerName, phone: row.customerId ? "" : "contact" in row ? row.contact?.split(" · ").find(part => !part.includes("@")) ?? "" : "", email: row.customerId ? "" : "contact" in row ? row.contact?.split(" · ").find(part => part.includes("@")) ?? "" : "", items: row.items.map(item => ({ kind: item.kind, catalogId: (item.serviceId ?? item.packageId)!, quantity: item.quantity })), notes: "notes" in row ? row.notes ?? "" : "", reason: "", origin: "ADMIN" } })
    this.editBaseline = this.editContent()
  }

  canEditItems(row: Appointment) {
    const data = this.state.days[0]
    return !!data && !this.cardLocked(row.id) && data.permissions.edit
      && (data.permissions.scope !== "OWN" || row.professionalId === data.ownProfessionalId)
      && ["SCHEDULED", "CONFIRMED"].includes(row.status)
      && (row.adjustedDurationMinutes === null || data.permissions.adjustDuration)
  }
  async editItem(id: string, itemId: string, remove = false) {
    const displayed = this.state.days.flatMap(day => day.appointments.items).find(row => row.id === id)
    if (!displayed || !this.canEditItems(displayed) || remove && displayed.items.length <= 1) return
    await this.openAppointment(id)
    const row = this.state.detail
    if (this.state.error || !row || row.id !== id || !this.canEditItems(row)) return
    if (row.version !== displayed.version || !row.items.some(item => item.id === itemId)) {
      this.patch({ error: "O atendimento foi alterado. Confira a versão atual antes de editar.", httpStatus: 409 })
      return
    }
    if (remove && row.items.length <= 1) return
    this.edit()
    if (this.state.panel !== "edit") return
    this.patch({ selectedItemId: itemId })
    if (remove) {
      this.draft({ items: this.state.draft.items.filter((_, index) => row.items[index].id !== itemId) })
      await this.preview()
    }
  }
  draft(change: Partial<Draft>) {
    if (this.locked()) return
    const data = this.state.days[0]
    if (data?.permissions.scope === "OWN" && change.professionalId && change.professionalId !== data.ownProfessionalId) { this.patch({ error: "Profissional acessa somente a própria agenda.", httpStatus: 403 }); return }
    const changesSelection = Object.keys(change).some(key => !["notes", "reason", "origin"].includes(key))
    if (changesSelection) this.previewGeneration++
    if (this.confirmationInFlight || this.state.overlapConfirmation) return
    this.patch({ draft: { ...this.state.draft, ...change }, ...(changesSelection ? { preview: null, previewing: false, overlap: null, overlapIntent: null } : {}), error: null, httpStatus: null })
  }
  blockDraft(change: Partial<State["blockDraft"]>) { if (!this.locked()) this.patch({ blockDraft: { ...this.state.blockDraft, ...change } }) }
  addItem(kind: "SERVICE" | "PACKAGE", catalogId: string) {
    const items = [...this.state.draft.items], index = items.findIndex(i => i.kind === kind && i.catalogId === catalogId)
    if (index < 0) items.push({ kind, catalogId, quantity: 1 }); else items[index] = { ...items[index], quantity: Math.min(100, items[index].quantity + 1) }
    this.draft({ items })
  }
  customerCreationScope() { return this.viewGeneration }
  selectCreatedCustomer(scope: number, customer: { id: string; name: string; phone: string }) {
    if (scope !== this.viewGeneration || this.locked() || !this.state.days[0]?.permissions.createCustomer || !["create", "edit"].includes(this.state.panel ?? "") || this.state.draft.customerKind !== "REGISTERED" || this.state.draft.customerId) return
    this.searchGeneration++
    this.patch({ customers: [{ id: customer.id, name: customer.name, phoneMasked: customer.phone ? `•••• ${customer.phone.replace(/\D/g, "").slice(-4)}` : null }], searching: false })
    this.draft({ customerKind: "REGISTERED", customerId: customer.id, name: customer.name })
  }
  async searchCustomers(query: string) {
    const token = ++this.searchGeneration, normalized = query.normalize("NFKC").trim().replace(/\s+/g, " ")
    this.patch({ customers: [], searching: normalized.length >= 3 && normalized.length <= 100 })
    if (normalized.length < 3 || normalized.length > 100) return
    try {
      const data = await this.http.get<Bootstrap>(`bootstrap?date=${this.state.draft.date}&customerQuery=${encodeURIComponent(normalized)}`)
      if (token === this.searchGeneration) this.patch({ customers: data.customers, searching: false })
    } catch (error) { if (token === this.searchGeneration) { this.fail(error); this.patch({ searching: false }) } }
  }
  private selection(): PreviewInput {
    const d = this.state.draft
    const selection = { professionalId: d.professionalId, date: d.date, time: d.time, ...(d.offset.trim() ? { offsetMinutes: Number(d.offset) } : {}), customer: d.customerKind === "REGISTERED" ? { kind: "REGISTERED" as const, id: d.customerId } : { kind: "WALK_IN" as const, name: d.name, ...(d.phone?.trim() ? { phone: d.phone.trim() } : {}), ...(d.email?.trim() ? { email: d.email.trim() } : {}) }, items: d.items.map(item => ({ ...item })) }
    const intent = this.state.overlapIntent
    const proposal = { ...selection, ...(intent ? { allowOverlap: true as const, overlapToken: intent.token } : {}) }
    return this.state.panel === "edit" && this.state.detail ? { ...proposal, mode: "EDIT", appointmentId: this.state.detail.id, expectedVersion: this.state.detail.version } : { ...proposal, mode: "CREATE" }
  }
  readyForPreview() {
    if (!["create", "edit"].includes(this.state.panel ?? "")) return false
    const data = this.state.days[0], d = this.state.draft
    return !!data && data.professionals.some(p => p.id === d.professionalId) && (data.permissions.scope !== "OWN" || d.professionalId === data.ownProfessionalId) && previewSchema.safeParse(this.selection()).success && d.items.every(item => (item.kind === "SERVICE" ? data.services : data.packages).some(row => row.id === item.catalogId && row.professionalIds.includes(d.professionalId)))
  }
  async preview(forConfirmation = false) {
    if (this.locked() || this.confirmationInFlight && !forConfirmation || this.state.overlapConfirmation && !forConfirmation || !this.readyForPreview()) return
    const input = this.selection(), generation = ++this.previewGeneration
    this.patch({ notice: null, overlap: this.state.overlapConfirmation ? this.state.overlap : null, previewing: true, preview: null, error: null, httpStatus: null })
    try {
      const result = await this.http.preview<Preview>(input)
      if (generation === this.previewGeneration) this.patch({ preview: result })
    } catch (error) { if (generation === this.previewGeneration) this.fail(error) }
    finally { if (generation === this.previewGeneration) this.patch({ previewing: false }) }
  }
  async save(closeAfterSuccess = false) {
    if (this.locked() || this.state.httpStatus === 409 || this.state.previewing || !this.state.preview || !this.readyForPreview()) return
    const { mode, ...selection } = this.selection(), draft = this.state.draft, preview = this.state.preview
    let path = "appointments", payload: unknown, method: "POST" | "PATCH" = "POST"
    if (mode === "EDIT" && "appointmentId" in selection) {
      const { appointmentId, ...proposal } = selection
      path += `/${encodeURIComponent(appointmentId)}`; method = "PATCH"
      payload = { ...proposal, ...(this.editReasonRequired() ? { reason: draft.reason } : {}), notes: draft.notes }
    } else payload = { ...selection, origin: draft.origin, expectedVersion: 0, notes: draft.notes }
    const key = this.http.intentKey(path, payload, method), view = this.viewGeneration
    const pending: PendingAppointment = { key, appointmentId: mode === "EDIT" ? this.state.detail!.id : undefined, kind: mode === "EDIT" ? "edit" : "create", professionalId: preview.professionalId, date: civil(preview.startsAt, preview.timezone).date, startsAt: preview.startsAt, endsAt: preview.endsAt }
    await this.appointmentMutation(pending, view, async () => this.http.mutate<Appointment>(path, payload, method, key), detail => {
      this.patch({ detail, panel: closeAfterSuccess ? null : "details", overlapConfirmation: false, overlap: null, overlapIntent: null, preview: null, notice: "allowOverlap" in selection && selection.allowOverlap ? "Encaixe criado com sucesso." : mode === "EDIT" ? "Atendimento atualizado com sucesso." : "Atendimento criado com sucesso." })
    })
  }
  async confirmAppointment() {
    if (this.locked() || this.state.previewing || this.confirmationInFlight || this.state.overlapConfirmation || !this.readyForPreview() || !this.hasAppointmentChanges()) return
    if (this.state.panel === "edit" && this.editReasonRequired() && !this.state.draft.reason.trim()) { this.patch({ error: "Informe o motivo da alteração para salvar as alterações.", httpStatus: 400 }); return }
    const view = this.viewGeneration
    this.confirmationInFlight = true
    this.patch({ confirmingAppointment: true, overlapConfirmation: false, overlapIntent: null, notice: null })
    try {
      await this.preview(true)
      if (view !== this.viewGeneration) return
      const info = this.state.overlap
      if (info?.eligible && this.state.days[0]?.permissions.authorizeOverlap) {
        this.patch({ overlapConfirmation: true, confirmingAppointment: false, error: null, httpStatus: null })
      } else if (info && !info.eligible) {
        this.patch({ error: "Não é possível autorizar este encaixe. O limite é de dois atendimentos simultâneos." })
      } else if (this.state.preview && !this.state.error) await this.save(true)
    } finally { if (view === this.viewGeneration) { this.confirmationInFlight = false; this.patch({ confirmingAppointment: false }) } }
  }
  cancelOverlap() {
    if (this.locked() || this.confirmationInFlight) return
    this.patch({ overlapConfirmation: false, overlapIntent: null, error: null, httpStatus: null })
  }
  async saveOverlap() {
    const info = this.state.overlap
    if (this.locked() || this.state.previewing || this.confirmationInFlight || !this.state.overlapConfirmation || !info?.eligible || !this.state.days[0]?.permissions.authorizeOverlap) return
    const view = this.viewGeneration
    this.confirmationInFlight = true
    this.patch({ confirmingAppointment: true })
    this.patch({ overlapIntent: { token: info.token }, notice: null })
    try {
      await this.preview(true)
      if (view !== this.viewGeneration) return
      if (this.state.preview && !this.state.error) await this.save(true)
      if (view !== this.viewGeneration) return
      if (this.state.httpStatus === 409) {
        this.patch({ overlapConfirmation: false, overlapIntent: null })
        await this.preview(true)
        if (view !== this.viewGeneration) return
        this.patch({ error: "A agenda foi alterada. Confira o horário novamente.", httpStatus: 409, notice: null, overlapConfirmation: false })
      } else if ([401, 403, 404].includes(this.state.httpStatus ?? 0)) this.patch({ overlapConfirmation: false })
    } finally { if (view === this.viewGeneration) { this.confirmationInFlight = false; this.patch({ confirmingAppointment: false }) } }
  }
  async act(action: Action, reason = "") {
    const row = this.state.detail, permissions = this.state.days[0]?.permissions
    if (!row || !permissions || this.cardLocked(row.id) || this.state.uncertain || !appointmentActions(row, permissions).includes(action)) return
    if (action === "checkout" && !["send", "resend"].includes(appointmentCheckoutView(row, permissions.checkout, this.state.linkedSale).kind)) return
    const payload = { expectedVersion: row.version, ...(["cancel", "no-show"].includes(action) ? { reason } : {}), ...(action === "checkout" ? { extras: [] } : {}) }
    const path = `appointments/${encodeURIComponent(row.id)}/${action}`
    // Explicit resend is a new intention; retries below retain its captured key.
    if (action === "checkout" && appointmentCheckoutView(row, permissions.checkout, this.state.linkedSale).kind === "resend") this.http.newIntent()
    const key = this.http.intentKey(path, payload), view = this.viewGeneration, entry = currentEntry(row)!
    const pending: PendingAppointment = { key, appointmentId: row.id, kind: action === "cancel" || action === "no-show" ? "cancel" : "action", professionalId: row.professionalId, date: civil(entry.startsAt, row.timezone).date, startsAt: entry.startsAt, endsAt: entry.endsAt }
    await this.appointmentMutation(pending, view, async () => {
      if (action === "checkout") {
        const result = await this.http.mutate<{ id: string; sale: { status: string } }>(path, payload, "POST", key)
        if (view === this.viewGeneration) this.patch({ linkedSale: { id: result.id, status: result.sale.status } })
        return this.http.get<Appointment>(`appointments/${encodeURIComponent(row.id)}`)
      }
      return this.http.mutate<Appointment>(path, payload, "POST", key)
    }, detail => this.patch({ detail, cancellationFeedback: action === "cancel" && detail.status === "CANCELED" ? { appointmentId: detail.id, version: detail.version, key } : null, notice: action === "checkout" ? null : ({ confirm: "Atendimento confirmado.", start: "Atendimento iniciado.", cancel: "Atendimento cancelado e horário liberado.", "no-show": "Não comparecimento registrado." })[action] }), false, action !== "cancel")
  }

  openBlock(professionalId?: string, date = this.state.date, time = "09:00", offset = "") {
    const data = this.state.days[0]
    if (this.locked() || !data?.permissions.block) return
    this.http.newIntent()
    this.patch({ panel: "block", error: null, blockDraft: { professionalId: professionalId ?? data.ownProfessionalId ?? (this.state.professionalId || data.professionals[0]?.id || ""), date, time, offset, endDate: date, endTime: time < "23:30" ? `${String(Math.floor((Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + 30) / 60)).padStart(2, "0")}:${String((Number(time.slice(3)) + 30) % 60).padStart(2, "0")}` : "23:59", endOffset: offset, blockReason: "MANUAL", reason: "" } })
  }
  showBlock(block: Block) { if (!this.locked()) this.patch({ block, panel: "block-details", error: null }) }
  async saveBlock() {
    if (this.locked()) return
    const { offset, endOffset, ...draft } = this.state.blockDraft
    const payload = { ...draft, ...(offset.trim() ? { offsetMinutes: Number(offset) } : {}), ...(endOffset.trim() ? { endOffsetMinutes: Number(endOffset) } : {}), expectedVersion: 0 }
    await this.mutation(async () => { await this.http.mutate("blocks", payload); this.patch({ panel: null, notice: "Bloqueio criado." }) })
  }
  async release(reason: string) {
    const block = this.state.block
    const data = this.state.days[0]
    if (!block || this.locked() || !data?.permissions.block || data.permissions.scope === "OWN" && (block.professionalId !== data.ownProfessionalId || new Date(block.startsAt) <= new Date())) return
    const payload = { expectedVersion: block.version, reason }
    await this.mutation(async () => { await this.http.mutate(`blocks/${encodeURIComponent(block.id)}/release`, payload); this.patch({ panel: null, notice: "Bloqueio liberado. O registro foi preservado." }) })
  }
  private async appointmentMutation(pending: PendingAppointment, view: number, work: () => Promise<Appointment>, present: (row: Appointment) => void, retry = false, refresh = true) {
    if (!retry && this.state.pendingAppointments.some(item => item.key === pending.key || pending.appointmentId && item.appointmentId === pending.appointmentId)) return
    if (view === this.viewGeneration) this.activePendingKey = pending.key
    this.patch({ pendingAppointments: [...this.state.pendingAppointments.filter(item => item.key !== pending.key), pending], ...(view === this.viewGeneration ? { busy: true, error: null, notice: null, uncertain: false } : {}) })
    try {
      const result = await work()
      const known = [...this.cache.values()].flatMap(day => day.appointments.items).filter(row => row.id === result.id)
      const official = known.reduce((latest, row) => newestAppointment(row, latest), newestAppointment(this.latest.get(result.id), result))
      this.latest.set(official.id, official)
      this.confirmed.set(official.id, { row: official, revision: ++this.revision })
      for (const [date, day] of this.cache) this.cache.set(date, upsertAppointment(day, official))
      this.pendingRetries.delete(pending.key)
      if (view === this.viewGeneration) this.activePendingKey = null
      this.patch({ days: this.state.days.map(day => upsertAppointment(day, official)), pendingAppointments: this.state.pendingAppointments.filter(item => item.key !== pending.key), ...(view === this.viewGeneration ? { busy: false, uncertain: false, confirmingAppointment: false } : {}) })
      if (view === this.viewGeneration) present(official)
      if (refresh) await this.load()
    } catch (error) {
      const uncertain = !(error instanceof AgendaRequestError) || error.status >= 500
      if (uncertain) this.pendingRetries.set(pending.key, () => this.appointmentMutation(pending, view, work, present, true, refresh))
      else { this.pendingRetries.delete(pending.key); if (view === this.viewGeneration) this.activePendingKey = null }
      this.patch({ pendingAppointments: uncertain ? this.state.pendingAppointments.map(item => item.key === pending.key ? { ...item, uncertain: true } : item) : this.state.pendingAppointments.filter(item => item.key !== pending.key) })
      if (view === this.viewGeneration) { this.fail(error); this.patch({ uncertain, busy: false, ...(error instanceof AgendaRequestError && error.status === 409 ? { preview: null } : {}) }) }
      else this.patch({ backgroundError: error instanceof AgendaRequestError ? error.message : "Confirmação pendente. Confira o atendimento antes de repetir." })
    }
  }
  async retryAppointment(key: string) { const retry = this.pendingRetries.get(key); if (this.state.pendingAppointments.find(item => item.key === key)?.uncertain && retry) await retry() }
  private async mutation(work: () => Promise<void>) {
    if (this.state.busy) return
    this.exclusiveMutation = true
    this.patch({ busy: true, error: null, notice: null, uncertain: false })
    let succeeded = false
    try { await work(); succeeded = true; this.retryWork = null; await this.load() }
    catch (error) {
      this.fail(error)
      if (!succeeded && (!(error instanceof AgendaRequestError) || error.status >= 500)) { this.retryWork = work; this.patch({ uncertain: true }) }
      else { this.retryWork = null; if (error instanceof AgendaRequestError && error.status === 409) this.patch({ preview: null }) }
    } finally { this.exclusiveMutation = this.state.uncertain; this.patch({ busy: false }) }
  }
  async retry() { if (this.state.busy) return; if (this.exclusiveMutation && this.retryWork) { await this.mutation(this.retryWork); return }; const pending = this.state.pendingAppointments.find(item => item.key === this.activePendingKey && item.uncertain) ?? this.state.pendingAppointments.find(item => item.uncertain); if (pending) await this.retryAppointment(pending.key); else if (this.retryWork) await this.mutation(this.retryWork) }
}
