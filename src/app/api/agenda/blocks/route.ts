import { createBlock } from "@/lib/agenda/production"
import { write } from "@/lib/agenda/http"
import { blockSchema } from "@/lib/agenda/validation"
export const POST = write("block", blockSchema, (ctx, key, input) => createBlock(ctx, key, input))
