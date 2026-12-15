import { customers, customerBody, customerContext, customerError, customerResponse } from "@/lib/customers/http"
type Route = { params: Promise<{ id: string }> }
export async function GET(_request: Request, route: Route) { try { const ctx = await customerContext(); return customerResponse(await customers.detail(ctx, (await route.params).id)) } catch (error) { return customerError(error) } }
export async function PATCH(request: Request, route: Route) { try { const ctx = await customerContext(), { raw, key } = await customerBody(request); const result = await customers.update(ctx, key, (await route.params).id, raw); return customerResponse(result.body, result.status) } catch (error) { return customerError(error) } }
