import { z } from "zod"
import type { AgendaClient } from "./client"
import { principal, type Context } from "./authorization"
import { date, time } from "./validation"
import { localOccurrences } from "./foundation"
export const localTimeSchema = z.object({ date, time }).strict()
export async function resolveLocalTime(client: AgendaClient, ctx: Context, raw: z.input<typeof localTimeSchema>) {
  const input = localTimeSchema.parse(raw), who = await principal(client, ctx)
  const occurrences = localOccurrences(input.date, input.time, who.timezone)
  return { status: 200, body: { timezone: who.timezone, occurrences: occurrences.map((row, index) => ({ occurrence: index + 1, instant: row.instant.toISOString(), offsetMinutes: row.offset })) } }
}
