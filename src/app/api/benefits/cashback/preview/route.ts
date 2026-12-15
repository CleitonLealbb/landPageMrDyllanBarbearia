import { benefits, benefitBody, benefitContext, benefitError, benefitResponse } from "@/lib/benefits/http"
export async function POST(request: Request) { try { const ctx = await benefitContext(true), { raw } = await benefitBody(request, false); return benefitResponse(await benefits.preview(ctx, raw)) } catch (error) { return benefitError(error) } }
