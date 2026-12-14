import { beforeEach, describe, expect, it, vi } from "vitest"
import { createAgendaServices } from "@/lib/agenda/factory"
import { agendaErrorResponse } from "@/lib/agenda/errors"
import { assertOverlapIntent, confirmOverlap, exceedsTwo, inspectOverlap, OverlapConflictError } from "@/lib/agenda/overlap"
import { db, owner, input, entry, client, setupAgenda, tx, postgres } from "../setup/agenda"
import { role } from "../setup/checkout"

beforeEach(setupAgenda)
vi.mock("@/lib/prisma", () => { throw new Error("Production singleton forbidden") })
const api = () => createAgendaServices(client)
const selection = () => ({ mode: "CREATE" as const, professionalId: input.professionalId, date: input.date, time: input.time, customer: input.customer, items: input.items })
function conflict(overrides = {}) {
  return entry({ id: "occupied", appointmentId: "prior", appointment: { id: "prior", version: 3, customerNameSnapshot: "Cliente conflitante" }, ...overrides })
}
function occupied(rows = [conflict()]) { db.scheduleEntry.findFirst.mockResolvedValue(rows[0]); db.scheduleEntry.findMany.mockResolvedValue(rows) }
async function intent() {
  const info = await inspectOverlap(client, "shop", "pro", new Date("2026-11-02T10:00Z"), new Date("2026-11-02T10:30Z"))
  return { allowOverlap: true as const, overlapToken: info.token, overlapReason: "Cliente avisado sobre possível espera" }
}

describe("Agenda: controlled owner-only overlap", () => {
  it("normal/normal remains 409 and contains only safe conflict details", async () => {
    occupied()
    let error: unknown
    try { await api().previewAppointment(owner, selection()) } catch (value) { error = value }
    expect(error).toBeInstanceOf(OverlapConflictError)
    const response = agendaErrorResponse(error), body = await response.json()
    expect(response.status).toBe(409)
    expect(body).toMatchObject({ code: "AGENDA_OVERLAP", overlap: { eligible: true, conflicts: [{ appointmentVersion: 3, overlapMinutes: 30, customerName: "Cliente conflitante" }] } })
    expect(JSON.stringify(body)).not.toMatch(/contact|notes|phone|email|commission|createdBy/)
    expect(db.appointment.create).not.toHaveBeenCalled()
  })
  it("owner authorizes in Serializable under professional lock and records immutable server-built evidence", async () => {
    occupied(); const proposal = await intent()
    await api().createAppointment(owner, "overlap-owner", { ...input, ...proposal })
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable" }))
    expect(db.$queryRaw).toHaveBeenCalled()
    const data = (db.scheduleEntry.create.mock.calls[0][0] as { data: { overlapAuthorization: unknown } }).data
    expect(data.overlapAuthorization).toMatchObject({ schemaVersion: 1, actorId: "actor", targetVersion: 0, reason: "Encaixe confirmado manualmente pelo proprietário", conflicts: [{ entryId: "occupied", appointmentId: "prior", appointmentVersion: 3 }] })
    expect(data.overlapAuthorization).not.toHaveProperty("overlapToken")
    expect(db.checkoutAuditEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ entity: "ScheduleEntry", metadata: expect.objectContaining({ after: expect.objectContaining({ overlapAuthorization: expect.objectContaining({ reason: "Encaixe confirmado manualmente pelo proprietário" }) }) }) }) }))
  })
  it("accepts a token without a client reason and always constructs the audit reason on the server", async () => {
    occupied(); const { overlapReason: ignored, ...proposal } = await intent(); void ignored
    await api().createAppointment(owner, "automatic-reason", { ...input, ...proposal })
    expect(db.scheduleEntry.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ overlapAuthorization: expect.objectContaining({ reason: "Encaixe confirmado manualmente pelo proprietário" }) }) }))
  })
  it.each(["ASSISTANT", "BARBER"] as const)("%s cannot forge an override", async value => {
    occupied()
    const proposal = await intent()
    await expect(async () => api().createAppointment(role(value), "forged-key", { ...input, ...proposal })).rejects.toMatchObject({ status: 403 })
    expect(db.$transaction).not.toHaveBeenCalled()
    expect(db.appointment.create).not.toHaveBeenCalled()
    await expect(api().previewAppointment(role(value), { ...selection(), ...proposal })).rejects.toMatchObject({ status: 403 })
  })
  it("requires explicit intent, checked token; reason is constructed by the server", () => {
    for (const proposal of [{ allowOverlap: true as const }, { overlapReason: "reason" }]) expect(() => assertOverlapIntent(proposal, "BARBERSHOP_OWNER")).toThrow()
  })
  it("rejects frontend-supplied authorization JSON rather than trusting it", async () => {
    await expect(async () => api().createAppointment(owner, "json-forgery", { ...input, overlapAuthorization: { actorId: "actor" } } as typeof input)).rejects.toBeDefined()
    expect(db.$transaction).not.toHaveBeenCalled()
  })
  it("blocks cannot be overlapped, including one hidden behind a first appointment conflict", async () => {
    occupied(); const proposal = await intent()
    db.scheduleEntry.findMany.mockResolvedValue([conflict(), conflict({ id: "block", kind: "BLOCK", appointment: null, appointmentId: null })])
    await expect(api().createAppointment(owner, "block-conflict", { ...input, ...proposal })).rejects.toMatchObject({ status: 409, message: "Horário bloqueado." })
    expect(db.appointment.create).not.toHaveBeenCalled()
  })
  it("outside hours and breaks still fail before an override can be used", async () => {
    occupied(); const proposal = await intent()
    await expect(api().createAppointment(owner, "outside-hours", { ...input, ...proposal, time: "07:00" })).rejects.toMatchObject({ status: 409 })
    expect(db.appointment.create).not.toHaveBeenCalled()
  })
  it("ordinary creation still conflicts against an existing authorized entry", async () => {
    occupied([conflict({ overlapAuthorization: { reason: "Already authorized" } })])
    await expect(api().createAppointment(owner, "ordinary", input)).rejects.toMatchObject({ status: 409 })
    expect(db.appointment.create).not.toHaveBeenCalled()
  })
  it("third simultaneous appointment fails even with a fresh token", async () => {
    occupied([conflict(), conflict({ id: "second", appointmentId: "second-app", appointment: { id: "second-app", version: 0, customerNameSnapshot: "Outro" } })])
    const proposal = await intent()
    await expect(api().createAppointment(owner, "third", { ...input, ...proposal })).rejects.toMatchObject({ status: 409, message: expect.stringContaining("dois") })
    expect(db.scheduleEntry.create).not.toHaveBeenCalled()
  })
  it("pairwise cap accepts sequential adjacent peers, never three at one instant", () => {
    const at = (minutes: number) => new Date(minutes * 60000)
    expect(exceedsTwo(at(0), at(60), [{ startsAt: at(0), endsAt: at(30) }, { startsAt: at(30), endsAt: at(60) }])).toBe(false)
    expect(exceedsTwo(at(0), at(60), [{ startsAt: at(0), endsAt: at(31) }, { startsAt: at(30), endsAt: at(60) }])).toBe(true)
  })
  it.each(["version", "interval", "new", "released"])("%s changed after preview requires another conference before any business write", async kind => {
    occupied(); const proposal = await intent()
    const changed = kind === "version" ? [conflict({ appointment: { id: "prior", version: 4, customerNameSnapshot: "Cliente conflitante" } })]
      : kind === "interval" ? [conflict({ endsAt: new Date("2026-11-02T10:25Z") })]
        : kind === "released" ? [] : [conflict(), conflict({ id: "new" })]
    db.scheduleEntry.findMany.mockResolvedValue(changed)
    await expect(api().createAppointment(owner, `changed-${kind}`, { ...input, ...proposal })).rejects.toMatchObject({ status: 409 })
    expect(db.appointment.create).not.toHaveBeenCalled()
    expect(db.scheduleEntry.create).not.toHaveBeenCalled()
  })
  it("a divergent token cannot authorize a different interval", async () => {
    occupied(); const proposal = await intent()
    await expect(api().createAppointment(owner, "different-time", { ...input, ...proposal, time: "10:15" })).rejects.toMatchObject({ status: 409 })
  })
  it("replay does not reauthorize or create another appointment; divergent payload stays a conflict", async () => {
    occupied(); const proposal = await intent()
    const first = await api().createAppointment(owner, "same-key", { ...input, ...proposal })
    const stored = (db.checkoutIdempotency.create.mock.calls[0][0] as { data: unknown }).data
    db.checkoutIdempotency.findUnique.mockResolvedValue(stored)
    expect(await api().createAppointment(owner, "same-key", { ...input, ...proposal })).toEqual(first)
    await expect(api().createAppointment(owner, "same-key", { ...input, ...proposal, overlapReason: "Outro motivo" })).rejects.toMatchObject({ status: 409 })
    expect(db.appointment.create).toHaveBeenCalledOnce()
  })
  it("tenant and professional filters apply to every conflict lookup", async () => {
    occupied(); await intent()
    expect(db.scheduleEntry.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ barbershopId: "shop", professionalId: "pro", releasedAt: null }) }))
    const info = await inspectOverlap(client, "shop", "pro", new Date("2026-11-02T10:00Z"), new Date("2026-11-02T10:30Z"))
    expect(() => confirmOverlap(info, { overlapToken: "f".repeat(64) })).toThrow()
  })
  it("a serialization retry re-reads conflicts and refuses a changed competing confirmation", async () => {
    occupied(); const proposal = await intent()
    db.$transaction.mockRejectedValueOnce(postgres("40001"))
    db.scheduleEntry.findMany.mockResolvedValue([conflict({ appointment: { id: "prior", version: 4, customerNameSnapshot: "Cliente conflitante" } })])
    await expect(api().createAppointment(owner, "race-loser", { ...input, ...proposal })).rejects.toMatchObject({ status: 409 })
    expect(db.$transaction).toHaveBeenCalledTimes(2)
    expect(db.appointment.create).not.toHaveBeenCalled()
  })
  it("a constraint failure is not retried and rolls business writes back with the injected transaction", async () => {
    occupied(); const proposal = await intent()
    const persisted: string[] = []
    db.appointment.create.mockImplementation(async () => { persisted.push("appointment"); return { id: "appointment", version: 0 } })
    db.scheduleEntry.create.mockRejectedValueOnce(postgres("23P01"))
    db.$transaction.mockImplementation(async (...args: unknown[]) => {
      const checkpoint = persisted.length
      try { return await (args[0] as (client: ReturnType<typeof tx>) => Promise<unknown>)(tx()) }
      catch (error) { persisted.splice(checkpoint); throw error }
    })
    await expect(api().createAppointment(owner, "atomic-failure", { ...input, ...proposal })).rejects.toBeDefined()
    expect(persisted).toEqual([])
    expect(db.$transaction).toHaveBeenCalledOnce()
    expect(db.checkoutIdempotency.create).not.toHaveBeenCalled()
  })
})
