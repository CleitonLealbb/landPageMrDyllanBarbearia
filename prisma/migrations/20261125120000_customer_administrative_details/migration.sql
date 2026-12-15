BEGIN;

-- One counter per tenant. Allocation is part of the customer transaction:
-- UPDATE locks this tenant row; failed transactions never issue a visible code.
ALTER TABLE "Barbershop" ADD COLUMN "customerCodeSequence" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "BarbershopCustomer"
  ADD COLUMN "codeNumber" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "cpf" TEXT,
  ADD COLUMN "preferredProfessionalId" TEXT,
  ADD COLUMN "marketingConsent" BOOLEAN NOT NULL DEFAULT false;

-- Assign codes to historical profiles deterministically, without touching dates,
-- status, identity, account links or recording invented consent/documents.
WITH numbered AS (
  SELECT "id", row_number() OVER (PARTITION BY "barbershopId" ORDER BY "createdAt", "id")::INTEGER AS number
  FROM "BarbershopCustomer"
)
UPDATE "BarbershopCustomer" c SET "codeNumber" = n.number, "email" = nullif(lower(btrim(c."email")), '') FROM numbered n WHERE c."id" = n."id";
UPDATE "Barbershop" b SET "customerCodeSequence" = x.maximum
FROM (SELECT "barbershopId", max("codeNumber") AS maximum FROM "BarbershopCustomer" GROUP BY "barbershopId") x
WHERE b."id" = x."barbershopId";

DO $preflight$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "BarbershopCustomer" c JOIN "Barbershop" b ON b."id" = c."barbershopId"
    WHERE c."birthDate" > (statement_timestamp() AT TIME ZONE b."timezone")::date
  ) THEN
    RAISE EXCEPTION 'Existing customer birth dates require review.' USING ERRCODE = '23514';
  END IF;
END;
$preflight$;

CREATE FUNCTION customers_valid_cpf(value TEXT) RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE STRICT AS $cpf$
DECLARE check_position INTEGER; total INTEGER; digit_index INTEGER;
BEGIN
  IF value !~ '^[0-9]{11}$' OR value = repeat(substr(value,1,1),11) THEN RETURN false; END IF;
  FOR check_position IN 10..11 LOOP
    total := 0;
    FOR digit_index IN 1..(check_position - 1) LOOP total := total + substr(value,digit_index,1)::INTEGER * (check_position + 1 - digit_index); END LOOP;
    total := (total * 10) % 11;
    IF total = 10 THEN total := 0; END IF;
    IF total <> substr(value,check_position,1)::INTEGER THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END;
$cpf$;

ALTER TABLE "BarbershopCustomer"
  ADD CONSTRAINT "BarbershopCustomer_code_positive_check" CHECK ("codeNumber" > 0),
  ADD CONSTRAINT "BarbershopCustomer_cpf_valid_check" CHECK ("cpf" IS NULL OR customers_valid_cpf("cpf")),
  ADD CONSTRAINT "BarbershopCustomer_preferredProfessional_fkey" FOREIGN KEY ("barbershopId", "preferredProfessionalId")
    REFERENCES "Professional"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "Barbershop" ADD CONSTRAINT "Barbershop_customerCodeSequence_check" CHECK ("customerCodeSequence" >= 0);
CREATE UNIQUE INDEX "BarbershopCustomer_barbershopId_codeNumber_key" ON "BarbershopCustomer"("barbershopId", "codeNumber");
CREATE INDEX "BarbershopCustomer_barbershopId_cpf_idx" ON "BarbershopCustomer"("barbershopId", "cpf");
CREATE INDEX "BarbershopCustomer_barbershopId_preferredProfessionalId_idx" ON "BarbershopCustomer"("barbershopId", "preferredProfessionalId");

CREATE FUNCTION customers_guard_code_counter() RETURNS trigger LANGUAGE plpgsql AS $counter$
BEGIN
  IF NEW."customerCodeSequence" < OLD."customerCodeSequence" THEN
    RAISE EXCEPTION 'Customer code counters cannot decrease.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$counter$;
CREATE TRIGGER "Barbershop_customer_code_counter_guard" BEFORE UPDATE OF "customerCodeSequence" ON "Barbershop"
  FOR EACH ROW EXECUTE FUNCTION customers_guard_code_counter();

-- Preserve the original guard/signature/trigger. No unprotected DROP interval.
CREATE OR REPLACE FUNCTION customers_guard_admin_profile() RETURNS trigger LANGUAGE plpgsql AS $guard$
DECLARE tenant_timezone TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Customer history must be preserved; inactivate the profile.' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW."id", NEW."barbershopId", NEW."createdAt", NEW."customerAccountId", NEW."codeNumber")
       IS DISTINCT FROM (OLD."id", OLD."barbershopId", OLD."createdAt", OLD."customerAccountId", OLD."codeNumber") THEN
      RAISE EXCEPTION 'Customer identity, code and relationship date are immutable.' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF NEW."codeNumber" <> 0 THEN
      RAISE EXCEPTION 'Customer codes must be allocated by the server.' USING ERRCODE = '23514';
    END IF;
    UPDATE "Barbershop" SET "customerCodeSequence" = "customerCodeSequence" + 1
      WHERE "id" = NEW."barbershopId" RETURNING "customerCodeSequence" INTO NEW."codeNumber";
    IF NOT FOUND THEN RAISE EXCEPTION 'Customer tenant unavailable.' USING ERRCODE = '23503'; END IF;
    IF NEW."customerAccountId" IS NOT NULL THEN
      SELECT coalesce(NEW."name", a."name"), coalesce(NEW."phone", a."phone"), coalesce(NEW."email", a."email")
        INTO NEW."name", NEW."phone", NEW."email" FROM "CustomerAccount" a WHERE a."id" = NEW."customerAccountId";
    END IF;
  END IF;
  IF NEW."preferredProfessionalId" IS NOT NULL AND
     (TG_OP = 'INSERT' OR NEW."preferredProfessionalId" IS DISTINCT FROM OLD."preferredProfessionalId") THEN
    PERFORM 1 FROM "Professional" WHERE "id" = NEW."preferredProfessionalId" AND "barbershopId" = NEW."barbershopId"
      AND "status" = 'ACTIVE' AND "permissionLevel" = 'BARBER' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Preferred professional unavailable.' USING ERRCODE = '23514'; END IF;
  END IF;
  SELECT "timezone" INTO tenant_timezone FROM "Barbershop" WHERE "id" = NEW."barbershopId";
  IF NEW."birthDate" > (statement_timestamp() AT TIME ZONE tenant_timezone)::date THEN
    RAISE EXCEPTION 'Customer birth date cannot be in the future.' USING ERRCODE = '23514';
  END IF;
  NEW."email" := nullif(lower(btrim(NEW."email")), '');
  NEW."phoneNormalized" := customers_admin_phone_key(NEW."phone");
  RETURN NEW;
END;
$guard$;

COMMIT;
