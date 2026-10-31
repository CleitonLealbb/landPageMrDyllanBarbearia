import { beforeEach, describe, expect, it, vi } from "vitest"
import { Prisma } from "@prisma/client"
import { createAgendaServices } from "@/lib/agenda/factory"
import { canonicalResponse } from "@/lib/agenda/presentation"
import { agendaErrorResponse } from "@/lib/agenda/errors"
import { app, client, db, entry, input, owner, setupAgenda } from "../setup/agenda"

vi.mock("@/lib/prisma", () => { throw new Error("Production singleton must not be imported") })
beforeEach(setupAgenda)

// Emulate a JSON database round trip and a different jsonb object-key order.
// Deliberately independent of the production canonical presenter.
function databaseJson(value: unknown): Prisma.JsonValue {
  const reverse = (node: Prisma.JsonValue): Prisma.JsonValue => {
    if (Array.isArray(node)) return node.map(reverse)
    if (node !== null && typeof node === "object") return Object.fromEntries(Object.keys(node).sort().reverse().map(key => [key, reverse(node[key]!)]))
    return node
  }
  return reverse(JSON.parse(JSON.stringify(value)))
}
function persistence() {
  const rows = new Map<string, { requestHash: string; result: Prisma.JsonValue; responseStatus: number; saleId: null }>()
  db.checkoutIdempotency.create.mockImplementation(async (...args: unknown[]) => {
    const { data } = args[0] as { data: Prisma.CheckoutIdempotencyUncheckedCreateInput }
    rows.set(data.key, { requestHash: data.requestHash, result: databaseJson(data.result), responseStatus: data.responseStatus, saleId: null })
    return { id: "idempotency" }
  })
  db.checkoutIdempotency.findUnique.mockImplementation(async (...args: unknown[]) => rows.get((args[0] as { where: { barbershopId_operation_key: { key: string } } }).where.barbershopId_operation_key.key) ?? null)
  return rows
}
function writes() {
  return [db.checkoutActor.create, db.checkoutIdempotency.create, db.checkoutAuditEvent.create,
    db.appointment.create, db.appointment.update, db.appointmentItem.create, db.appointmentServiceComponent.create,
    db.scheduleEntry.create, db.scheduleEntry.update, db.sale.create, db.sale.update, db.saleItem.create,
    db.saleServiceComponent.create, db.payment.create, db.cashMovement.create, db.inventoryMovement.create,
  ].map(mock => mock.mock.calls.length)
}

describe("Agenda: first response and idempotent replay share the JSON presentation", () => {
  it.each(["appointment.create", "block.release", "checkout.create", "checkout.reuse"] as const)("%s preserves every field, status and JSON type without repeated writes", async flow => {
    const rows = persistence(), services = createAgendaServices(client)
    let execute: (different?: boolean) => Promise<{ status: number; body: unknown }>
    if (flow === "appointment.create") {
      execute = different => services.createAppointment(owner, "same-key", { ...input, time: different ? "11:00" : "10:00" })
    } else if (flow === "block.release") {
      const startsAt = new Date(Date.now() + 86400000)
      db.scheduleEntry.findFirst.mockResolvedValue(entry({ kind: "BLOCK", startsAt }))
      db.scheduleEntry.findFirstOrThrow.mockResolvedValue(entry({ kind: "BLOCK", startsAt, releasedAt: new Date("2026-10-31T10:00:00Z"), version: 1 }))
      execute = different => services.releaseBlock(owner, "same-key", "entry", { expectedVersion: 0, reason: different ? "Different intention" : "Released" })
    } else {
      db.appointment.findFirst.mockResolvedValue(app({ status: "IN_PROGRESS", version: 2 }))
      if (flow === "checkout.create") {
        db.sale.findFirst.mockResolvedValue(null)
        db.appointmentItem.findMany.mockResolvedValue([{
          id: "reserved", kind: "SERVICE", serviceId: "service", packageId: null, nameSnapshot: "Reserved service", priceCentsSnapshot: 1000, quantity: 1, durationMinutesSnapshot: 30,
          components: [{ serviceId: "service", professionalId: "pro", serviceNameSnapshot: "Reserved service", professionalNameSnapshot: "Professional", priceCentsSnapshot: 1000, durationMinutesSnapshot: 30, ordinal: 1 }],
        }])
      }
      execute = different => services.appointmentCheckout(owner, "same-key", "appointment", { expectedVersion: different ? 3 : 2, extras: [] })
    }

    const first = await execute(), afterFirst = writes()
    const storedBefore = JSON.stringify(rows.get("same-key"))
    const replay = await execute()
    expect(first.status).toBe(flow === "appointment.create" || flow === "checkout.create" ? 201 : 200)
    expect(replay).toStrictEqual(first)
    expect(JSON.stringify(replay)).toBe(JSON.stringify(first))
    expect(JSON.parse(JSON.stringify(first))).toStrictEqual(first)
    expect(JSON.parse(JSON.stringify(replay))).toStrictEqual(replay)
    expect(rows.get("same-key")).toMatchObject({ responseStatus: first.status, result: first.body, saleId: null })
    expect(writes()).toEqual(afterFirst)

    let conflict: unknown
    try { await execute(true) } catch (error) { conflict = error }
    expect(conflict).toMatchObject({ status: 409 })
    const response = agendaErrorResponse(conflict)
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ message: expect.any(String) })
    expect(writes()).toEqual(afterFirst)
    expect(rows.size).toBe(1)
    expect(JSON.stringify(rows.get("same-key"))).toBe(storedBefore)
    expect(await execute()).toStrictEqual(first)
    expect(writes()).toEqual(afterFirst)
    if (flow === "checkout.reuse") expect(first.body).toMatchObject({ sale: { createdAt: "2026-10-22T12:00:00.000Z" } })
  })

  it("normalizes Date and Decimal with JSON semantics, retaining nested fields, nulls and array order", () => {
    const value = { z: null, dates: [new Date("2026-10-31T10:00:00Z")], nested: { z: 0, a: false }, decimal: new Prisma.Decimal("12.34"), list: ["z", "a"], empty: "" }
    const response = canonicalResponse(value)
    expect(response).toStrictEqual(JSON.parse(JSON.stringify(value)))
    expect(response).toStrictEqual(canonicalResponse(databaseJson(value)))
    expect(Object.keys(response)).toEqual(["dates", "decimal", "empty", "list", "nested", "z"])
    expect(response.decimal).toBe("12.34")
    expect(response.dates).toEqual(["2026-10-31T10:00:00.000Z"])
    expect(response.list).toEqual(["z", "a"])
  })
  it("does not invent a JSON representation for unsupported BigInt values", () => {
    expect(() => canonicalResponse({ value: BigInt(1) })).toThrow(TypeError)
  })
})
