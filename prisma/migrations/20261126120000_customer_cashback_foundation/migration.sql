BEGIN;

-- Phase 1 only: no historical grants or Checkout writes.
CREATE TYPE "CashbackScope" AS ENUM ('SERVICES', 'PRODUCTS', 'BOTH');

CREATE TYPE "CashbackTargetMode" AS ENUM ('INCLUDE', 'EXCLUDE');

CREATE TYPE "CashbackEntryKind" AS ENUM ('GRANT', 'EXPIRATION');

CREATE TABLE "CashbackPolicyRevision" (
    "id" TEXT NOT NULL,
    "barbershopId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "basisPoints" INTEGER NOT NULL DEFAULT 300,
    "maximumUseBasisPoints" INTEGER NOT NULL DEFAULT 5000,
    "minimumPurchaseCents" INTEGER NOT NULL DEFAULT 3000,
    "validityDays" INTEGER NOT NULL DEFAULT 90,
    "scope" "CashbackScope" NOT NULL DEFAULT 'BOTH',
    "reason" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "publishedById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMPTZ(3),
    CONSTRAINT "CashbackPolicyRevision_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CashbackPolicyTarget" (
    "id" TEXT NOT NULL,
    "barbershopId" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "mode" "CashbackTargetMode" NOT NULL,
    "serviceId" TEXT,
    "packageId" TEXT,
    "productId" TEXT,
    CONSTRAINT "CashbackPolicyTarget_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CashbackAccount" (
    "id" TEXT NOT NULL,
    "barbershopId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "postedBalanceCents" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CashbackAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CashbackLot" (
    "id" TEXT NOT NULL,
    "barbershopId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "ruleSnapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "CashbackLot_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CashbackEntry" (
    "id" TEXT NOT NULL,
    "barbershopId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "lotId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "kind" "CashbackEntryKind" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CashbackEntry_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CashbackPolicyRevision_barbershopId_publishedAt_revision_idx" ON "CashbackPolicyRevision"("barbershopId", "publishedAt", "revision");

CREATE UNIQUE INDEX "CashbackPolicyRevision_barbershopId_id_key" ON "CashbackPolicyRevision"("barbershopId", "id");

CREATE UNIQUE INDEX "CashbackPolicyRevision_barbershopId_revision_key" ON "CashbackPolicyRevision"("barbershopId", "revision");

CREATE UNIQUE INDEX "CashbackPolicyTarget_barbershopId_policyId_serviceId_key" ON "CashbackPolicyTarget"("barbershopId", "policyId", "serviceId");

CREATE UNIQUE INDEX "CashbackPolicyTarget_barbershopId_policyId_packageId_key" ON "CashbackPolicyTarget"("barbershopId", "policyId", "packageId");

CREATE UNIQUE INDEX "CashbackPolicyTarget_barbershopId_policyId_productId_key" ON "CashbackPolicyTarget"("barbershopId", "policyId", "productId");

CREATE UNIQUE INDEX "CashbackAccount_barbershopId_id_key" ON "CashbackAccount"("barbershopId", "id");

CREATE UNIQUE INDEX "CashbackAccount_barbershopId_customerId_key" ON "CashbackAccount"("barbershopId", "customerId");

CREATE INDEX "CashbackLot_barbershopId_accountId_expiresAt_id_idx" ON "CashbackLot"("barbershopId", "accountId", "expiresAt", "id");

CREATE UNIQUE INDEX "CashbackLot_barbershopId_id_accountId_key" ON "CashbackLot"("barbershopId", "id", "accountId");

CREATE INDEX "CashbackEntry_barbershopId_accountId_createdAt_id_idx" ON "CashbackEntry"("barbershopId", "accountId", "createdAt", "id");

CREATE UNIQUE INDEX "CashbackEntry_barbershopId_lotId_kind_key" ON "CashbackEntry"("barbershopId", "lotId", "kind");

ALTER TABLE "CashbackPolicyRevision" ADD CONSTRAINT "CashbackPolicyRevision_barbershopId_fkey" FOREIGN KEY ("barbershopId") REFERENCES "Barbershop"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "CashbackPolicyRevision" ADD CONSTRAINT "CashbackPolicyRevision_barbershopId_createdById_fkey" FOREIGN KEY ("barbershopId", "createdById") REFERENCES "CheckoutActor"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "CashbackPolicyRevision" ADD CONSTRAINT "CashbackPolicyRevision_barbershopId_publishedById_fkey" FOREIGN KEY ("barbershopId", "publishedById") REFERENCES "CheckoutActor"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "CashbackPolicyTarget" ADD CONSTRAINT "CashbackPolicyTarget_barbershopId_fkey" FOREIGN KEY ("barbershopId") REFERENCES "Barbershop"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "CashbackPolicyTarget" ADD CONSTRAINT "CashbackPolicyTarget_barbershopId_policyId_fkey" FOREIGN KEY ("barbershopId", "policyId") REFERENCES "CashbackPolicyRevision"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "CashbackPolicyTarget" ADD CONSTRAINT "CashbackPolicyTarget_barbershopId_serviceId_fkey" FOREIGN KEY ("barbershopId", "serviceId") REFERENCES "Service"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "CashbackPolicyTarget" ADD CONSTRAINT "CashbackPolicyTarget_barbershopId_packageId_fkey" FOREIGN KEY ("barbershopId", "packageId") REFERENCES "ServicePackage"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "CashbackPolicyTarget" ADD CONSTRAINT "CashbackPolicyTarget_barbershopId_productId_fkey" FOREIGN KEY ("barbershopId", "productId") REFERENCES "Product"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "CashbackAccount" ADD CONSTRAINT "CashbackAccount_barbershopId_fkey" FOREIGN KEY ("barbershopId") REFERENCES "Barbershop"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "CashbackAccount" ADD CONSTRAINT "CashbackAccount_barbershopId_customerId_fkey" FOREIGN KEY ("barbershopId", "customerId") REFERENCES "BarbershopCustomer"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "CashbackLot" ADD CONSTRAINT "CashbackLot_barbershopId_fkey" FOREIGN KEY ("barbershopId") REFERENCES "Barbershop"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "CashbackLot" ADD CONSTRAINT "CashbackLot_barbershopId_accountId_fkey" FOREIGN KEY ("barbershopId", "accountId") REFERENCES "CashbackAccount"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "CashbackLot" ADD CONSTRAINT "CashbackLot_barbershopId_policyId_fkey" FOREIGN KEY ("barbershopId", "policyId") REFERENCES "CashbackPolicyRevision"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "CashbackLot" ADD CONSTRAINT "CashbackLot_barbershopId_actorId_fkey" FOREIGN KEY ("barbershopId", "actorId") REFERENCES "CheckoutActor"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "CashbackEntry" ADD CONSTRAINT "CashbackEntry_barbershopId_fkey" FOREIGN KEY ("barbershopId") REFERENCES "Barbershop"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "CashbackEntry" ADD CONSTRAINT "CashbackEntry_barbershopId_accountId_fkey" FOREIGN KEY ("barbershopId", "accountId") REFERENCES "CashbackAccount"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "CashbackEntry" ADD CONSTRAINT "CashbackEntry_barbershopId_lotId_accountId_fkey" FOREIGN KEY ("barbershopId", "lotId", "accountId") REFERENCES "CashbackLot"("barbershopId", "id", "accountId") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "CashbackEntry" ADD CONSTRAINT "CashbackEntry_barbershopId_actorId_fkey" FOREIGN KEY ("barbershopId", "actorId") REFERENCES "CheckoutActor"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "CashbackPolicyRevision"
  ADD CONSTRAINT "CashbackPolicy_values_check" CHECK ("revision">0 AND "basisPoints" BETWEEN 0 AND 10000 AND "maximumUseBasisPoints" BETWEEN 0 AND 10000 AND "minimumPurchaseCents">=0 AND "validityDays" BETWEEN 1 AND 3650 AND length(btrim("reason")) BETWEEN 1 AND 500),
  ADD CONSTRAINT "CashbackPolicy_publication_check" CHECK (("publishedAt" IS NULL) = ("publishedById" IS NULL));
ALTER TABLE "CashbackPolicyTarget" ADD CONSTRAINT "CashbackTarget_one_item_check" CHECK (num_nonnulls("serviceId","packageId","productId")=1);
ALTER TABLE "CashbackAccount" ADD CONSTRAINT "CashbackAccount_balance_check" CHECK ("postedBalanceCents">=0);
ALTER TABLE "CashbackLot" ADD CONSTRAINT "CashbackLot_values_check" CHECK ("amountCents">0 AND "expiresAt">"createdAt" AND jsonb_typeof("ruleSnapshot")='object' AND length(btrim("reason")) BETWEEN 1 AND 500);
ALTER TABLE "CashbackEntry" ADD CONSTRAINT "CashbackEntry_values_check" CHECK ("amountCents">0 AND length(btrim("reason")) BETWEEN 1 AND 500);

-- Current membership, not a historical role snapshot alone, authorizes writes.
CREATE FUNCTION cashback_require_owner(tenant TEXT, actor TEXT) RETURNS VOID LANGUAGE plpgsql AS $owner$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "CheckoutActor" a JOIN "BarbershopUser" u ON u."barbershopId"=a."barbershopId" AND u."userId"=a."userId"
    JOIN "Barbershop" b ON b.id=u."barbershopId"
    WHERE a.id=actor AND a."barbershopId"=tenant AND a."identityType"='USER'
      AND a."roleSnapshot"='BARBERSHOP_OWNER' AND u.role='BARBERSHOP_OWNER' AND b.status='ACTIVE'
  ) THEN RAISE EXCEPTION 'Cashback owner authorization required' USING ERRCODE='23514'; END IF;
END;
$owner$;

CREATE FUNCTION cashback_rule_snapshot(tenant TEXT, policy TEXT) RETURNS JSONB LANGUAGE SQL STABLE AS $snapshot$
  SELECT jsonb_build_object('policyId',p.id,'revision',p.revision,'basisPoints',p."basisPoints",
    'maximumUseBasisPoints',p."maximumUseBasisPoints",'minimumPurchaseCents',p."minimumPurchaseCents",
    'validityDays',p."validityDays",'scope',p.scope,'targets',COALESCE((
      SELECT jsonb_agg(jsonb_build_object('kind',CASE WHEN t."serviceId" IS NOT NULL THEN 'SERVICE' WHEN t."packageId" IS NOT NULL THEN 'PACKAGE' ELSE 'PRODUCT' END,
        'catalogId',COALESCE(t."serviceId",t."packageId",t."productId"),'mode',t.mode)
        ORDER BY CASE WHEN t."serviceId" IS NOT NULL THEN 'SERVICE' WHEN t."packageId" IS NOT NULL THEN 'PACKAGE' ELSE 'PRODUCT' END,COALESCE(t."serviceId",t."packageId",t."productId"),t.mode)
      FROM "CashbackPolicyTarget" t WHERE t."barbershopId"=tenant AND t."policyId"=p.id),'[]'::jsonb),
    'cashbackReducesCommission',false,'recoverySource','FUTURE_CASHBACK_ONLY','expiredRestorationDays',30)
  FROM "CashbackPolicyRevision" p WHERE p."barbershopId"=tenant AND p.id=policy;
$snapshot$;

CREATE FUNCTION cashback_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $guard$
DECLARE p "CashbackPolicyRevision"; l "CashbackLot"; latest INTEGER;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Cashback history is immutable' USING ERRCODE='23514'; END IF;
  -- Serialize creation, publication, grants and expiry with the same tenant lock.
  PERFORM 1 FROM "Barbershop" WHERE id=NEW."barbershopId" FOR UPDATE;
  IF TG_TABLE_NAME='CashbackPolicyRevision' THEN
    IF TG_OP='INSERT' THEN
      PERFORM cashback_require_owner(NEW."barbershopId",NEW."createdById");
      SELECT COALESCE(max(revision),0)+1 INTO latest FROM "CashbackPolicyRevision" WHERE "barbershopId"=NEW."barbershopId";
      IF NEW.revision<>latest OR NEW."publishedAt" IS NOT NULL OR NEW."publishedById" IS NOT NULL THEN RAISE EXCEPTION 'Invalid cashback draft' USING ERRCODE='23514'; END IF;
      NEW."createdAt":=statement_timestamp();
    ELSE
      IF OLD."publishedAt" IS NOT NULL OR NEW."publishedAt" IS NULL OR
        (to_jsonb(NEW)-ARRAY['publishedAt','publishedById']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['publishedAt','publishedById']) THEN
        RAISE EXCEPTION 'Cashback policy content is immutable' USING ERRCODE='23514'; END IF;
      PERFORM cashback_require_owner(NEW."barbershopId",NEW."publishedById");
      SELECT COALESCE(max(revision),0) INTO latest FROM "CashbackPolicyRevision" WHERE "barbershopId"=NEW."barbershopId" AND "publishedAt" IS NOT NULL;
      IF NEW.revision<=latest THEN RAISE EXCEPTION 'Stale cashback publication' USING ERRCODE='23514'; END IF;
      NEW."publishedAt":=statement_timestamp();
    END IF;
  ELSIF TG_TABLE_NAME='CashbackPolicyTarget' THEN
    IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Cashback targets are immutable' USING ERRCODE='23514'; END IF;
    SELECT * INTO p FROM "CashbackPolicyRevision" WHERE "barbershopId"=NEW."barbershopId" AND id=NEW."policyId";
    IF NOT FOUND OR p."publishedAt" IS NOT NULL OR NOT EXISTS (SELECT 1 FROM "CashbackPolicyRevision" WHERE id=p.id AND xmin::text=(txid_current() % 4294967296)::text) THEN
      RAISE EXCEPTION 'Targets belong to the draft creation transaction' USING ERRCODE='23514'; END IF;
    PERFORM cashback_require_owner(NEW."barbershopId",p."createdById");
    IF (p.scope='SERVICES' AND NEW."productId" IS NOT NULL) OR (p.scope='PRODUCTS' AND NEW."productId" IS NULL) THEN RAISE EXCEPTION 'Target outside cashback scope' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='CashbackAccount' THEN
    IF TG_OP='INSERT' THEN
      IF NEW."postedBalanceCents"<>0 OR NOT EXISTS (SELECT 1 FROM "BarbershopCustomer" WHERE "barbershopId"=NEW."barbershopId" AND id=NEW."customerId" AND status='ACTIVE') THEN
        RAISE EXCEPTION 'Invalid cashback account' USING ERRCODE='23514'; END IF;
      NEW."createdAt":=statement_timestamp();
    ELSIF pg_trigger_depth()<2 OR (to_jsonb(NEW)-'postedBalanceCents') IS DISTINCT FROM (to_jsonb(OLD)-'postedBalanceCents') THEN
      RAISE EXCEPTION 'Only ledger postings update the balance projection' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='CashbackLot' THEN
    IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Cashback lots are immutable' USING ERRCODE='23514'; END IF;
    PERFORM cashback_require_owner(NEW."barbershopId",NEW."actorId");
    SELECT * INTO p FROM "CashbackPolicyRevision" WHERE "barbershopId"=NEW."barbershopId" AND "publishedAt" IS NOT NULL ORDER BY revision DESC LIMIT 1;
    IF NOT FOUND OR p.id<>NEW."policyId" OR NEW."ruleSnapshot" IS DISTINCT FROM cashback_rule_snapshot(NEW."barbershopId",p.id) THEN RAISE EXCEPTION 'Invalid cashback snapshot' USING ERRCODE='23514'; END IF;
    NEW."createdAt":=statement_timestamp();
    IF NEW."expiresAt"<=NEW."createdAt" OR NEW."expiresAt">NEW."createdAt"+interval '3650 days' THEN RAISE EXCEPTION 'Invalid cashback validity' USING ERRCODE='23514'; END IF;
    IF NOT EXISTS (SELECT 1 FROM "CashbackAccount" a JOIN "BarbershopCustomer" c ON c."barbershopId"=a."barbershopId" AND c.id=a."customerId" WHERE a."barbershopId"=NEW."barbershopId" AND a.id=NEW."accountId" AND c.status='ACTIVE') THEN RAISE EXCEPTION 'Customer unavailable' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='CashbackEntry' THEN
    IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Cashback ledger is immutable' USING ERRCODE='23514'; END IF;
    PERFORM cashback_require_owner(NEW."barbershopId",NEW."actorId");
    SELECT * INTO l FROM "CashbackLot" WHERE "barbershopId"=NEW."barbershopId" AND id=NEW."lotId" AND "accountId"=NEW."accountId" FOR UPDATE;
    IF NOT FOUND OR NEW."amountCents"<>l."amountCents" THEN RAISE EXCEPTION 'Invalid cashback posting' USING ERRCODE='23514'; END IF;
    IF NEW.kind='GRANT' AND (NEW."actorId"<>l."actorId" OR NOT EXISTS (SELECT 1 FROM "CashbackLot" WHERE id=l.id AND xmin::text=(txid_current() % 4294967296)::text)) THEN RAISE EXCEPTION 'Grant must be atomic with its lot' USING ERRCODE='23514'; END IF;
    IF NEW.kind='EXPIRATION' AND (l."expiresAt">statement_timestamp() OR NOT EXISTS (SELECT 1 FROM "CashbackEntry" WHERE "barbershopId"=NEW."barbershopId" AND "lotId"=l.id AND kind='GRANT')) THEN RAISE EXCEPTION 'Invalid cashback expiry' USING ERRCODE='23514'; END IF;
    NEW."createdAt":=statement_timestamp();
  END IF;
  RETURN NEW;
END;
$guard$;

CREATE FUNCTION cashback_project_entry() RETURNS TRIGGER LANGUAGE plpgsql AS $project$
BEGIN
  UPDATE "CashbackAccount" SET "postedBalanceCents"="postedBalanceCents" + CASE WHEN NEW.kind='GRANT' THEN NEW."amountCents" ELSE -NEW."amountCents" END
    WHERE "barbershopId"=NEW."barbershopId" AND id=NEW."accountId";
  RETURN NEW;
END;
$project$;

-- Deferred checks see the complete aggregate and an audit event inserted AFTER
-- domain writes. xmin proves that audit and aggregate were written in this tx.
CREATE FUNCTION cashback_consistency() RETURNS TRIGGER LANGUAGE plpgsql AS $consistency$
DECLARE v_tenant TEXT; v_account TEXT; v_actor TEXT; v_operation TEXT; v_entity TEXT; v_target TEXT;
BEGIN
  v_tenant:=NEW."barbershopId";
  IF TG_TABLE_NAME='CashbackPolicyRevision' THEN
    v_target:=NEW.id; v_entity:='CashbackPolicyRevision';
    IF TG_OP='UPDATE' THEN v_actor:=NEW."publishedById"; v_operation:='cashback.policy.publish'; ELSE v_actor:=NEW."createdById"; v_operation:='cashback.policy.create'; END IF;
  ELSIF TG_TABLE_NAME='CashbackLot' THEN
    v_account:=NEW."accountId"; v_actor:=NEW."actorId"; v_target:=NEW.id; v_entity:='CashbackLot'; v_operation:='cashback.grant';
    IF NOT EXISTS (SELECT 1 FROM "CashbackEntry" WHERE "barbershopId"=v_tenant AND "lotId"=NEW.id AND kind='GRANT' AND "amountCents"=NEW."amountCents") THEN RAISE EXCEPTION 'Cashback lot requires grant entry' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='CashbackEntry' THEN
    v_account:=NEW."accountId"; v_actor:=NEW."actorId"; v_target:=NEW."lotId"; v_entity:='CashbackLot'; v_operation:=CASE WHEN NEW.kind='GRANT' THEN 'cashback.grant' ELSE 'cashback.expire' END;
  ELSE
    v_account:=NEW.id;
  END IF;
  IF v_actor IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "CheckoutAuditEvent" a JOIN "CheckoutIdempotency" i ON i."barbershopId"=a."barbershopId" AND i."actorId"=a."actorId" AND i.operation=a.action AND i.key=a.metadata->>'idempotencyKey'
    WHERE a."barbershopId"=v_tenant AND a."actorId"=v_actor AND a.action=v_operation AND a.entity=v_entity AND a."entityId"=v_target
      AND a.xmin::text=(txid_current() % 4294967296)::text AND i.xmin::text=(txid_current() % 4294967296)::text AND i."saleId" IS NULL
  ) THEN RAISE EXCEPTION 'Cashback requires transactional audit and idempotency' USING ERRCODE='23514'; END IF;
  IF v_account IS NOT NULL AND EXISTS (
    SELECT 1 FROM "CashbackAccount" a WHERE a."barbershopId"=v_tenant AND a.id=v_account AND
      a."postedBalanceCents"::bigint IS DISTINCT FROM (SELECT COALESCE(sum(CASE WHEN e.kind='GRANT' THEN e."amountCents"::bigint ELSE -e."amountCents"::bigint END),0) FROM "CashbackEntry" e WHERE e."barbershopId"=v_tenant AND e."accountId"=v_account)
  ) THEN RAISE EXCEPTION 'Cashback projection differs from ledger' USING ERRCODE='23514'; END IF;
  IF TG_TABLE_NAME='CashbackAccount' AND NOT EXISTS (SELECT 1 FROM "CashbackLot" WHERE "barbershopId"=v_tenant AND "accountId"=v_account) THEN RAISE EXCEPTION 'Cashback account requires its first grant' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END;
$consistency$;

CREATE TRIGGER "CashbackPolicyRevision_guard" BEFORE INSERT OR UPDATE OR DELETE ON "CashbackPolicyRevision" FOR EACH ROW EXECUTE FUNCTION cashback_guard();
CREATE CONSTRAINT TRIGGER "CashbackPolicyRevision_consistency" AFTER INSERT OR UPDATE ON "CashbackPolicyRevision" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cashback_consistency();

CREATE TRIGGER "CashbackPolicyTarget_guard" BEFORE INSERT OR UPDATE OR DELETE ON "CashbackPolicyTarget" FOR EACH ROW EXECUTE FUNCTION cashback_guard();

CREATE TRIGGER "CashbackAccount_guard" BEFORE INSERT OR UPDATE OR DELETE ON "CashbackAccount" FOR EACH ROW EXECUTE FUNCTION cashback_guard();
CREATE CONSTRAINT TRIGGER "CashbackAccount_consistency" AFTER INSERT OR UPDATE ON "CashbackAccount" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cashback_consistency();

CREATE TRIGGER "CashbackLot_guard" BEFORE INSERT OR UPDATE OR DELETE ON "CashbackLot" FOR EACH ROW EXECUTE FUNCTION cashback_guard();
CREATE CONSTRAINT TRIGGER "CashbackLot_consistency" AFTER INSERT OR UPDATE ON "CashbackLot" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cashback_consistency();

CREATE TRIGGER "CashbackEntry_guard" BEFORE INSERT OR UPDATE OR DELETE ON "CashbackEntry" FOR EACH ROW EXECUTE FUNCTION cashback_guard();
CREATE CONSTRAINT TRIGGER "CashbackEntry_consistency" AFTER INSERT OR UPDATE ON "CashbackEntry" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cashback_consistency();

CREATE TRIGGER "CashbackEntry_projection" AFTER INSERT ON "CashbackEntry" FOR EACH ROW EXECUTE FUNCTION cashback_project_entry();

COMMIT;
