BEGIN;

-- Replace functions atomically while existing triggers remain installed.
-- No CHECK, table, column, enum, index, trigger or historical data is changed.
LOCK TABLE "ScheduleCalendar" IN ACCESS EXCLUSIVE MODE;

CREATE OR REPLACE FUNCTION "agenda_guard_calendar"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE last_version INTEGER; published_version INTEGER; publisher TEXT; inherited_tx NUMERIC; draft_tx NUMERIC;
BEGIN
  -- Identical key in the service. 40001/40P01 retry belongs to the service.
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW."barbershopId"||chr(31)||NEW."scope"::text||chr(31)||coalesce(NEW."professionalId",''),0));
  IF TG_OP='INSERT' THEN
    PERFORM "agenda_actor_scope"(NEW."barbershopId",NEW."createdById",NEW."professionalId",true);
    IF NEW."publishedAt" IS NOT NULL OR NEW."effectiveUntil" IS NOT NULL OR NEW."supersededById" IS NOT NULL OR
      NOT EXISTS (SELECT 1 FROM "Barbershop" WHERE "id"=NEW."barbershopId" AND "status"='ACTIVE' AND "timezone"=NEW."timezoneSnapshot") OR
      NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name=NEW."timezoneSnapshot") OR
      (NEW."scope"='PROFESSIONAL' AND NOT EXISTS (SELECT 1 FROM "Professional" WHERE "barbershopId"=NEW."barbershopId" AND "id"=NEW."professionalId" AND "status"='ACTIVE'))
    THEN RAISE EXCEPTION 'Invalid calendar draft' USING ERRCODE='23514'; END IF;
    SELECT coalesce(max("version"),0) INTO last_version FROM "ScheduleCalendar" WHERE "barbershopId"=NEW."barbershopId" AND "scope"=NEW."scope" AND "professionalId" IS NOT DISTINCT FROM NEW."professionalId";
    IF NEW."version"<>last_version+1 THEN RAISE EXCEPTION 'Invalid aggregate revision' USING ERRCODE='23514'; END IF;
  ELSIF OLD."publishedAt" IS NULL THEN
    -- The only permitted draft UPDATE is publication. Editing is INSERT of a
    -- full new aggregate; no mutable draft content or physical deletion.
    IF NEW."publishedAt" IS NULL OR (to_jsonb(NEW)-'publishedAt') IS DISTINCT FROM (to_jsonb(OLD)-'publishedAt') OR
      NEW."publishedAt">clock_timestamp() OR NEW."publishedAt"<date_trunc('milliseconds',transaction_timestamp()) OR
      NOT EXISTS (SELECT 1 FROM "Barbershop" WHERE "id"=NEW."barbershopId" AND "status"='ACTIVE' AND "timezone"=NEW."timezoneSnapshot") OR
      (NEW."scope"='PROFESSIONAL' AND NOT EXISTS (SELECT 1 FROM "Professional" WHERE "barbershopId"=NEW."barbershopId" AND "id"=NEW."professionalId" AND "status"='ACTIVE')) THEN
      RAISE EXCEPTION 'Invalid publication transition' USING ERRCODE='23514'; END IF;
    SELECT coalesce(max("version"),0) INTO published_version FROM "ScheduleCalendar" WHERE "barbershopId"=NEW."barbershopId" AND "scope"=NEW."scope" AND "professionalId" IS NOT DISTINCT FROM NEW."professionalId" AND "publishedAt" IS NOT NULL;
    -- A pre-existing draft cannot silently re-enable customization after an
    -- inheritance operation won the same scope lock. New intent = new aggregate.
    SELECT max((a."metadata"->>'_agendaTransactionId')::numeric) INTO inherited_tx
      FROM "ScheduleCalendar" c JOIN "CheckoutAuditEvent" a ON a."barbershopId"=c."barbershopId" AND a."entity"='ScheduleCalendar' AND a."entityId"=c."id"
      WHERE c."barbershopId"=NEW."barbershopId" AND c."scope"=NEW."scope" AND c."professionalId" IS NOT DISTINCT FROM NEW."professionalId"
      AND c."version"=published_version AND a."action"='agenda.calendar.inherit';
    IF inherited_tx IS NOT NULL THEN
      SELECT min((a."metadata"->>'_agendaTransactionId')::numeric) INTO draft_tx FROM "CheckoutAuditEvent" a
        WHERE a."barbershopId"=NEW."barbershopId" AND a."entity"='ScheduleCalendar' AND a."entityId"=NEW."id"
        AND a."action" IN ('agenda.calendar.draft','agenda.calendar.revision');
      IF draft_tx IS NULL OR draft_tx<=inherited_tx THEN RAISE EXCEPTION 'Draft predates inheritance; create a new revision' USING ERRCODE='23514'; END IF;
    END IF;
    IF NEW."version"<=published_version OR (published_version>0 AND NEW."effectiveFrom"<NEW."publishedAt") THEN RAISE EXCEPTION 'Stale or retroactive publication' USING ERRCODE='23514'; END IF;
    publisher:="agenda_calendar_audit_actor"(NEW."barbershopId",NEW."id",'agenda.calendar.publish',to_jsonb(OLD),to_jsonb(NEW),published_version);
  ELSE
    -- The ONLY additional historical transition: close the CURRENT OPEN
    -- PROFESSIONAL publication at a real server instant. Content never changes.
    IF EXISTS (SELECT 1 FROM "CheckoutAuditEvent" a WHERE a."barbershopId"=NEW."barbershopId" AND a."entity"='ScheduleCalendar' AND a."entityId"=NEW."id"
      AND a."action"='agenda.calendar.inherit' AND a."metadata"->>'_agendaTransactionId'=pg_current_xact_id()::text) THEN
      IF OLD."scope"<>'PROFESSIONAL' OR OLD."publishedAt" IS NULL OR OLD."effectiveUntil" IS NOT NULL OR NEW."effectiveUntil" IS NULL OR
        NEW."effectiveUntil"<=OLD."effectiveFrom" OR NEW."effectiveUntil"<date_trunc('milliseconds',transaction_timestamp()) OR
        NEW."effectiveUntil">clock_timestamp() OR NEW."supersededById" IS NULL OR
        (to_jsonb(NEW)-ARRAY['effectiveUntil','supersededById']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['effectiveUntil','supersededById']) THEN
        RAISE EXCEPTION 'Invalid inheritance closure' USING ERRCODE='23514'; END IF;
      IF EXISTS (SELECT 1 FROM "ScheduleCalendar" c WHERE c."barbershopId"=NEW."barbershopId" AND c."scope"='PROFESSIONAL' AND c."professionalId"=NEW."professionalId"
        AND c."publishedAt" IS NOT NULL AND c."effectiveFrom">NEW."effectiveUntil") THEN RAISE EXCEPTION 'Future professional publication prevents inheritance' USING ERRCODE='23514'; END IF;
      SELECT max("version") INTO published_version FROM "ScheduleCalendar" WHERE "barbershopId"=NEW."barbershopId" AND "scope"='PROFESSIONAL' AND "professionalId"=NEW."professionalId" AND "publishedAt" IS NOT NULL;
      IF published_version<>OLD."version" OR NOT EXISTS (SELECT 1 FROM "ScheduleCalendar" c JOIN "Barbershop" b ON b."id"=c."barbershopId" WHERE c."barbershopId"=NEW."barbershopId"
        AND c."scope"='SHOP' AND c."publishedAt" IS NOT NULL AND c."effectiveFrom"<=NEW."effectiveUntil" AND (c."effectiveUntil" IS NULL OR c."effectiveUntil">NEW."effectiveUntil")
        AND b."status"='ACTIVE' AND b."timezone"=c."timezoneSnapshot" AND c."timezoneSnapshot"=NEW."timezoneSnapshot") THEN RAISE EXCEPTION 'Invalid inheritance context' USING ERRCODE='23514'; END IF;
      publisher:="agenda_calendar_audit_actor"(NEW."barbershopId",NEW."id",'agenda.calendar.inherit',to_jsonb(OLD),to_jsonb(NEW),OLD."version");
      IF publisher<>NEW."supersededById" THEN RAISE EXCEPTION 'Invalid inheritance author' USING ERRCODE='23514'; END IF;
      RETURN NEW;
    END IF;
    -- One monotonic, audited closure of an open publication is the ONLY
    -- historical mutation. Already bounded revisions cannot be rewritten.
    IF OLD."effectiveUntil" IS NOT NULL OR NEW."effectiveUntil" IS NULL OR NEW."effectiveUntil"<=OLD."effectiveFrom" OR
      NEW."effectiveUntil"<date_trunc('milliseconds',transaction_timestamp()) OR NEW."supersededById" IS NULL OR
      (to_jsonb(NEW)-ARRAY['effectiveUntil','supersededById']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['effectiveUntil','supersededById']) THEN
      RAISE EXCEPTION 'Calendar history is immutable' USING ERRCODE='23514'; END IF;
    publisher:="agenda_calendar_audit_actor"(NEW."barbershopId",NEW."id",'agenda.calendar.supersede',to_jsonb(OLD),to_jsonb(NEW));
    IF publisher<>NEW."supersededById" THEN RAISE EXCEPTION 'Invalid supersession author' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION "agenda_deferred_calendar"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE author TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM "ScheduleDateException" e WHERE e."barbershopId"=NEW."barbershopId" AND e."calendarId"=NEW."id" AND
    ((e."kind"='CLOSED') = EXISTS(SELECT 1 FROM "ScheduleExceptionWindow" w WHERE w."barbershopId"=e."barbershopId" AND w."exceptionId"=e."id"))) THEN
    RAISE EXCEPTION 'Incomplete calendar exceptions' USING ERRCODE='23514'; END IF;
  IF TG_OP='INSERT' THEN
    author:="agenda_calendar_audit_actor"(NEW."barbershopId",NEW."id",CASE WHEN NEW."version"=1 THEN 'agenda.calendar.draft' ELSE 'agenda.calendar.revision' END,'null'::jsonb,to_jsonb(NEW));
    IF author<>NEW."createdById" THEN RAISE EXCEPTION 'Invalid draft author' USING ERRCODE='23514'; END IF;
  ELSIF OLD."publishedAt" IS NULL THEN
    author:="agenda_calendar_audit_actor"(NEW."barbershopId",NEW."id",'agenda.calendar.publish',to_jsonb(OLD),to_jsonb(NEW));
  ELSIF EXISTS (SELECT 1 FROM "CheckoutAuditEvent" a WHERE a."barbershopId"=NEW."barbershopId" AND a."entity"='ScheduleCalendar' AND a."entityId"=NEW."id"
    AND a."action"='agenda.calendar.inherit' AND a."metadata"->>'_agendaTransactionId'=pg_current_xact_id()::text) THEN
    -- Re-check complete, stamped before/after evidence at transaction end.
    -- No successor is required ONLY for this audited inheritance transition.
    author:="agenda_calendar_audit_actor"(NEW."barbershopId",NEW."id",'agenda.calendar.inherit',to_jsonb(OLD),to_jsonb(NEW),OLD."version");
    IF NEW."scope"<>'PROFESSIONAL' OR OLD."effectiveUntil" IS NOT NULL OR NEW."effectiveUntil"<=OLD."effectiveFrom" OR author<>NEW."supersededById" OR
      EXISTS (SELECT 1 FROM "ScheduleCalendar" c WHERE c."barbershopId"=NEW."barbershopId" AND c."scope"='PROFESSIONAL' AND c."professionalId"=NEW."professionalId"
        AND c."publishedAt" IS NOT NULL AND c."effectiveFrom">NEW."effectiveUntil") THEN RAISE EXCEPTION 'Invalid deferred inheritance' USING ERRCODE='23514'; END IF;
  ELSE
    author:="agenda_calendar_audit_actor"(NEW."barbershopId",NEW."id",'agenda.calendar.supersede',to_jsonb(OLD),to_jsonb(NEW));
    -- Closure alone is forbidden: its exact successor and publication evidence
    -- must exist in the same transaction, same tenant and same scope.
    IF NOT EXISTS (SELECT 1 FROM "ScheduleCalendar" c JOIN "CheckoutAuditEvent" a ON a."barbershopId"=c."barbershopId" AND a."entityId"=c."id" AND a."entity"='ScheduleCalendar'
      WHERE c."barbershopId"=NEW."barbershopId" AND c."scope"=NEW."scope" AND c."professionalId" IS NOT DISTINCT FROM NEW."professionalId"
      AND c."version">NEW."version" AND c."publishedAt" IS NOT NULL AND c."effectiveFrom"=NEW."effectiveUntil"
      AND a."action"='agenda.calendar.publish' AND a."actorId"=NEW."supersededById" AND a."metadata"->>'_agendaTransactionId'=pg_current_xact_id()::text
      AND a."metadata"->>'expectedRevision'=NEW."version"::text) THEN RAISE EXCEPTION 'Supersession requires atomic successor' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NULL;
END;
$$;

COMMIT;
