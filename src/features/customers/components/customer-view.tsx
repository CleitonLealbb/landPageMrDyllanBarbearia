"use client"

import { useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import {
  CalendarClock,
  CalendarDays,
  CircleDollarSign,
  Edit,
  FileText,
  History,
  Mail,
  Phone,
  Plus,
  Search,
  Trash2,
  UserRound,
  Users,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { toast } from "sonner"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { SidebarTrigger } from "@/components/ui/sidebar"

import { CustomerFormDialog } from "./customer-form-dialog"
import { emptyCustomerForm, customerFormPayload, validateCustomerForm, submitCustomerOnce, type CustomerForm, type CustomerFormErrors } from "../form"
import { localToday } from "@/lib/customers/details"
import { CustomerRelationship } from "./customer-relationship"
import { CustomerBenefits } from "@/features/benefits/components/customer-benefits"
import { customerRequest } from "../api"
import { normalizedPhone } from "@/lib/customers/profile"
import { statusNames } from "@/features/agenda/helpers"
import type { CustomerProfile, CustomerDetail, CustomerPage } from "../types"

// Types
type CustomerStatus = "ACTIVE" | "BLOCKED"

type CustomerAppointment = {
  id: string
  date: string
  service: string
  professional: string
  amount: number
  status: keyof typeof statusNames
}

type Customer = {
  id: string
  code: string
  cpfMasked: string | null
  preferredProfessionalId: string | null
  preferredProfessional: { id: string; name: string } | null
  marketingConsent: boolean
  name: string
  phone: string
  email?: string
  birthDate?: string
  notes?: string
  status: CustomerStatus
  createdAt: string
  updatedAt: string
  totalRevenue: number | null
  revenueShare: number | null
  averageTicket: number | null
  appointmentCount: number | null
  nextAppointment?: CustomerAppointment
  recentAppointments: CustomerAppointment[]
}

type FormErrors = CustomerFormErrors
const emptyForm = emptyCustomerForm

function profileCustomer(row: CustomerProfile): Customer {
  return { ...row, email: row.email ?? undefined, birthDate: row.birthDate ?? undefined, notes: row.notes ?? undefined, totalRevenue: null, revenueShare: null, averageTicket: null, appointmentCount: null, recentAppointments: [] }
}
function detailCustomer(row: CustomerDetail): Customer {
  return { ...profileCustomer(row), totalRevenue: row.totalRevenue, revenueShare: row.revenueShare, averageTicket: row.averageTicket, appointmentCount: row.appointmentCount,
    recentAppointments: row.recentAppointments.map(a => ({ ...a, date: a.date! })), nextAppointment: row.nextAppointment?.date ? { ...row.nextAppointment, date: row.nextAppointment.date } : undefined }
}

function formatBirthDate(value?: string) {
  if (!value) return "Não informado"

  const [year, month, day] = value.split("-")
  return `${day}/${month}/${year}`
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value)
}

function formatAppointmentDate(value: string, timezone: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(value))
}

function statusLabel(status: CustomerStatus) {
  return status === "ACTIVE" ? "Ativo" : "Inativo"
}

function getInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase()
}

export function CustomerView() {
  // Component state
  const [customers, setCustomers] = useState<Customer[]>([])
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    null
  )
  const [search, setSearch] = useState("")
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null)
  const [customerToDelete, setCustomerToDelete] = useState<Customer | null>(null)
  const [form, setForm] = useState<CustomerForm>(emptyForm)
  const [formErrors, setFormErrors] = useState<FormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [timezone, setTimezone] = useState<string | null>(null)
  const [professionals, setProfessionals] = useState<CustomerPage["professionals"]>([])
  const [today, setToday] = useState<string | undefined>(undefined)
  const [counts, setCounts] = useState({ total: 0, active: 0, inactive: 0 })
  const [loading, setLoading] = useState(true), [error, setError] = useState<string | null>(null)
  const [detail, setDetail] = useState<Customer | null>(null), [detailLoading, setDetailLoading] = useState(false)
  const [page, setPage] = useState(1), [hasMore, setHasMore] = useState(false), [revision, setRevision] = useState(0)
  const write = useRef<{ signature: string; key: string } | null>(null), submitting = useRef(false)
  useEffect(() => {
    let active = true
    const timer = setTimeout(() => {
      setLoading(true); setError(null)
      void customerRequest<CustomerPage>("/search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ page, query: search.trim() }) }).then(data => {
        if (!active) return
        setTimezone(data.timezone); setProfessionals(data.professionals); setToday(localToday(data.timezone, Date.now())); setCounts(data.counts); setHasMore(data.hasMore)
        setCustomers(previous => page === 1 ? data.items.map(profileCustomer) : [...new Map([...previous, ...data.items.map(profileCustomer)].map(row => [row.id, row])).values()])
      }).catch(error => { if (active) setError(error instanceof Error ? error.message : "Erro ao carregar clientes.") }).finally(() => { if (active) setLoading(false) })
    }, 250)
    return () => { active = false; clearTimeout(timer) }
  }, [page, search, revision])


  // Search and pagination are authoritative on the tenant-scoped server.
  const filteredCustomers = customers

  // Form helpers
  function resetForm() {
    setEditingCustomer(null)
    setForm(emptyForm)
    setFormErrors({}); setFormError(null)
    setIsSaving(false)
  }

  function handleDialogOpenChange(open: boolean) {
    if (submitting.current) return
    setIsDialogOpen(open)

    if (!open) resetForm()
  }

  function openNewCustomerDialog() {
    if (submitting.current) return
    write.current = null
    resetForm()
    setIsDialogOpen(true)
  }

  function openEditCustomerDialog(customer: Customer) {
    if (submitting.current) return
    write.current = null
    setEditingCustomer(customer)
    setForm({
      name: customer.name,
      phone: customer.phone,
      email: customer.email ?? "",
      birthDate: customer.birthDate ?? "",
      notes: customer.notes ?? "",
      status: customer.status,
      cpf: undefined,
      cpfAction: "KEEP",
      preferredProfessionalId: customer.preferredProfessionalId ?? "",
      marketingConsent: customer.marketingConsent,
    })
    setFormErrors({}); setFormError(null)
    setIsDialogOpen(true)
  }

  function updateForm(change: Partial<CustomerForm>) {
    setForm(current => ({ ...current, ...change }))
    setFormErrors(current => {
      const next = { ...current }
      for (const key of Object.keys(change) as (keyof CustomerForm)[]) delete next[key]
      return next
    })
    setFormError(null)
  }

  function validateForm() {
    const errors: FormErrors = validateCustomerForm(form, today)

    if (!form.name.trim()) errors.name = "Informe o nome do cliente."
    if (!form.phone.trim()) errors.phone = "Informe o telefone do cliente."

    // Compare only phone digits to prevent formatted duplicates.
    const phoneKey = normalizedPhone(form.phone)
    if (form.phone.trim() && !phoneKey) errors.phone = "Informe um telefone brasileiro com DDD."
    const phoneAlreadyExists = customers.some(
      (customer) =>
        // Keep the currently edited customer out of the duplicate check.
        customer.id !== editingCustomer?.id &&
        normalizedPhone(customer.phone) === phoneKey
    )

    if (form.phone.trim() && phoneAlreadyExists) {
      errors.phone = "Já existe um cliente com este telefone."
    }

    setFormErrors(errors)

    return Object.keys(errors).length === 0
  }

  // Customer creation and editing
  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current || !validateForm()) return
    await submitCustomerOnce(submitting, async () => {
    setIsSaving(true); setFormError(null)
    try {
      const payload = customerFormPayload(form, editingCustomer?.updatedAt)
      const path = editingCustomer ? `/${encodeURIComponent(editingCustomer.id)}` : "", method = editingCustomer ? "PATCH" : "POST"
      const signature = `${method}:${path}:${JSON.stringify(payload)}`
      if (write.current?.signature !== signature) write.current = { signature, key: crypto.randomUUID() }
      const saved = await customerRequest<CustomerProfile>(path, { method, headers: { "Content-Type": "application/json", "Idempotency-Key": write.current.key }, body: JSON.stringify(payload) })
      write.current = null
      setCustomers(rows => [profileCustomer(saved), ...rows.filter(row => row.id !== saved.id)])
      setSelectedCustomerId(saved.id); setSearch(""); setPage(1); setRevision(n => n + 1)
      toast.success(editingCustomer ? "Cliente atualizado com sucesso." : "Cliente cadastrado com sucesso.")
      setIsDialogOpen(false); resetForm()
    } catch (error) {
      const message = error instanceof Error ? error.message : "Erro ao salvar cliente."
      if (/telefone/i.test(message)) setFormErrors(current => ({ ...current, phone: message }))
      else if (/nascimento/i.test(message)) setFormErrors(current => ({ ...current, birthDate: message }))
      else if (/barbeiro preferido/i.test(message)) setFormErrors(current => ({ ...current, preferredProfessionalId: message }))
      else setFormError(message)
    }
    finally { setIsSaving(false) }
    })
  }
  async function handleDeleteCustomer() {
    if (!customerToDelete || submitting.current) return
    submitting.current = true; setIsSaving(true)
    try {
      const payload = { status: "BLOCKED", expectedUpdatedAt: customerToDelete.updatedAt }
      const signature = `inactivate:${customerToDelete.id}:${JSON.stringify(payload)}`
      if (write.current?.signature !== signature) write.current = { signature, key: crypto.randomUUID() }
      const saved = await customerRequest<CustomerProfile>(`/${encodeURIComponent(customerToDelete.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json", "Idempotency-Key": write.current.key }, body: JSON.stringify(payload) })
      write.current = null; setCustomers(rows => rows.map(row => row.id === saved.id ? profileCustomer(saved) : row)); setRevision(n => n + 1); setCustomerToDelete(null); toast.success("Cliente inativado. O histórico foi preservado.")
    } catch (error) { const message = error instanceof Error ? error.message : "Erro ao inativar."; setError(message); toast.error(message) }
    finally { submitting.current = false; setIsSaving(false) }
  }

  const hasCustomers = customers.length > 0
  const hasSearchResults = filteredCustomers.length > 0
  const selectedCustomer =
    filteredCustomers.find((customer) => customer.id === selectedCustomerId) ??
    filteredCustomers[0] ??
    null
  const detailId = selectedCustomer?.id
  useEffect(() => {
    let active = true
    if (!detailId) return
    const timer = setTimeout(() => {
    setDetailLoading(true); setDetail(null)
    void customerRequest<CustomerDetail>(`/${encodeURIComponent(detailId)}`).then(data => { if (active) { setDetail(detailCustomer(data)); setTimezone(data.timezone) } }).catch(error => { if (active) setError(error instanceof Error ? error.message : "Erro ao carregar cliente.") }).finally(() => { if (active) setDetailLoading(false) })
    }, 0)
    return () => { active = false; clearTimeout(timer) }
  }, [detailId, revision])
  const activeCustomers = counts.active, inactiveCustomers = counts.inactive


  return (
    <div >


     <SidebarTrigger className="mt-5 ml-5"/>
    <div className="flex w-full min-w-0 max-w-full flex-col gap-7 overflow-x-hidden p-4 text-foreground md:p-6 lg:p-8">
      {/* Header */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight"> Clientes</h2>
          <p className="mt-1 text-base text-muted-foreground">
            Consulte e gerencie os clientes da sua barbearia.
          </p>
        </div>

        <Button
          type="button"
          data-customer-new-trigger
          onClick={openNewCustomerDialog}
          variant="ghost"
          className="w-full gap-2 bg-primary text-base font-medium text-primary-foreground hover:bg-primary/90 sm:w-auto"
        >
          <Plus className="h-4 w-4" />
          Novo cliente
        </Button>
      </header>

      {error && <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm">{error} <Button variant="outline" size="sm" onClick={() => setRevision(n => n + 1)}>Atualizar</Button></p>}
      {/* Summary cards */}
      <section className="flex min-w-0 flex-col gap-4 xl:flex-row">
        <div className="w-full xl:w-[clamp(360px,28vw,430px)] xl:shrink-0">
          <SummaryCard label="Clientes cadastrados" value={counts.total} icon={Users} />
        </div>
        <div className="grid min-w-0 flex-1 grid-cols-1 gap-4 md:grid-cols-2">
          <SummaryCard label="Clientes ativos" value={activeCustomers} icon={UserRound} tone="active" />
          <SummaryCard label="Clientes inativos" value={inactiveCustomers} icon={UserRound} tone="inactive" />
        </div>
      </section>

      {/* Customers master-detail area */}
      {error && !hasCustomers ? <Card><CardContent className="p-6 text-sm text-muted-foreground">Clientes indisponíveis. Confira a mensagem acima e tente atualizar.</CardContent></Card> : loading && !hasCustomers ? <p role="status">Carregando clientes...</p> : !hasCustomers ? (
        <Card>
          <CardContent className="flex min-h-72 flex-col items-center justify-center gap-4 p-8 text-center">
            <div className="rounded-full bg-muted p-4">
              <Users className="h-8 w-8 text-muted-foreground" />
            </div>
            <div>
              <h3 className="font-semibold">Nenhum cliente cadastrado</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Cadastre o primeiro cliente para começar.
              </p>
            </div>
            <Button type="button" onClick={openNewCustomerDialog} className="gap-2 bg-primary">
              <Plus className="h-4 w-4" />
              Novo cliente
            </Button>
          </CardContent>
        </Card>
      ) : (
        <section className="flex w-full min-w-0 flex-col gap-4 xl:flex-row xl:items-stretch">
          {/* Customer list */}
          <Card className="w-full min-w-0 overflow-hidden border-border bg-card shadow-none xl:w-[clamp(360px,28vw,430px)] xl:shrink-0">
            <div className="border-b border-border/50 p-5">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(event) => { setSearch(event.currentTarget.value); setPage(1) }}
                  placeholder="Nome, telefone, e-mail, CPF completo ou código"
                  className="h-11 rounded-xl border-border bg-background pl-11 shadow-none focus-visible:border-primary/60"
                />
              </div>
              <p className="mt-4 text-xs text-muted-foreground">
                {filteredCustomers.length} de {customers.length} clientes
              </p>
            </div>

            <CardContent className="p-0">
              {!hasSearchResults ? (
                <div className="flex min-h-52 flex-col items-center justify-center gap-2 p-6 text-center">
                  <Search className="h-7 w-7 text-muted-foreground" />
                  <p className="font-medium">Nenhum cliente encontrado</p>
                  <p className="text-sm text-muted-foreground">
                    Tente outro nome ou telefone.
                  </p>
                </div>
              ) : (
                <div className="max-h-[29rem] overflow-y-auto overscroll-contain py-2">
                  {filteredCustomers.map((customer) => {
                    const isSelected = selectedCustomer?.id === customer.id

                    return (
                      <button
                        type="button"
                        key={customer.id}
                        onClick={() => setSelectedCustomerId(customer.id)}
                        className={`group relative grid w-full min-w-0 grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-4 px-5 py-4 text-left transition-colors duration-150 hover:bg-muted/50 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-inset ${isSelected
                            ? "bg-primary/[0.07] shadow-[inset_3px_0_0_hsl(var(--primary))]"
                            : ""
                          }`}
                      >
                        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold tracking-wide transition-colors ${isSelected
                            ? "bg-primary/15 text-primary"
                            : "bg-muted text-foreground"
                          }`}>
                          {getInitials(customer.name)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-base font-semibold">
                            {customer.name}
                          </p>
                          <p className="mt-0.5 truncate text-sm text-muted-foreground">
                            {customer.phone}
                          </p>
                          {customer.cpfMasked && <p className="text-xs text-muted-foreground">{customer.cpfMasked}</p>}
                          {timezone && <CustomerRelationship createdAt={customer.createdAt} timezone={timezone} compact />}
                        </div>
                        <div className="flex flex-col items-end gap-1"><Badge variant="outline">{customer.code}</Badge><StatusBadge status={customer.status} /></div>
                      </button>
                    )
                  })}
                </div>
              )}
              {hasMore && <Button variant="outline" disabled={loading} className="m-4" onClick={() => setPage(n => n + 1)}>Carregar mais clientes</Button>}
            </CardContent>
          </Card>

          {/* Selected customer details */}
          <div className="min-w-0 flex-1">
            {selectedCustomer ? (
              <CustomerDetails
                customer={detail?.id === selectedCustomer.id ? detail : selectedCustomer}
                loading={detailLoading || detail?.id !== selectedCustomer.id}
                timezone={timezone!}
                onEdit={openEditCustomerDialog}
                onDelete={setCustomerToDelete}
              />
            ) : (
              <Card className="h-full w-full">
                <CardContent className="flex min-h-72 items-center justify-center p-8 text-center text-sm text-muted-foreground">
                  Selecione um cliente para visualizar seus detalhes.
                </CardContent>
              </Card>
            )}
          </div>
        </section>
      )}

      <CustomerFormDialog open={isDialogOpen} onOpenChange={handleDialogOpenChange} form={form} onChange={updateForm} onSubmit={handleSubmit} saving={isSaving} errors={formErrors} error={formError} editing={editingCustomer} today={today} professionals={professionals} />

      {/* Delete confirmation dialog */}
      <AlertDialog
        open={Boolean(customerToDelete)}
        onOpenChange={(open) => {
          if (!open) setCustomerToDelete(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Inativar cliente?</AlertDialogTitle>
            <AlertDialogDescription>
              O cadastro de {customerToDelete?.name ?? "este cliente"} ficará inativo. A data original e o histórico serão preservados; a reativação pode ser feita em Editar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel type="button">Cancelar</AlertDialogCancel>
            <AlertDialogAction
              type="button"
              onClick={handleDeleteCustomer}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Inativar cliente
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
    </div>
  )
}

// Summary cards
function SummaryCard({
  label,
  value,
  icon: Icon,
  tone = "default",
}: {
  label: string
  value: number
  icon: LucideIcon
  tone?: "default" | "active" | "inactive"
}) {
  const iconClassName =
    tone === "active"
      ? "bg-primary/10 text-primary"
      : tone === "inactive"
        ? "bg-muted text-muted-foreground"
        : "bg-primary/10 text-primary"

  return (
    <Card className="h-full min-h-36 w-full min-w-0 border-border/30 bg-card text-card-foreground shadow-none">
      <CardContent className="flex h-full min-h-36 min-w-0 items-center justify-between gap-4 p-6">
        <div className="min-w-0">
          <p className="text-base text-muted-foreground">{label}</p>
          <p className="mt-1 text-4xl font-bold tracking-tight text-foreground tabular-nums">
            {value}
          </p>
        </div>
        <div className={`rounded-2xl p-3.5 ${iconClassName}`}>
          <Icon className="h-6 w-6" strokeWidth={1.8} />
        </div>
      </CardContent>
    </Card>
  )
}

// Selected customer details
function CustomerDetails({
  timezone,
  loading,
  customer,
  onEdit,
  onDelete,
}: {
  customer: Customer
  timezone: string
  loading: boolean
  onEdit: (customer: Customer) => void
  onDelete: (customer: Customer) => void
}) {
  if (loading) return <Card><CardContent className="space-y-3 p-6"><h3 className="font-semibold">{customer.name}</h3><CustomerRelationship createdAt={customer.createdAt} timezone={timezone} /><p role="status" className="text-sm text-muted-foreground">Carregando histórico do cliente...</p></CardContent></Card>
  return (
    <Card className="h-full w-full min-w-0 overflow-x-hidden border-border bg-card shadow-none">
      <CardContent className="p-0" aria-busy={loading}>
        {loading && <p role="status" className="p-4 text-sm text-muted-foreground">Carregando histórico do cliente...</p>}
        <div className="border-b border-border/50 p-5 sm:p-6 md:p-8">
          <div className="grid min-w-0 grid-cols-1 gap-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div className="flex min-w-0 items-center gap-5">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-muted text-2xl font-bold tracking-wide text-foreground">
                {getInitials(customer.name)}
              </div>
              <div className="min-w-0">
                <h3 className="truncate text-2xl font-bold tracking-tight md:text-3xl">
                  {customer.name}
                </h3>
                <p className="text-sm font-medium text-primary">{customer.code}</p>
                <CustomerRelationship createdAt={customer.createdAt} timezone={timezone} />
                <div className="mt-2 flex flex-wrap items-center gap-2.5">
                  <StatusBadge status={customer.status} />
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Phone className="h-3.5 w-3.5" />
                    {customer.phone}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex min-w-0 gap-2 sm:justify-self-end">
              <Button
                type="button"
                variant="outline"
                className="h-10 flex-1 gap-2 border-transparent bg-muted/50 shadow-none hover:bg-muted/50 sm:flex-none"
                onClick={() => onEdit(customer)}
              >
                <Edit className="h-4 w-4" />
                Editar
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-10 flex-1 gap-2 border-transparent bg-destructive text-destructive-foreground shadow-none hover:bg-destructive/90 sm:flex-none"
                disabled={customer.status === "BLOCKED"}
                onClick={() => onDelete(customer)}
              >
                <Trash2 className="h-4 w-4" />
                Inativar
              </Button>
            </div>
          </div>
        </div>

        <div className="space-y-8 p-5 sm:p-6 md:p-8">
          <CustomerBenefits customerId={customer.id} />
          <section>
            <h4 className="mb-4 text-sm font-semibold text-foreground">Visão geral</h4>
            <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-3">
              <OperationalCard icon={CircleDollarSign} label="Receita gerada">
                <p className="text-xl font-bold">{customer.totalRevenue === null ? "A carregar" : formatCurrency(customer.totalRevenue)}</p>
                <p className="text-xs text-muted-foreground">
                  {customer.revenueShare?.toLocaleString("pt-BR") ?? "—"}% da receita total
                </p>
              </OperationalCard>

              <OperationalCard icon={History} label="Histórico">
                <p className="text-xl font-bold">{customer.appointmentCount ?? "—"} atendimentos</p>
                <p className="text-xs text-muted-foreground">
                  Ticket médio de {customer.averageTicket === null ? "—" : formatCurrency(customer.averageTicket)}
                </p>
              </OperationalCard>

              <OperationalCard icon={CalendarClock} label="Próximo atendimento">
                {customer.nextAppointment ? (
                  <>
                    <p className="text-sm font-semibold">
                      {formatAppointmentDate(customer.nextAppointment.date, timezone)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {customer.nextAppointment.service}
                    </p>
                  </>
                ) : (
                  <p className="text-sm font-semibold text-muted-foreground">Não agendado</p>
                )}
              </OperationalCard>
            </div>
          </section>

          <section>
            <h4 className="mb-4 text-sm font-semibold text-foreground">Histórico recente</h4>
            <div className="divide-y divide-border/20 rounded-xl border border-border/30 bg-muted/10 px-4">
              {customer.recentAppointments.length > 0 ? (
                customer.recentAppointments.map((appointment) => (
                  <div
                    key={appointment.id}
                    className="grid min-w-0 gap-3 py-4 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] sm:items-center"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{appointment.service}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {formatAppointmentDate(appointment.date, timezone)}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm">{appointment.professional}</p>
                      <AppointmentStatusBadge status={appointment.status} />
                    </div>
                    <p className="text-sm font-semibold tabular-nums">
                      {formatCurrency(appointment.amount)}
                    </p>
                  </div>
                ))
              ) : (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  Nenhum atendimento registrado.
                </p>
              )}
            </div>
          </section>

          <section>
            <h4 className="mb-5 text-sm font-semibold text-foreground">Informações pessoais</h4>
            <div className="grid min-w-0 grid-cols-1 gap-x-10 gap-y-7 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <DetailItem icon={Phone} label="Telefone" value={customer.phone} />
              <DetailItem icon={Mail} label="E-mail" value={customer.email ?? "Não informado"} />
              <DetailItem icon={CalendarDays} label="Nascimento" value={formatBirthDate(customer.birthDate)} />
              <DetailItem icon={UserRound} label="Status" value={statusLabel(customer.status)} />
              <DetailItem icon={FileText} label="CPF" value={customer.cpfMasked ?? "Não informado"} />
              <DetailItem icon={UserRound} label="Barbeiro preferido" value={customer.preferredProfessional?.name ?? "Sem preferência"} />
              <DetailItem icon={Mail} label="Comunicações e promoções" value={customer.marketingConsent ? "Consentimento autorizado" : "Não autorizado"} />
              <DetailItem icon={CalendarClock} label="Última atualização" value={formatAppointmentDate(customer.updatedAt, timezone)} />
            </div>
          </section>

          <section className="border-t border-border/30 pt-6">
            <DetailItem
              icon={FileText}
              label="Observações"
              value={customer.notes ?? "Nenhuma observação registrada."}
            />
          </section>
        </div>
      </CardContent>
    </Card>
  )
}

function OperationalCard({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon
  label: string
  children: ReactNode
}) {
  return (
    <div className="min-w-0 rounded-xl border border-border/30 bg-muted/10 p-4">
      <div className="mb-4 flex items-center gap-2 text-muted-foreground">
        <Icon className="h-4 w-4" strokeWidth={1.8} />
        <p className="text-xs font-medium uppercase tracking-wide">{label}</p>
      </div>
      <div className="space-y-1.5">{children}</div>
    </div>
  )
}

function AppointmentStatusBadge({
  status,
}: {
  status: CustomerAppointment["status"]
}) {
  const labels = statusNames

  return (
    <span className="mt-1 block text-xs text-muted-foreground">
      {labels[status]}
    </span>
  )
}

function DetailItem({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon
  label: string
  value: string
}) {
  return (
    <div className="flex w-full min-w-0 gap-4 overflow-hidden">
      <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center text-muted-foreground">
        <Icon className="h-4 w-4" strokeWidth={1.8} />
      </div>
      <div className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </p>
        <p className="mt-1 min-w-0 break-words text-base font-medium leading-relaxed [overflow-wrap:anywhere]">{value}</p>
      </div>
    </div>
  )
}

function StatusBadge({ status }: { status: CustomerStatus }) {
  return (
    <Badge
      variant="outline"
      className={
        status === "ACTIVE"
          ? "border-primary/30 bg-primary/10 text-primary"
          : "border-border/50 bg-muted text-muted-foreground"
      }
    >
      {statusLabel(status)}
    </Badge>
  )
}
