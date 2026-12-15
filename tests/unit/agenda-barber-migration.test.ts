import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const path = "prisma/migrations/20261030120000_agenda_barber_self_booking/migration.sql"
const sql = readFileSync(path, "utf8")
const original = readFileSync("prisma/migrations/20261029120000_agenda_foundation/migration.sql", "utf8")
const functions = (value: string) => [...value.matchAll(/CREATE(?: OR REPLACE)? FUNCTION "([^"]+)"\(\) RETURNS trigger LANGUAGE plpgsql AS \$\$([\s\S]*?)\$\$;/g)]
const body = (value: string, name: string) => functions(value).find(row => row[1] === name)![2]
const appointment = body(sql, "agenda_guard_appointment"), entry = body(sql, "agenda_guard_entry")

describe("Agenda: migration incremental de criação própria por barbeiro", () => {
  it("substitui exclusivamente as duas funções sem intervalo desprotegido", () => {
    expect(sql.trim()).toMatch(/^BEGIN;[\s\S]*COMMIT;$/)
    expect(functions(sql).map(row => row[1])).toEqual(["agenda_guard_appointment", "agenda_guard_entry"])
    expect(sql.match(/CREATE OR REPLACE FUNCTION/g)).toHaveLength(2)
    const remainder = sql.replace(/--[^\n]*/g, "").replace(/CREATE OR REPLACE FUNCTION "[^"]+"\(\) RETURNS trigger LANGUAGE plpgsql AS \$\$[\s\S]*?\$\$;/g, "").replace(/BEGIN;|COMMIT;|\s/g, "")
    expect(remainder).toBe("")
  })
  it("preserva byte a byte schema e as dezesseis migrations versionadas", () => {
    // Pin the sixteen historical inputs. Later incremental migrations must not
    // accidentally join this older revision's immutable comparison set.
    const paths = execFileSync("git", ["ls-tree", "-r", "--name-only", "7409b99", "prisma/migrations"], { encoding: "utf8" }).trim().split("\n").filter(name => name.endsWith("/migration.sql"))
    expect(paths).toHaveLength(16)
    for (const file of [...paths, "prisma/schema.prisma"]) {
      // The later authorized-overlap increment adds exactly one nullable JSON field.
      // Strip only that declaration; every prior schema declaration stays pinned.
      // Compare normalized repository bytes (working trees can use CRLF).
      const canonical = (text: string) => createHash("sha256").update(text.replace(/\r\n/g, "\n")).digest("hex")
      const historical = execFileSync("git", ["show", `7409b99:${file}`], { encoding: "utf8" })
      let current = readFileSync(file, "utf8")
      if (file === "prisma/schema.prisma") {
        // Authorized Benefits Phase 1 appends five models/three enums and only
        // inverse relations on existing models. Its own tests pin all 22 SQLs.
        current = current.replace(/\n\/\/ Phase 1: promotional credit only\.[\s\S]*$/, "\n")
        current = current.replace(/^  cashback[A-Za-z]+[^\r\n]*\r?\n/gm, "")
        current = current.replace(/^  overlapAuthorization Json\?\r?\n/m, "")
        // The authorized customer-details increment adds a tenant counter and
        // inverse preference relation. Their contracts have dedicated tests.
        current = current.replace(/^  customerCodeSequence[^\r\n]*\r?\n/m, "").replace(/^  preferredByCustomers[^\r\n]*\r?\n/m, "")
        // Customer administrative profiles are a separately authorized increment,
        // covered field-by-field in customer-schema.test.ts; pin every other model.
        current = current.replace(/model BarbershopCustomer \{[\s\S]*?\r?\n\}/, historical.match(/model BarbershopCustomer \{[\s\S]*?\r?\n\}/)![0])
      }
      expect(canonical(file === "prisma/schema.prisma" ? current.replace(/[ \t]+/g, " ").trimEnd() : current), file).toBe(canonical(file === "prisma/schema.prisma" ? historical.replace(/[ \t]+/g, " ").trimEnd() : historical))
    }
  })
  it("mantém assinaturas e os mesmos triggers sem DROP/CREATE", () => {
    for (const name of ["agenda_guard_appointment", "agenda_guard_entry"]) {
      expect(original).toContain(`FOR EACH ROW EXECUTE FUNCTION "${name}"();`)
      expect(sql).toContain(`CREATE OR REPLACE FUNCTION "${name}"() RETURNS trigger LANGUAGE plpgsql`)
    }
    expect(sql).not.toMatch(/\bDROP\b|\bTRUNCATE\b|\bCASCADE\b|CREATE TRIGGER|ALTER TABLE|CREATE INDEX|CREATE TYPE/)
  })
  it("permite a criação inicial mantendo estado, versão, origem e autoria", () => {
    expect(appointment).not.toContain("OR role = 'BARBER' OR")
    expect(appointment).toContain('NEW."status" <> \'SCHEDULED\' OR NEW."version" <> 0 OR NEW."createdById" <> NEW."updatedById"')
    expect(appointment).toContain('NEW."origin" NOT IN (\'ADMIN\',\'WALK_IN\')')
  })
  it.each([appointment, entry])("exige USER real, vínculo BARBER atual e profissional ativo vinculado", guard => {
    expect(guard).toContain('a."identityType" = \'USER\'')
    expect(guard).toContain('m."userId" = a."userId" AND m."role" = \'BARBER\'')
    expect(guard).toContain('p."userId" = m."userId"')
    expect(guard).toContain('p."id" = NEW."professionalId" AND p."status" = \'ACTIVE\'')
    expect(guard).toContain('a."barbershopId" = NEW."barbershopId"')
    expect(guard).toContain('PERFORM "agenda_actor_scope"')
  })
  it("escopo compartilhado rejeita tenant inativo, vínculo revogado e ator desatualizado", () => {
    expect(original).toContain('"id" = tenant AND "status" = \'ACTIVE\'')
    expect(original).toContain('"userId" = actor."userId" AND "role" = actor."roleSnapshot" FOR SHARE')
    expect(original).toContain('own_id IS DISTINCT FROM professional_id')
  })
  it("exige reserva inicial do mesmo autor, profissional e transação", () => {
    expect(entry).toContain("IF NEW.\"kind\" = 'APPOINTMENT' THEN")
    expect(entry).toContain("IF TG_OP <> 'INSERT' OR parent.\"id\" IS NULL OR parent.\"status\" <> 'SCHEDULED' OR parent.\"version\" <> 0")
    expect(entry).toContain('parent."createdById" <> actor_id OR parent."updatedById" <> actor_id')
    expect(entry).toContain('parent."professionalId" <> NEW."professionalId"')
    expect(entry).toContain('ap.xmin = pg_current_xact_id()::xid')
    expect(entry).toContain('prior."appointmentId" = parent."id"')
    expect(entry).toContain('NEW."endsAt" <> NEW."startsAt" + make_interval(mins => parent."plannedDurationMinutes")')
  })
  it("preserva integralmente restrições de UPDATE do Appointment", () => {
    const update = (value: string) => value.slice(value.indexOf("  ELSE\n"), value.indexOf("  IF TG_OP = 'INSERT' OR NEW."))
    expect(update(appointment.replace(/\r\n/g, "\n"))).toBe(update(body(original, "agenda_guard_appointment").replace(/\r\n/g, "\n")))
    expect(appointment).toContain('NEW."updatedById",NEW."professionalId",true')
  })
  it("BLOCK próprio/futuro e liberação única permanecem idênticos para todos os papéis", () => {
    const prefix = (value: string) => value.slice(0, value.indexOf('  IF NEW."kind" = \'APPOINTMENT\' THEN')).replace(/\r\n/g, "\n")
    expect(prefix(entry)).toBe(prefix(body(original, "agenda_guard_entry")))
    expect(entry).toContain('NEW."startsAt" <= statement_timestamp()')
    expect(entry).toContain('Occupations can only be released once')
  })
  it("não modifica GiST, auditoria diferida, guards financeiros ou retry", () => {
    expect(sql).not.toMatch(/EXCLUDE USING|EXCEPTION WHEN|40001|40P01|23P01|agenda_require_audit|agenda_stamp_audit/)
    expect(original).toContain("tstzrange(\"startsAt\",\"endsAt\",'[)')")
    expect(original).toContain('CREATE CONSTRAINT TRIGGER "ScheduleEntry_consistency"')
    expect(original).toContain('CREATE CONSTRAINT TRIGGER "Appointment_consistency"')
  })
})
