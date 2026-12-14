BEGIN;
-- No old sale, lot, policy or snapshot is rewritten. The default false marks
-- all pre-existing sales as ineligible for automatic Phase 2 accrual.
-- CreateEnum
CREATE TYPE "CashbackRecoveryKind" AS ENUM ('PENDING', 'OFFSET', 'OFFSET_REVERSAL');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "CashbackEntryKind" ADD VALUE 'REDEMPTION';
ALTER TYPE "CashbackEntryKind" ADD VALUE 'REVOKE';

-- DropIndex
DROP INDEX "CashbackEntry_barbershopId_lotId_kind_key";

-- AlterTable
ALTER TABLE "Sale" ADD COLUMN "cashbackEnabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "CashbackLot" ADD COLUMN "restoredFromEntryId" TEXT,
ADD COLUMN "sourceSaleId" TEXT;

-- AlterTable
ALTER TABLE "CashbackEntry" ADD COLUMN "saleId" TEXT;

-- CreateTable
CREATE TABLE "CashbackSale" (
    "id" TEXT NOT NULL,
    "barbershopId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "usedCents" INTEGER NOT NULL,
    "generatedCents" INTEGER NOT NULL,
    "grantedCents" INTEGER NOT NULL,
    "recoveredCents" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashbackSale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashbackRecoveryEntry" (
    "id" TEXT NOT NULL,
    "barbershopId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "lotId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "kind" "CashbackRecoveryKind" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "reversalOfId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashbackRecoveryEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CashbackSale_barbershopId_saleId_key" ON "CashbackSale"("barbershopId", "saleId");

-- CreateIndex
CREATE UNIQUE INDEX "CashbackSale_saleId_key" ON "CashbackSale"("saleId");

-- CreateIndex
CREATE UNIQUE INDEX "CashbackRecoveryEntry_reversalOfId_key" ON "CashbackRecoveryEntry"("reversalOfId");

-- CreateIndex
CREATE INDEX "CashbackRecoveryEntry_barbershopId_accountId_createdAt_id_idx" ON "CashbackRecoveryEntry"("barbershopId", "accountId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CashbackRecoveryEntry_barbershopId_id_key" ON "CashbackRecoveryEntry"("barbershopId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CashbackRecoveryEntry_barbershopId_lotId_saleId_kind_key" ON "CashbackRecoveryEntry"("barbershopId", "lotId", "saleId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "CashbackLot_restoredFromEntryId_key" ON "CashbackLot"("restoredFromEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "CashbackLot_barbershopId_restoredFromEntryId_key" ON "CashbackLot"("barbershopId", "restoredFromEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "CashbackEntry_barbershopId_id_key" ON "CashbackEntry"("barbershopId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CashbackEntry_barbershopId_lotId_saleId_kind_key" ON "CashbackEntry"("barbershopId", "lotId", "saleId", "kind");

-- AddForeignKey
ALTER TABLE "CashbackLot" ADD CONSTRAINT "CashbackLot_barbershopId_sourceSaleId_fkey" FOREIGN KEY ("barbershopId", "sourceSaleId") REFERENCES "Sale"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CashbackLot" ADD CONSTRAINT "CashbackLot_barbershopId_restoredFromEntryId_fkey" FOREIGN KEY ("barbershopId", "restoredFromEntryId") REFERENCES "CashbackEntry"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CashbackEntry" ADD CONSTRAINT "CashbackEntry_barbershopId_saleId_fkey" FOREIGN KEY ("barbershopId", "saleId") REFERENCES "Sale"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CashbackSale" ADD CONSTRAINT "CashbackSale_barbershopId_saleId_fkey" FOREIGN KEY ("barbershopId", "saleId") REFERENCES "Sale"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CashbackSale" ADD CONSTRAINT "CashbackSale_barbershopId_accountId_fkey" FOREIGN KEY ("barbershopId", "accountId") REFERENCES "CashbackAccount"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CashbackSale" ADD CONSTRAINT "CashbackSale_barbershopId_policyId_fkey" FOREIGN KEY ("barbershopId", "policyId") REFERENCES "CashbackPolicyRevision"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CashbackSale" ADD CONSTRAINT "CashbackSale_barbershopId_actorId_fkey" FOREIGN KEY ("barbershopId", "actorId") REFERENCES "CheckoutActor"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CashbackRecoveryEntry" ADD CONSTRAINT "CashbackRecoveryEntry_barbershopId_accountId_fkey" FOREIGN KEY ("barbershopId", "accountId") REFERENCES "CashbackAccount"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CashbackRecoveryEntry" ADD CONSTRAINT "CashbackRecoveryEntry_barbershopId_lotId_accountId_fkey" FOREIGN KEY ("barbershopId", "lotId", "accountId") REFERENCES "CashbackLot"("barbershopId", "id", "accountId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CashbackRecoveryEntry" ADD CONSTRAINT "CashbackRecoveryEntry_barbershopId_saleId_fkey" FOREIGN KEY ("barbershopId", "saleId") REFERENCES "Sale"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CashbackRecoveryEntry" ADD CONSTRAINT "CashbackRecoveryEntry_barbershopId_actorId_fkey" FOREIGN KEY ("barbershopId", "actorId") REFERENCES "CheckoutActor"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CashbackRecoveryEntry" ADD CONSTRAINT "CashbackRecoveryEntry_barbershopId_reversalOfId_fkey" FOREIGN KEY ("barbershopId", "reversalOfId") REFERENCES "CashbackRecoveryEntry"("barbershopId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- A redemption may repeat on a lot across sales, never within one sale.
CREATE UNIQUE INDEX "CashbackEntry_single_terminal_kind" ON "CashbackEntry"("barbershopId","lotId","kind") WHERE "kind" IN ('GRANT','EXPIRATION');
CREATE UNIQUE INDEX "CashbackLot_single_sale_grant" ON "CashbackLot"("barbershopId","sourceSaleId") WHERE "sourceSaleId" IS NOT NULL AND "restoredFromEntryId" IS NULL;
ALTER TABLE "CashbackSale" ADD CONSTRAINT "CashbackSale_values_check" CHECK ("usedCents">=0 AND "generatedCents">=0 AND "grantedCents">=0 AND "recoveredCents">=0 AND "generatedCents"::bigint="grantedCents"::bigint+"recoveredCents"::bigint AND jsonb_typeof(snapshot)='object');
ALTER TABLE "CashbackRecoveryEntry" ADD CONSTRAINT "CashbackRecovery_values_check" CHECK ("amountCents">0 AND ((kind='OFFSET_REVERSAL')=("reversalOfId" IS NOT NULL)));
ALTER TABLE "CashbackLot" ADD CONSTRAINT "CashbackLot_restoration_source_check" CHECK ("restoredFromEntryId" IS NULL OR "sourceSaleId" IS NOT NULL);

CREATE FUNCTION cashback_require_serializable() RETURNS VOID LANGUAGE plpgsql AS $isolation$
BEGIN
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'serializable' THEN
    RAISE EXCEPTION 'Cashback financial postings require Serializable' USING ERRCODE='23514';
  END IF;
END;
$isolation$;

-- Rebuild from immutable net item snapshots, never from caller-supplied JSON.
-- Integer largest-remainder allocation matches the service, including the ID
-- tie-break. COLLATE C makes this independent of the database's locale.
CREATE FUNCTION cashback_checkout_amounts(tenant TEXT, sale_id TEXT, policy_id TEXT, use_cents INTEGER)
RETURNS JSONB LANGUAGE SQL STABLE AS $amounts$
  WITH policy AS (
    SELECT * FROM "CashbackPolicyRevision" WHERE "barbershopId"=tenant AND id=policy_id
  ), lines AS (
    SELECT i.id, i."totalCents"::bigint AS net,
      CASE WHEN p."usageScope"='ALL' OR (p."usageScope"='SERVICES' AND i.kind<>'PRODUCT') OR (p."usageScope"='PRODUCTS' AND i.kind='PRODUCT') OR
        (p."usageScope"='SELECTED' AND EXISTS (SELECT 1 FROM "CashbackUsageTarget" u WHERE u."barbershopId"=tenant AND u."policyId"=p.id AND (u."serviceId"=i."serviceId" OR u."packageId"=i."packageId" OR u."productId"=i."productId")))
        THEN i."totalCents"::bigint ELSE 0::bigint END AS weight,
      (NOT (p.scope='SERVICES' AND i.kind='PRODUCT') AND NOT (p.scope='PRODUCTS' AND i.kind<>'PRODUCT')
        AND NOT EXISTS (SELECT 1 FROM "CashbackPolicyTarget" t WHERE t."barbershopId"=tenant AND t."policyId"=p.id AND t.mode='EXCLUDE' AND (t."serviceId"=i."serviceId" OR t."packageId"=i."packageId" OR t."productId"=i."productId"))
        AND (NOT EXISTS (SELECT 1 FROM "CashbackPolicyTarget" t WHERE t."barbershopId"=tenant AND t."policyId"=p.id AND t.mode='INCLUDE')
          OR EXISTS (SELECT 1 FROM "CashbackPolicyTarget" t WHERE t."barbershopId"=tenant AND t."policyId"=p.id AND t.mode='INCLUDE' AND (t."serviceId"=i."serviceId" OR t."packageId"=i."packageId" OR t."productId"=i."productId")))) AS generates
    FROM "SaleItem" i CROSS JOIN policy p WHERE i."barbershopId"=tenant AND i."saleId"=sale_id AND i."removedAt" IS NULL
  ), weighted AS (
    SELECT *, (sum(weight) OVER ())::bigint AS denominator FROM lines
  ), floors AS (
    SELECT *, CASE WHEN denominator>0 THEN use_cents::bigint*weight/denominator ELSE 0::bigint END AS floor_cents,
      CASE WHEN denominator>0 THEN mod(use_cents::bigint*weight,denominator) ELSE 0::bigint END AS remainder FROM weighted
  ), allocations AS (
    SELECT *, floor_cents + CASE WHEN weight>0 AND row_number() OVER (ORDER BY remainder DESC,id COLLATE "C")<=use_cents::bigint-sum(floor_cents) OVER () THEN 1 ELSE 0 END AS used FROM floors
  ), totals AS (
    SELECT COALESCE(sum(net),0)::bigint AS net_total, COALESCE(sum(weight),0)::bigint AS usage_base,
      COALESCE(sum(net) FILTER (WHERE generates),0)::bigint AS generation_base,
      COALESCE(sum(net-used) FILTER (WHERE generates),0)::bigint AS financial_base,
      COALESCE(jsonb_agg(jsonb_build_object('itemId',id,'netCents',net,'usedCents',used,'financialCents',net-used) ORDER BY id COLLATE "C"),'[]'::jsonb) AS items FROM allocations
  )
  SELECT jsonb_build_object('netTotalCents',t.net_total,'usageBaseCents',t.usage_base,'generationBaseCents',t.generation_base,'financialBaseCents',t.financial_base,
    'generatedCents',CASE WHEN t.generation_base>=p."minimumPurchaseCents" THEN (t.financial_base*p."basisPoints"+5000)/10000 ELSE 0 END,'items',t.items)
  FROM totals t CROSS JOIN policy p;
$amounts$;

CREATE FUNCTION cashback_require_checkout(tenant TEXT, actor TEXT, sale_id TEXT) RETURNS VOID LANGUAGE plpgsql AS $auth$
DECLARE a "CheckoutActor"; s "Sale"; professional_id TEXT;
BEGIN
  SELECT * INTO a FROM "CheckoutActor" WHERE "barbershopId"=tenant AND id=actor;
  SELECT * INTO s FROM "Sale" WHERE "barbershopId"=tenant AND id=sale_id;
  IF a.id IS NULL OR s.id IS NULL OR NOT s."cashbackEnabled" OR s."customerId" IS NULL
    OR NOT EXISTS (SELECT 1 FROM "Barbershop" WHERE id=tenant AND status='ACTIVE') THEN
    RAISE EXCEPTION 'Cashback sale unavailable' USING ERRCODE='23514';
  END IF;
  IF a."identityType"='USER' THEN
    IF NOT EXISTS (SELECT 1 FROM "BarbershopUser" WHERE "barbershopId"=tenant AND "userId"=a."userId" AND role=a."roleSnapshot" AND role IN ('BARBERSHOP_OWNER','ASSISTANT','BARBER')) THEN
      RAISE EXCEPTION 'Cashback checkout membership unavailable' USING ERRCODE='23514';
    END IF;
    IF a."roleSnapshot"='BARBER' THEN SELECT id INTO professional_id FROM "Professional" WHERE "barbershopId"=tenant AND "userId"=a."userId" AND status='ACTIVE'; END IF;
  ELSE
    SELECT id INTO professional_id FROM "Professional" WHERE "barbershopId"=tenant AND id=a."professionalId" AND "userId" IS NULL AND status='ACTIVE' AND "permissionLevel"::text=a."roleSnapshot"::text;
    IF professional_id IS NULL THEN RAISE EXCEPTION 'Cashback professional unavailable' USING ERRCODE='23514'; END IF;
  END IF;
  IF a."roleSnapshot"='BARBER' AND (professional_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM "SaleServiceComponent" c JOIN "SaleItem" i ON i."barbershopId"=c."barbershopId" AND i.id=c."saleItemId" WHERE i."barbershopId"=tenant AND i."saleId"=sale_id AND i."removedAt" IS NULL
  ) OR EXISTS (
    SELECT 1 FROM "SaleServiceComponent" c JOIN "SaleItem" i ON i."barbershopId"=c."barbershopId" AND i.id=c."saleItemId" WHERE i."barbershopId"=tenant AND i."saleId"=sale_id AND i."removedAt" IS NULL AND c."professionalId"<>professional_id
  ) OR EXISTS (SELECT 1 FROM "SaleTip" WHERE "barbershopId"=tenant AND "saleId"=sale_id AND "removedAt" IS NULL AND "professionalId"<>professional_id)) THEN
    RAISE EXCEPTION 'Cashback outside own operation' USING ERRCODE='23514';
  END IF;
  IF s.status='CANCELED' AND a."roleSnapshot"<>'BARBERSHOP_OWNER' THEN RAISE EXCEPTION 'Cancellation requires owner' USING ERRCODE='23514'; END IF;
END;
$auth$;

CREATE FUNCTION cashback_validate_checkout(table_name TEXT, data JSONB) RETURNS VOID LANGUAGE plpgsql AS $validate$
DECLARE tenant TEXT:=data->>'barbershopId'; actor TEXT:=data->>'actorId'; sale_id TEXT:=data->>'saleId';
  s "Sale"; l "CashbackLot"; original "CashbackEntry"; p "CashbackPolicyRevision";
  recovery "CashbackRecoveryEntry"; settlement "CashbackSale"; expected JSONB;
  remaining BIGINT; pending BIGINT; usage_base BIGINT; available_balance BIGINT; amount BIGINT:=(data->>'amountCents')::bigint;
BEGIN
  -- Same lock as all Phase 1 writes: accounts, publications and redemptions
  -- cannot interleave. Services acquire it before cash/sale locks as well.
  PERFORM 1 FROM "Barbershop" WHERE id=tenant FOR UPDATE;
  IF table_name='CashbackLot' THEN sale_id:=data->>'sourceSaleId'; END IF;
  IF sale_id IS NOT NULL THEN
    PERFORM cashback_require_serializable();
    PERFORM cashback_require_checkout(tenant,actor,sale_id);
    SELECT * INTO s FROM "Sale" WHERE "barbershopId"=tenant AND id=sale_id FOR UPDATE;
    IF s.status NOT IN ('PAID','CANCELED') OR NOT EXISTS (SELECT 1 FROM "CashbackAccount" WHERE "barbershopId"=tenant AND id=data->>'accountId' AND "customerId"=s."customerId") THEN
      RAISE EXCEPTION 'Cashback requires matching paid customer sale' USING ERRCODE='23514';
    END IF;
  END IF;
  IF table_name='CashbackSale' THEN
    SELECT * INTO p FROM "CashbackPolicyRevision" WHERE "barbershopId"=tenant AND "publishedAt" IS NOT NULL ORDER BY revision DESC LIMIT 1;
    IF s.status<>'PAID' OR p.id IS DISTINCT FROM data->>'policyId' OR p."usageScope" IS NULL OR
      data->'snapshot'->'rule' IS DISTINCT FROM cashback_rule_snapshot(tenant,p.id) OR
      (data->>'usedCents')::bigint>s."totalCents" THEN
      RAISE EXCEPTION 'Invalid cashback settlement snapshot' USING ERRCODE='23514';
    END IF;
    SELECT COALESCE(sum(i."totalCents"::bigint),0) INTO usage_base FROM "SaleItem" i
      WHERE i."barbershopId"=tenant AND i."saleId"=sale_id AND i."removedAt" IS NULL AND (
        p."usageScope"='ALL' OR (p."usageScope"='SERVICES' AND i.kind<>'PRODUCT') OR (p."usageScope"='PRODUCTS' AND i.kind='PRODUCT') OR
        (p."usageScope"='SELECTED' AND EXISTS (SELECT 1 FROM "CashbackUsageTarget" t WHERE t."barbershopId"=tenant AND t."policyId"=p.id AND (t."serviceId"=i."serviceId" OR t."packageId"=i."packageId" OR t."productId"=i."productId")))
      );
    IF (data->>'usedCents')::bigint>usage_base*p."maximumUseBasisPoints"/10000 THEN RAISE EXCEPTION 'Cashback exceeds eligible policy cap' USING ERRCODE='23514'; END IF;
    IF (data->>'usedCents')::bigint<0 THEN RAISE EXCEPTION 'Invalid cashback use' USING ERRCODE='23514'; END IF;
    SELECT COALESCE(sum(balance.net),0) INTO available_balance FROM (
      SELECT COALESCE(sum(CASE WHEN e.kind::text='GRANT' THEN e."amountCents"::bigint ELSE -e."amountCents"::bigint END),0) AS net
      FROM "CashbackLot" lot LEFT JOIN "CashbackEntry" e ON e."barbershopId"=lot."barbershopId" AND e."lotId"=lot.id
      WHERE lot."barbershopId"=tenant AND lot."accountId"=data->>'accountId' AND lot."expiresAt">clock_timestamp()
      GROUP BY lot.id
    ) balance;
    IF (data->>'usedCents')::bigint>available_balance THEN RAISE EXCEPTION 'Insufficient cashback available balance' USING ERRCODE='23514'; END IF;
    expected:=cashback_checkout_amounts(tenant,sale_id,p.id,(data->>'usedCents')::int);
    IF (expected->>'netTotalCents')::bigint+s."tipCents"<>s."totalCents" OR
      data->'snapshot'->'items' IS DISTINCT FROM expected->'items' OR
      data->'snapshot'->'usageBaseCents' IS DISTINCT FROM expected->'usageBaseCents' OR
      data->'snapshot'->'generationBaseCents' IS DISTINCT FROM expected->'generationBaseCents' OR
      data->'snapshot'->'financialBaseCents' IS DISTINCT FROM expected->'financialBaseCents' OR
      (data->>'generatedCents')::bigint IS DISTINCT FROM (expected->>'generatedCents')::bigint THEN
      RAISE EXCEPTION 'Cashback accrual differs from eligible financial base' USING ERRCODE='23514';
    END IF;
    SELECT COALESCE(sum(CASE WHEN kind='OFFSET' THEN -"amountCents"::bigint ELSE "amountCents"::bigint END),0) INTO pending FROM "CashbackRecoveryEntry" WHERE "barbershopId"=tenant AND "accountId"=data->>'accountId';
    IF (data->>'recoveredCents')::bigint IS DISTINCT FROM LEAST(pending,(expected->>'generatedCents')::bigint) THEN RAISE EXCEPTION 'Invalid future cashback recovery' USING ERRCODE='23514'; END IF;
  ELSIF table_name='CashbackLot' THEN
    IF data->>'restoredFromEntryId' IS NOT NULL THEN
      SELECT * INTO original FROM "CashbackEntry" WHERE "barbershopId"=tenant AND id=data->>'restoredFromEntryId' AND "accountId"=data->>'accountId' AND "saleId"=sale_id AND kind::text='REDEMPTION';
      SELECT * INTO l FROM "CashbackLot" WHERE "barbershopId"=tenant AND id=original."lotId";
      IF s.status<>'CANCELED' OR original.id IS NULL OR amount<>original."amountCents" OR data->'ruleSnapshot' IS DISTINCT FROM l."ruleSnapshot" OR data->>'policyId'<>l."policyId" OR
        (data->>'expiresAt')::timestamptz IS DISTINCT FROM (CASE WHEN l."expiresAt">(data->>'createdAt')::timestamptz THEN l."expiresAt" ELSE (data->>'createdAt')::timestamptz+30*interval '24 hours' END) THEN
        RAISE EXCEPTION 'Invalid cashback restoration' USING ERRCODE='23514';
      END IF;
    ELSE
      SELECT * INTO p FROM "CashbackPolicyRevision" WHERE "barbershopId"=tenant AND "publishedAt" IS NOT NULL ORDER BY revision DESC LIMIT 1;
      SELECT * INTO settlement FROM "CashbackSale" WHERE "barbershopId"=tenant AND "saleId"=sale_id;
      IF s.status<>'PAID' OR data->>'policyId' IS DISTINCT FROM p.id OR data->'ruleSnapshot' IS DISTINCT FROM cashback_rule_snapshot(tenant,p.id) OR NOT EXISTS (
        SELECT 1 FROM "CashbackSale" WHERE "barbershopId"=tenant AND "saleId"=sale_id AND "accountId"=data->>'accountId' AND "grantedCents"=amount
      ) OR (data->>'createdAt')::timestamptz IS DISTINCT FROM settlement."createdAt" OR
        (data->>'expiresAt')::timestamptz IS DISTINCT FROM settlement."createdAt"+p."validityDays"*interval '24 hours' THEN
        RAISE EXCEPTION 'Invalid cashback sale grant' USING ERRCODE='23514';
      END IF;
    END IF;
    IF (data->>'expiresAt')::timestamptz<=(data->>'createdAt')::timestamptz THEN RAISE EXCEPTION 'Expired cashback restoration' USING ERRCODE='23514'; END IF;
  ELSIF table_name='CashbackEntry' THEN
    IF sale_id IS NULL AND data->>'kind'<>'EXPIRATION' THEN RAISE EXCEPTION 'Financial cashback posting requires sale' USING ERRCODE='23514'; END IF;
    SELECT * INTO l FROM "CashbackLot" WHERE "barbershopId"=tenant AND id=data->>'lotId' AND "accountId"=data->>'accountId' FOR UPDATE;
    IF l.id IS NULL THEN RAISE EXCEPTION 'Cashback lot unavailable' USING ERRCODE='23514'; END IF;
    IF l."sourceSaleId" IS NOT NULL THEN PERFORM cashback_require_serializable(); END IF;
    SELECT COALESCE(sum(CASE WHEN kind::text='GRANT' THEN "amountCents"::bigint ELSE -"amountCents"::bigint END),0) INTO remaining FROM "CashbackEntry" WHERE "barbershopId"=tenant AND "lotId"=l.id;
    IF data->>'kind'='GRANT' THEN
      IF amount<>l."amountCents" OR actor<>l."actorId" OR l."sourceSaleId" IS DISTINCT FROM sale_id OR NOT EXISTS (SELECT 1 FROM "CashbackLot" WHERE id=l.id AND xmin::text=(txid_current()%4294967296)::text) THEN RAISE EXCEPTION 'Grant must be atomic' USING ERRCODE='23514'; END IF;
    ELSE
      IF amount>remaining THEN RAISE EXCEPTION 'Insufficient cashback lot balance' USING ERRCODE='23514'; END IF;
      IF data->>'kind'='EXPIRATION' THEN
        PERFORM cashback_require_owner(tenant,actor);
        IF sale_id IS NOT NULL OR l."expiresAt">clock_timestamp() OR amount<>remaining THEN RAISE EXCEPTION 'Invalid residual expiry' USING ERRCODE='23514'; END IF;
      ELSIF data->>'kind'='REDEMPTION' THEN
        IF s.status<>'PAID' OR l."expiresAt"<=clock_timestamp() OR NOT EXISTS (SELECT 1 FROM "CashbackSale" WHERE "barbershopId"=tenant AND "saleId"=sale_id AND "accountId"=l."accountId" AND "usedCents">=amount) THEN RAISE EXCEPTION 'Invalid cashback redemption' USING ERRCODE='23514'; END IF;
        IF l."sourceSaleId" IS NOT DISTINCT FROM sale_id THEN RAISE EXCEPTION 'Sale cannot consume its own new grant' USING ERRCODE='23514'; END IF;
        IF EXISTS (
          SELECT 1 FROM "CashbackLot" earlier WHERE earlier."barbershopId"=tenant AND earlier."accountId"=l."accountId" AND earlier."expiresAt">clock_timestamp()
            AND (earlier."expiresAt",earlier.id COLLATE "C")<(l."expiresAt",l.id COLLATE "C")
            AND (SELECT COALESCE(sum(CASE WHEN e.kind::text='GRANT' THEN e."amountCents"::bigint ELSE -e."amountCents"::bigint END),0) FROM "CashbackEntry" e WHERE e."barbershopId"=tenant AND e."lotId"=earlier.id)>0
        ) THEN RAISE EXCEPTION 'Cashback FEFO requires earlier available lot' USING ERRCODE='23514'; END IF;
        SELECT t."usedCents"-COALESCE((SELECT sum(e."amountCents") FROM "CashbackEntry" e WHERE e."barbershopId"=tenant AND e."saleId"=sale_id AND e.kind::text='REDEMPTION'),0) INTO pending FROM "CashbackSale" t WHERE t."barbershopId"=tenant AND t."saleId"=sale_id;
        IF amount IS DISTINCT FROM LEAST(remaining,pending) THEN RAISE EXCEPTION 'Cashback FEFO allocation differs' USING ERRCODE='23514'; END IF;
      ELSIF data->>'kind'='REVOKE' THEN
        IF s.status<>'CANCELED' OR l."sourceSaleId" IS DISTINCT FROM sale_id OR l."restoredFromEntryId" IS NOT NULL OR amount<>remaining THEN RAISE EXCEPTION 'Invalid cashback revocation' USING ERRCODE='23514'; END IF;
      ELSE RAISE EXCEPTION 'Unsupported cashback posting' USING ERRCODE='23514'; END IF;
    END IF;
  ELSIF table_name='CashbackRecoveryEntry' THEN
    SELECT * INTO l FROM "CashbackLot" WHERE "barbershopId"=tenant AND id=data->>'lotId' AND "accountId"=data->>'accountId';
    IF l.id IS NULL THEN RAISE EXCEPTION 'Recovery source unavailable' USING ERRCODE='23514'; END IF;
    SELECT COALESCE(sum(CASE WHEN kind='OFFSET' THEN -"amountCents"::bigint ELSE "amountCents"::bigint END),0) INTO pending FROM "CashbackRecoveryEntry" WHERE "barbershopId"=tenant AND "lotId"=l.id;
    IF data->>'kind'='PENDING' THEN
      SELECT COALESCE(sum("amountCents"),0) INTO remaining FROM "CashbackEntry" WHERE "barbershopId"=tenant AND "lotId"=l.id AND kind::text='REDEMPTION';
      IF s.status<>'CANCELED' OR l."sourceSaleId" IS DISTINCT FROM sale_id OR amount<>remaining OR l."restoredFromEntryId" IS NOT NULL THEN RAISE EXCEPTION 'Invalid pending recovery' USING ERRCODE='23514'; END IF;
    ELSIF data->>'kind'='OFFSET' THEN
      IF s.status<>'PAID' OR amount>pending THEN RAISE EXCEPTION 'Recovery only from future cashback' USING ERRCODE='23514'; END IF;
    ELSE
      SELECT * INTO recovery FROM "CashbackRecoveryEntry" WHERE "barbershopId"=tenant AND id=data->>'reversalOfId';
      IF s.status<>'CANCELED' OR recovery.kind IS DISTINCT FROM 'OFFSET' OR recovery."saleId"<>sale_id OR recovery."lotId"<>l.id OR recovery."accountId"<>l."accountId" OR recovery."amountCents"<>amount THEN RAISE EXCEPTION 'Invalid recovery reversal' USING ERRCODE='23514'; END IF;
    END IF;
  END IF;
END;
$validate$;

CREATE OR REPLACE FUNCTION cashback_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $guard$
DECLARE p "CashbackPolicyRevision"; l "CashbackLot"; settlement "CashbackSale"; latest INTEGER;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Cashback history is immutable' USING ERRCODE='23514'; END IF;
  IF TG_TABLE_NAME IN ('CashbackSale','CashbackRecoveryEntry')
    OR (TG_TABLE_NAME='CashbackLot' AND to_jsonb(NEW)->>'sourceSaleId' IS NOT NULL)
    OR (TG_TABLE_NAME='CashbackEntry' AND (to_jsonb(NEW)->>'saleId' IS NOT NULL OR to_jsonb(NEW)->>'kind'<>'GRANT' OR EXISTS (
      SELECT 1 FROM "CashbackLot" l WHERE l."barbershopId"=to_jsonb(NEW)->>'barbershopId' AND l.id=to_jsonb(NEW)->>'lotId' AND l."sourceSaleId" IS NOT NULL
    ))) THEN
    IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Cashback financial history is immutable' USING ERRCODE='23514'; END IF;
    -- PostgreSQL owns these timestamps. Days keep the existing elapsed-24-hour
    -- contract; never use a session-timezone-dependent interval '1 day'.
    NEW."createdAt":=date_trunc('milliseconds',clock_timestamp());
    IF TG_TABLE_NAME='CashbackSale' THEN
      SELECT * INTO p FROM "CashbackPolicyRevision" WHERE "barbershopId"=NEW."barbershopId" AND id=NEW."policyId";
      IF NOT FOUND THEN RAISE EXCEPTION 'Cashback policy unavailable' USING ERRCODE='23514'; END IF;
      NEW.snapshot:=jsonb_set(NEW.snapshot,'{expiresAt}',to_jsonb(to_char((NEW."createdAt"+p."validityDays"*interval '24 hours') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')));
    ELSIF TG_TABLE_NAME='CashbackLot' THEN
      IF NEW."restoredFromEntryId" IS NOT NULL THEN
        SELECT original.* INTO l FROM "CashbackEntry" e JOIN "CashbackLot" original ON original."barbershopId"=e."barbershopId" AND original.id=e."lotId" AND original."accountId"=e."accountId"
          WHERE e."barbershopId"=NEW."barbershopId" AND e.id=NEW."restoredFromEntryId" AND e."accountId"=NEW."accountId" AND e."saleId"=NEW."sourceSaleId" AND e.kind::text='REDEMPTION';
        IF l.id IS NULL THEN RAISE EXCEPTION 'Cashback restoration source unavailable' USING ERRCODE='23514'; END IF;
        IF l."expiresAt">NEW."createdAt" THEN
          NEW."expiresAt":=l."expiresAt";
          NEW.reason:='Devolução do cashback utilizado; validade original preservada';
        ELSE
          NEW."expiresAt":=NEW."createdAt"+30*interval '24 hours';
          NEW.reason:='Devolução do cashback utilizado; extensão de 30 dias após vencimento';
        END IF;
      ELSE
        SELECT * INTO settlement FROM "CashbackSale" WHERE "barbershopId"=NEW."barbershopId" AND "saleId"=NEW."sourceSaleId";
        SELECT * INTO p FROM "CashbackPolicyRevision" WHERE "barbershopId"=NEW."barbershopId" AND id=settlement."policyId";
        IF settlement.id IS NULL OR p.id IS NULL THEN RAISE EXCEPTION 'Cashback settlement unavailable' USING ERRCODE='23514'; END IF;
        NEW."createdAt":=settlement."createdAt";
        NEW."expiresAt":=NEW."createdAt"+p."validityDays"*interval '24 hours';
      END IF;
    END IF;
    PERFORM cashback_validate_checkout(TG_TABLE_NAME,to_jsonb(NEW));
    RETURN NEW;
  END IF;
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
    IF NEW.kind='EXPIRATION' AND (l."expiresAt">clock_timestamp() OR NOT EXISTS (SELECT 1 FROM "CashbackEntry" WHERE "barbershopId"=NEW."barbershopId" AND "lotId"=l.id AND kind='GRANT')) THEN RAISE EXCEPTION 'Invalid cashback expiry' USING ERRCODE='23514'; END IF;
    NEW."createdAt":=statement_timestamp();
  END IF;
  RETURN NEW;
END;
$guard$;

CREATE OR REPLACE FUNCTION cashback_consistency() RETURNS TRIGGER LANGUAGE plpgsql AS $consistent$
DECLARE tenant TEXT:=NEW."barbershopId"; account_id TEXT; actor TEXT; target TEXT; entity_name TEXT; v_operation TEXT; sale_id TEXT;
  payload JSONB:=to_jsonb(NEW); settlement "CashbackSale"; s "Sale"; actual BIGINT;
BEGIN
  IF TG_TABLE_NAME='CashbackPolicyRevision' THEN
    target:=NEW.id; entity_name:='CashbackPolicyRevision';
    IF TG_OP='UPDATE' THEN actor:=payload->>'publishedById'; v_operation:='cashback.policy.publish'; ELSE actor:=payload->>'createdById'; v_operation:='cashback.policy.create'; END IF;
  ELSIF TG_TABLE_NAME='CashbackAccount' THEN account_id:=NEW.id;
  ELSE
    account_id:=payload->>'accountId'; actor:=payload->>'actorId';
    sale_id:=CASE WHEN TG_TABLE_NAME='CashbackLot' THEN payload->>'sourceSaleId' ELSE payload->>'saleId' END;
    IF sale_id IS NOT NULL THEN
      PERFORM cashback_require_serializable();
      SELECT * INTO s FROM "Sale" WHERE "barbershopId"=tenant AND id=sale_id;
      v_operation:=CASE WHEN s.status='CANCELED' THEN 'sale.cancel' ELSE 'sale.finalize' END;
      target:=sale_id; entity_name:='Sale';
    ELSE
      entity_name:='CashbackLot'; target:=CASE WHEN TG_TABLE_NAME='CashbackLot' THEN NEW.id ELSE payload->>'lotId' END;
      v_operation:=CASE WHEN TG_TABLE_NAME='CashbackLot' OR payload->>'kind'='GRANT' THEN 'cashback.grant' ELSE 'cashback.expire' END;
    END IF;
    IF TG_TABLE_NAME='CashbackLot' AND NOT EXISTS (SELECT 1 FROM "CashbackEntry" WHERE "barbershopId"=tenant AND "lotId"=NEW.id AND kind::text='GRANT' AND "amountCents"=(payload->>'amountCents')::int) THEN RAISE EXCEPTION 'Cashback lot requires grant' USING ERRCODE='23514'; END IF;
  END IF;
  IF actor IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "CheckoutAuditEvent" a JOIN "CheckoutIdempotency" i ON i."barbershopId"=a."barbershopId" AND i."actorId"=a."actorId" AND i.operation=a.action AND i.key=a.metadata->>'idempotencyKey'
    WHERE a."barbershopId"=tenant AND a."actorId"=actor AND a.action=v_operation AND a.entity=entity_name AND a."entityId"=target
      AND i."saleId" IS NOT DISTINCT FROM sale_id AND a.xmin::text=(txid_current()%4294967296)::text AND i.xmin::text=(txid_current()%4294967296)::text
  ) THEN RAISE EXCEPTION 'Cashback requires atomic audit and idempotency' USING ERRCODE='23514'; END IF;
  IF account_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM "CashbackAccount" a WHERE a."barbershopId"=tenant AND a.id=account_id AND a."postedBalanceCents"::bigint IS DISTINCT FROM (SELECT COALESCE(sum(CASE WHEN e.kind::text='GRANT' THEN e."amountCents"::bigint ELSE -e."amountCents"::bigint END),0) FROM "CashbackEntry" e WHERE e."barbershopId"=tenant AND e."accountId"=account_id)) THEN RAISE EXCEPTION 'Cashback projection differs from ledger' USING ERRCODE='23514'; END IF;
    IF EXISTS (SELECT 1 FROM "CashbackEntry" WHERE "barbershopId"=tenant AND "accountId"=account_id GROUP BY "lotId" HAVING sum(CASE WHEN kind::text='GRANT' THEN "amountCents"::bigint ELSE -"amountCents"::bigint END)<0) THEN RAISE EXCEPTION 'Negative cashback lot' USING ERRCODE='23514'; END IF;
    IF EXISTS (SELECT 1 FROM "CashbackRecoveryEntry" WHERE "barbershopId"=tenant AND "accountId"=account_id GROUP BY "lotId" HAVING sum(CASE WHEN kind='OFFSET' THEN -"amountCents"::bigint ELSE "amountCents"::bigint END)<0) THEN RAISE EXCEPTION 'Negative cashback recovery' USING ERRCODE='23514'; END IF;
    IF TG_TABLE_NAME='CashbackAccount' AND NOT EXISTS (SELECT 1 FROM "CashbackLot" WHERE "barbershopId"=tenant AND "accountId"=account_id) THEN RAISE EXCEPTION 'Empty cashback account' USING ERRCODE='23514'; END IF;
  END IF;
  IF sale_id IS NOT NULL THEN
    SELECT * INTO settlement FROM "CashbackSale" WHERE "barbershopId"=tenant AND "saleId"=sale_id;
    IF settlement.id IS NULL THEN RAISE EXCEPTION 'Cashback sale settlement missing' USING ERRCODE='23514'; END IF;
    SELECT COALESCE(sum("amountCents"),0) INTO actual FROM "CashbackEntry" WHERE "barbershopId"=tenant AND "saleId"=sale_id AND kind::text='REDEMPTION';
    IF actual<>settlement."usedCents" THEN RAISE EXCEPTION 'Cashback redemption aggregate differs' USING ERRCODE='23514'; END IF;
    SELECT COALESCE(sum("amountCents"),0) INTO actual FROM "CashbackLot" WHERE "barbershopId"=tenant AND "sourceSaleId"=sale_id AND "restoredFromEntryId" IS NULL;
    IF actual<>settlement."grantedCents" THEN RAISE EXCEPTION 'Cashback grant aggregate differs' USING ERRCODE='23514'; END IF;
    SELECT COALESCE(sum("amountCents"),0) INTO actual FROM "CashbackRecoveryEntry" WHERE "barbershopId"=tenant AND "saleId"=sale_id AND kind='OFFSET';
    IF actual<>settlement."recoveredCents" THEN RAISE EXCEPTION 'Cashback recovery aggregate differs' USING ERRCODE='23514'; END IF;
    SELECT COALESCE(sum("appliedCents"),0) INTO actual FROM "Payment" WHERE "barbershopId"=tenant AND "saleId"=sale_id;
    IF actual+settlement."usedCents"<>s."totalCents" THEN RAISE EXCEPTION 'Cashback and financial payments differ from sale' USING ERRCODE='23514'; END IF;
    IF s.status='CANCELED' AND EXISTS (SELECT 1 FROM "CashbackEntry" e WHERE e."barbershopId"=tenant AND e."saleId"=sale_id AND e.kind::text='REDEMPTION' AND NOT EXISTS (SELECT 1 FROM "CashbackLot" l WHERE l."barbershopId"=tenant AND l."restoredFromEntryId"=e.id)) THEN RAISE EXCEPTION 'Cancellation requires cashback restoration' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NULL;
END;
$consistent$;

CREATE FUNCTION cashback_sale_activation_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $activation$
BEGIN
  IF TG_OP='UPDATE' AND NEW."cashbackEnabled" IS DISTINCT FROM OLD."cashbackEnabled" THEN RAISE EXCEPTION 'Cashback activation is immutable' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$activation$;
CREATE TRIGGER "Sale_cashback_activation_guard" BEFORE UPDATE ON "Sale" FOR EACH ROW EXECUTE FUNCTION cashback_sale_activation_guard();
CREATE TRIGGER "CashbackSale_guard" BEFORE INSERT OR UPDATE OR DELETE ON "CashbackSale" FOR EACH ROW EXECUTE FUNCTION cashback_guard();
CREATE CONSTRAINT TRIGGER "CashbackSale_consistency" AFTER INSERT ON "CashbackSale" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cashback_consistency();
CREATE TRIGGER "CashbackRecovery_guard" BEFORE INSERT OR UPDATE OR DELETE ON "CashbackRecoveryEntry" FOR EACH ROW EXECUTE FUNCTION cashback_guard();
CREATE CONSTRAINT TRIGGER "CashbackRecovery_consistency" AFTER INSERT ON "CashbackRecoveryEntry" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cashback_consistency();

CREATE FUNCTION cashback_check_sale_close() RETURNS TRIGGER LANGUAGE plpgsql AS $close$
DECLARE settlement "CashbackSale";
BEGIN
  SELECT * INTO settlement FROM "CashbackSale" WHERE "barbershopId"=NEW."barbershopId" AND "saleId"=NEW.id;
  IF settlement.id IS NULL THEN RETURN NULL; END IF;
  PERFORM cashback_require_serializable();
  IF NEW.status NOT IN ('PAID','CANCELED') THEN RAISE EXCEPTION 'Cashback cannot affect pending or voided sale' USING ERRCODE='23514'; END IF;
  IF NEW.status='CANCELED' THEN
    IF EXISTS (SELECT 1 FROM "CashbackEntry" e WHERE e."barbershopId"=NEW."barbershopId" AND e."saleId"=NEW.id AND e.kind::text='REDEMPTION' AND NOT EXISTS (SELECT 1 FROM "CashbackLot" l WHERE l."barbershopId"=e."barbershopId" AND l."restoredFromEntryId"=e.id)) THEN RAISE EXCEPTION 'Cancellation requires all consumed cashback restored' USING ERRCODE='23514'; END IF;
    IF EXISTS (SELECT 1 FROM "CashbackLot" l WHERE l."barbershopId"=NEW."barbershopId" AND l."sourceSaleId"=NEW.id AND l."restoredFromEntryId" IS NULL AND (
      (SELECT COALESCE(sum(CASE WHEN e.kind::text='GRANT' THEN e."amountCents"::bigint ELSE -e."amountCents"::bigint END),0) FROM "CashbackEntry" e WHERE e."barbershopId"=l."barbershopId" AND e."lotId"=l.id)<>0 OR
      (SELECT COALESCE(sum(e."amountCents"::bigint),0) FROM "CashbackEntry" e WHERE e."barbershopId"=l."barbershopId" AND e."lotId"=l.id AND e.kind::text='REDEMPTION') IS DISTINCT FROM
      (SELECT COALESCE(sum(r."amountCents"::bigint),0) FROM "CashbackRecoveryEntry" r WHERE r."barbershopId"=l."barbershopId" AND r."lotId"=l.id AND r.kind='PENDING')
    )) THEN RAISE EXCEPTION 'Cancellation requires revocation and pending recovery' USING ERRCODE='23514'; END IF;
    IF EXISTS (SELECT 1 FROM "CashbackRecoveryEntry" r WHERE r."barbershopId"=NEW."barbershopId" AND r."saleId"=NEW.id AND r.kind='OFFSET' AND NOT EXISTS (SELECT 1 FROM "CashbackRecoveryEntry" reversal WHERE reversal."barbershopId"=r."barbershopId" AND reversal."reversalOfId"=r.id AND reversal.kind='OFFSET_REVERSAL')) THEN RAISE EXCEPTION 'Cancellation requires recovery offset reversal' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NULL;
END;
$close$;
CREATE CONSTRAINT TRIGGER "Sale_cashback_close_consistency" AFTER UPDATE ON "Sale" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cashback_check_sale_close();

COMMIT;

