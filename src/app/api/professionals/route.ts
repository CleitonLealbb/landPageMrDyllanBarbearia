import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { Resend } from "resend"
import { adminProfessionalSelect, presentAdminProfessional } from "@/lib/professionals/admin-presentation"
import { createProfessional, ProfessionalError, teamSummary, validateProfessionalInput } from "@/lib/professionals/management"
import { professionalOwner, professionalErrorResponse } from "@/lib/professionals/http"
import { professionalDiagnostic, professionalContentType } from "@/lib/professionals/diagnostic"
import { readProfessionalBody } from "@/lib/professionals/request"

export async function POST(req: Request) {
  const step = professionalDiagnostic(professionalContentType(req))
  const reply = (body: unknown, status = 200) => step("serialize_response", () => NextResponse.json(body, { status }))
  try {
    const { session, shop } = await step("authorize", () => professionalOwner())
    const body = await readProfessionalBody(req, step)
    const input = await step("validate", () => validateProfessionalInput(body))
    const { professional, invitation } = await step("service", () => createProfessional(prisma, session, input, step))
    const dto = await step("serialize_response", () => presentAdminProfessional(professional))
    if (!invitation) return await reply(dto, 201)
    if (!process.env.RESEND_API_KEY) return await reply({ ...dto, message: "Profissional criado, mas RESEND_API_KEY nao configurada." }, 201)
    const inviteLink = `${process.env.NEXT_PUBLIC_APP_URL}/primeiro-acesso?token=${invitation.token}`
    try {
  const resend = new Resend(process.env.RESEND_API_KEY)

  await resend.emails.send({
    from: process.env.MAIL_FROM!,
    to: professional.email!,
    subject: "Crie sua senha de acesso ao Agendo Barber",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2>Bem-vindo ao Agendo Barber</h2>

        <p>Ola, ${professional.name}.</p>

        <p>
          Voce foi convidado para acessar o sistema
          ${shop.name ? `da barbearia <strong>${shop.name}</strong>` : "da sua barbearia"}.
        </p>

        <p>Clique no botao abaixo para criar sua senha de acesso:</p>

        <p>
          <a
            href="${inviteLink}"
            style="
              background:#facc15;
              color:#000;
              padding:12px 20px;
              text-decoration:none;
              border-radius:8px;
              display:inline-block;
              font-weight:bold;
            "
          >
            Criar minha senha
          </a>
        </p>

        <p>Este link expira em 24 horas.</p>

        <p>Se voce nao reconhece este convite, ignore este e-mail.</p>

        <hr />

        <small>
          ${shop.name ?? "Agendo Barber"}
        </small>
      </div>
    `,
  })

    } catch {
      return await reply({ ...dto, message: "Profissional criado. Nao foi possivel enviar o convite." }, 201)
    }
    return await reply(dto)
  } catch (error) { return professionalErrorResponse(error) }
}

export function GET(): Promise<NextResponse>
export function GET(request: Request): Promise<NextResponse>
export async function GET(request?: Request) {
  try {
    const { session } = await professionalOwner()
    const query = request ? new URL(request.url).searchParams : new URLSearchParams()
    const search = (query.get("search") ?? "").normalize("NFKC").trim().replace(/\s+/g, " ")
    if (search.length > 100) throw new ProfessionalError(400, "Busca muito longa.")
    const professionals = await prisma.professional.findMany({
      where: { barbershopId: session.barbershopId, ...(search ? { OR: [
        { name: { contains: search, mode: "insensitive" as const } },
        { email: { contains: search, mode: "insensitive" as const } },
        { role: { contains: search, mode: "insensitive" as const } },
        { membership: { user: { email: { contains: search, mode: "insensitive" as const } } } },
      ] } : {}) },
      orderBy: { createdAt: "desc" }, select: adminProfessionalSelect,
    })
    const items = professionals.map(presentAdminProfessional)
    return NextResponse.json(query.get("summary") === "true" ? { items, summary: teamSummary(professionals) } : items, { headers: { "Cache-Control": "private, no-store" } })
  } catch (error) { return professionalErrorResponse(error) }
}
