BEGIN;
-- Replace only two existing trigger functions; retain their identity/signatures.
-- No backfill or schema changes. Deferred consistency/audit and GiST stay active.
CREATE OR REPLACE FUNCTION "agenda_guard_appointment"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE role "TenantRole"; professional "Professional"%ROWTYPE;
BEGIN
  PERFORM "agenda_actor_scope"(NEW."barbershopId",NEW."updatedById",NEW."professionalId");
  SELECT "roleSnapshot" INTO role FROM "CheckoutActor" WHERE "barbershopId" = NEW."barbershopId" AND "id" = NEW."updatedById";
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'SCHEDULED' OR NEW."version" <> 0 OR NEW."createdById" <> NEW."updatedById" OR NEW."origin" NOT IN ('ADMIN','WALK_IN') THEN
      RAISE EXCEPTION 'Invalid initial appointment' USING ERRCODE = '23514';
    END IF;
    -- A historical actor is evidence, not authority. Self-booking requires a
    -- current USER membership linked to this exact active professional.
    IF role = 'BARBER' AND NOT EXISTS (
      SELECT 1 FROM "CheckoutActor" a
      JOIN "BarbershopUser" m ON m."barbershopId" = a."barbershopId" AND m."userId" = a."userId" AND m."role" = 'BARBER'
      JOIN "Professional" p ON p."barbershopId" = m."barbershopId" AND p."userId" = m."userId"
      WHERE a."barbershopId" = NEW."barbershopId" AND a."id" = NEW."createdById" AND a."identityType" = 'USER'
        AND a."roleSnapshot" = 'BARBER' AND p."id" = NEW."professionalId" AND p."status" = 'ACTIVE'
    ) THEN RAISE EXCEPTION 'Self-booking requires current linked barber membership' USING ERRCODE = '23514'; END IF;
    IF NOT EXISTS (SELECT 1 FROM "Barbershop" WHERE "id" = NEW."barbershopId" AND "status" = 'ACTIVE' AND "timezone" = NEW."timezoneSnapshot") OR
       NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = NEW."timezoneSnapshot") THEN RAISE EXCEPTION 'Invalid shop timezone' USING ERRCODE = '23514'; END IF;
  ELSE
    IF OLD."status" IN ('COMPLETED','CANCELED','NO_SHOW') OR NEW."id" <> OLD."id" OR NEW."barbershopId" <> OLD."barbershopId" OR
       NEW."origin" <> OLD."origin" OR NEW."createdAt" <> OLD."createdAt" OR NEW."createdById" <> OLD."createdById" OR NEW."timezoneSnapshot" <> OLD."timezoneSnapshot" OR NEW."version" <> OLD."version" + 1 THEN
      RAISE EXCEPTION 'Invalid appointment revision' USING ERRCODE = '23514';
    END IF;
    IF NEW."status" <> OLD."status" AND NOT (
      (OLD."status" = 'SCHEDULED' AND NEW."status" IN ('CONFIRMED','IN_PROGRESS','CANCELED','NO_SHOW')) OR
      (OLD."status" = 'CONFIRMED' AND NEW."status" IN ('IN_PROGRESS','CANCELED','NO_SHOW')) OR
      (OLD."status" = 'IN_PROGRESS' AND NEW."status" IN ('COMPLETED','CANCELED'))) THEN RAISE EXCEPTION 'Invalid appointment transition' USING ERRCODE = '23514'; END IF;
    IF ROW(NEW."startedAt",NEW."startedById") IS DISTINCT FROM ROW(OLD."startedAt",OLD."startedById") AND
       NOT (OLD."status" IN ('SCHEDULED','CONFIRMED') AND NEW."status" = 'IN_PROGRESS') THEN
      RAISE EXCEPTION 'Start metadata requires attendance start' USING ERRCODE = '23514';
    END IF;
    IF OLD."status" = 'IN_PROGRESS' AND
       (to_jsonb(NEW) - ARRAY['status','version','updatedAt','updatedById','completedAt','canceledAt','cancellationReason','cancellationOrigin']) IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['status','version','updatedAt','updatedById','completedAt','canceledAt','cancellationReason','cancellationOrigin']) THEN
      RAISE EXCEPTION 'Started appointment snapshots are frozen' USING ERRCODE = '23514'; END IF;
    IF role = 'BARBER' AND (NEW."status" NOT IN ('CONFIRMED','IN_PROGRESS','COMPLETED') OR
       (to_jsonb(NEW) - ARRAY['status','version','updatedAt','updatedById','startedAt','startedById','completedAt']) IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['status','version','updatedAt','updatedById','startedAt','startedById','completedAt'])) THEN
      RAISE EXCEPTION 'Barber may only confirm or start own appointments' USING ERRCODE = '23514'; END IF;
  END IF;
  IF TG_OP = 'INSERT' OR NEW."professionalId" IS DISTINCT FROM OLD."professionalId" OR (NEW."status" = 'IN_PROGRESS' AND OLD."status" <> 'IN_PROGRESS') THEN
    SELECT * INTO professional FROM "Professional" WHERE "barbershopId" = NEW."barbershopId" AND "id" = NEW."professionalId" FOR UPDATE;
    IF NOT FOUND OR professional."status" <> 'ACTIVE' THEN RAISE EXCEPTION 'Professional must be active' USING ERRCODE = '23514'; END IF;
    IF (TG_OP = 'INSERT' OR NEW."professionalId" IS DISTINCT FROM OLD."professionalId") AND NEW."professionalNameSnapshot" <> professional."name" THEN RAISE EXCEPTION 'Invalid professional snapshot' USING ERRCODE = '23514'; END IF;
    IF NEW."status" = 'IN_PROGRESS' AND EXISTS (
      SELECT 1 FROM "AppointmentItem" i JOIN "AppointmentServiceComponent" c ON c."barbershopId" = i."barbershopId" AND c."appointmentItemId" = i."id"
      WHERE i."barbershopId" = NEW."barbershopId" AND i."appointmentId" = NEW."id" AND i."removedAt" IS NULL AND NOT EXISTS (
        SELECT 1 FROM "ProfessionalService" ps JOIN "Service" s ON s."barbershopId" = ps."barbershopId" AND s."id" = ps."serviceId"
        WHERE ps."barbershopId" = NEW."barbershopId" AND ps."professionalId" = NEW."professionalId" AND ps."serviceId" = c."serviceId" AND s."status" = 'ACTIVE')) THEN
      RAISE EXCEPTION 'Professional must remain enabled before attendance starts' USING ERRCODE = '23514'; END IF;
  END IF;
  IF NEW."customerId" IS NOT NULL AND (TG_OP = 'INSERT' OR NEW."customerId" IS DISTINCT FROM OLD."customerId") AND
     NOT EXISTS (SELECT 1 FROM "BarbershopCustomer" WHERE "barbershopId" = NEW."barbershopId" AND "id" = NEW."customerId" AND "status" = 'ACTIVE') THEN
    RAISE EXCEPTION 'Invalid tenant customer' USING ERRCODE = '23514'; END IF;
  IF (TG_OP = 'INSERT' AND NEW."adjustedDurationMinutes" IS NOT NULL) OR (TG_OP = 'UPDATE' AND ROW(NEW."adjustedDurationMinutes",NEW."durationAdjustmentReason",NEW."durationAdjustedById") IS DISTINCT FROM ROW(OLD."adjustedDurationMinutes",OLD."durationAdjustmentReason",OLD."durationAdjustedById")) THEN
    PERFORM "agenda_actor_scope"(NEW."barbershopId",NEW."updatedById",NEW."professionalId",true);
    IF NEW."adjustedDurationMinutes" IS NOT NULL AND NEW."durationAdjustedById" <> NEW."updatedById" THEN RAISE EXCEPTION 'Invalid duration author' USING ERRCODE = '23514'; END IF;
  END IF;
  IF NEW."status" = 'IN_PROGRESS' AND NEW."startedById" <> NEW."updatedById" AND (TG_OP = 'INSERT' OR OLD."status" <> 'IN_PROGRESS') THEN RAISE EXCEPTION 'Invalid start author' USING ERRCODE = '23514'; END IF;
  -- Validate the CURRENT reservation before releasing it. An older reschedule
  -- entry must never permit a no-show before the new scheduled start.
  IF NEW."status" = 'NO_SHOW' AND NOT EXISTS (SELECT 1 FROM "ScheduleEntry" WHERE "barbershopId" = NEW."barbershopId" AND "appointmentId" = NEW."id" AND "releasedAt" IS NULL AND "startsAt" <= NEW."noShowAt") THEN
    RAISE EXCEPTION 'No-show cannot precede scheduled start' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION "agenda_guard_entry"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor_id TEXT; role "TenantRole"; parent "Appointment"%ROWTYPE;
BEGIN
  actor_id := CASE WHEN TG_OP = 'INSERT' THEN NEW."createdById" ELSE NEW."releasedById" END;
  PERFORM "agenda_actor_scope"(NEW."barbershopId",actor_id,NEW."professionalId");
  SELECT "roleSnapshot" INTO role FROM "CheckoutActor" WHERE "barbershopId" = NEW."barbershopId" AND "id" = actor_id;
  -- Future services pre-lock all affected professionals in sorted ID order.
  PERFORM 1 FROM "Professional" WHERE "barbershopId" = NEW."barbershopId" AND "id" = NEW."professionalId" FOR UPDATE;
  IF TG_OP = 'INSERT' THEN
    IF NEW."releasedAt" IS NOT NULL OR NEW."version" <> 0 OR NOT EXISTS (SELECT 1 FROM "Professional" WHERE "barbershopId" = NEW."barbershopId" AND "id" = NEW."professionalId" AND "status" = 'ACTIVE') THEN RAISE EXCEPTION 'Invalid initial occupation' USING ERRCODE = '23514'; END IF;
  ELSE
    IF OLD."releasedAt" IS NOT NULL OR NEW."releasedAt" IS NULL OR NEW."version" <> OLD."version" + 1 OR
       (to_jsonb(NEW) - ARRAY['releasedAt','releasedById','releaseReason','version']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['releasedAt','releasedById','releaseReason','version']) THEN RAISE EXCEPTION 'Occupations can only be released once' USING ERRCODE = '23514'; END IF;
  END IF;
  IF NEW."kind" = 'BLOCK' AND role = 'BARBER' AND NEW."startsAt" <= statement_timestamp() THEN RAISE EXCEPTION 'Barber blocks must be future' USING ERRCODE = '23514'; END IF;
  IF NEW."kind" = 'APPOINTMENT' THEN
    SELECT * INTO parent FROM "Appointment" WHERE "barbershopId" = NEW."barbershopId" AND "id" = NEW."appointmentId" FOR UPDATE;
    IF role = 'BARBER' THEN
      -- Only the initial occupation. Updating/releasing/rescheduling an
      -- APPOINTMENT remains forbidden; BLOCK rules above are unchanged.
      IF TG_OP <> 'INSERT' OR parent."id" IS NULL OR parent."status" <> 'SCHEDULED' OR parent."version" <> 0 OR
         parent."createdById" <> actor_id OR parent."updatedById" <> actor_id OR
         parent."professionalId" <> NEW."professionalId" OR
         NEW."endsAt" <> NEW."startsAt" + make_interval(mins => parent."plannedDurationMinutes") OR
         NOT EXISTS (SELECT 1 FROM "Appointment" ap WHERE ap."barbershopId" = NEW."barbershopId" AND ap."id" = parent."id"
           AND ap.xmin = pg_current_xact_id()::xid) OR
         EXISTS (SELECT 1 FROM "ScheduleEntry" prior WHERE prior."barbershopId" = NEW."barbershopId" AND prior."appointmentId" = parent."id") OR
         NOT EXISTS (
           SELECT 1 FROM "CheckoutActor" a
           JOIN "BarbershopUser" m ON m."barbershopId" = a."barbershopId" AND m."userId" = a."userId" AND m."role" = 'BARBER'
           JOIN "Professional" p ON p."barbershopId" = m."barbershopId" AND p."userId" = m."userId"
           WHERE a."barbershopId" = NEW."barbershopId" AND a."id" = actor_id AND a."identityType" = 'USER'
             AND a."roleSnapshot" = 'BARBER' AND p."id" = NEW."professionalId" AND p."status" = 'ACTIVE'
         ) THEN RAISE EXCEPTION 'Barber may only create own initial appointment occupation' USING ERRCODE = '23514'; END IF;
    END IF;
    IF parent."id" IS NULL OR (TG_OP = 'INSERT' AND (parent."status" NOT IN ('SCHEDULED','CONFIRMED') OR NEW."professionalId" <> parent."professionalId")) OR
       (TG_OP = 'UPDATE' AND parent."status" NOT IN ('SCHEDULED','CONFIRMED','CANCELED','NO_SHOW')) THEN RAISE EXCEPTION 'Invalid appointment occupation' USING ERRCODE = '23514'; END IF;
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
