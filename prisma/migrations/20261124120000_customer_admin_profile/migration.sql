BEGIN;

-- Administrative profiles belong to a tenant, not to a login identity.
-- Keep existing account links/FKs and every original relationship timestamp.
ALTER TABLE "BarbershopCustomer" ALTER COLUMN "customerAccountId" DROP NOT NULL;
ALTER TABLE "BarbershopCustomer"
  ADD COLUMN "name" TEXT,
  ADD COLUMN "phone" TEXT,
  ADD COLUMN "phoneNormalized" TEXT,
  ADD COLUMN "email" TEXT,
  ADD COLUMN "birthDate" DATE;

CREATE FUNCTION customers_admin_phone_key(value TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE STRICT AS $phone$
  SELECT CASE
    WHEN length(digits) IN (10,11) AND digits ~ '^[1-9][0-9]+$' THEN '55' || digits
    WHEN length(digits) IN (12,13) AND digits ~ '^55[1-9][0-9]+$' THEN digits
    ELSE NULL END
  FROM (SELECT regexp_replace(value, '[^0-9]', '', 'g') AS digits) normalized
$phone$;

-- Never merge customers or choose a survivor. Abort atomically if historical
-- real phone numbers already collide in one tenant. No personal data in error.
DO $preflight$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "BarbershopCustomer" c
    JOIN "CustomerAccount" a ON a."id" = c."customerAccountId"
    WHERE customers_admin_phone_key(a."phone") IS NOT NULL
    GROUP BY c."barbershopId", customers_admin_phone_key(a."phone") HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Historical customer phones conflict within a tenant; review before applying.' USING ERRCODE = '23514';
  END IF;
END;
$preflight$;

-- Copy only actual values of an already explicit link. No new accounts/links,
-- invented e-mails/passwords/birth dates or changed createdAt/updatedAt values.
UPDATE "BarbershopCustomer" c
SET "name" = a."name", "phone" = a."phone", "email" = a."email",
    "phoneNormalized" = customers_admin_phone_key(a."phone")
FROM "CustomerAccount" a WHERE a."id" = c."customerAccountId";

CREATE UNIQUE INDEX "BarbershopCustomer_barbershopId_phoneNormalized_key"
  ON "BarbershopCustomer"("barbershopId", "phoneNormalized");
ALTER TABLE "BarbershopCustomer" ADD CONSTRAINT "BarbershopCustomer_admin_profile_check" CHECK (
  ("customerAccountId" IS NOT NULL OR ("name" IS NOT NULL AND length(btrim("name")) > 0 AND "phone" IS NOT NULL AND "phoneNormalized" IS NOT NULL))
  AND ("phoneNormalized" IS NULL OR "phoneNormalized" ~ '^55[1-9][0-9]{9,10}$')
);

CREATE FUNCTION customers_guard_admin_profile() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Customer history must be preserved; inactivate the profile.' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW."id", NEW."barbershopId", NEW."createdAt", NEW."customerAccountId")
       IS DISTINCT FROM (OLD."id", OLD."barbershopId", OLD."createdAt", OLD."customerAccountId") THEN
      RAISE EXCEPTION 'Customer identity and relationship date are immutable.' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW."customerAccountId" IS NOT NULL THEN
    -- Compatibility for explicit legacy account-based inserts, never lookup by
    -- matching phone/e-mail. A future linking flow requires separate approval.
    SELECT coalesce(NEW."name", a."name"), coalesce(NEW."phone", a."phone"), coalesce(NEW."email", a."email")
      INTO NEW."name", NEW."phone", NEW."email"
      FROM "CustomerAccount" a WHERE a."id" = NEW."customerAccountId";
  END IF;
  NEW."phoneNormalized" := customers_admin_phone_key(NEW."phone");
  RETURN NEW;
END;
$guard$;
CREATE TRIGGER "BarbershopCustomer_admin_profile_guard"
  BEFORE INSERT OR UPDATE OR DELETE ON "BarbershopCustomer"
  FOR EACH ROW EXECUTE FUNCTION customers_guard_admin_profile();

COMMIT;
