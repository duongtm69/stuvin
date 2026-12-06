-- STUVIN journals verified provider truth before any tuition compensation work.
-- Migration143 remains immutable. No commercial obligation or entitlement is changed.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE UNIQUE INDEX tuition_ledger_entries_id_tenant_key ON public.tuition_ledger_entries(id,"organizationId");
CREATE UNIQUE INDEX refund_returns_id_tenant_key ON public.refund_returns(id,"organizationId");
CREATE TABLE public.tuition_refund_return_resolutions (
  "refundReturnId" text PRIMARY KEY,
  "organizationId" text NOT NULL,
  "invoiceId" text,
  status varchar(30) NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','COMPENSATED','REVIEW_REQUIRED')),
  reason varchar(100),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT tuition_return_resolution_tenant_key UNIQUE("refundReturnId","organizationId"),
  CONSTRAINT tuition_return_resolution_return_fk FOREIGN KEY("refundReturnId","organizationId")
    REFERENCES public.refund_returns(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT tuition_return_resolution_invoice_fk FOREIGN KEY("invoiceId","organizationId")
    REFERENCES public.invoices(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX tuition_return_resolution_scope_idx ON public.tuition_refund_return_resolutions("organizationId","invoiceId",status);
CREATE TABLE public.tuition_refund_return_compensations (
  id text PRIMARY KEY,
  "organizationId" text NOT NULL,
  "refundReturnId" text NOT NULL,
  "reversalEntryId" text NOT NULL UNIQUE,
  "ledgerEntryId" text NOT NULL UNIQUE,
  amount numeric(19,4) NOT NULL CHECK(amount>0 AND amount::text NOT IN ('NaN','Infinity','-Infinity')),
  "proofHash" varchar(64) NOT NULL CHECK("proofHash" ~ '^[a-f0-9]{64}$'),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT tuition_return_compensation_reversal_tenant_key UNIQUE("reversalEntryId","organizationId"),
  CONSTRAINT tuition_return_compensation_ledger_tenant_key UNIQUE("ledgerEntryId","organizationId"),
  CONSTRAINT tuition_return_compensation_pair_key UNIQUE("refundReturnId","reversalEntryId"),
  CONSTRAINT tuition_return_compensation_resolution_fk FOREIGN KEY("refundReturnId","organizationId")
    REFERENCES public.tuition_refund_return_resolutions("refundReturnId","organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT tuition_return_compensation_reversal_fk FOREIGN KEY("reversalEntryId","organizationId")
    REFERENCES public.tuition_ledger_entries(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT tuition_return_compensation_ledger_fk FOREIGN KEY("ledgerEntryId","organizationId")
    REFERENCES public.tuition_ledger_entries(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX tuition_return_compensation_scope_idx ON public.tuition_refund_return_compensations("organizationId","refundReturnId");
ALTER TABLE public.tuition_refund_return_resolutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tuition_refund_return_resolutions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.tuition_refund_return_compensations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tuition_refund_return_compensations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_tuition_return_resolutions ON public.tuition_refund_return_resolutions FOR ALL TO stuvin_app
  USING("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''))
  WITH CHECK("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''));
CREATE POLICY tenant_isolation_tuition_return_compensations ON public.tuition_refund_return_compensations FOR ALL TO stuvin_app
  USING("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''))
  WITH CHECK("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''));
REVOKE ALL ON public.tuition_refund_return_resolutions,public.tuition_refund_return_compensations FROM PUBLIC,stuvin_app,stuvin_platform_admin;
GRANT SELECT,INSERT,UPDATE ON public.tuition_refund_return_resolutions TO stuvin_app,stuvin_platform_admin;
GRANT SELECT,INSERT ON public.tuition_refund_return_compensations TO stuvin_app,stuvin_platform_admin;

CREATE FUNCTION public.stuvin_enqueue_tuition_refund_return(org text, return_id text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
DECLARE invoice_id text; fact public.refund_returns%ROWTYPE; inserted integer;
BEGIN
  SELECT * INTO fact FROM public.refund_returns WHERE id=return_id AND "organizationId"=org;
  IF fact.id IS NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_FACT_REQUIRED'; END IF;
  SELECT p."invoiceId" INTO invoice_id FROM public.refunds f JOIN public.payments p ON p.id=f."paymentId" AND p."organizationId"=f."organizationId"
    JOIN public.invoices i ON i.id=p."invoiceId" AND i."organizationId"=p."organizationId"
    WHERE f.id=fact."refundId" AND f."organizationId"=org;
  INSERT INTO public.tuition_refund_return_resolutions("refundReturnId","organizationId","invoiceId")
    VALUES(return_id,org,invoice_id) ON CONFLICT("refundReturnId") DO NOTHING;
  GET DIAGNOSTICS inserted=ROW_COUNT;
  INSERT INTO public.outbox_events(id,"organizationId","eventType","aggregateType","aggregateId",payload,"idempotencyKey",status,"createdAt","updatedAt")
    VALUES('trro_'||md5(return_id),org,'tuition.refund_return_compensation','REFUND_RETURN',return_id,
      jsonb_build_object('refundReturnId',return_id),'tuition-refund-return:'||return_id,'PENDING',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
    ON CONFLICT("idempotencyKey") DO NOTHING;
  IF inserted=1 THEN
    INSERT INTO public.audit_logs_business(id,"organizationId",entity,"entityId",action,"actorId",metadata,"createdAt")
      VALUES('trra_pending_'||md5(return_id),org,'RefundReturn',return_id,'tuition_refund_return_compensation_pending',
        'system:tuition-refund-return-worker',jsonb_build_object('refundReturnId',return_id,'invoiceId',invoice_id),CURRENT_TIMESTAMP);
  END IF;
END;
$function$;
CREATE FUNCTION public.stuvin_after_tuition_refund_return()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
BEGIN PERFORM public.stuvin_enqueue_tuition_refund_return(NEW."organizationId",NEW.id); RETURN NEW; END;
$function$;
CREATE TRIGGER stuvin_tuition_refund_return_enqueue AFTER INSERT ON public.refund_returns
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_after_tuition_refund_return();

-- A verified external movement must survive even if tuition proof needs review.
-- The original return proof and immutable recognition trigger are retained.
CREATE OR REPLACE FUNCTION public.stuvin_guard_tuition_refund_return_budget()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_REQUIRES_READ_COMMITTED';
  END IF;
  RETURN NEW;
END;
$function$;

-- Structural proof deliberately excludes post-return tuition budget; compensation
-- cancels the recorded debit and only then validates the final net invariant.
CREATE FUNCTION public.stuvin_tuition_reversal_identity_proof(e public.tuition_ledger_entries)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $function$
DECLARE
  c public.tuition_ledger_entries%ROWTYPE;
  i public.invoices%ROWTYPE;
  p public.payments%ROWTYPE;
  f public.refunds%ROWTYPE;
  a public.payment_allocations%ROWTYPE;
  s public.payment_plan_installments%ROWTYPE;
  plan public.payment_plans%ROWTYPE;
  candidates integer;
BEGIN
  IF e.type <> 'DEBIT_REFUND' OR e."reversalOfId" IS NULL
    OR e."sourceType" <> 'REFUND' OR e.amount <= 0
    OR e.amount::text IN ('NaN', 'Infinity', '-Infinity')
    OR e."balanceAfter"::text IN ('NaN', 'Infinity', '-Infinity') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_INVALID_ENTRY';
  END IF;
  SELECT * INTO c FROM public.tuition_ledger_entries WHERE id = e."reversalOfId"
    AND "organizationId" = e."organizationId";
  IF c.id IS NULL OR c.type <> 'CREDIT_PAYMENT' OR c.amount >= 0
    OR c.amount::text IN ('NaN', 'Infinity', '-Infinity') OR c."reversalOfId" IS NOT NULL
    OR c."sourceType" <> 'PAYMENT_ALLOCATION' OR c."sourceId" IS DISTINCT FROM c."paymentId"
    OR c."invoiceId" IS NULL OR c."paymentId" IS NULL
    OR ROW(e."organizationId", e."invoiceId", e."paymentId", e."installmentId", e."customerId", e."customerProfileId", e."tuitionLedgerId")
      IS DISTINCT FROM ROW(c."organizationId", c."invoiceId", c."paymentId", c."installmentId", c."customerId", c."customerProfileId", c."tuitionLedgerId") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_INVALID_CREDIT_BINDING';
  END IF;
  SELECT * INTO i FROM public.invoices WHERE id = c."invoiceId" AND "organizationId" = e."organizationId";
  SELECT * INTO p FROM public.payments WHERE id = c."paymentId" AND "organizationId" = e."organizationId";
  SELECT * INTO f FROM public.refunds WHERE id = e."sourceId" AND "organizationId" = e."organizationId";
  IF i.id IS NULL OR p.id IS NULL OR p."invoiceId" IS DISTINCT FROM i.id
    OR p.amount <= 0 OR p.amount::text IN ('NaN', 'Infinity', '-Infinity')
    OR p.status NOT IN ('COMPLETED', 'REFUNDED')
    OR c."customerProfileId" IS DISTINCT FROM i."customerProfileId"
    OR f.id IS NULL OR f."paymentId" IS DISTINCT FROM p.id OR f.status <> 'SUCCEEDED'
    OR f.amount <= 0 OR f.amount::text IN ('NaN', 'Infinity', '-Infinity')
    OR f.currency IS DISTINCT FROM i.currency OR f.provider IS DISTINCT FROM p.provider
    OR f."recognizedAt" IS NULL OR f."recognitionSource" IS NULL
    OR f."recognitionSource" NOT IN ('RECORDED_TRANSACTION', 'VERIFIED_LEGACY_AUDIT')
    OR f."recognizedAt" < p."receivedAt" OR -c.amount > p.amount THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_INVALID_REFUND_PROOF';
  END IF;
  -- Prefer an explicit allocation link, then the canonical writer's ledger key.
  -- A legacy tuple fallback is accepted only when one exact allocation exists.
  IF c.metadata ? 'allocationId' THEN
    SELECT * INTO a FROM public.payment_allocations
      WHERE id = c.metadata ->> 'allocationId' AND "organizationId" = e."organizationId";
  ELSE
    SELECT * INTO a FROM public.payment_allocations
      WHERE "organizationId" = e."organizationId" AND c."idempotencyKey" = 'ledger_' || "idempotencyKey";
    IF a.id IS NULL THEN
      SELECT count(*) INTO candidates FROM public.payment_allocations
        WHERE "organizationId" = e."organizationId" AND "paymentId" = c."paymentId"
          AND "invoiceId" IS NOT DISTINCT FROM c."invoiceId"
          AND "installmentId" IS NOT DISTINCT FROM c."installmentId" AND amount = -c.amount;
      IF candidates = 1 THEN
        SELECT * INTO a FROM public.payment_allocations
          WHERE "organizationId" = e."organizationId" AND "paymentId" = c."paymentId"
            AND "invoiceId" IS NOT DISTINCT FROM c."invoiceId"
            AND "installmentId" IS NOT DISTINCT FROM c."installmentId" AND amount = -c.amount;
      END IF;
    END IF;
  END IF;
  IF a.id IS NULL OR ROW(a."paymentId", a."invoiceId", a."installmentId", a.amount)
    IS DISTINCT FROM ROW(c."paymentId", c."invoiceId", c."installmentId", -c.amount)
    OR a.amount <= 0 OR EXISTS (
      SELECT 1 FROM public.tuition_ledger_entries duplicate_credit
      WHERE duplicate_credit."organizationId" = e."organizationId" AND duplicate_credit.id <> c.id
        AND duplicate_credit.type = 'CREDIT_PAYMENT'
        AND (duplicate_credit.metadata ->> 'allocationId' = a.id
          OR duplicate_credit."idempotencyKey" = 'ledger_' || a."idempotencyKey"
          OR (NOT coalesce(duplicate_credit.metadata ? 'allocationId', false)
            AND duplicate_credit."paymentId" = a."paymentId"
            AND duplicate_credit."invoiceId" IS NOT DISTINCT FROM a."invoiceId"
            AND duplicate_credit."installmentId" IS NOT DISTINCT FROM a."installmentId"
            AND duplicate_credit.amount = -a.amount
            AND NOT EXISTS (SELECT 1 FROM public.payment_allocations named_allocation
              WHERE named_allocation."organizationId" = e."organizationId"
                AND duplicate_credit."idempotencyKey" = 'ledger_' || named_allocation."idempotencyKey")
            AND (SELECT count(*) FROM public.payment_allocations fallback_allocation
              WHERE fallback_allocation."organizationId" = e."organizationId"
                AND fallback_allocation."paymentId" = a."paymentId"
                AND fallback_allocation."invoiceId" IS NOT DISTINCT FROM a."invoiceId"
                AND fallback_allocation."installmentId" IS NOT DISTINCT FROM a."installmentId"
                AND fallback_allocation.amount = a.amount) = 1))
    ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_INVALID_ALLOCATION_PROOF';
  END IF;
  IF c."installmentId" IS NOT NULL THEN
    SELECT * INTO s FROM public.payment_plan_installments
      WHERE id = c."installmentId" AND "organizationId" = e."organizationId";
    SELECT * INTO plan FROM public.payment_plans
      WHERE id = s."planId" AND "organizationId" = e."organizationId";
    IF s.id IS NULL OR plan.id IS NULL OR plan."invoiceId" IS DISTINCT FROM i.id
      OR plan."customerId" IS DISTINCT FROM c."customerId"
      OR plan."customerProfileId" IS DISTINCT FROM c."customerProfileId" THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_INVALID_PLAN_BINDING';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.refund_returns r
      WHERE r."organizationId" = e."organizationId" AND r."refundId" = f.id
        AND (r.amount <= 0 OR r.amount::text IN ('NaN','Infinity','-Infinity')
          OR r.currency IS DISTINCT FROM f.currency OR r.provider IS DISTINCT FROM f.provider
          OR r."recognizedAt" IS NULL OR r."recognizedAt" < f."recognizedAt"))
    OR (SELECT coalesce(sum(r.amount),0) FROM public.refund_returns r
      WHERE r."organizationId"=e."organizationId" AND r."refundId"=f.id)>f.amount THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_INVALID_SOURCE_PROOF';
  END IF;
  IF e."tuitionLedgerId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.tuition_ledgers WHERE id = e."tuitionLedgerId" AND "organizationId" = e."organizationId"
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_INVALID_LEDGER_BINDING';
  END IF;
END;
$function$;


CREATE VIEW public.tuition_refund_return_compensation_facts WITH(security_invoker=true) AS
SELECT c.*,d."invoiceId",d."installmentId",d."paymentId",d."customerId",d."customerProfileId",
  coalesce(d.type='DEBIT_REFUND' AND d.amount>0 AND d."sourceType"='REFUND' AND d."sourceId"=r."refundId"
    AND d."reversalOfId" IS NOT NULL AND l.type='CREDIT_ADJUSTMENT' AND l."reversalOfId" IS NULL
    AND l."sourceType"='REFUND_RETURN' AND l."sourceId"=r.id AND l.amount=-d.amount AND c.amount=d.amount
    AND ROW(l."invoiceId",l."installmentId",l."paymentId",l."customerId",l."customerProfileId",l."tuitionLedgerId")
      IS NOT DISTINCT FROM ROW(d."invoiceId",d."installmentId",d."paymentId",d."customerId",d."customerProfileId",d."tuitionLedgerId")
    AND c."proofHash"=r."proofHash" AND l.metadata=jsonb_build_object('protocol','TUITION_REFUND_RETURN_COMPENSATION_V1',
      'refundReturnId',r.id,'reversalEntryId',d.id),false) AS valid
FROM public.tuition_refund_return_compensations c
JOIN public.tuition_ledger_entries d ON d.id=c."reversalEntryId" AND d."organizationId"=c."organizationId"
JOIN public.tuition_ledger_entries l ON l.id=c."ledgerEntryId" AND l."organizationId"=c."organizationId"
JOIN public.refund_returns r ON r.id=c."refundReturnId" AND r."organizationId"=c."organizationId";
GRANT SELECT ON public.tuition_refund_return_compensation_facts TO stuvin_app,stuvin_platform_admin;

CREATE FUNCTION public.stuvin_tuition_compensated_amount(org text, debit_id text)
RETURNS numeric LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $function$
  SELECT coalesce(sum(amount),0) FROM public.tuition_refund_return_compensation_facts
    WHERE "organizationId"=org AND "reversalEntryId"=debit_id AND valid
$function$;

CREATE OR REPLACE FUNCTION public.stuvin_tuition_reversal_proof(e public.tuition_ledger_entries)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
DECLARE original_amount numeric; refund_amount numeric; returned_amount numeric;
BEGIN
  PERFORM public.stuvin_tuition_reversal_identity_proof(e);
  SELECT -amount INTO original_amount FROM public.tuition_ledger_entries
    WHERE id=e."reversalOfId" AND "organizationId"=e."organizationId";
  SELECT f.amount,coalesce((SELECT sum(r.amount) FROM public.refund_returns r
      WHERE r."organizationId"=f."organizationId" AND r."refundId"=f.id),0)
    INTO refund_amount,returned_amount FROM public.refunds f WHERE f.id=e."sourceId" AND f."organizationId"=e."organizationId";
  IF (SELECT coalesce(sum(d.amount-public.stuvin_tuition_compensated_amount(d."organizationId",d.id)),0)
      FROM public.tuition_ledger_entries d WHERE d."organizationId"=e."organizationId" AND d."reversalOfId"=e."reversalOfId")>original_amount
    OR (SELECT coalesce(sum(d.amount-public.stuvin_tuition_compensated_amount(d."organizationId",d.id)),0)
      FROM public.tuition_ledger_entries d WHERE d."organizationId"=e."organizationId" AND d."sourceType"='REFUND' AND d."sourceId"=e."sourceId")>refund_amount-returned_amount THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_NET_BUDGET_REQUIRES_REVIEW';
  END IF;
END;
$function$;

CREATE FUNCTION public.stuvin_lock_tuition_return_context(org text, return_id text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
DECLARE invoice_id text; refund_id text; payment_id text;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_REQUIRES_READ_COMMITTED';
  END IF;
  SELECT q."invoiceId",r."refundId",f."paymentId" INTO invoice_id,refund_id,payment_id
    FROM public.tuition_refund_return_resolutions q JOIN public.refund_returns r
      ON r.id=q."refundReturnId" AND r."organizationId"=q."organizationId"
    JOIN public.refunds f ON f.id=r."refundId" AND f."organizationId"=r."organizationId"
    WHERE q."refundReturnId"=return_id AND q."organizationId"=org;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_FACT_REQUIRED'; END IF;
  PERFORM id FROM public.invoices WHERE id=invoice_id AND "organizationId"=org ORDER BY id FOR UPDATE;
  PERFORM id FROM public.payments WHERE "invoiceId"=invoice_id AND "organizationId"=org ORDER BY id FOR UPDATE;
  PERFORM id FROM public.refunds WHERE "paymentId"=payment_id AND "organizationId"=org ORDER BY id FOR UPDATE;
  PERFORM "refundReturnId" FROM public.tuition_refund_return_resolutions
    WHERE "refundReturnId"=return_id AND "organizationId"=org FOR UPDATE;
  PERFORM id FROM public.payment_plans WHERE "invoiceId"=invoice_id AND "organizationId"=org ORDER BY id FOR SHARE;
  PERFORM s.id FROM public.payment_plan_installments s JOIN public.payment_plans plan
    ON plan.id=s."planId" AND plan."organizationId"=s."organizationId"
    WHERE plan."invoiceId"=invoice_id AND s."organizationId"=org ORDER BY s.id FOR UPDATE OF s;
  PERFORM id FROM public.payment_allocations WHERE "paymentId"=payment_id AND "organizationId"=org ORDER BY id FOR SHARE;
  PERFORM id FROM public.tuition_ledger_entries WHERE "organizationId"=org AND
    (id IN(SELECT "reversalOfId" FROM public.tuition_ledger_entries WHERE "sourceId"=refund_id AND "organizationId"=org)
      OR ("sourceId"=refund_id AND (type='DEBIT_REFUND' OR "reversalOfId" IS NOT NULL))) ORDER BY id FOR UPDATE;
  RETURN invoice_id;
END;
$function$;

CREATE FUNCTION public.stuvin_guard_tuition_return_compensation()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
DECLARE d public.tuition_ledger_entries%ROWTYPE; l public.tuition_ledger_entries%ROWTYPE; r public.refund_returns%ROWTYPE; invoice_id text;
BEGIN
  IF TG_OP<>'INSERT' THEN
    IF TG_OP='UPDATE' AND to_jsonb(NEW) IS NOT DISTINCT FROM to_jsonb(OLD) THEN RETURN NEW; END IF;
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_IMMUTABLE_COMPENSATION';
  END IF;
  invoice_id:=public.stuvin_lock_tuition_return_context(NEW."organizationId",NEW."refundReturnId");
  PERFORM public.stuvin_tuition_return_journal_proof(NEW."organizationId",NEW."refundReturnId");
  SELECT * INTO d FROM public.tuition_ledger_entries WHERE id=NEW."reversalEntryId" AND "organizationId"=NEW."organizationId";
  SELECT * INTO l FROM public.tuition_ledger_entries WHERE id=NEW."ledgerEntryId" AND "organizationId"=NEW."organizationId";
  SELECT * INTO r FROM public.refund_returns WHERE id=NEW."refundReturnId" AND "organizationId"=NEW."organizationId";
  IF d.id IS NULL OR l.id IS NULL OR r.id IS NULL OR invoice_id IS NULL OR d."invoiceId" IS DISTINCT FROM invoice_id THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_COMPENSATION_BINDING_INVALID';
  END IF;
  PERFORM public.stuvin_tuition_reversal_identity_proof(d);
  IF NEW.amount IS DISTINCT FROM d.amount OR d."sourceId" IS DISTINCT FROM r."refundId"
    OR l.type<>'CREDIT_ADJUSTMENT' OR l.amount IS DISTINCT FROM -d.amount OR l."reversalOfId" IS NOT NULL
    OR l."sourceType"<>'REFUND_RETURN' OR l."sourceId" IS DISTINCT FROM r.id
    OR ROW(l."organizationId",l."invoiceId",l."installmentId",l."paymentId",l."customerId",l."customerProfileId",l."tuitionLedgerId")
      IS DISTINCT FROM ROW(d."organizationId",d."invoiceId",d."installmentId",d."paymentId",d."customerId",d."customerProfileId",d."tuitionLedgerId")
    OR l.metadata IS DISTINCT FROM jsonb_build_object('protocol','TUITION_REFUND_RETURN_COMPENSATION_V1',
      'refundReturnId',r.id,'reversalEntryId',d.id)
    OR (NEW."proofHash" IS NOT NULL AND NEW."proofHash" IS DISTINCT FROM r."proofHash")
    OR coalesce((SELECT sum(c.amount) FROM public.tuition_refund_return_compensations c
      WHERE c."organizationId"=NEW."organizationId" AND c."refundReturnId"=r.id),0)+NEW.amount>r.amount THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_COMPENSATION_PROOF_INVALID';
  END IF;
  NEW."proofHash":=r."proofHash";
  RETURN NEW;
END;
$function$;
CREATE TRIGGER stuvin_tuition_return_compensation_guard BEFORE INSERT OR UPDATE OR DELETE ON public.tuition_refund_return_compensations
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_tuition_return_compensation();

CREATE FUNCTION public.stuvin_guard_tuition_return_ledger()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
BEGIN
  IF TG_OP='UPDATE' AND to_jsonb(NEW) IS NOT DISTINCT FROM to_jsonb(OLD) THEN RETURN NEW; END IF;
  IF OLD."sourceType"='REFUND_RETURN' OR (TG_OP='UPDATE' AND NEW."sourceType"='REFUND_RETURN') THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_IMMUTABLE_COMPENSATION';
  END IF;
  IF OLD.type='CREDIT_ADJUSTMENT' THEN
    -- Reject stale snapshots before inspecting whether another transaction linked it.
    IF current_setting('transaction_isolation')<>'read committed' THEN
      RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_EVIDENCE_REQUIRES_READ_COMMITTED';
    END IF;
    IF EXISTS(SELECT 1 FROM public.tuition_refund_return_compensations c
      WHERE c."organizationId"=OLD."organizationId" AND c."ledgerEntryId"=OLD.id) THEN
      RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_IMMUTABLE_COMPENSATION';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$function$;
CREATE TRIGGER stuvin_a_return_ledger_guard BEFORE UPDATE OR DELETE ON public.tuition_ledger_entries
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_tuition_return_ledger();

CREATE FUNCTION public.stuvin_check_tuition_return_ledger_link()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
BEGIN
  IF NEW."sourceType"='REFUND_RETURN' AND NOT EXISTS(
    SELECT 1 FROM public.tuition_refund_return_compensation_facts c
    WHERE c."organizationId"=NEW."organizationId" AND c."ledgerEntryId"=NEW.id AND c.valid
  ) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_CANONICAL_LINK_REQUIRED'; END IF;
  RETURN NULL;
END;
$function$;
CREATE CONSTRAINT TRIGGER stuvin_tuition_return_ledger_link AFTER INSERT ON public.tuition_ledger_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_check_tuition_return_ledger_link();

CREATE FUNCTION public.stuvin_tuition_return_invoice_fence()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
DECLARE invoice_id text;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_REQUIRES_READ_COMMITTED';
  END IF;
  SELECT p."invoiceId" INTO invoice_id FROM public.refunds f JOIN public.payments p
    ON p.id=f."paymentId" AND p."organizationId"=f."organizationId"
    WHERE f.id=NEW."refundId" AND f."organizationId"=NEW."organizationId";
  PERFORM id FROM public.invoices WHERE id=invoice_id AND "organizationId"=NEW."organizationId" FOR UPDATE;
  PERFORM id FROM public.payments WHERE "invoiceId"=invoice_id AND "organizationId"=NEW."organizationId" ORDER BY id FOR UPDATE;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER stuvin_a_tuition_return_invoice_fence BEFORE INSERT ON public.refund_returns
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_tuition_return_invoice_fence();

CREATE FUNCTION public.stuvin_guard_tuition_return_pending_command()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
DECLARE invoice_ids text[]; payment_invoice text; installment_invoice text;
BEGIN
  IF TG_TABLE_NAME='refunds' THEN
    IF NEW.status NOT IN('REQUESTED','PROCESSING') THEN RETURN NEW; END IF;
  END IF;
  IF current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_REQUIRES_READ_COMMITTED';
  END IF;
  SELECT "invoiceId" INTO payment_invoice FROM public.payments WHERE id=NEW."paymentId" AND "organizationId"=NEW."organizationId";
  IF TG_TABLE_NAME='payment_allocations' THEN
    SELECT plan."invoiceId" INTO installment_invoice FROM public.payment_plan_installments s
      JOIN public.payment_plans plan ON plan.id=s."planId" AND plan."organizationId"=s."organizationId"
      WHERE s.id=NEW."installmentId" AND s."organizationId"=NEW."organizationId";
    invoice_ids:=ARRAY[NEW."invoiceId",payment_invoice,installment_invoice];
  ELSE invoice_ids:=ARRAY[payment_invoice]; END IF;
  -- Include capture and installment bindings: nullable allocation.invoiceId must
  -- never hide an unresolved source invoice. All fences are acquired in ID order.
  IF TG_OP='INSERT' THEN
    PERFORM id FROM public.invoices WHERE id=ANY(invoice_ids) AND "organizationId"=NEW."organizationId" ORDER BY id FOR UPDATE;
  END IF;
  IF EXISTS(SELECT 1 FROM public.tuition_refund_return_resolutions q
    WHERE q."organizationId"=NEW."organizationId" AND q."invoiceId"=ANY(invoice_ids) AND q.status<>'COMPENSATED') THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_RESOLUTION_REQUIRED';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER stuvin_a_tuition_return_pending_command BEFORE INSERT ON public.payment_allocations
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_tuition_return_pending_command();
CREATE TRIGGER stuvin_a_tuition_return_pending_command BEFORE INSERT OR UPDATE ON public.refunds
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_tuition_return_pending_command();

CREATE FUNCTION public.stuvin_guard_tuition_return_resolution()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
DECLARE invoice_id text; refund_id text; d public.tuition_ledger_entries%ROWTYPE; s public.payment_plan_installments%ROWTYPE; expected numeric;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_IMMUTABLE_RESOLUTION'; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.status<>'PENDING' OR NEW.reason IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_PENDING_RESOLUTION_REQUIRED';
    END IF;
    SELECT p."invoiceId" INTO invoice_id FROM public.refund_returns r JOIN public.refunds f
      ON f.id=r."refundId" AND f."organizationId"=r."organizationId"
      JOIN public.payments p ON p.id=f."paymentId" AND p."organizationId"=f."organizationId"
      JOIN public.invoices i ON i.id=p."invoiceId" AND i."organizationId"=p."organizationId"
      WHERE r.id=NEW."refundReturnId" AND r."organizationId"=NEW."organizationId";
    IF NEW."invoiceId" IS DISTINCT FROM invoice_id THEN
      RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_RESOLUTION_BINDING_INVALID';
    END IF;
    RETURN NEW;
  END IF;
  IF to_jsonb(NEW) IS NOT DISTINCT FROM to_jsonb(OLD) THEN RETURN NEW; END IF;
  IF current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_EVIDENCE_REQUIRES_READ_COMMITTED';
  END IF;
  IF ROW(NEW."refundReturnId",NEW."organizationId",NEW."invoiceId",NEW."createdAt")
    IS DISTINCT FROM ROW(OLD."refundReturnId",OLD."organizationId",OLD."invoiceId",OLD."createdAt")
    OR OLD.status<>'PENDING' OR NEW.status NOT IN('COMPENSATED','REVIEW_REQUIRED') THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_IMMUTABLE_RESOLUTION';
  END IF;
  IF NEW.status='REVIEW_REQUIRED' THEN
    IF NEW.reason IS NULL OR NEW.reason='' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_REVIEW_REASON_REQUIRED'; END IF;
    RETURN NEW;
  END IF;
  IF NEW."invoiceId" IS NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_INVOICE_REQUIRED'; END IF;
  PERFORM public.stuvin_tuition_return_journal_proof(NEW."organizationId",NEW."refundReturnId");
  SELECT "refundId" INTO refund_id FROM public.refund_returns WHERE id=NEW."refundReturnId" AND "organizationId"=NEW."organizationId";
  FOR d IN SELECT * FROM public.tuition_ledger_entries WHERE "organizationId"=NEW."organizationId"
    AND "sourceId"=refund_id AND (type='DEBIT_REFUND' OR "reversalOfId" IS NOT NULL)
  LOOP
    PERFORM public.stuvin_tuition_reversal_proof(d);
    IF NOT EXISTS(SELECT 1 FROM public.tuition_refund_return_compensation_facts c
      WHERE c."organizationId"=NEW."organizationId" AND c."refundReturnId"=NEW."refundReturnId" AND c."reversalEntryId"=d.id AND c.valid) THEN
      RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_COMPLETION_PROOF_REQUIRED';
    END IF;
  END LOOP;
  FOR s IN SELECT * FROM public.payment_plan_installments WHERE "organizationId"=NEW."organizationId"
    AND id IN(SELECT "installmentId" FROM public.tuition_ledger_entries WHERE "organizationId"=NEW."organizationId" AND "sourceId"=refund_id)
  LOOP
    SELECT s.amount+s."lateFee"-coalesce((SELECT sum(a.amount) FROM public.payment_allocations a
      WHERE a."organizationId"=s."organizationId" AND a."installmentId"=s.id),0)
      +coalesce((SELECT sum(e.amount-public.stuvin_tuition_compensated_amount(e."organizationId",e.id))
        FROM public.tuition_ledger_entries e WHERE e."organizationId"=s."organizationId" AND e."installmentId"=s.id AND e.type='DEBIT_REFUND'),0)
      INTO expected;
    IF s."remainingAmount" IS DISTINCT FROM expected THEN
      RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_PROJECTION_REQUIRES_REVIEW';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER stuvin_tuition_return_resolution_guard BEFORE INSERT OR UPDATE OR DELETE ON public.tuition_refund_return_resolutions
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_tuition_return_resolution();
CREATE FUNCTION public.stuvin_audit_tuition_return_resolution()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.audit_logs_business(id,"organizationId",entity,"entityId",action,"actorId",metadata,"createdAt")
      VALUES('trra_done_'||md5(NEW."refundReturnId"),NEW."organizationId",'RefundReturn',NEW."refundReturnId",
        CASE WHEN NEW.status='COMPENSATED' THEN 'tuition_refund_return_compensated' ELSE 'tuition_refund_return_review_required' END,
        'system:tuition-refund-return-worker',jsonb_build_object('status',NEW.status,'reason',NEW.reason),CURRENT_TIMESTAMP);
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER stuvin_tuition_return_resolution_audit AFTER UPDATE ON public.tuition_refund_return_resolutions
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_audit_tuition_return_resolution();

CREATE FUNCTION public.stuvin_process_tuition_refund_return(org text, return_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
DECLARE
  invoice_id text; fact public.refund_returns%ROWTYPE; resolution public.tuition_refund_return_resolutions%ROWTYPE;
  d public.tuition_ledger_entries%ROWTYPE; s public.payment_plan_installments%ROWTYPE;
  expected numeric; after_balance numeric; ledger_id text; link_id text; linked public.tuition_refund_return_compensations%ROWTYPE;
  compensation_count integer:=0; debit_count integer:=0; error_message text;
BEGIN
  invoice_id:=public.stuvin_lock_tuition_return_context(org,return_id);
  SELECT * INTO fact FROM public.refund_returns WHERE id=return_id AND "organizationId"=org;
  SELECT * INTO resolution FROM public.tuition_refund_return_resolutions WHERE "refundReturnId"=return_id AND "organizationId"=org;
  IF resolution.status<>'PENDING' THEN
    SELECT count(*)::integer INTO compensation_count FROM public.tuition_refund_return_compensations
      WHERE "organizationId"=org AND "refundReturnId"=return_id;
    RETURN jsonb_build_object('status',resolution.status,'reason',resolution.reason,'compensationCount',compensation_count,'replayed',true);
  END IF;
  -- A subtransaction rolls back incomplete compensation only. The provider fact,
  -- source audit, resolution and durable outbox were already committed separately.
  BEGIN
    IF invoice_id IS NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_INVOICE_REQUIRED'; END IF;
    PERFORM public.stuvin_tuition_return_journal_proof(org,return_id);
    FOR d IN SELECT * FROM public.tuition_ledger_entries WHERE "organizationId"=org AND "sourceId"=fact."refundId"
      AND (type='DEBIT_REFUND' OR "reversalOfId" IS NOT NULL) ORDER BY id
    LOOP
      PERFORM public.stuvin_tuition_reversal_identity_proof(d);
      debit_count:=debit_count+1;
    END LOOP;
    FOR s IN SELECT * FROM public.payment_plan_installments WHERE "organizationId"=org
      AND id IN(SELECT "installmentId" FROM public.tuition_ledger_entries WHERE "organizationId"=org AND "sourceId"=fact."refundId") ORDER BY id
    LOOP
      SELECT s.amount+s."lateFee"-coalesce((SELECT sum(a.amount) FROM public.payment_allocations a
          WHERE a."organizationId"=org AND a."installmentId"=s.id),0)
        +coalesce((SELECT sum(e.amount-public.stuvin_tuition_compensated_amount(e."organizationId",e.id))
          FROM public.tuition_ledger_entries e WHERE e."organizationId"=org AND e."installmentId"=s.id AND e.type='DEBIT_REFUND'),0)
        INTO expected;
      IF s."remainingAmount" IS DISTINCT FROM expected OR expected<0 OR expected>s.amount+s."lateFee"
        OR s.status IN('WAIVED','CANCELLED') OR EXISTS(
          SELECT 1 FROM public.tuition_ledger_entries e WHERE e."organizationId"=org AND e."installmentId"=s.id
            AND e.type NOT IN('DEBIT_INVOICE','CREDIT_PAYMENT','DEBIT_REFUND')
            AND NOT EXISTS(SELECT 1 FROM public.tuition_refund_return_compensation_facts c
              WHERE c."organizationId"=org AND c."ledgerEntryId"=e.id AND c.valid)
        ) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_PROJECTION_REQUIRES_REVIEW'; END IF;
    END LOOP;
    FOR d IN SELECT * FROM public.tuition_ledger_entries WHERE "organizationId"=org AND "sourceId"=fact."refundId"
      AND (type='DEBIT_REFUND' OR "reversalOfId" IS NOT NULL) ORDER BY id
    LOOP
      SELECT * INTO linked FROM public.tuition_refund_return_compensations WHERE "organizationId"=org AND "reversalEntryId"=d.id;
      IF linked.id IS NOT NULL THEN
        IF linked."refundReturnId" IS DISTINCT FROM return_id OR NOT EXISTS(
          SELECT 1 FROM public.tuition_refund_return_compensation_facts c WHERE c.id=linked.id AND c."organizationId"=org AND c.valid
        ) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_COMPENSATION_PROOF_INVALID'; END IF;
        CONTINUE;
      END IF;
      IF d."installmentId" IS NOT NULL THEN
        SELECT projected_installment.amount+projected_installment."lateFee"-coalesce((SELECT sum(a.amount) FROM public.payment_allocations a
            WHERE a."organizationId"=org AND a."installmentId"=projected_installment.id),0)
          +coalesce((SELECT sum(other.amount-public.stuvin_tuition_compensated_amount(other."organizationId",other.id))
            FROM public.tuition_ledger_entries other WHERE other."organizationId"=org
              AND other."sourceId"<>fact."refundId" AND other."installmentId"=projected_installment.id AND other.type='DEBIT_REFUND'),0)
          INTO after_balance FROM public.payment_plan_installments projected_installment WHERE projected_installment.id=d."installmentId" AND projected_installment."organizationId"=org;
      ELSE
        SELECT greatest(0,i.amount-coalesce((SELECT sum(p.amount) FROM public.payments p WHERE p."organizationId"=org
          AND p."invoiceId"=invoice_id AND p.amount>0 AND p.status IN('COMPLETED','REFUNDED')),0)
          +coalesce((SELECT sum(f.amount-coalesce((SELECT sum(r.amount) FROM public.refund_returns r
            WHERE r."organizationId"=org AND r."refundId"=f.id),0)) FROM public.refunds f JOIN public.payments p
            ON p.id=f."paymentId" AND p."organizationId"=f."organizationId"
            WHERE f."organizationId"=org AND p."invoiceId"=invoice_id AND f.status='SUCCEEDED'),0))
          INTO after_balance FROM public.invoices i WHERE i.id=invoice_id AND i."organizationId"=org;
      END IF;
      ledger_id:='trcl_'||md5(return_id||':'||d.id); link_id:='trc_'||md5(return_id||':'||d.id);
      INSERT INTO public.tuition_ledger_entries(id,"organizationId","customerId","customerProfileId","invoiceId","installmentId","paymentId","tuitionLedgerId",
        type,amount,"balanceAfter","sourceType","sourceId","idempotencyKey",metadata)
        VALUES(ledger_id,org,d."customerId",d."customerProfileId",d."invoiceId",d."installmentId",d."paymentId",d."tuitionLedgerId",
          'CREDIT_ADJUSTMENT',-d.amount,after_balance,'REFUND_RETURN',return_id,'tuition-return-compensation:'||return_id||':'||d.id,
          jsonb_build_object('protocol','TUITION_REFUND_RETURN_COMPENSATION_V1','refundReturnId',return_id,'reversalEntryId',d.id))
        ON CONFLICT("idempotencyKey") DO NOTHING;
      INSERT INTO public.tuition_refund_return_compensations(id,"organizationId","refundReturnId","reversalEntryId","ledgerEntryId",amount,"proofHash")
        VALUES(link_id,org,return_id,d.id,ledger_id,d.amount,fact."proofHash");
    END LOOP;
    FOR s IN SELECT * FROM public.payment_plan_installments WHERE "organizationId"=org
      AND id IN(SELECT "installmentId" FROM public.tuition_ledger_entries WHERE "organizationId"=org AND "sourceId"=fact."refundId") ORDER BY id
    LOOP
      SELECT s.amount+s."lateFee"-coalesce((SELECT sum(a.amount) FROM public.payment_allocations a WHERE a."organizationId"=org AND a."installmentId"=s.id),0)
        +coalesce((SELECT sum(e.amount-public.stuvin_tuition_compensated_amount(e."organizationId",e.id))
          FROM public.tuition_ledger_entries e WHERE e."organizationId"=org AND e."installmentId"=s.id AND e.type='DEBIT_REFUND'),0)
        INTO expected;
      IF expected<0 OR expected>s.amount+s."lateFee" THEN
        RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_PROJECTION_REQUIRES_REVIEW';
      END IF;
      UPDATE public.payment_plan_installments SET "remainingAmount"=expected,
        status=CASE WHEN expected=0 THEN 'PAID'::public."InstallmentStatus"
          WHEN status='OVERDUE' THEN status ELSE 'PARTIALLY_PAID'::public."InstallmentStatus" END,
        "paidAt"=CASE WHEN expected=0 THEN coalesce("paidAt",fact."recognizedAt") ELSE "paidAt" END,
        version=version+1,"updatedAt"=CURRENT_TIMESTAMP WHERE id=s.id AND "organizationId"=org AND "remainingAmount" IS DISTINCT FROM expected;
    END LOOP;
    UPDATE public.tuition_refund_return_resolutions SET status='COMPENSATED',
      reason=CASE WHEN debit_count=0 THEN 'NO_TUITION_REVERSALS' ELSE NULL END,"updatedAt"=CURRENT_TIMESTAMP
      WHERE "refundReturnId"=return_id AND "organizationId"=org;
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS error_message=MESSAGE_TEXT;
    -- Expected proof failures are acknowledged business review results. SQL/type,
    -- connectivity, serialization and other operational failures still propagate.
    IF error_message NOT LIKE 'TUITION_RETURN_%' AND error_message NOT LIKE 'TUITION_REVERSAL_%' THEN RAISE; END IF;
    UPDATE public.tuition_refund_return_resolutions SET status='REVIEW_REQUIRED',reason='TUITION_RETURN_PROOF_REQUIRES_REVIEW',"updatedAt"=CURRENT_TIMESTAMP
      WHERE "refundReturnId"=return_id AND "organizationId"=org;
  END;
  SELECT * INTO resolution FROM public.tuition_refund_return_resolutions WHERE "refundReturnId"=return_id AND "organizationId"=org;
  SELECT count(*)::integer INTO compensation_count FROM public.tuition_refund_return_compensations WHERE "organizationId"=org AND "refundReturnId"=return_id;
  RETURN jsonb_build_object('status',resolution.status,'reason',resolution.reason,'compensationCount',compensation_count,'replayed',false);
END;
$function$;

-- Preserve143 provenance, replay and lock checks; only the budgets become net.
CREATE OR REPLACE FUNCTION public.stuvin_guard_tuition_reversal_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $function$
DECLARE
  c public.tuition_ledger_entries%ROWTYPE;
  receipt public.tuition_ledger_entries%ROWTYPE;
  prior public.tuition_ledger_entries%ROWTYPE;
  capture public.payments%ROWTYPE;
  refund public.refunds%ROWTYPE;
  reversed numeric;
  returned numeric;
BEGIN
  IF NEW.type <> 'DEBIT_REFUND' AND NEW."reversalOfId" IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO c FROM public.tuition_ledger_entries
    WHERE id = NEW."reversalOfId" AND "organizationId" = NEW."organizationId";
  IF NEW."tuitionLedgerId" IS NULL THEN NEW."tuitionLedgerId" := c."tuitionLedgerId"; END IF;
  -- Exact committed replay is a read, including at stronger isolation. A caller
  -- must use ON CONFLICT DO NOTHING; a changed intent never consumes more money.
  SELECT * INTO receipt FROM public.tuition_ledger_entries
    WHERE "organizationId" = NEW."organizationId" AND "idempotencyKey" = NEW."idempotencyKey";
  IF receipt.id IS NOT NULL THEN
    IF (to_jsonb(receipt) - ARRAY['id', 'createdAt', 'metadata']) IS DISTINCT FROM
       (to_jsonb(NEW) - ARRAY['id', 'createdAt', 'metadata'])
       OR coalesce(receipt.metadata, 'null'::jsonb) IS DISTINCT FROM coalesce(NEW.metadata, 'null'::jsonb) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_INTENT_CONFLICT';
    END IF;
    RETURN NEW;
  END IF;
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_REQUIRES_READ_COMMITTED';
  END IF;
  SELECT * INTO c FROM public.tuition_ledger_entries
    WHERE id = NEW."reversalOfId" AND "organizationId" = NEW."organizationId";
  IF c.id IS NULL OR c."invoiceId" IS DISTINCT FROM NEW."invoiceId"
    OR c."paymentId" IS DISTINCT FROM NEW."paymentId" THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_INVALID_CREDIT_BINDING';
  END IF;
  SELECT * INTO refund FROM public.refunds WHERE id = NEW."sourceId" AND "organizationId" = NEW."organizationId";
  IF refund.id IS NULL OR refund."paymentId" IS DISTINCT FROM NEW."paymentId" THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_INVALID_REFUND_PROOF';
  END IF;
  -- Reject unrelated pointers before locking other captures. All proof is checked
  -- again after locking, so these preliminary reads cannot authorize a write.
  -- Money commands lock invoice before capture/refund/plan/installment/allocation.
  PERFORM id FROM public.invoices WHERE "organizationId" = NEW."organizationId"
    AND id IN (NEW."invoiceId", c."invoiceId") ORDER BY id FOR UPDATE;
  PERFORM id FROM public.payments WHERE "organizationId" = NEW."organizationId"
    AND id IN (NEW."paymentId", c."paymentId") ORDER BY id FOR UPDATE;
  PERFORM f.id FROM public.refunds f WHERE f."organizationId" = NEW."organizationId"
    AND (f."paymentId" IN (NEW."paymentId", c."paymentId") OR f.id = NEW."sourceId")
    ORDER BY f.id FOR UPDATE;
  PERFORM plan.id FROM public.payment_plans plan WHERE plan."organizationId" = NEW."organizationId"
    AND plan."invoiceId" IN (NEW."invoiceId", c."invoiceId") ORDER BY plan.id FOR SHARE;
  PERFORM s.id FROM public.payment_plan_installments s
    JOIN public.payment_plans plan ON plan.id = s."planId" AND plan."organizationId" = s."organizationId"
    WHERE s."organizationId" = NEW."organizationId"
      AND plan."invoiceId" IN (NEW."invoiceId", c."invoiceId") ORDER BY s.id FOR SHARE OF s;
  PERFORM a.id FROM public.payment_allocations a WHERE a."organizationId" = NEW."organizationId"
    AND a."paymentId" IN (NEW."paymentId", c."paymentId") ORDER BY a.id FOR SHARE;
  SELECT * INTO c FROM public.tuition_ledger_entries
    WHERE id = NEW."reversalOfId" AND "organizationId" = NEW."organizationId" FOR UPDATE;
  IF NEW."tuitionLedgerId" IS NULL THEN NEW."tuitionLedgerId" := c."tuitionLedgerId"; END IF;
  -- A concurrent same-key writer may have committed while invoice acquisition waited.
  SELECT * INTO receipt FROM public.tuition_ledger_entries
    WHERE "organizationId" = NEW."organizationId" AND "idempotencyKey" = NEW."idempotencyKey";
  IF receipt.id IS NOT NULL THEN
    IF (to_jsonb(receipt) - ARRAY['id', 'createdAt', 'metadata']) IS DISTINCT FROM
       (to_jsonb(NEW) - ARRAY['id', 'createdAt', 'metadata'])
       OR coalesce(receipt.metadata, 'null'::jsonb) IS DISTINCT FROM coalesce(NEW.metadata, 'null'::jsonb) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_INTENT_CONFLICT';
    END IF;
    RETURN NEW;
  END IF;
  IF EXISTS(SELECT 1 FROM public.tuition_refund_return_resolutions q
    WHERE q."organizationId"=NEW."organizationId" AND q."invoiceId"=NEW."invoiceId" AND q.status<>'COMPENSATED') THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_RESOLUTION_REQUIRED';
  END IF;
  PERFORM public.stuvin_tuition_reversal_proof(NEW);
  -- A historical linked row is not proof simply because it has a positive sign.
  -- Revalidate canonical refund/allocation/parent links before adding new money.
  FOR prior IN SELECT e.* FROM public.tuition_ledger_entries e
    WHERE e."organizationId" = NEW."organizationId"
      AND (e."reversalOfId" = NEW."reversalOfId"
        OR (e."sourceType" = 'REFUND' AND e."sourceId" = NEW."sourceId"))
  LOOP
    PERFORM public.stuvin_tuition_reversal_proof(prior);
  END LOOP;
  SELECT coalesce(sum(e.amount-public.stuvin_tuition_compensated_amount(e."organizationId",e.id)), 0) INTO reversed FROM public.tuition_ledger_entries e
    WHERE e."organizationId" = NEW."organizationId" AND e."reversalOfId" = NEW."reversalOfId";
  IF reversed + NEW.amount > -c.amount THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_CREDIT_CAP_EXCEEDED';
  END IF;
  SELECT * INTO refund FROM public.refunds WHERE id = NEW."sourceId" AND "organizationId" = NEW."organizationId";
  SELECT coalesce(sum(r.amount), 0) INTO returned FROM public.refund_returns r
    WHERE r."organizationId" = NEW."organizationId" AND r."refundId" = refund.id;
  IF EXISTS (SELECT 1 FROM public.refund_returns r
      WHERE r."organizationId" = NEW."organizationId" AND r."refundId" = refund.id
        AND (r.amount <= 0 OR r.amount::text IN ('NaN', 'Infinity', '-Infinity')
          OR r.currency IS DISTINCT FROM refund.currency OR r.provider IS DISTINCT FROM refund.provider
          OR r."recognizedAt" IS NULL OR r."recognizedAt" < refund."recognizedAt")) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_INVALID_RETURN_PROOF';
  END IF;
  SELECT coalesce(sum(e.amount-public.stuvin_tuition_compensated_amount(e."organizationId",e.id)), 0) INTO reversed FROM public.tuition_ledger_entries e
    WHERE e."organizationId" = NEW."organizationId" AND e."sourceType" = 'REFUND' AND e."sourceId" = refund.id;
  IF returned > refund.amount OR reversed + NEW.amount > refund.amount - returned THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_REFUND_CAP_EXCEEDED';
  END IF;
  SELECT * INTO capture FROM public.payments WHERE id = NEW."paymentId" AND "organizationId" = NEW."organizationId";
  IF (SELECT coalesce(sum(f.amount - coalesce((SELECT sum(r.amount) FROM public.refund_returns r
        WHERE r."organizationId" = f."organizationId" AND r."refundId" = f.id), 0)), 0)
      FROM public.refunds f WHERE f."organizationId" = NEW."organizationId" AND f."paymentId" = capture.id
        AND f.status = 'SUCCEEDED' AND f."recognizedAt" IS NOT NULL
        AND f."recognitionSource" IN ('RECORDED_TRANSACTION', 'VERIFIED_LEGACY_AUDIT')) > capture.amount THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_CAPTURE_REQUIRES_REVIEW';
  END IF;
  RETURN NEW;
END;
$function$;


CREATE FUNCTION public.stuvin_tuition_return_journal_proof(org text,return_id text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
DECLARE r public.refund_returns%ROWTYPE; f public.refunds%ROWTYPE; p public.payments%ROWTYPE;
  i public.invoices%ROWTYPE; q public.tuition_refund_return_resolutions%ROWTYPE;
BEGIN
 SELECT * INTO r FROM public.refund_returns WHERE id=return_id AND "organizationId"=org;
 SELECT * INTO f FROM public.refunds WHERE id=r."refundId" AND "organizationId"=org;
 SELECT * INTO p FROM public.payments WHERE id=f."paymentId" AND "organizationId"=org;
 SELECT * INTO i FROM public.invoices WHERE id=p."invoiceId" AND "organizationId"=org;
 SELECT * INTO q FROM public.tuition_refund_return_resolutions WHERE "refundReturnId"=return_id AND "organizationId"=org;
 IF r.id IS NULL OR f.id IS NULL OR p.id IS NULL OR i.id IS NULL OR q."refundReturnId" IS NULL
   OR q."invoiceId" IS DISTINCT FROM i.id OR f.status<>'SUCCEEDED' OR f."recognizedAt" IS NULL
   OR f."recognitionSource" IS NULL OR f."recognitionSource" NOT IN('RECORDED_TRANSACTION','VERIFIED_LEGACY_AUDIT')
   OR f.provider<>'STRIPE' OR p.provider<>'STRIPE' OR r.provider<>'STRIPE' OR p.status NOT IN('COMPLETED','REFUNDED')
   OR f.amount<=0 OR p.amount<=0 OR r.amount<=0 OR f.amount>p.amount OR r.amount IS DISTINCT FROM f.amount
   OR f.amount::text IN('NaN','Infinity','-Infinity') OR p.amount::text IN('NaN','Infinity','-Infinity') OR r.amount::text IN('NaN','Infinity','-Infinity')
   OR r.currency IS DISTINCT FROM f.currency OR r.currency IS DISTINCT FROM i.currency
   OR r."recognizedAt"<f."recognizedAt" OR f."recognizedAt"<p."receivedAt"
   OR r."providerRefundId" IS DISTINCT FROM f."providerRefundId"
   OR r."providerAccountId" IS DISTINCT FROM f.metadata->>'stripeAccountId'
   OR r."providerAccountId" IS DISTINCT FROM p.metadata->>'stripeAccountId'
   OR r.evidence->>'kind' IS DISTINCT FROM 'STRIPE_REFUND_RETURN_V1'
   OR r.evidence->>'paymentIntentId' IS DISTINCT FROM p.metadata->>'providerPaymentIntentId'
   OR r.evidence->>'refundStatus' IS DISTINCT FROM 'failed'
   OR r.evidence->>'returnBalanceTransactionId' IS DISTINCT FROM r."providerBalanceTransactionId"
   OR r.evidence->>'originalBalanceTransactionId' IS DISTINCT FROM r."providerOriginalBalanceTransactionId"
   OR r."providerOriginalBalanceTransactionId"=r."providerBalanceTransactionId"
   OR r."proofHash" !~ '^[a-f0-9]{64}$' OR r."balanceAmount"<=0 OR r."balanceAmount"::text IN('NaN','Infinity','-Infinity') THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_JOURNAL_PROOF_REQUIRES_REVIEW';
 END IF;
END;
$function$;

CREATE FUNCTION public.stuvin_guard_tuition_return_journal_evidence()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
DECLARE before_row jsonb:=to_jsonb(OLD); after_row jsonb; linked boolean;
BEGIN
 IF TG_OP='UPDATE' THEN
  after_row:=to_jsonb(NEW);
  IF after_row IS NOT DISTINCT FROM before_row THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME='payments' AND after_row-'status' IS NOT DISTINCT FROM before_row-'status' THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME='invoices' AND after_row-ARRAY['status','paidAt','dueAt','updatedAt']
    IS NOT DISTINCT FROM before_row-ARRAY['status','paidAt','dueAt','updatedAt'] THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME='refunds' AND after_row-'updatedAt' IS NOT DISTINCT FROM before_row-'updatedAt' THEN RETURN NEW; END IF;
 END IF;
 IF current_setting('transaction_isolation')<>'read committed' THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_EVIDENCE_REQUIRES_READ_COMMITTED';
 END IF;
 SELECT EXISTS(SELECT 1 FROM public.refund_returns r
   JOIN public.refunds f ON f.id=r."refundId" AND f."organizationId"=r."organizationId"
   LEFT JOIN public.payments p ON p.id=f."paymentId" AND p."organizationId"=f."organizationId"
   LEFT JOIN public.tuition_refund_return_resolutions q ON q."refundReturnId"=r.id AND q."organizationId"=r."organizationId"
   WHERE r."organizationId"=before_row->>'organizationId' AND CASE TG_TABLE_NAME
     WHEN 'payments' THEN f."paymentId"=before_row->>'id'
     WHEN 'invoices' THEN p."invoiceId"=before_row->>'id' OR q."invoiceId"=before_row->>'id'
     WHEN 'refunds' THEN r."refundId"=before_row->>'id'
     ELSE false END) INTO linked;
 IF linked THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TUITION_RETURN_IMMUTABLE_JOURNAL_EVIDENCE'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$function$;
CREATE TRIGGER stuvin_a_return_journal_guard BEFORE UPDATE OR DELETE ON public.payments
 FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_tuition_return_journal_evidence();
CREATE TRIGGER stuvin_a_return_journal_guard BEFORE UPDATE OR DELETE ON public.invoices
 FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_tuition_return_journal_evidence();
CREATE TRIGGER stuvin_a_return_journal_guard BEFORE UPDATE OR DELETE ON public.refunds
 FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_tuition_return_journal_evidence();

-- Existing journal facts gain durable work, without rewriting their evidence.
DO $backfill$
DECLARE fact record;
BEGIN
  FOR fact IN SELECT id,"organizationId" FROM public.refund_returns ORDER BY "organizationId",id LOOP
    PERFORM public.stuvin_enqueue_tuition_refund_return(fact."organizationId",fact.id);
  END LOOP;
END;
$backfill$;
COMMIT;
