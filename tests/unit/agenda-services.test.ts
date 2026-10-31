import { Prisma } from "@prisma/client"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { createAgendaServices } from "@/lib/agenda/factory"
import { allow, principal } from "@/lib/agenda/authorization"
import { sqlstate, agendaErrorResponse } from "@/lib/agenda/errors"
import { serializable } from "@/lib/agenda/retry"
import { mutate, requestHash } from "@/lib/agenda/transaction"
import { snapshots } from "@/lib/agenda/snapshots"
import { assertAvailable } from "@/lib/agenda/availability"
import { date, createSchema, querySchema } from "@/lib/agenda/validation"
import { period } from "@/lib/agenda/dates"
import type { AgendaClient, AgendaDatabase } from "@/lib/agenda/client"
import { db, owner, input, app, entry, client, tx, setupAgenda, postgres } from "../setup/agenda"
import { role } from "../setup/checkout"

vi.mock("@/lib/prisma", () => { throw new Error("Agenda factory reached production singleton") })
beforeEach(setupAgenda)
const services = () => createAgendaServices(client)
const editInput = () => { const { origin: _origin, ...value } = input; void _origin; return { ...value, reason: "Revisão" } }

describe("Agenda: retry classificado e seguro", () => {
  it.each(["40001", "40P01"])("%s repete transação inteira até três tentativas", async state => {
    const work = vi.fn().mockRejectedValueOnce(postgres(state)).mockRejectedValueOnce(postgres(state)).mockResolvedValue("ok")
    const pause = vi.fn().mockResolvedValue(undefined)
    expect(await serializable(client, work, pause)).toBe("ok")
    expect(work).toHaveBeenCalledTimes(3); expect(pause.mock.calls).toEqual([[50], [100]])
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable", maxWait: 5000, timeout: 30000 })
  })
  it("esgota no máximo três tentativas sem aceitar falha como sucesso", async () => {
    const work = vi.fn().mockRejectedValue(postgres("40001"))
    await expect(serializable(client, work, async () => {})).rejects.toMatchObject({ code: "P2010" })
    expect(work).toHaveBeenCalledTimes(3)
  })
  it.each(["23P01", "23514", "23505", "55P03"])("%s não recebe retry de negócio", async state => {
    const work = vi.fn().mockRejectedValue(postgres(state))
    await expect(serializable(client, work)).rejects.toThrow(); expect(work).toHaveBeenCalledOnce()
  })
  it("TransactionClient não cria transação aninhada ou retry", async () => {
    const work = vi.fn().mockRejectedValue(postgres("40001"))
    await expect(serializable(tx(), work)).rejects.toThrow(); expect(work).toHaveBeenCalledOnce(); expect(db.$transaction).not.toHaveBeenCalled()
  })
  it.each(["23514", "23P01", "40001", "40P01"])("%s retorna conflito sem detalhes SQL", async state => {
    const response = agendaErrorResponse(postgres(state))
    expect(response.status).toBe(409)
    expect(JSON.stringify(await response.json())).not.toMatch(/private|SQL|constraint|stack/)
  })
  it("erro desconhecido e SQLSTATE incidental continuam 500", async () => {
    expect(sqlstate(new Error("40001 23P01"))).toBeUndefined()
    expect(agendaErrorResponse(new Error("private details")).status).toBe(500)
    const unknown = new Prisma.PrismaClientUnknownRequestError('incidental code: "40001"', { clientVersion: "6.6.0" })
    expect(sqlstate(unknown)).toBeUndefined()
  })
  it("aceita somente envelope conhecido do Prisma UnknownRequestError", () => {
    const error = new Prisma.PrismaClientUnknownRequestError('ConnectorError(ConnectorError { user_facing_error: None, kind: QueryError(PostgresError { code: "40P01", message: "private", severity: "ERROR", detail: None }), transient: false })', { clientVersion: "6.6.0" })
    expect(sqlstate(error)).toBe("40P01")
  })
})

describe("Agenda: identidade, escopo e DTO", () => {
  it.each([owner, role("ASSISTANT"), role("BARBER")])("revalida papel e tenant para cada ator", async ctx => {
    const who = await principal(tx(), ctx)
    expect(who.timezone).toBe("UTC"); expect(db.barbershop.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "shop", status: "ACTIVE" } }))
    if (ctx.session.tenantRole === "BARBER") expect(who.ownProfessionalId).toBe("pro")
  })
  it.each(["shop", "membership", "professional"])("rejeita %s inativo/revogado", async kind => {
    if (kind === "shop") db.barbershop.findFirst.mockResolvedValue(null)
    if (kind === "membership") db.barbershopUser.findFirst.mockResolvedValue(null)
    if (kind === "professional") db.professional.findFirst.mockResolvedValue(null)
    await expect(principal(tx(), role("BARBER"))).rejects.toMatchObject({ status: 403 })
  })
  it("não permite contexto com tenant diferente da sessão", async () => {
    await expect(principal(tx(), { ...owner, barbershopId: "foreign" })).rejects.toMatchObject({ status: 403 })
  })
  it.each(["edit", "cancel", "no-show"] as const)("barbeiro não executa %s", async operation => {
    const ctx = role("BARBER"), who = await principal(tx(), ctx)
    expect(() => allow(ctx, who, operation, "pro")).toThrow()
  })
  it("barbeiro cria/confirma/inicia somente o próprio perfil", async () => {
    const ctx = role("BARBER"), who = await principal(tx(), ctx)
    for (const operation of ["create", "confirm", "start", "block", "release", "checkout"] as const) {
      expect(() => allow(ctx, who, operation, "pro")).not.toThrow()
      expect(() => allow(ctx, who, operation, "other")).toThrow()
    }
  })
  it("leitura própria filtra tenant/profissional e não escreve", async () => {
    await services().readAppointment(role("BARBER"), "appointment")
    expect(db.appointment.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "appointment", barbershopId: "shop", professionalId: "pro" } }))
    expect(db.checkoutActor.create).not.toHaveBeenCalled(); expect(db.checkoutAuditEvent.create).not.toHaveBeenCalled()
  })
  it("não retorna campos privados ao barbeiro", async () => {
    db.appointment.findFirst.mockResolvedValue({ ...app({ internalNotes: "secret", customerContactSnapshot: "private" }), entries: [], items: [], sales: [] })
    const response = await services().readAppointment(role("BARBER"), "appointment")
    expect(response.body).not.toHaveProperty("notes"); expect(response.body).not.toHaveProperty("contact")
    expect(JSON.stringify(response)).not.toMatch(/secret|private|commission|password/)
  })
})

describe("Agenda: timezone, disponibilidade e snapshots", () => {
  it("limita período e paginação e valida datas reais", () => {
    expect(() => period("2026-01-01", "2026-03-01", "UTC")).toThrow()
    expect(() => date.parse("2026-02-30")).toThrow()
    expect(() => querySchema.parse({ from: "2026-01-01", to: "2026-01-02", pageSize: 101 })).toThrow()
    expect(period("2026-03-08", "2026-03-09", "America/New_York").endsAt.getTime() - period("2026-03-08", "2026-03-09", "America/New_York").startsAt.getTime()).toBe(23 * 3600000)
  })
  it("sem calendário publicado não inventa jornada", async () => {
    db.scheduleCalendar.findMany.mockResolvedValue([])
    await expect(services().createAppointment(owner, "key", input)).rejects.toMatchObject({ status: 409 })
    expect(db.appointment.create).not.toHaveBeenCalled()
  })
  it("consulta intervalos estritos permitindo adjacência", async () => {
    await assertAvailable(tx(), "shop", "pro", new Date("2026-11-02T10:00Z"), new Date("2026-11-02T10:30Z"), "UTC")
    expect(db.scheduleEntry.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ startsAt: { lt: new Date("2026-11-02T10:30Z") }, endsAt: { gt: new Date("2026-11-02T10:00Z") }, releasedAt: null }) }))
  })
  it("walk-in não cria conta global; preço/duração/profissional vêm do catálogo", async () => {
    const who = await principal(tx(), owner), value = await snapshots(tx(), owner, who, input)
    expect(value).toMatchObject({ customerId: null, customerNameSnapshot: "Cliente avulso", plannedDurationMinutes: 30, items: [{ priceCentsSnapshot: 1000, durationMinutesSnapshot: 30, professionalId: "pro" }] })
  })
  it("contatos opcionais do walk-in usam o snapshot dedicado", async () => {
    const who = await principal(tx(), owner)
    const value = await snapshots(tx(), owner, who, { ...input, customer: { kind: "WALK_IN", name: "Avulso", phone: "+55 11 99999-9999", email: "fixture@example.invalid" } })
    expect(value.customerContactSnapshot).toBe("+55 11 99999-9999 · fixture@example.invalid")
    expect(value.customerId).toBeNull()
    expect(db.barbershopCustomer.findFirst).not.toHaveBeenCalled()
  })
  it("contato combinado acima do CHECK existente é rejeitado antes da escrita", () => {
    expect(() => createSchema.parse({ ...input, customer: { kind: "WALK_IN", name: "Avulso", phone: "1".repeat(40), email: `${"a".repeat(65)}@example.invalid` } })).toThrow()
  })
  it("cliente registrado exige vínculo ativo no tenant", async () => {
    db.barbershopCustomer.findFirst.mockResolvedValue(null)
    await expect(services().createAppointment(owner, "key", { ...input, customer: { kind: "REGISTERED", id: "foreign" } })).rejects.toMatchObject({ status: 400 })
    expect(db.barbershopCustomer.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "foreign", barbershopId: "shop", status: "ACTIVE" } }))
  })
  it("combo preserva composição e um único profissional", async () => {
    db.servicePackage.findMany.mockResolvedValue([{ id: "pack", name: "Combo", priceCents: 1500, durationMinutes: 50, items: [{ service: { id: "service", name: "Corte", priceCents: 1000, durationMinutes: 30, status: "ACTIVE" } }, { service: { id: "service2", name: "Barba", priceCents: 1000, durationMinutes: 20, status: "ACTIVE" } }] }])
    const who = await principal(tx(), owner)
    const value = await snapshots(tx(), owner, who, { ...input, items: [{ kind: "PACKAGE", catalogId: "pack", quantity: 1 }] })
    expect(value.items[0].components.map(c => [c.professionalId, c.ordinal])).toEqual([["pro", 1], ["pro", 2]])
    expect(value.plannedDurationMinutes).toBe(50)
  })
  it.each([owner, role("ASSISTANT")])("ajuste de duração depende do papel", async ctx => {
    const promise = services().createAppointment(ctx, "key", { ...input, adjustment: { minutes: 40, reason: "Autorizado" } })
    if (ctx.session.tenantRole === "BARBERSHOP_OWNER") { await promise; expect(db.appointment.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ adjustedDurationMinutes: 40, durationAdjustedById: "actor" }) })) }
    else await expect(promise).rejects.toMatchObject({ status: 403 })
  })
  it("não aceita identidade, tenant, snapshots ou duração do cliente", () => {
    for (const extra of [{ barbershopId: "foreign" }, { createdById: "owner" }, { priceCents: 1 }, { durationMinutes: 0 }]) expect(() => createSchema.parse({ ...input, ...extra })).toThrow()
  })
})

describe("Agenda: mutações, injeção e idempotência", () => {
  it("cria agendamento, item, componente, reserva e auditoria no tx", async () => {
    const root = new Proxy({ $transaction: vi.fn(async (work: (db: AgendaDatabase) => Promise<unknown>) => work(tx())) }, { get(target, key) { if (key === "$transaction") return target.$transaction; throw new Error("Escaped tx") } }) as unknown as AgendaClient
    expect((await createAgendaServices(root).createAppointment(owner, "key", input)).status).toBe(201)
    expect(db.appointmentItem.create).toHaveBeenCalledOnce(); expect(db.appointmentServiceComponent.create).toHaveBeenCalledOnce()
    expect(db.checkoutAuditEvent.create).toHaveBeenCalledTimes(4)
    expect(db.checkoutIdempotency.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ saleId: null, operation: "agenda.appointment.create" }) }))
    expect(db.$transaction).not.toHaveBeenCalled()
  })
  it("falha intermediária interrompe a transação e não grava resposta idempotente", async () => {
    db.appointmentServiceComponent.create.mockRejectedValue(new Error("intermediate"))
    await expect(services().createAppointment(owner, "key", input)).rejects.toThrow("intermediate")
    expect(db.checkoutIdempotency.create).not.toHaveBeenCalled(); expect(db.scheduleEntry.create).not.toHaveBeenCalled()
  })
  it("request hash é canônico e sensível ao conteúdo", () => {
    expect(requestHash({ a: 1, b: 2 })).toBe(requestHash({ b: 2, a: 1 }))
    expect(requestHash({ a: 1 })).not.toBe(requestHash({ a: 2 }))
  })
  it("replay não cria ator, snapshots ou auditoria novamente", async () => {
    await services().createAppointment(owner, "key", input)
    const data = (db.checkoutIdempotency.create.mock.calls[0][0] as { data: { requestHash: string } }).data
    db.checkoutIdempotency.findUnique.mockResolvedValue({ ...data, responseStatus: 201, result: { id: "appointment", professionalId: "pro" } })
    db.appointment.create.mockClear(); db.checkoutActor.create.mockClear()
    expect((await services().createAppointment(owner, "key", input)).body).toEqual({ id: "appointment", professionalId: "pro" })
    expect(db.appointment.create).not.toHaveBeenCalled(); expect(db.checkoutActor.create).not.toHaveBeenCalled()
  })
  it("replay com hash divergente retorna 409", async () => {
    db.checkoutIdempotency.findUnique.mockResolvedValue({ requestHash: "wrong", result: {}, responseStatus: 201 })
    await expect(services().createAppointment(owner, "key", input)).rejects.toMatchObject({ status: 409 })
  })
  it("retry preserva chave e payload, sem repetir 23P01", async () => {
    let calls = 0
    const work = vi.fn(async () => { if (++calls === 1) throw postgres("40001"); return { status: 201, body: { id: "appointment", professionalId: "pro" } } })
    await mutate(client, owner, "test", "same-key", { id: "intent" }, work)
    expect(work).toHaveBeenCalledTimes(2)
    expect(db.checkoutIdempotency.create).toHaveBeenCalledOnce()
    expect(db.checkoutIdempotency.create.mock.calls[0][0]).toMatchObject({ data: { key: "same-key" } })
  })
  it.each(["COMPLETED", "CANCELED", "NO_SHOW", "IN_PROGRESS"] as const)("%s não pode ser editado", async status => {
    db.appointment.findFirst.mockResolvedValue(app({ status }))
    await expect(services().editAppointment(owner, "key", "appointment", editInput())).rejects.toMatchObject({ status: 409 })
    expect(db.appointment.update).not.toHaveBeenCalled()
  })
  it("edição exige versão e lock antes de escrever", async () => {
    db.appointment.findFirst.mockResolvedValue(app({ version: 2 }))
    await expect(services().editAppointment(owner, "key", "appointment", { ...editInput(), expectedVersion: 1 })).rejects.toMatchObject({ status: 409 })
    expect(db.$queryRaw).toHaveBeenCalled(); expect(db.appointment.update).not.toHaveBeenCalled()
  })
  it.each(["confirm", "start"] as const)("%s audita antes/depois e incrementa versão", async operation => {
    db.scheduleEntry.findFirst.mockResolvedValue(entry())
    await services().transition(owner, "key", "appointment", operation, { expectedVersion: 0 })
    expect(db.appointment.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ version: { increment: 1 }, status: operation === "confirm" ? "CONFIRMED" : "IN_PROGRESS" }) }))
    expect(db.checkoutAuditEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ entity: "Appointment", metadata: expect.objectContaining({ before: expect.any(Object), after: expect.any(Object), version: 1 }) }) }))
  })
  it("nenhum módulo puro importa o singleton", () => {
    for (const name of ["factory", "client", "authorization", "retry", "transaction", "appointments", "completion", "checkout", "queries"]) expect(readFileSync(`src/lib/agenda/${name}.ts`, "utf8")).not.toContain('@/lib/prisma')
  })
})
