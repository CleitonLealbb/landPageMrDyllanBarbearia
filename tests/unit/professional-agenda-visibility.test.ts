import type { PrismaClient } from "@prisma/client"
import { beforeEach, describe, expect, it } from "vitest"
import { createProfessional } from "@/lib/professionals/management"
import { bootstrap } from "@/lib/agenda/queries"
import { listCalendars } from "@/lib/agenda/calendars"
import { client, db, owner, setupAgenda } from "../setup/agenda"

beforeEach(setupAgenda)
describe("Linked owner profile in the existing Agenda contracts", () => {
  it.each(["ACTIVE", "INACTIVE"])("includes only active eligible tenant profiles: %s", async status => {
    db.barbershopUser.findFirst.mockImplementation(async (...args: unknown[]) => (args[0] as { where: { user?: unknown } }).where.user ? { userId: owner.session.type === "USER" ? owner.session.userId : "" } : { id: "membership", user: { name: "Operador" } })
    db.professional.findFirst.mockResolvedValue(null)
    let created: { name: string; barbershopId: string; status: string } | undefined
    db.professional.create.mockImplementation(async (...args: unknown[]) => {
      created = (args[0] as { data: NonNullable<typeof created> }).data
      return { ...created, id: "new-owner-profile", membership: { user: { email: "owner@example.test" } } }
    })
    await createProfessional(db as unknown as PrismaClient, owner.session, { name: "Proprietário", email: "owner@example.test", role: "Barbeiro Proprietário", permissionLevel: "BARBER", commission: 40, specialties: ["Corte"] })
    expect(created?.status).toBe("ACTIVE")
    if (created) created.status = status
    db.professional.findMany.mockImplementation(async (...args: unknown[]) => {
      const { where, select } = args[0] as { where: { barbershopId: string; status: string }; select: { services?: unknown } }
      return created?.barbershopId === where.barbershopId && where.status === created.status ? [{ id: "new-owner-profile", name: created.name, ...(select.services ? { services: [] } : {}) }] : []
    })
    db.service.findMany.mockResolvedValue([]); db.scheduleEntry.findMany.mockResolvedValue([]); db.scheduleCalendar.findMany.mockResolvedValue([])
    const agenda = await bootstrap(client, owner, "2026-11-09")
    const calendars = await listCalendars(client, owner, {})
    const expected = status === "ACTIVE" ? [{ id: "new-owner-profile", name: "Proprietário" }] : []
    expect(agenda.body.professionals).toEqual(expected)
    expect(calendars.body.professionals).toEqual(expected)
    expect(agenda.body.services).toEqual([])
    expect(agenda.body.availability.every(item => !item.published)).toBe(true)
    expect(db.professional.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { barbershopId: owner.barbershopId, status: "ACTIVE" } }))
    expect(db.service.create).not.toHaveBeenCalled(); expect(db.scheduleCalendar.create).not.toHaveBeenCalled()
  })
})
