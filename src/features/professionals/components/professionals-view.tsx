"use client"
import Image from "next/image"
import { ProfissionaisTop } from "@/features/professionals/components/professionals-top"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { toast } from "sonner"
import Cropper from "react-easy-crop"
import { canAccess } from "@/lib/permissions"

import {
  Edit,
  Trash2,
  UserPlus,
  Users,
  Scissors,
  Banknote,
  Camera,
  User,
  Power,
  type LucideIcon,
} from "lucide-react"

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
} from "@/components/ui/dialog"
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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { TeamController, lookupProfessionalIdentity, normalizedProfessionalEmail, professionalJsonRequest, professionalApiMessage, type IdentityMode, type Professional as Profissional } from "../team"


const PROFESSIONAL_PERMISSION_LEVELS = [
  "BARBER",
  "ASSISTANT",
] as const

const PROFESSIONAL_ROLES = [
  "Barbeiro Proprietário",
  "Barber Master",
  "Barber",
  "Assistente",
] as const

type ProfessionalPermissionLevel =
  (typeof PROFESSIONAL_PERMISSION_LEVELS)[number]

function isProfessionalPermissionLevel(
  value: unknown
): value is ProfessionalPermissionLevel {
  return PROFESSIONAL_PERMISSION_LEVELS.some(
    (permissionLevel) => permissionLevel === value
  )
}

export function ProfissionaisView({ controller: provided }: { controller?: TeamController }) {


  const [team] = useState(() => provided ?? new TeamController())
  const teamState = useSyncExternalStore(team.subscribe, team.getSnapshot, team.getSnapshot)
  const profissionais = teamState.items
  const [search, setSearch] = useState("")
  const [identity, setIdentity] = useState<IdentityMode | "UNKNOWN">("UNKNOWN")
  const [identityChecking, setIdentityChecking] = useState(false)
  const identityRevision = useRef(0)
  const submitting = useRef(false)
  const [saving, setSaving] = useState(false)
  const [photoUrl, setPhotoUrl] = useState("")
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [imageSrc, setImageSrc] = useState("")
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)

  const [professionalName, setProfessionalName] = useState("")
  const [email, setEmail] = useState("")
  const [role, setRole] = useState("")
  const [commission, setCommission] = useState("")

  const [specialties, setSpecialties] = useState<string[]>([])
  const [specialtyInput, setSpecialtyInput] = useState("")
  const [open, setOpen] = useState(false)
  const [editingProfessional, setEditingProfessional] =
    useState<Profissional | null>(null)
  const [pendingInactivation, setPendingInactivation] = useState<Profissional | null>(null)
  const [statusSubmitting, setStatusSubmitting] = useState(false)

  const [permissionLevel, setPermissionLevel] =
    useState<ProfessionalPermissionLevel | "">("")
  const effectiveRole = teamState.authorized ? "BARBERSHOP_OWNER" : null

  useEffect(() => { const timer = setTimeout(() => { void team.load(search) }, search ? 300 : 0); return () => clearTimeout(timer) }, [team, search])

  async function checkIdentity() {
    if (editingProfessional || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return
    const revision = ++identityRevision.current
    setIdentityChecking(true)
    try {
      const mode = await lookupProfessionalIdentity(fetch, email)
      if (revision === identityRevision.current) setIdentity(mode)
    } catch {
      if (revision === identityRevision.current) toast.error("Não foi possível verificar o vínculo.")
    } finally {
      if (revision === identityRevision.current) setIdentityChecking(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

    const linkedProfile = editingProfessional?.identityType === "LINKED_USER"

    if (!linkedProfile && !emailRegex.test(email.trim())) {
      toast.warning("Informe um e-mail válido.")
      return
    }

    if (!professionalName.trim()) {
      toast.warning("Informe o nome do profissional.")
      return
    }

    if (!linkedProfile && !email.trim()) {
      toast.warning("Informe o e-mail do profissional.")
      return
    }

    if (!role.trim()) {
      toast.warning("Selecione o cargo do profissional.")
      return
    }
    if (!linkedProfile && role !== "Barbeiro Proprietário" && !isProfessionalPermissionLevel(permissionLevel)) {
      toast.warning("Selecione um nível de permissão válido.")
      return
    }

    if (specialties.length === 0) {
      toast.warning("Adicione pelo menos uma especialidade.")
      return
    }
    if (!commission.trim()) {
      toast.warning("Informe a comissão do profissional.")
      return
    }

    if (!Number.isInteger(Number(commission)) || Number(commission) < 0 || Number(commission) > 100) {
      toast.warning("A comissão deve estar entre 0 e 100%.")
      return
    }

    const url = editingProfessional
      ? `/api/professionals/${editingProfessional.id}`
      : "/api/professionals"

    const method = editingProfessional ? "PUT" : "POST"

    if (submitting.current) return
    submitting.current = true
    setSaving(true)
    try {
    let uploadedPhotoUrl = photoUrl

    if (photoFile) {
      const formData = new FormData()
      formData.append("file", photoFile)

      const uploadResponse = await fetch("/api/upload", {
        method: "POST",
        body: formData,
      })

      if (!uploadResponse.ok) {
        toast.error("Erro ao enviar imagem.")
        return
      }

      const uploadData = await uploadResponse.json()
      uploadedPhotoUrl = uploadData.url
    }

    const response = await fetch(url, professionalJsonRequest(method, {
        name: professionalName.trim(),
        ...(!linkedProfile ? { email: normalizedProfessionalEmail(email) } : {}),
        role,
        ...(!linkedProfile ? { permissionLevel } : {}),
        commission: Number(commission),
        specialties,
        photoUrl: uploadedPhotoUrl,
    }))

    if (!response.ok) {
      const message = professionalApiMessage(await response.json())
      if (response.status === 400) toast.warning(message)
      else toast.error(message)

      return
    }

    await team.load()
    toast.success(editingProfessional ? "Profissional atualizado com sucesso." : identity === "LINK_EXISTING" ? "Usuário vinculado como profissional." : "Profissional cadastrado com sucesso.")

    setOpen(false)
    setEditingProfessional(null)
    setProfessionalName("")
    setEmail("")
    setRole("")
    setCommission("")
    setSpecialties([])
    setProfessionalName("")
    setEmail("")
    setRole("")
    setCommission("")
    setSpecialties([])
    setPermissionLevel("")
    setPhotoUrl("")
    setImageSrc("")
    setPhotoFile(null)
    } catch {
      toast.error("Não foi possível conectar ao servidor.")
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }


  async function changeProfessionalStatus(item: Profissional) {
    if (statusSubmitting || item.identityType === "LINKED_USER") return
    setStatusSubmitting(true)
    const reactivating = item.status === "INACTIVE"
    try {
      const response = await fetch(`/api/professionals/${item.id}`, {
        method: reactivating ? "PUT" : "DELETE",
        headers: reactivating ? { "Content-Type": "application/json" } : undefined,
        body: reactivating ? JSON.stringify({ status: "ACTIVE" }) : undefined,
      })
      if (!response.ok) {
        toast.error("Não foi possível alterar o status do profissional.")
        return
      }
      await team.load()
      setPendingInactivation(null)
      toast.success(reactivating ? "Profissional reativado." : "Profissional inativado.")
    } catch {
      toast.error("Não foi possível conectar ao servidor.")
    } finally {
      setStatusSubmitting(false)
    }
  }

  function toggleSpecialty(value: string) {
    setSpecialties((prev) =>
      prev.includes(value)
        ? prev.filter((item) => item !== value)
        : [...prev, value]
    )
  }

  function addCustomSpecialty() {
    const value = specialtyInput.trim()

    if (!value) return

    if (specialties.includes(value)) {
      alert("Essa especialidade já foi adicionada.")
      return
    }

    setSpecialties((prev) => [...prev, value])
    setSpecialtyInput("")
  }

  function handleEdit(item: Profissional) {
    setEditingProfessional(item)

    setProfessionalName(item.name)
    setEmail(item.accessEmail ?? "")
    setRole(item.role)
    setPermissionLevel(
      isProfessionalPermissionLevel(item.permissionLevel)
        ? item.permissionLevel
        : ""
    )
    setCommission(String(item.commission))
    setSpecialties(item.specialties ?? [])
    setPhotoUrl(item.photoUrl ?? "")
    setImageSrc(item.photoUrl ?? "")
    setOpen(true)
  }

  return (
    <div className="flex h-screen w-full overflow-hidden  ">
      <div className="flex flex-1 flex-col ">
        {/* Topo fixo */}
        <div className="shrink-0 justify-center">
          <ProfissionaisTop search={search} onSearch={setSearch} />
        </div>
        <Card className="flex items-center bg-[var(--bg)] justify-between rounded-none border-0 border-b border-white/10 px-6 py-6 shadow-sm mb-4">
          <div>
            <h1 className="text-xl font-semibold text-white">
              Equipe de Barbeiros
            </h1>

            <p className="mt-1 text-sm text-muted-foreground">
              Gerencie sua equipe, comissões e disponibilidade.
            </p>
          </div>

          <Dialog open={open} onOpenChange={setOpen} >

            <DialogTrigger asChild>
              <DialogTrigger asChild>
              { canAccess(effectiveRole, "professionals:create")  && (
                <Button
                  onClick={() => {
                    setEditingProfessional(null)
                    identityRevision.current++
                    setIdentity("UNKNOWN")
                    setIdentityChecking(false)

                    setProfessionalName("")
                    setEmail("")
                    setRole("")
                    setPermissionLevel("")
                    setCommission("")
                    setSpecialties([])
                    setOpen(true)
                  }}
                  className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  <UserPlus className="h-4 w-4" />
                  Adicionar Novo Profissional
                </Button>)}
              </DialogTrigger>
            </DialogTrigger>
            <DialogContent className="max-w-7xl border-white/10 bg-[#171717] text-white max-h-[90vh] overflow-hidden flex flex-col">
              <DialogHeader className="flex-row gap-2 border-white/10 ml-6 mt-6 mr-6">
                <UserPlus className="h-6 w-6" />
                <DialogTitle>
                  {editingProfessional
                    ? "Editar Profissional"
                    : "Adicionar Novo Profissional"}
                </DialogTitle>
                {editingProfessional?.identityType === "LINKED_USER" && (
                  <Badge className="bg-primary text-primary-foreground">Proprietário</Badge>
                )}
                <DialogDescription className="sr-only">
                  {editingProfessional
                    ? "Formulário para editar profissional."
                    : "Formulário para cadastrar um novo profissional."}
                </DialogDescription>
              </DialogHeader>
              <div className="border-b border-white/10" />

              <form
                onSubmit={handleSubmit}
                className="flex flex-1 flex-col overflow-hidden"
              >
                {/* DADOS BÁSICOS */}
                <div className="flex-1 overflow-y-auto px-8 py-4 space-y-6">
                  <h3 className="border-l-4 border-yellow-500 pl-3 text-xs font-semibold uppercase tracking-widest text-slate-400">
                    Dados Básicos
                  </h3>

                  <div className="grid grid-cols-[360px_1fr] gap-6">
                    {/* Foto */}
                    <div className="rounded-2xl border border-white/10 bg-black/20 p-5">
                      <div className="space-y-4">
                        <div className="relative h-[260px] w-full overflow-hidden rounded-3xl border border-yellow-500/30 bg-zinc-950">
                          {imageSrc ? (
                            <Cropper
                              image={imageSrc}
                              crop={crop}
                              zoom={zoom}
                              aspect={1}
                              cropShape="round"
                              showGrid={false}
                              onCropChange={setCrop}
                              onZoomChange={setZoom}
                            />
                          ) : (
                            <div className="flex h-full w-full flex-col items-center justify-center gap-3 text-zinc-500">
                              <Camera className="h-12 w-12" />
                              <span className="text-sm">Nenhuma foto selecionada</span>
                            </div>
                          )}
                        </div>

                        {imageSrc && (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between text-xs text-zinc-400">
                              <span>Zoom</span>
                              <span>{zoom.toFixed(1)}x</span>
                            </div>

                            <input
                              type="range"
                              min={1}
                              max={5}
                              step={0.1}
                              value={zoom}
                              onChange={(e) => setZoom(Number(e.currentTarget.value))}
                              className="w-full accent-yellow-500"
                            />
                          </div>
                        )}

                        <label className="block w-full cursor-pointer rounded-xl bg-yellow-500 px-4 py-3 text-center text-sm font-semibold text-black transition hover:bg-yellow-400">
                          Escolher foto

                          <input
                            type="file"
                            accept="image/*"
                            hidden
                            onChange={(e) => {
                              const file = e.currentTarget.files?.[0]
                              if (!file) return

                              setPhotoFile(file)
                              setImageSrc(URL.createObjectURL(file))
                            }}
                          />
                        </label>

                        {imageSrc && (
                          <Button
                            type="button"
                            variant="outline"
                            className="w-full border-red-500/30 text-red-400 hover:bg-red-500/10 hover:text-red-300"
                            onClick={() => {
                              setPhotoFile(null)
                              setImageSrc("")
                              setPhotoUrl("")
                              setZoom(1)
                              setCrop({ x: 0, y: 0 })
                            }}
                          >
                            <Trash2 className="mr-2 h-4 w-4" />
                            Remover foto
                          </Button>
                        )}

                        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-zinc-300">
                          <span className="text-yellow-400">Dica:</span>{" "}
                          use o zoom e arraste a imagem para enquadrar o rosto.
                        </div>
                      </div>
                    </div>

                    {/* Campos */}
                    <div className="space-y-4">
                      <div className="space-y-2">

                        <Label>Nome Completo</Label>
                        <Input
                          placeholder="Ex: Ricardo Silva"
                          value={professionalName}
                          onChange={(e) => setProfessionalName(e.currentTarget.value)}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label htmlFor="professional-email">
                            {editingProfessional?.identityType === "LINKED_USER"
                              ? "E-mail de acesso"
                              : "E-mail profissional"}
                          </Label>
                          <Input
                            id="professional-email"
                            value={email}
                            readOnly={editingProfessional?.identityType === "LINKED_USER"}
                            aria-readonly={editingProfessional?.identityType === "LINKED_USER"}
                            onChange={(e) => { setEmail(e.currentTarget.value); identityRevision.current++; setIdentity("UNKNOWN"); setIdentityChecking(false) }}
                            onBlur={() => { void checkIdentity() }}
                          />
                          {!editingProfessional && <div className="space-y-2" aria-live="polite">
                            <Button type="button" variant="outline" size="sm" disabled={identityChecking || saving} onClick={() => { void checkIdentity() }}>
                              {identityChecking ? "Verificando vínculo..." : "Verificar vínculo"}
                            </Button>
                            {identity === "LINK_EXISTING" && <p className="text-sm text-muted-foreground">Este usuário pertence à barbearia. Seu acesso e sua senha serão preservados; nenhum novo convite será enviado.</p>}
                            {identity === "ALREADY_LINKED" && <p className="text-sm text-destructive">Este usuário já possui um perfil profissional.</p>}
                          </div>}
                          {editingProfessional?.identityType === "LINKED_USER" && (
                            <div className="space-y-2">
                              <p className="text-xs text-muted-foreground">
                                Este e-mail pertence à conta administrativa.
                              </p>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => toast.info("A alteração segura do e-mail da conta ainda não está disponível. Use a área de Perfil/Conta quando ela for liberada.")}
                              >
                                Alterar e-mail da conta
                              </Button>
                            </div>
                          )}
                        </div>

                        <div className="space-y-2">
                          <Label>Cargo / Função</Label>
                          <Select value={role} onValueChange={value => { setRole(value); if (value === "Barbeiro Proprietário") setPermissionLevel("BARBER") }}>
                            <SelectTrigger>
                              <SelectValue placeholder="Selecione o cargo" />
                            </SelectTrigger>

                            <SelectContent>
                              {!PROFESSIONAL_ROLES.includes(role as (typeof PROFESSIONAL_ROLES)[number]) && role && (
                                <SelectItem value={role}>{role}</SelectItem>
                              )}
                              {PROFESSIONAL_ROLES.map((option) => (
                                <SelectItem key={option} value={option}>{option}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-2">
                          {editingProfessional?.identityType === "LINKED_USER" ? (
                            <div className="space-y-3 rounded-lg border border-border/60 bg-muted/20 p-3">
                              <div>
                                <Label>Atuação operacional</Label>
                                <p className="mt-1 text-sm font-medium">Barbeiro</p>
                              </div>
                              <div>
                                <Label>Acesso administrativo</Label>
                                <p className="mt-1 text-sm font-medium">Proprietário da barbearia</p>
                              </div>
                              <p className="text-xs leading-5 text-muted-foreground">
                                O acesso administrativo vem da conta proprietária e não pode ser alterado neste formulário.
                              </p>
                            </div>
                          ) : (
                            <>
                              <Label>Acesso profissional</Label>
                              <Select
                                value={permissionLevel}
                                disabled={role === "Barbeiro Proprietário"}
                                onValueChange={(value) => {
                                  if (isProfessionalPermissionLevel(value)) setPermissionLevel(value)
                                }}
                              >
                                <SelectTrigger>
                                  <SelectValue placeholder="Selecione o acesso" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="BARBER">Barbeiro</SelectItem>
                                  <SelectItem value="ASSISTANT">Assistente</SelectItem>
                                </SelectContent>
                              </Select>
                            </>
                          )}
                        </div>

                        <div className="space-y-2">
                          <Label>Comissão (%)</Label>
                          <Input
                            placeholder="Ex: 40"
                            value={commission}
                            onChange={(e) => setCommission(e.currentTarget.value)}
                          />
                        </div>

                        {/* ESPECIALIDADES */}
                        <div className="space-y-2 ">
                          <Label>Adicionar especialidade</Label>
                          <div className="flex flex-wrap gap-2">

                            {specialties.map((item) => (
                              <Badge key={item} onClick={() => toggleSpecialty(item)} className="cursor-pointer rounded-full border border-yellow-500/30 bg-yellow-500/20 px-2 py-1 text-yellow-300 hover:bg-yellow-500/20">
                                {item}
                              </Badge>
                            ))}




                          </div>
                          <div className="flex gap-2">
                            <Input
                              placeholder="Ex: Luzes, Platinado, Design de barba..."
                              value={specialtyInput}
                              onChange={(e) => setSpecialtyInput(e.currentTarget.value)}
                            />


                            <Button type="button" onClick={addCustomSpecialty}>
                              Adicionar
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>





                {/* BOTÕES */}
                <div className="border-t border-white/10 px-8 py-4">
                  <div className="flex justify-end gap-3">
                    <Button type="button" variant="outline" disabled={saving} onClick={() => setOpen(false)}>
                      Cancelar
                    </Button>

                    <Button
                      type="submit"
                      disabled={saving || identityChecking || (!editingProfessional && identity === "ALREADY_LINKED")}
                      className="bg-yellow-500 text-black hover:bg-yellow-400"
                    >
                      {saving ? "Salvando..." : editingProfessional
                        ? "Salvar Alterações"
                        : identity === "LINK_EXISTING" ? "Vincular usuário existente como profissional" : "Cadastrar Profissional"}
                    </Button>
                  </div>
                </div>
              </form>
            </DialogContent>
          </Dialog>

        </Card>
        <div className="flex-1 overflow-y-auto p-6">



          {teamState.error && <div role="alert" className="mb-4"><p>{teamState.error}</p><Button variant="outline" onClick={() => { void team.load() }}>Tentar novamente</Button></div>}
          {teamState.loading && <p role="status">Carregando equipe...</p>}
          {!teamState.loading && !teamState.error && profissionais.length === 0 && <p className="mb-4 text-muted-foreground">Nenhum profissional encontrado.</p>}
          <Card className=" overflow-hidden border-white/10 bg-[#171717] text-white p-0">
            <Table >
              <TableHeader>
                <TableRow className=" border-white/10 bg-white/[0.03] hover:bg-white/[0.03]">
                  <TableHead>Profissional</TableHead>
                  <TableHead>Cargo</TableHead>
                  <TableHead>Especialidades</TableHead>
                  <TableHead>Comissão</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Ações</TableHead>
                </TableRow>
              </TableHeader>

              <TableBody>
                {profissionais.map((item) => (
                  <TableRow key={item.id} className=" h-36 border-white/10 hover:bg-white/[0.03]">
                    <TableCell>
                      <div className="flex items-center gap-4 ">
                        {item.photoUrl ? (
                          <Image width={64} height={64} unoptimized loading="eager"
                            src={item.photoUrl}
                            alt={item.name}
                            className="h-16 w-16 shrink-0 rounded-full border-2 object-cover object-top border-yellow-500/20 bg-zinc-900  shadow-md"
                          />
                        ) : (
                          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border-2 border-yellow-500/20 bg-zinc-900 text-zinc-500 shadow-md">
                            <User className="h-7 w-7" />
                          </div>
                        )}

                        <div className="min-w-0">
                          <p className="truncate text-base font-semibold text-white">
                            {item.name}
                          </p>

                        </div>
                      </div>
                    </TableCell>

                    <TableCell>
                      <Badge className="rounded-full bg-zinc-700 text-white border-white/10">
                        <span>{item.role}</span>
                      </Badge>
                    </TableCell>

                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {item.specialties?.map((esp: string) => (
                          <Badge key={esp} className="rounded-full border border-yellow-500/30 bg-yellow-500/20 px-2 py-1 text-yellow-300 hover:bg-yellow-500/20">
                            <span>{esp}</span>
                          </Badge>
                        ))}
                      </div>
                    </TableCell>

                    <TableCell>{item.commission}%</TableCell>

                    <TableCell>
                      <Badge variant={item.status === "ACTIVE" ? "outline" : "secondary"}>
                        {item.status === "ACTIVE" ? "Ativo" : item.status === "INACTIVE" ? "Inativo" : "Pendente"}
                      </Badge>
                    </TableCell>

                    <TableCell>
                      <div className="flex gap-2">
                        {canAccess(effectiveRole, "professionals:update") && (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleEdit(item)}
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                        )}
                        {canAccess(effectiveRole, "professionals:delete") && item.identityType !== "LINKED_USER" && (
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={statusSubmitting}
                            aria-label={`${item.status === "INACTIVE" ? "Reativar" : "Inativar"} ${item.name}`}
                            onClick={() => item.status === "INACTIVE"
                              ? void changeProfessionalStatus(item)
                              : setPendingInactivation(item)}
                          >
                            <Power className="h-4 w-4" />
                            <span className="sr-only">{item.status === "INACTIVE" ? "Reativar" : "Inativar"}</span>
                          </Button>
                        )}
                      </div>
                    </TableCell>

                  </TableRow>
                ))}
              </TableBody>
            </Table>

          </Card>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3 mt-4" aria-label="Indicadores da equipe">
            <MetricCard title="Total equipe" value={teamState.loading || teamState.error ? "—" : String(teamState.summary.total)} icon={Users} />
            <MetricCard title="Ativos" value={teamState.loading || teamState.error ? "—" : String(teamState.summary.active)} icon={Scissors} />
            <MetricCard title="Média de comissão" value={teamState.loading || teamState.error ? "—" : teamState.summary.averageCommission === null ? "Sem dados" : `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(teamState.summary.averageCommission)}%`} icon={Banknote} />
          </div>
        </div>


      </div>

      <AlertDialog open={pendingInactivation !== null} onOpenChange={(open) => {
        if (!open && !statusSubmitting) setPendingInactivation(null)
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Inativar profissional?</AlertDialogTitle>
            <AlertDialogDescription>
              O profissional deixará de aparecer para novos agendamentos, mas seu cadastro e histórico serão preservados.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={statusSubmitting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={statusSubmitting || !pendingInactivation}
              onClick={(event) => {
                event.preventDefault()
                if (pendingInactivation) void changeProfessionalStatus(pendingInactivation)
              }}
            >
              {statusSubmitting ? "Inativando..." : "Inativar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </div>




  )
}

function MetricCard({
  title,
  value,
  icon: Icon,
}: {
  title: string
  value: string
  icon: LucideIcon
}) {
  return (
    <Card className="border-white/10 bg-[#171717] text-white">
      <CardContent className="flex items-center justify-between p-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            {title}
          </p>

          <h3 className="mt-2 text-2xl font-bold">{value}</h3>
        </div>

        <div className="rounded-md bg-primary/30 p-3 text-primary">
          <Icon className="h-5 w-5" />
        </div>
      </CardContent>
    </Card>
  )
}
