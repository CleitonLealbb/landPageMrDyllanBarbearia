BEGIN;

CREATE OR REPLACE FUNCTION cashback_check_sale_close() RETURNS TRIGGER LANGUAGE plpgsql AS $close$
DECLARE settlement "CashbackSale"; v_current_sale "Sale"%ROWTYPE;
BEGIN
  SELECT * INTO v_current_sale FROM "Sale" WHERE "barbershopId"=NEW."barbershopId" AND id=NEW.id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cashback sale not found' USING ERRCODE='23514'; END IF;
  SELECT * INTO settlement FROM "CashbackSale" WHERE "barbershopId"=NEW."barbershopId" AND "saleId"=NEW.id;
  IF settlement.id IS NULL THEN RETURN NULL; END IF;
  PERFORM cashback_require_serializable();
  IF v_current_sale.status NOT IN ('PAID','CANCELED') THEN RAISE EXCEPTION 'Cashback cannot affect pending or voided sale' USING ERRCODE='23514'; END IF;
  IF v_current_sale.status='CANCELED' THEN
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

COMMIT;
