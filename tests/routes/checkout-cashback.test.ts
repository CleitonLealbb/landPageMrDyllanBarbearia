import { beforeEach, expect, it, vi } from "vitest"
import { owner } from "../setup/checkout"
const { session, preview } = vi.hoisted(() => ({ session: vi.fn(), preview: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ getSession: session }))
vi.mock("@/lib/checkout/production", () => ({ previewCashback: preview }))
import { GET } from "@/app/api/checkout/sales/[id]/cashback/route"
const request = (query = "") => GET(new Request(`http://localhost/api/checkout/sales/sale/cashback${query}`), { params: Promise.resolve({ id: "sale" }) })
beforeEach(() => { session.mockResolvedValue(owner.session); preview.mockResolvedValue({ status: 200, body: { usedCents: 0, availableCents: 5000 } }) })
it("unauthenticated requests never reach financial preview", async () => {
  session.mockResolvedValue(null)
  expect((await request()).status).toBe(401); expect(preview).not.toHaveBeenCalled()
})
it.each(["BARBERSHOP_OWNER", "ASSISTANT", "BARBER"])("%s retains existing sale authorization, service enforces own scope", async role => {
  session.mockResolvedValue({ ...owner.session, tenantRole: role })
  const response = await request("?amountCents=400&barbershopId=forged&role=BARBERSHOP_OWNER")
  expect(response.status).toBe(200)
  expect(preview).toHaveBeenCalledWith({ barbershopId: "shop", session: { ...owner.session, tenantRole: role } }, "sale", 400)
  expect(response.headers.get("Cache-Control")).toBe("private, no-store")
})
it.each(["-1", "0.1", "NaN", "2147483648"])("invalid cents %s are rejected before service", async value => {
  expect((await request(`?amountCents=${value}`)).status).toBe(400); expect(preview).not.toHaveBeenCalled()
})
it("unexpected errors stay generic and reveal no ledger internals", async () => {
  preview.mockRejectedValue(new Error("PRIVATE SQL constraint customer"))
  const result = await request()
  expect(result.status).toBe(500)
  expect(JSON.stringify(await result.json())).not.toContain("PRIVATE")
})
