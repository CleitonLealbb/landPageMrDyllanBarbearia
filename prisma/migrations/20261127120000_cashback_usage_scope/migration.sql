BEGIN;

-- Historical scope/targets keep their original shared semantics. No backfill,
-- lot update or snapshot rewrite. New revisions declare utilization separately.
CREATE TYPE "CashbackUsageScope" AS ENUM ('ALL', 'SERVICES', 'PRODUCTS', 'SELECTED');
ALTER TABLE "CashbackPolicyRevision" ADD COLUMN "usageScope" "CashbackUsageScope";
CREATE TABLE "CashbackUsageTarget" (
  "id" TEXT NOT NULL,
  "barbershopId" TEXT NOT NULL,
  "policyId" TEXT NOT NULL,
  "serviceId" TEXT,
  "packageId" TEXT,
  "productId" TEXT,
  CONSTRAINT "CashbackUsageTarget_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CashbackUsageTarget_one_item_check" CHECK (num_nonnulls("serviceId","packageId","productId")=1),
  CONSTRAINT "CashbackUsageTarget_barbershopId_fkey" FOREIGN KEY ("barbershopId") REFERENCES "Barbershop"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "CashbackUsageTarget_barbershopId_policyId_fkey" FOREIGN KEY ("barbershopId","policyId") REFERENCES "CashbackPolicyRevision"("barbershopId","id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "CashbackUsageTarget_barbershopId_serviceId_fkey" FOREIGN KEY ("barbershopId","serviceId") REFERENCES "Service"("barbershopId","id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "CashbackUsageTarget_barbershopId_packageId_fkey" FOREIGN KEY ("barbershopId","packageId") REFERENCES "ServicePackage"("barbershopId","id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "CashbackUsageTarget_barbershopId_productId_fkey" FOREIGN KEY ("barbershopId","productId") REFERENCES "Product"("barbershopId","id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX "CashbackUsageTarget_barbershopId_policyId_serviceId_key" ON "CashbackUsageTarget"("barbershopId","policyId","serviceId");
CREATE UNIQUE INDEX "CashbackUsageTarget_barbershopId_policyId_packageId_key" ON "CashbackUsageTarget"("barbershopId","policyId","packageId");
CREATE UNIQUE INDEX "CashbackUsageTarget_barbershopId_policyId_productId_key" ON "CashbackUsageTarget"("barbershopId","policyId","productId");

CREATE FUNCTION cashback_usage_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $usage$
DECLARE p "CashbackPolicyRevision";
BEGIN
  IF TG_TABLE_NAME='CashbackPolicyRevision' THEN
    -- Existing guards already prohibit content updates. NULL is allowed only
    -- on revisions that existed before this increment, not on new INSERTs.
    IF NEW."usageScope" IS NULL THEN RAISE EXCEPTION 'New cashback policies require explicit utilization scope' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Cashback utilization targets are immutable' USING ERRCODE='23514'; END IF;
  PERFORM 1 FROM "Barbershop" WHERE id=NEW."barbershopId" FOR UPDATE;
  SELECT * INTO p FROM "CashbackPolicyRevision" WHERE "barbershopId"=NEW."barbershopId" AND id=NEW."policyId";
  IF NOT FOUND OR p."usageScope" IS DISTINCT FROM 'SELECTED'::"CashbackUsageScope" OR p."publishedAt" IS NOT NULL
    OR NOT EXISTS (SELECT 1 FROM "CashbackPolicyRevision" WHERE id=p.id AND xmin::text=(txid_current()%4294967296)::text) THEN
    RAISE EXCEPTION 'Utilization targets belong to selected draft creation' USING ERRCODE='23514';
  END IF;
  PERFORM cashback_require_owner(NEW."barbershopId",p."createdById");
  RETURN NEW;
END;
$usage$;

CREATE FUNCTION cashback_usage_consistency() RETURNS TRIGGER LANGUAGE plpgsql AS $consistent$
DECLARE configured "CashbackUsageScope"; target_count INTEGER;
BEGIN
  SELECT "usageScope" INTO configured FROM "CashbackPolicyRevision" WHERE "barbershopId"=NEW."barbershopId" AND id=NEW.id;
  SELECT count(*) INTO target_count FROM "CashbackUsageTarget" WHERE "barbershopId"=NEW."barbershopId" AND "policyId"=NEW.id;
  IF (configured='SELECTED' AND target_count=0) OR (configured IS DISTINCT FROM 'SELECTED'::"CashbackUsageScope" AND target_count<>0) THEN
    RAISE EXCEPTION 'Selected cashback utilization requires permitted items' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END;
$consistent$;
CREATE TRIGGER "CashbackPolicyRevision_usage_guard" BEFORE INSERT ON "CashbackPolicyRevision" FOR EACH ROW EXECUTE FUNCTION cashback_usage_guard();
CREATE TRIGGER "CashbackUsageTarget_guard" BEFORE INSERT OR UPDATE OR DELETE ON "CashbackUsageTarget" FOR EACH ROW EXECUTE FUNCTION cashback_usage_guard();
CREATE CONSTRAINT TRIGGER "CashbackPolicyRevision_usage_consistency" AFTER INSERT OR UPDATE ON "CashbackPolicyRevision" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cashback_usage_consistency();

-- Preserve the old JSON exactly for legacy revisions. Version 2 keeps the
-- generation rule and independently snapshots every permitted utilization item.
CREATE OR REPLACE FUNCTION cashback_rule_snapshot(tenant TEXT, policy TEXT) RETURNS JSONB LANGUAGE SQL STABLE AS $snapshot$
  SELECT jsonb_build_object('policyId',p.id,'revision',p.revision,'basisPoints',p."basisPoints",
    'maximumUseBasisPoints',p."maximumUseBasisPoints",'minimumPurchaseCents',p."minimumPurchaseCents",
    'validityDays',p."validityDays",'scope',p.scope,'targets',COALESCE((
      SELECT jsonb_agg(jsonb_build_object('kind',CASE WHEN t."serviceId" IS NOT NULL THEN 'SERVICE' WHEN t."packageId" IS NOT NULL THEN 'PACKAGE' ELSE 'PRODUCT' END,
        'catalogId',COALESCE(t."serviceId",t."packageId",t."productId"),'mode',t.mode)
        ORDER BY CASE WHEN t."serviceId" IS NOT NULL THEN 'SERVICE' WHEN t."packageId" IS NOT NULL THEN 'PACKAGE' ELSE 'PRODUCT' END,COALESCE(t."serviceId",t."packageId",t."productId"),t.mode)
      FROM "CashbackPolicyTarget" t WHERE t."barbershopId"=tenant AND t."policyId"=p.id),'[]'::jsonb),
    'cashbackReducesCommission',false,'recoverySource','FUTURE_CASHBACK_ONLY','expiredRestorationDays',30)
    || CASE WHEN p."usageScope" IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('ruleVersion',2,'scopePurpose','GENERATION','usageScope',p."usageScope",'usageTargets',COALESCE((
      SELECT jsonb_agg(jsonb_build_object('kind',CASE WHEN u."serviceId" IS NOT NULL THEN 'SERVICE' WHEN u."packageId" IS NOT NULL THEN 'PACKAGE' ELSE 'PRODUCT' END,'catalogId',COALESCE(u."serviceId",u."packageId",u."productId"))
        ORDER BY CASE WHEN u."serviceId" IS NOT NULL THEN 'SERVICE' WHEN u."packageId" IS NOT NULL THEN 'PACKAGE' ELSE 'PRODUCT' END,COALESCE(u."serviceId",u."packageId",u."productId"))
      FROM "CashbackUsageTarget" u WHERE u."barbershopId"=tenant AND u."policyId"=p.id),'[]'::jsonb)) END
  FROM "CashbackPolicyRevision" p WHERE p."barbershopId"=tenant AND p.id=policy;
$snapshot$;
COMMIT;
