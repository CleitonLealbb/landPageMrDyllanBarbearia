import { z } from "zod"
// Explicit browser DTO. No audit payload or contacts cross this boundary.
const at = z.iso.datetime()
export const overlapInfoSchema = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/), eligible: z.boolean(), professionalId: z.string().min(1).max(200), startsAt: at, endsAt: at,
  conflicts: z.array(z.object({ entryId: z.string().min(1).max(200), appointmentId: z.string().min(1).max(200), entryVersion: z.number().int().nonnegative(), appointmentVersion: z.number().int().nonnegative(), startsAt: at, endsAt: at, overlapMinutes: z.number().int().positive(), customerName: z.string().max(200) }).strict()).max(100) }).strict()
