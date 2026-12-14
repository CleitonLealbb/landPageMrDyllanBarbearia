import { benefits, benefitContext, benefitError, benefitResponse } from "@/lib/benefits/http"
import { idempotencyKey } from "@/lib/checkout/validation"
export async function POST(request: Request, route: { params: Promise<{ id: string; lotId: string }> }) { try { const ctx = await benefitContext(true), { id, lotId } = await route.params, key = idempotencyKey.parse(request.headers.get("Idempotency-Key")); const result = await benefits.expire(ctx, key, id, lotId); return benefitResponse(result.body, result.status) } catch (error) { return benefitError(error) } }
