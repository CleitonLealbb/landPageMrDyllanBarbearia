BEGIN;

-- Hold writers until all replacements are installed. A failure rolls back DDL
-- and leaves the previous protections intact. No data backfill is performed.
LOCK TABLE "ScheduleCalendar", "ScheduleWeeklyWindow", "ScheduleDateException", "ScheduleExceptionWindow" IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "ScheduleCalendar" WHERE "publishedAt" IS NULL OR "version" <= 0 OR NOT isfinite("effectiveFrom") OR
    ("effectiveUntil" IS NOT NULL AND ("effectiveUntil" <= "effectiveFrom" OR "supersededById" IS NULL))) OR
    EXISTS (SELECT 1 FROM "ScheduleDateException" e WHERE (e."kind" = 'CLOSED') = EXISTS
      (SELECT 1 FROM "ScheduleExceptionWindow" w WHERE w."barbershopId"=e."barbershopId" AND w."exceptionId"=e."id")) OR
    EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid IN ('"ScheduleCalendar"'::regclass,'"ScheduleWeeklyWindow"'::regclass,'"ScheduleDateException"'::regclass,'"ScheduleExceptionWindow"'::regclass) AND NOT convalidated)
  THEN RAISE EXCEPTION 'Existing calendar invariants must be audited before migration' USING ERRCODE='23514'; END IF;
END;
$$;

ALTER TABLE "ScheduleCalendar" DROP CONSTRAINT "ScheduleCalendar_revision_check";
ALTER TABLE "ScheduleCalendar" ADD CONSTRAINT "ScheduleCalendar_revision_check" CHECK (
  "version">0 AND length(btrim("changeReason")) BETWEEN 1 AND 500 AND
  (("scope"='SHOP' AND "professionalId" IS NULL) OR ("scope"='PROFESSIONAL' AND "professionalId" IS NOT NULL)) AND
  isfinite("effectiveFrom") AND ("publishedAt" IS NULL OR isfinite("publishedAt")) AND
  (("effectiveUntil" IS NULL AND "supersededById" IS NULL) OR ("effectiveUntil" IS NOT NULL AND isfinite("effectiveUntil") AND
    "effectiveUntil">"effectiveFrom" AND "publishedAt" IS NOT NULL AND "effectiveUntil">="publishedAt" AND "supersededById" IS NOT NULL)));
DROP INDEX "ScheduleCalendar_current_shop";
DROP INDEX "ScheduleCalendar_current_professional";
CREATE UNIQUE INDEX "ScheduleCalendar_published_open_shop" ON "ScheduleCalendar"("barbershopId") WHERE "scope"='SHOP' AND "publishedAt" IS NOT NULL AND "effectiveUntil" IS NULL;
CREATE UNIQUE INDEX "ScheduleCalendar_published_open_professional" ON "ScheduleCalendar"("barbershopId","professionalId") WHERE "scope"='PROFESSIONAL' AND "publishedAt" IS NOT NULL AND "effectiveUntil" IS NULL;
ALTER TABLE "ScheduleCalendar" DROP CONSTRAINT "ScheduleCalendar_no_revision_overlap";
ALTER TABLE "ScheduleCalendar" ADD CONSTRAINT "ScheduleCalendar_published_no_overlap" EXCLUDE USING gist (
  "barbershopId" WITH =, "scope" WITH =, (coalesce("professionalId",'')) WITH =,
  (tstzrange("effectiveFrom","effectiveUntil",'[)')) WITH &&) WHERE ("publishedAt" IS NOT NULL);

-- Canonical complete aggregate: all seven weekdays, including closed days.
-- Dates are civil dates; ordering is explicit and independent of row IDs.
CREATE FUNCTION "agenda_calendar_content"(tenant TEXT, calendar_id TEXT) RETURNS JSONB LANGUAGE sql STABLE AS $$
SELECT jsonb_build_object('week',
  (SELECT jsonb_agg(jsonb_build_object('weekday',d,'windows',coalesce((SELECT jsonb_agg(jsonb_build_object(
    'startMinute',w."startMinute",'endMinute',w."endMinute",'validFrom',w."validFrom",'validUntil',w."validUntil")
    ORDER BY w."startMinute",w."endMinute",w."validFrom",w."validUntil") FROM "ScheduleWeeklyWindow" w
    WHERE w."barbershopId"=tenant AND w."calendarId"=calendar_id AND w."weekday"=d),'[]'::jsonb)) ORDER BY d) FROM generate_series(0,6) d),
  'exceptions',coalesce((SELECT jsonb_agg(jsonb_build_object('date',e."date",'kind',e."kind",'reason',e."reason",'windows',
    coalesce((SELECT jsonb_agg(jsonb_build_object('startMinute',w."startMinute",'endMinute',w."endMinute") ORDER BY w."startMinute",w."endMinute")
    FROM "ScheduleExceptionWindow" w WHERE w."barbershopId"=tenant AND w."exceptionId"=e."id"),'[]'::jsonb)) ORDER BY e."date")
    FROM "ScheduleDateException" e WHERE e."barbershopId"=tenant AND e."calendarId"=calendar_id),'[]'::jsonb));
$$;

-- Author is the immutable, database-stamped audit event, not a session setting
-- or a historical creator reused as authorization. Exactly one matching event.
CREATE FUNCTION "agenda_calendar_audit_actor"(tenant TEXT, calendar_id TEXT, operation TEXT, before_image JSONB, after_image JSONB, expected_revision INTEGER DEFAULT NULL) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE evidence RECORD; actor_id TEXT;
BEGIN
  FOR evidence IN SELECT a."actorId",a."metadata" FROM "CheckoutAuditEvent" a WHERE a."barbershopId"=tenant AND a."entity"='ScheduleCalendar' AND a."entityId"=calendar_id
    AND a."action"=operation AND a."metadata"->>'_agendaTransactionId'=pg_current_xact_id()::text
  LOOP
    IF "agenda_audit_image"('ScheduleCalendar',evidence."metadata"->'before') IS NOT DISTINCT FROM before_image AND
       "agenda_audit_image"('ScheduleCalendar',evidence."metadata"->'after') IS NOT DISTINCT FROM after_image AND
       evidence."metadata"->>'version'=after_image->>'version' AND
       evidence."metadata"->'calendarContent'="agenda_calendar_content"(tenant,calendar_id) AND
       jsonb_typeof(evidence."metadata"->'reason')='string' AND length(btrim(evidence."metadata"->>'reason')) BETWEEN 1 AND 500 AND
       (expected_revision IS NULL OR evidence."metadata"->>'expectedRevision'=expected_revision::text) AND
       (operation<>'agenda.calendar.revision' OR EXISTS (SELECT 1 FROM "ScheduleCalendar" source WHERE source."barbershopId"=tenant AND source."id"=evidence."metadata"->>'sourceCalendarId'
         AND source."scope"::text=after_image->>'scope' AND source."professionalId" IS NOT DISTINCT FROM after_image->>'professionalId' AND source."version"<(after_image->>'version')::integer)) THEN
      IF actor_id IS NOT NULL THEN RAISE EXCEPTION 'Ambiguous calendar audit' USING ERRCODE='23514'; END IF;
      actor_id:=evidence."actorId";
    END IF;
  END LOOP;
  IF actor_id IS NULL THEN RAISE EXCEPTION 'Calendar requires complete transactional audit' USING ERRCODE='23514'; END IF;
  PERFORM "agenda_actor_scope"(tenant,actor_id,after_image->>'professionalId',true);
  RETURN actor_id;
END;
$$;

CREATE OR REPLACE FUNCTION "agenda_guard_calendar"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE last_version INTEGER; published_version INTEGER; publisher TEXT;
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
    IF NEW."version"<=published_version OR (published_version>0 AND NEW."effectiveFrom"<NEW."publishedAt") THEN RAISE EXCEPTION 'Stale or retroactive publication' USING ERRCODE='23514'; END IF;
    publisher:="agenda_calendar_audit_actor"(NEW."barbershopId",NEW."id",'agenda.calendar.publish',to_jsonb(OLD),to_jsonb(NEW),published_version);
  ELSE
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

CREATE OR REPLACE FUNCTION "agenda_guard_calendar_child"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE calendar_id TEXT;
BEGIN
  IF TG_TABLE_NAME='ScheduleExceptionWindow' THEN SELECT "calendarId" INTO calendar_id FROM "ScheduleDateException" WHERE "barbershopId"=NEW."barbershopId" AND "id"=NEW."exceptionId";
  ELSE calendar_id:=NEW."calendarId"; END IF;
  -- Append is allowed only during creation of THIS aggregate in the root TX.
  -- Persisted drafts are snapshots too. Existing UPDATE/DELETE guards remain.
  PERFORM 1 FROM "ScheduleCalendar" c WHERE c."barbershopId"=NEW."barbershopId" AND c."id"=calendar_id AND c."publishedAt" IS NULL AND c.xmin=pg_current_xact_id()::xid
    -- Seal the aggregate as soon as its complete audit exists. This also
    -- prevents append after SET CONSTRAINTS IMMEDIATE drained the parent event.
    AND NOT EXISTS (SELECT 1 FROM "CheckoutAuditEvent" a WHERE a."barbershopId"=c."barbershopId" AND a."entity"='ScheduleCalendar' AND a."entityId"=c."id"
      AND a."action" IN ('agenda.calendar.draft','agenda.calendar.revision') AND a."metadata"->>'_agendaTransactionId'=pg_current_xact_id()::text) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Calendar aggregate is immutable' USING ERRCODE='23514'; END IF;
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
