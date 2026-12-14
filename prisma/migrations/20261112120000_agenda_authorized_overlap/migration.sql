BEGIN;

-- No historical rewrite: SQL NULL means an ordinary occupation.
ALTER TABLE "ScheduleEntry" ADD COLUMN "overlapAuthorization" JSONB;
ALTER TABLE "ScheduleEntry" ADD CONSTRAINT "ScheduleEntry_overlap_object_check"
  CHECK ("overlapAuthorization" IS NULL OR jsonb_typeof("overlapAuthorization") = 'object');

-- Keep GiST for ordinary/ordinary races. Authorized entries must be excluded
-- from this symmetric constraint; the complementary guard below checks ALL
-- entries in both directions, including ordinary versus authorized entries.
-- DDL takes a table lock and the whole replacement is transactional.
ALTER TABLE "ScheduleEntry" DROP CONSTRAINT "ScheduleEntry_no_overlap";
ALTER TABLE "ScheduleEntry" ADD CONSTRAINT "ScheduleEntry_no_overlap" EXCLUDE USING gist (
  "barbershopId" WITH =, "professionalId" WITH =,
  (tstzrange("startsAt","endsAt",'[)')) WITH &&
) WHERE ("releasedAt" IS NULL AND "overlapAuthorization" IS NULL);

CREATE FUNCTION "agenda_guard_overlap"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  approval JSONB; occupation RECORD; conflicts_count INTEGER;
  parent_version INTEGER; matched INTEGER;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."overlapAuthorization" IS DISTINCT FROM OLD."overlapAuthorization" THEN
      RAISE EXCEPTION 'Overlap approval is immutable' USING ERRCODE = '23514';
    END IF;
    -- The original guard still permits only a single logical release.
    RETURN NEW;
  END IF;

  -- All operational services already use Serializable. Requiring it for new
  -- occupations also prevents a raw Repeatable Read writer from relying on a
  -- snapshot taken before another authorized insertion while waiting on a lock.
  IF current_setting('transaction_isolation') <> 'serializable' THEN
    RAISE EXCEPTION 'Occupation requires serializable transaction' USING ERRCODE = '23514';
  END IF;
  PERFORM 1 FROM "Professional" WHERE "barbershopId" = NEW."barbershopId"
    AND "id" = NEW."professionalId" FOR UPDATE;

  SELECT count(*) INTO conflicts_count FROM "ScheduleEntry" e
    WHERE e."barbershopId" = NEW."barbershopId" AND e."professionalId" = NEW."professionalId"
      AND e."releasedAt" IS NULL AND e."startsAt" < NEW."endsAt" AND e."endsAt" > NEW."startsAt";
  approval := NEW."overlapAuthorization";
  IF approval IS NULL THEN
    IF conflicts_count > 0 THEN
      RAISE EXCEPTION 'Occupation overlaps existing entry' USING ERRCODE = '23P01';
    END IF;
    RETURN NEW;
  END IF;

  PERFORM "agenda_actor_scope"(NEW."barbershopId",NEW."createdById",NEW."professionalId",true);
  SELECT "version" INTO parent_version FROM "Appointment"
    WHERE "barbershopId" = NEW."barbershopId" AND "id" = NEW."appointmentId";
  IF (NEW."kind" = 'APPOINTMENT' AND conflicts_count > 0
      AND jsonb_typeof(approval) = 'object'
      AND (SELECT count(*) FROM jsonb_object_keys(approval)) = 8
      AND approval->'schemaVersion' = '1'::jsonb
      AND approval->>'actorId' = NEW."createdById"
      AND approval->'targetVersion' = to_jsonb(parent_version)
      AND jsonb_typeof(approval->'reason') = 'string'
      AND length(btrim(approval->>'reason')) BETWEEN 1 AND 500
      AND (approval->>'startsAt')::timestamptz = NEW."startsAt"
      AND (approval->>'endsAt')::timestamptz = NEW."endsAt"
      AND (approval->>'authorizedAt')::timestamptz BETWEEN transaction_timestamp() - interval '1 minute' AND clock_timestamp() + interval '1 minute'
      AND jsonb_typeof(approval->'conflicts') = 'array') IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Invalid overlap approval' USING ERRCODE = '23514';
  END IF;
  IF jsonb_array_length(approval->'conflicts') <> conflicts_count OR
     (SELECT count(DISTINCT c->>'entryId') FROM jsonb_array_elements(approval->'conflicts') c) <> conflicts_count THEN
    RAISE EXCEPTION 'Overlap conflicts changed' USING ERRCODE = '23P01';
  END IF;

  FOR occupation IN SELECT e.*, a."version" AS appointment_version FROM "ScheduleEntry" e
    LEFT JOIN "Appointment" a ON a."barbershopId" = e."barbershopId" AND a."id" = e."appointmentId"
    WHERE e."barbershopId" = NEW."barbershopId" AND e."professionalId" = NEW."professionalId"
      AND e."releasedAt" IS NULL AND e."startsAt" < NEW."endsAt" AND e."endsAt" > NEW."startsAt"
  LOOP
    IF occupation."kind" <> 'APPOINTMENT' OR occupation.appointment_version IS NULL THEN
      RAISE EXCEPTION 'Block cannot be overlapped' USING ERRCODE = '23P01';
    END IF;
    SELECT count(*) INTO matched FROM jsonb_array_elements(approval->'conflicts') c
      WHERE jsonb_typeof(c) = 'object' AND (SELECT count(*) FROM jsonb_object_keys(c)) = 7
        AND c->>'entryId' = occupation."id" AND c->>'appointmentId' = occupation."appointmentId"
        AND c->'entryVersion' = to_jsonb(occupation."version")
        AND c->'appointmentVersion' = to_jsonb(occupation.appointment_version)
        AND (c->>'startsAt')::timestamptz = occupation."startsAt"
        AND (c->>'endsAt')::timestamptz = occupation."endsAt"
        AND c->'overlapMinutes' = to_jsonb(ceil(extract(epoch FROM
          least(NEW."endsAt",occupation."endsAt") - greatest(NEW."startsAt",occupation."startsAt")) / 60)::integer);
    IF matched <> 1 THEN
      RAISE EXCEPTION 'Overlap versions changed' USING ERRCODE = '23P01';
    END IF;
  END LOOP;

  -- Pairwise intersection WITHIN the proposed interval detects a third
  -- simultaneous appointment, without rejecting sequential occupied segments.
  IF EXISTS (SELECT 1 FROM "ScheduleEntry" a JOIN "ScheduleEntry" b
      ON b."barbershopId" = a."barbershopId" AND b."professionalId" = a."professionalId" AND a."id" < b."id"
      WHERE a."barbershopId" = NEW."barbershopId" AND a."professionalId" = NEW."professionalId"
        AND a."releasedAt" IS NULL AND b."releasedAt" IS NULL
        AND greatest(NEW."startsAt",a."startsAt",b."startsAt") < least(NEW."endsAt",a."endsAt",b."endsAt")) THEN
    RAISE EXCEPTION 'At most two simultaneous appointments' USING ERRCODE = '23P01';
  END IF;
  -- Existing deferred ScheduleEntry_consistency requires the exact before/after
  -- audit in this transaction (jsonb_populate_record includes the new column).
  RETURN NEW;
END;
$$;

CREATE TRIGGER "ScheduleEntry_overlap_guard" BEFORE INSERT OR UPDATE ON "ScheduleEntry"
  FOR EACH ROW EXECUTE FUNCTION "agenda_guard_overlap"();

COMMIT;
