BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

ALTER TABLE public.tuition_ledgers ADD COLUMN "configurationVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.tuition_ledger_installments ADD COLUMN "allocationMode" VARCHAR(12);
ALTER TABLE public.tuition_ledger_installments ADD CONSTRAINT tuition_config_installment_mode CHECK("allocationMode" IS NULL OR "allocationMode" IN ('EQUAL','AMOUNT','PERCENTAGE'));
ALTER TABLE public.tuition_ledgers ADD CONSTRAINT tuition_config_version_nonnegative CHECK("configurationVersion">=0);
CREATE UNIQUE INDEX tuition_ledgers_id_tenant_key ON public.tuition_ledgers(id,"organizationId");
ALTER TABLE public.tuition_ledger_installments DROP CONSTRAINT "tuition_ledger_installments_tuitionLedgerId_fkey";
ALTER TABLE public.tuition_ledger_discounts DROP CONSTRAINT "tuition_ledger_discounts_tuitionLedgerId_fkey";
ALTER TABLE public.tuition_ledger_installments ADD CONSTRAINT tuition_config_installment_tenant_fkey
  FOREIGN KEY("tuitionLedgerId","organizationId") REFERENCES public.tuition_ledgers(id,"organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;
ALTER TABLE public.tuition_ledger_discounts ADD CONSTRAINT tuition_config_discount_tenant_fkey
  FOREIGN KEY("tuitionLedgerId","organizationId") REFERENCES public.tuition_ledgers(id,"organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;
CREATE TABLE public.tuition_configuration_revisions (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "tuitionLedgerId" TEXT NOT NULL,
  version INTEGER NOT NULL,
  "expectedVersion" INTEGER NOT NULL,
  operation VARCHAR(10) NOT NULL,
  "commandKey" VARCHAR(100) NOT NULL,
  "payloadHash" VARCHAR(64) NOT NULL,
  "intentHash" VARCHAR(64) NOT NULL,
  "recordedByUserId" TEXT NOT NULL,
  snapshot JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT tuition_config_org_fkey FOREIGN KEY("organizationId") REFERENCES public.organizations(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT tuition_config_ledger_fkey FOREIGN KEY("tuitionLedgerId","organizationId") REFERENCES public.tuition_ledgers(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT tuition_config_actor_fkey FOREIGN KEY("recordedByUserId") REFERENCES public.users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT tuition_config_revision_fields CHECK(version>0 AND "expectedVersion"=version-1
    AND operation IN ('CREATE','UPDATE','ARCHIVE') AND (operation<>'CREATE' OR version=1)
    AND "commandKey" ~ '^[A-Za-z0-9_-]{16,100}$'
    AND "payloadHash" ~ '^[a-f0-9]{64}$' AND "intentHash" ~ '^[a-f0-9]{64}$'),
  CONSTRAINT tuition_config_revision_snapshot CHECK((jsonb_typeof(snapshot)='object'
    AND snapshot ?& ARRAY['schemaVersion','organizationId','tuitionLedgerId','configurationVersion','state','configuration']
    AND snapshot->>'schemaVersion'='1' AND snapshot->>'organizationId'="organizationId"
    AND snapshot->>'tuitionLedgerId'="tuitionLedgerId" AND snapshot->>'configurationVersion'=version::text
    AND jsonb_typeof(snapshot->'configuration')='object'
    AND snapshot->>'state'=CASE WHEN operation='ARCHIVE' THEN 'ARCHIVED' ELSE 'ACTIVE' END) IS TRUE)
);
CREATE UNIQUE INDEX tuition_config_revision_key ON public.tuition_configuration_revisions("organizationId","tuitionLedgerId",version);
CREATE UNIQUE INDEX tuition_config_command_key ON public.tuition_configuration_revisions("organizationId","commandKey");
CREATE INDEX tuition_config_ledger_idx ON public.tuition_configuration_revisions("tuitionLedgerId","organizationId");
CREATE INDEX tuition_config_actor_idx ON public.tuition_configuration_revisions("recordedByUserId");
ALTER TABLE public.tuition_configuration_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tuition_configuration_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY tuition_config_tenant ON public.tuition_configuration_revisions FOR ALL TO stuvin_app
  USING("organizationId"=current_setting('app.current_organization_id',true))
  WITH CHECK("organizationId"=current_setting('app.current_organization_id',true));
REVOKE ALL ON public.tuition_configuration_revisions FROM PUBLIC,stuvin_app,stuvin_platform_admin;
GRANT SELECT,INSERT ON public.tuition_configuration_revisions TO stuvin_app;
GRANT SELECT,INSERT,DELETE ON public.tuition_configuration_revisions TO stuvin_platform_admin;

CREATE FUNCTION public.tuition_config_current(ledger_id TEXT,tenant_id TEXT) RETURNS JSONB LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'name',l.name,'description',l.description,'currency',l.currency,
    'onlyAllowBookingsViaTuitionLedger',l."onlyAllowBookingsViaTuitionLedger",
    'totalTuitionPriceCap',l."totalTuitionPriceCap"::text,
    'registrationFeePerChild',l."registrationFeePerChild"::text,
    'maxRegistrationFeePerParent',l."maxRegistrationFeePerParent"::text,
    'registrationFeeTiming',l."registrationFeeTiming"::text,
    'noRegistrationFeeIntervalDays',l."noRegistrationFeeIntervalDays",
    'installments',COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'mode',i."allocationMode",
      'dueAt',to_char(i."dueAt",'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'amount',i.amount::text,'percentage',i.percentage::text)
      ORDER BY i."installmentNumber",i.id)
      FROM public.tuition_ledger_installments i WHERE i."tuitionLedgerId"=l.id AND i."organizationId"=l."organizationId"),'[]'::jsonb),
    'discounts',COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'category',d.category::text,'minValue',d."minValue"::text,
      'discountType',d."discountType"::text,'discountValue',d."discountValue"::text)
      ORDER BY d.category::text,d."minValue",d."discountType"::text,d."discountValue",d.id)
      FROM public.tuition_ledger_discounts d WHERE d."tuitionLedgerId"=l.id AND d."organizationId"=l."organizationId"),'[]'::jsonb))
  FROM public.tuition_ledgers l WHERE l.id=ledger_id AND l."organizationId"=tenant_id
$$;

CREATE FUNCTION public.tuition_config_revision_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Tuition configuration revisions are immutable' USING ERRCODE='23514';
END $$;
CREATE TRIGGER tuition_config_revision_immutable BEFORE UPDATE ON public.tuition_configuration_revisions
  FOR EACH ROW EXECUTE FUNCTION public.tuition_config_revision_immutable();

CREATE FUNCTION public.tuition_config_version_monotonic() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.id,NEW."organizationId") IS DISTINCT FROM ROW(OLD.id,OLD."organizationId") THEN
    RAISE EXCEPTION 'Tuition configuration identity is immutable' USING ERRCODE='23514';
  END IF;
  IF NEW."configurationVersion"<OLD."configurationVersion" OR NEW."configurationVersion">OLD."configurationVersion"+1 THEN
    RAISE EXCEPTION 'Tuition configuration version must remain or advance by one' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tuition_config_version_monotonic BEFORE UPDATE ON public.tuition_ledgers
  FOR EACH ROW EXECUTE FUNCTION public.tuition_config_version_monotonic();

CREATE FUNCTION public.tuition_config_validate_ledger(ledger_id TEXT,tenant_id TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE actual JSONB; current_version INTEGER; current_deleted TIMESTAMP(3); revision JSONB; minor_places INTEGER;
BEGIN
  SELECT "configurationVersion","deletedAt" INTO current_version,current_deleted
    FROM public.tuition_ledgers WHERE id=ledger_id AND "organizationId"=tenant_id;
  IF NOT FOUND OR current_version=0 THEN RETURN; END IF;
  actual:=public.tuition_config_current(ledger_id,tenant_id);
  SELECT snapshot INTO revision FROM public.tuition_configuration_revisions
    WHERE "tuitionLedgerId"=ledger_id AND "organizationId"=tenant_id AND version=current_version;
  IF revision IS NULL OR revision->'configuration' IS DISTINCT FROM actual
    OR revision->>'state' IS DISTINCT FROM (CASE WHEN current_deleted IS NULL THEN 'ACTIVE' ELSE 'ARCHIVED' END) THEN
    RAISE EXCEPTION 'Tuition configuration requires an exact immutable revision in the same transaction' USING ERRCODE='23514';
  END IF;
  IF current_deleted IS NULL AND (actual->>'currency' !~ '^[A-Z]{3}$' OR length(btrim(actual->>'name'))=0
    OR (actual->>'noRegistrationFeeIntervalDays')::int NOT BETWEEN 0 AND 36500) THEN
    RAISE EXCEPTION 'Tuition configuration fields are invalid' USING ERRCODE='23514';
  END IF;
  IF current_deleted IS NOT NULL THEN RETURN; END IF;
  minor_places:=CASE WHEN actual->>'currency'=ANY(ARRAY['BIF','CLP','DJF','GNF','JPY','KMF','KRW','MGA','PYG','RWF','UGX','VND','VUV','XAF','XOF','XPF']) THEN 0
    WHEN actual->>'currency'=ANY(ARRAY['BHD','JOD','KWD','OMR','TND']) THEN 3 ELSE 2 END;
  IF (actual->>'registrationFeePerChild') IS NULL OR (actual->>'maxRegistrationFeePerParent') IS NULL
    OR EXISTS(SELECT 1 FROM jsonb_each_text(actual) p WHERE p.key=ANY(ARRAY['totalTuitionPriceCap','registrationFeePerChild','maxRegistrationFeePerParent'])
      AND p.value IS NOT NULL AND (p.value::numeric<0 OR p.value::numeric<>round(p.value::numeric,minor_places)))
    OR (actual->>'totalTuitionPriceCap')::numeric=0 THEN
    RAISE EXCEPTION 'Tuition monetary fields must be exact nonnegative currency values' USING ERRCODE='23514';
  END IF;
  IF (SELECT count(*) FROM public.tuition_ledger_installments WHERE "tuitionLedgerId"=ledger_id)>48
    OR EXISTS(SELECT 1 FROM public.tuition_ledger_installments i WHERE i."tuitionLedgerId"=ledger_id AND (
      i."organizationId"<>tenant_id OR i."allocationMode" IS NULL OR i."installmentNumber"<1
      OR NOT isfinite(i."dueAt")
      OR NOT CASE i."allocationMode" WHEN 'EQUAL' THEN i.amount IS NULL AND i.percentage IS NULL
        WHEN 'AMOUNT' THEN i.amount IS NOT NULL AND i.amount>0 AND i.amount=round(i.amount,minor_places) AND i.percentage IS NULL
        WHEN 'PERCENTAGE' THEN i.amount IS NULL AND i.percentage IS NOT NULL AND i.percentage>0 AND i.percentage<=100 ELSE FALSE END))
    OR (SELECT count(DISTINCT "allocationMode") FROM public.tuition_ledger_installments WHERE "tuitionLedgerId"=ledger_id)>1
    OR EXISTS(SELECT 1 FROM public.tuition_ledger_installments WHERE "tuitionLedgerId"=ledger_id AND "allocationMode"='PERCENTAGE'
      GROUP BY "tuitionLedgerId" HAVING sum(percentage)<>100)
    OR EXISTS(SELECT 1 FROM (SELECT "installmentNumber", "dueAt", row_number() OVER(ORDER BY "installmentNumber",id) ordinal,
      lag("dueAt") OVER(ORDER BY "installmentNumber",id) previous FROM public.tuition_ledger_installments WHERE "tuitionLedgerId"=ledger_id) i
      WHERE i."installmentNumber"<>i.ordinal OR i."dueAt"<=i.previous) THEN
    RAISE EXCEPTION 'Tuition installment allocation, order or amounts are invalid' USING ERRCODE='23514';
  END IF;
  IF (SELECT count(*) FROM public.tuition_ledger_discounts WHERE "tuitionLedgerId"=ledger_id)>50
    OR EXISTS(SELECT 1 FROM public.tuition_ledger_discounts d WHERE d."tuitionLedgerId"=ledger_id AND (
      d."organizationId"<>tenant_id OR d."minValue"<=0 OR d."discountValue"<=0
      OR (d.category<>'AVERAGE_HOURS_PER_WEEK' AND d."minValue"<>trunc(d."minValue"))
      OR (d."discountType"='PERCENTAGE' AND (d."discountValue">100 OR d."discountValue"<>round(d."discountValue",2)))
      OR (d."discountType"='FIXED_VALUE' AND d."discountValue"<>round(d."discountValue",minor_places))))
    OR EXISTS(SELECT 1 FROM public.tuition_ledger_discounts WHERE "tuitionLedgerId"=ledger_id GROUP BY category,"minValue" HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Tuition discount rules are invalid' USING ERRCODE='23514';
  END IF;
END $$;

-- Every child writer participates in the same parent row version and lock order.
CREATE FUNCTION public.tuition_config_child_fence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    UPDATE public.tuition_ledgers SET "updatedAt"=clock_timestamp() WHERE id=NEW."tuitionLedgerId";
  ELSIF TG_OP='DELETE' THEN
    UPDATE public.tuition_ledgers SET "updatedAt"=clock_timestamp() WHERE id=OLD."tuitionLedgerId";
  ELSE
    PERFORM id FROM public.tuition_ledgers WHERE id IN(OLD."tuitionLedgerId",NEW."tuitionLedgerId") ORDER BY id FOR UPDATE;
    UPDATE public.tuition_ledgers SET "updatedAt"=clock_timestamp() WHERE id IN(OLD."tuitionLedgerId",NEW."tuitionLedgerId");
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
CREATE TRIGGER tuition_config_installment_fence BEFORE INSERT OR UPDATE OR DELETE ON public.tuition_ledger_installments
  FOR EACH ROW EXECUTE FUNCTION public.tuition_config_child_fence();
CREATE TRIGGER tuition_config_discount_fence BEFORE INSERT OR UPDATE OR DELETE ON public.tuition_ledger_discounts
  FOR EACH ROW EXECUTE FUNCTION public.tuition_config_child_fence();
CREATE FUNCTION public.tuition_config_assert_consistent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME='tuition_ledgers' THEN
    PERFORM public.tuition_config_validate_ledger(NEW.id,NEW."organizationId");
  ELSIF TG_OP='DELETE' THEN
    PERFORM public.tuition_config_validate_ledger(OLD."tuitionLedgerId",OLD."organizationId");
  ELSE
    PERFORM public.tuition_config_validate_ledger(NEW."tuitionLedgerId",NEW."organizationId");
    IF TG_OP='UPDATE' AND ROW(NEW."tuitionLedgerId",NEW."organizationId") IS DISTINCT FROM ROW(OLD."tuitionLedgerId",OLD."organizationId") THEN
      PERFORM public.tuition_config_validate_ledger(OLD."tuitionLedgerId",OLD."organizationId");
    END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION public.tuition_config_revision_current() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actual_version INTEGER;
BEGIN
  SELECT "configurationVersion" INTO actual_version FROM public.tuition_ledgers
    WHERE id=NEW."tuitionLedgerId" AND "organizationId"=NEW."organizationId" FOR UPDATE;
  IF actual_version IS DISTINCT FROM NEW.version OR (NEW.version>1 AND NOT EXISTS(
    SELECT 1 FROM public.tuition_configuration_revisions WHERE "tuitionLedgerId"=NEW."tuitionLedgerId"
      AND "organizationId"=NEW."organizationId" AND version=NEW.version-1)) THEN
    RAISE EXCEPTION 'Tuition revision must record the current consecutive configuration version' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tuition_config_revision_current BEFORE INSERT ON public.tuition_configuration_revisions
  FOR EACH ROW EXECUTE FUNCTION public.tuition_config_revision_current();
CREATE CONSTRAINT TRIGGER tuition_config_header_consistent AFTER INSERT OR UPDATE ON public.tuition_ledgers
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.tuition_config_assert_consistent();
CREATE CONSTRAINT TRIGGER tuition_config_installments_consistent AFTER INSERT OR UPDATE OR DELETE ON public.tuition_ledger_installments
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.tuition_config_assert_consistent();
CREATE CONSTRAINT TRIGGER tuition_config_discounts_consistent AFTER INSERT OR UPDATE OR DELETE ON public.tuition_ledger_discounts
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.tuition_config_assert_consistent();
CREATE CONSTRAINT TRIGGER tuition_config_revision_consistent AFTER INSERT ON public.tuition_configuration_revisions
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.tuition_config_assert_consistent();

COMMIT;
