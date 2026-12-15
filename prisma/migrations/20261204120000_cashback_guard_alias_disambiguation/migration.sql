BEGIN;

-- SQLSTATE 42702: alias l collided with the PL/pgSQL CashbackLot variable.
-- Rename only this query alias; preserve the signature and all guard rules.
CREATE OR REPLACE FUNCTION cashback_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $guard$
DECLARE p "CashbackPolicyRevision"; l "CashbackLot"; settlement "CashbackSale"; latest INTEGER;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Cashback history is immutable' USING ERRCODE='23514'; END IF;
  IF TG_TABLE_NAME IN ('CashbackSale','CashbackRecoveryEntry')
    OR (TG_TABLE_NAME='CashbackLot' AND to_jsonb(NEW)->>'sourceSaleId' IS NOT NULL)
    OR (TG_TABLE_NAME='CashbackEntry' AND (to_jsonb(NEW)->>'saleId' IS NOT NULL OR to_jsonb(NEW)->>'kind'<>'GRANT' OR EXISTS (
      SELECT 1 FROM "CashbackLot" entry_lot WHERE entry_lot."barbershopId"=to_jsonb(NEW)->>'barbershopId' AND entry_lot.id=to_jsonb(NEW)->>'lotId' AND entry_lot."sourceSaleId" IS NOT NULL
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

COMMIT;
