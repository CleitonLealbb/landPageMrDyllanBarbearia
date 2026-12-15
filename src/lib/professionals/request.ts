import { ProfessionalError } from "./management"
import { professionalContentType, type ProfessionalDiagnostic } from "./diagnostic"

export async function readProfessionalBody(request: Request, step: ProfessionalDiagnostic) {
  const contentType = professionalContentType(request)
  if (contentType === "application/json") return step("parse_json", () => request.json() as Promise<unknown>)
  return step(contentType === "multipart/form-data" ? "parse_form" : "parse_body", async () => {
    if (contentType !== "multipart/form-data") throw new ProfessionalError(400, "Envie JSON ou formulário multipart válido.")
    let form: FormData
    try { form = await request.formData() } catch { throw new ProfessionalError(400, "Formulário inválido.") }
    if (form.has("userId")) throw new ProfessionalError(400, "Campo de vinculo nao permitido neste fluxo.", ["userId"])
    // Images keep the existing /api/upload -> photoUrl contract. Never coerce a
    // File into a string or store its name/content as the profile's URL.
    if (["file", "photo"].some(key => form.has(key))) throw new ProfessionalError(400, "Envie a foto pelo upload e informe photoUrl.", ["photoUrl"])
    const text = (field: string) => {
      const values = form.getAll(field)
      if (values.length > 1 || values.some(value => typeof value !== "string")) throw new ProfessionalError(400, "Campos do formulário inválidos.", [field])
      return values[0] ?? undefined
    }
    const commission = text("commission"), rawSpecialties = form.getAll("specialties")
    if (rawSpecialties.some(value => typeof value !== "string")) throw new ProfessionalError(400, "Especialidades inválidas.", ["specialties"])
    let specialties: unknown
    if (rawSpecialties.length === 1) {
      try { specialties = JSON.parse(rawSpecialties[0] as string) } catch { throw new ProfessionalError(400, "Especialidades inválidas.", ["specialties"]) }
    } else specialties = rawSpecialties
    return {
      name: text("name"), email: text("email"), role: text("role"), permissionLevel: text("permissionLevel"),
      commission: typeof commission === "string" && /^\d+$/.test(commission.trim()) ? Number(commission) : commission,
      specialties, photoUrl: text("photoUrl"),
    }
  })
}
