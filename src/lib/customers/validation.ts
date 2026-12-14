import { z } from "zod"
import { normalizedPhone } from "./profile"
import { cpfDigits, validCpf } from "./details"
const text = z.string().trim().min(1).max(200)
const birthDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value)
export const customerFields = z.object({ name: text, phone: z.string().trim().max(40).refine(value => normalizedPhone(value) !== null, "Informe telefone com DDD."), email: z.string().trim().toLowerCase().pipe(z.union([z.email().max(254), z.literal("")])).optional(), cpf: z.string().trim().max(18).refine(value => value === "" || /^[0-9.\-\s]+$/.test(value) && validCpf(value), "CPF inválido.").transform(cpfDigits).optional(), preferredProfessionalId: z.string().trim().max(100).optional(), marketingConsent: z.boolean().default(false), birthDate: z.union([birthDate, z.literal("")]).optional(), notes: z.string().trim().max(2000).optional(), status: z.enum(["ACTIVE", "BLOCKED"]).default("ACTIVE") }).strict()
export const customerUpdate = customerFields.partial().extend({ status: z.enum(["ACTIVE", "BLOCKED"]).optional(), marketingConsent: z.boolean().optional(), expectedUpdatedAt: z.iso.datetime() }).strict().refine(value => Object.keys(value).some(key => key !== "expectedUpdatedAt"))
export const customerList = z.object({ page: z.coerce.number().int().min(1).max(10000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(50), query: z.string().trim().max(100).default("") }).strict()
export type CustomerInput = z.infer<typeof customerFields>
export type CustomerUpdate = z.infer<typeof customerUpdate>
