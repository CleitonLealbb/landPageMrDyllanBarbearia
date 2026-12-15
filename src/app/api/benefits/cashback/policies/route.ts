import { benefits, benefitBody, benefitContext, benefitError, benefitResponse } from "@/lib/benefits/http"
export async function GET() { try { return benefitResponse(await benefits.policies(await benefitContext(true))) } catch (error) { return benefitError(error) } }
export async function POST(request: Request) { try { const ctx = await benefitContext(true), { raw, key } = await benefitBody(request); const result = await benefits.createPolicy(ctx, key, raw); return benefitResponse(result.body, result.status) } catch (error) { return benefitError(error) } }
