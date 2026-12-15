import { bootstrap } from "@/lib/agenda/production"
import { read } from "@/lib/agenda/http"
import { date } from "@/lib/agenda/validation"
export const GET = read((ctx, request) => {
  const query = new URL(request.url).searchParams
  return bootstrap(ctx, date.parse(query.get("date")), query.get("customerQuery") ?? "")
})
