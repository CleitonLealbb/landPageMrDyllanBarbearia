import { releaseBlock } from "@/lib/agenda/production"
import { write } from "@/lib/agenda/http"
import { closeSchema } from "@/lib/agenda/validation"
export const POST = write("release", closeSchema, (ctx, key, input, id) => releaseBlock(ctx, key, id, input), true)
