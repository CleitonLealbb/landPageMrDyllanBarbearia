import { randomBytes } from "node:crypto"
import { Prisma, type PrismaClient } from "@prisma/client"
import { z } from "zod"
import type { Session } from "@/lib/auth/session"
import { adminProfessionalSelect } from "./admin-presentation"
import type { ProfessionalDiagnostic } from "./diagnostic"

export class ProfessionalError extends Error {
  constructor(readonly status: number, message: string, readonly fields: readonly string[] = []) { super(message) }
}
export function requireProfessionalOwner(session: Session | null) {
  if (!session) throw new ProfessionalError(401, "Nao autenticado.")
  if (session.type !== "USER" || session.globalRole !== null || session.tenantRole !== "BARBERSHOP_OWNER" || !session.barbershopId) throw new ProfessionalError(403, "Acesso negado.")
  return session
}
export const professionalEmail = z.string().trim().toLowerCase().email().max(254)
const createSchema = z.object({
  name: z.string().trim().min(1).max(150),
  email: professionalEmail,
  role: z.string().trim().min(1).max(100),
  permissionLevel: z.enum(["BARBER", "ASSISTANT"]),
  commission: z.number().int().min(0).max(100),
  specialties: z.array(z.string().trim().min(1).max(100)).min(1).max(50),
  // Zod can evaluate refinements on an invalid URL before trying the empty
  // union branch. Never construct URL here: new URL("") throws TypeError.
  photoUrl: z.union([z.url().refine(value => /^https?:\/\//i.test(value)), z.literal("")]).optional(),
})
type Database = Pick<Prisma.TransactionClient, "barbershopUser" | "professional" | "user">
type Client = Pick<PrismaClient, "$transaction">
type Owner = ReturnType<typeof requireProfessionalOwner>

export async function verifyProfessionalOwner(db: Pick<Database, "barbershopUser">, session: Owner) {
  const membership = await db.barbershopUser.findFirst({ where: { userId: session.userId, barbershopId: session.barbershopId, role: "BARBERSHOP_OWNER", barbershop: { status: "ACTIVE" } }, select: { id: true } })
  if (!membership) throw new ProfessionalError(403, "Acesso negado.")
}

// Never expose a global User lookup to the browser. Foreign and absent accounts
// have exactly the same discovery response; only tenant memberships are visible.
async function tenantIdentity(db: Database, tenant: string, email: string) {
  return db.barbershopUser.findFirst({ where: { barbershopId: tenant, user: { email: { equals: email, mode: "insensitive" } } }, select: { userId: true } })
}
export async function professionalIdentity(db: Database, session: Owner, rawEmail: unknown) {
  const email = professionalEmail.parse(rawEmail)
  const membership = await tenantIdentity(db, session.barbershopId, email)
  if (!membership) return { mode: "INVITE" as const }
  const existing = await db.professional.findFirst({ where: { barbershopId: session.barbershopId, userId: membership.userId }, select: { id: true } })
  return { mode: existing ? "ALREADY_LINKED" as const : "LINK_EXISTING" as const }
}

export function validateProfessionalInput(rawInput: unknown) {
  if (rawInput && typeof rawInput === "object" && "userId" in rawInput) throw new ProfessionalError(400, "Campo de vinculo nao permitido neste fluxo.", ["userId"])
  return createSchema.parse(rawInput)
}
export async function createProfessional(client: Client, rawSession: Session | null, rawInput: unknown, step: ProfessionalDiagnostic = async (_stage, work) => work()) {
  const session = requireProfessionalOwner(rawSession)
  const input = await step("validate", () => validateProfessionalInput(rawInput))
  try {
    return await step("transaction", () => client.$transaction(async tx => {
      await step("authorize_transaction", () => verifyProfessionalOwner(tx, session))
      const membership = await step("resolve_identity", () => tenantIdentity(tx, session.barbershopId, input.email))
      if (membership) {
        const linked = await step("check_link", () => tx.professional.findFirst({ where: { barbershopId: session.barbershopId, userId: membership.userId }, select: { id: true } }))
        if (linked) throw new ProfessionalError(409, "Este usuário já possui um perfil profissional.")
      }
      const duplicate = await step("check_duplicate", () => tx.professional.findFirst({ where: { barbershopId: session.barbershopId, OR: [{ name: { equals: input.name, mode: "insensitive" } }, { email: { equals: input.email, mode: "insensitive" } }, { membership: { user: { email: { equals: input.email, mode: "insensitive" } } } }] }, select: { id: true } }))
      if (duplicate) throw new ProfessionalError(409, "Ja existe um profissional com esse nome ou e-mail.")
      if (!membership && await step("check_global_identity", () => tx.user.findUnique({ where: { email: input.email }, select: { id: true } }))) throw new ProfessionalError(409, "Nao foi possivel criar o profissional com esse e-mail.")
      const invitation = membership ? null : { token: randomBytes(32).toString("hex"), expires: new Date(Date.now() + 86400000) }
      const professional = await step("create_professional", () => tx.professional.create({ data: {
        name: input.name, barbershopId: session.barbershopId,
        email: membership ? null : input.email,
        ...(membership ? { userId: membership.userId } : {}),
        role: input.role, permissionLevel: input.role === "Barbeiro Proprietário" ? "BARBER" : input.permissionLevel,
        commission: input.commission, specialties: [...new Set(input.specialties)], photoUrl: input.photoUrl || null,
        status: membership ? "ACTIVE" : "PENDING",
        ...(invitation ? { inviteToken: invitation.token, inviteExpires: invitation.expires } : {}),
      }, select: adminProfessionalSelect }))
      return { professional, invitation }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5000, timeout: 10000 }))
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) throw new ProfessionalError(409, "Não foi possível concluir o cadastro por conflito. Atualize a equipe antes de tentar novamente.")
    throw error
  }
}

export function teamSummary(rows: ReadonlyArray<{ status: string; commission: number }>) {
  const valid = rows.filter(row => Number.isInteger(row.commission) && row.commission >= 0 && row.commission <= 100)
  return { total: rows.length, active: rows.filter(row => row.status === "ACTIVE").length, averageCommission: valid.length ? valid.reduce((sum, row) => sum + row.commission, 0) / valid.length : null }
}
