-- STUVIN forward-only proof guards. Historical rows are retained for reconciliation;
-- no recognition dates, allocation links or money facts are inferred or rewritten.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE INDEX tuition_reversal_original_proof_idx ON public.tuition_ledger_entries
  ("organizationId", "reversalOfId") WHERE "reversalOfId" IS NOT NULL;
CREATE INDEX tuition_reversal_refund_proof_idx ON public.tuition_ledger_entries
  ("organizationId", "sourceId") WHERE "sourceType" = 'REFUND';

-- VOLATILE is intentional: after a lock wait, READ COMMITTED proof queries need a
-- fresh snapshot. Fixed-snapshot writes are rejected before any visibility test.
CREATE FUNCTION public.stuvin_tuition_reversal_proof(e public.tuition_ledger_entries)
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
        AND (r.amount <= 0 OR r.amount::text IN ('NaN', 'Infinity', '-Infinity')
          OR r.currency IS DISTINCT FROM f.currency OR r.provider IS DISTINCT FROM f.provider
          OR r."recognizedAt" IS NULL OR r."recognizedAt" < f."recognizedAt"))
    OR (SELECT coalesce(sum(r.amount), 0) FROM public.refund_returns r
      WHERE r."organizationId" = e."organizationId" AND r."refundId" = f.id) > f.amount
    OR (SELECT coalesce(sum(x.amount), 0) FROM public.tuition_ledger_entries x
      WHERE x."organizationId" = e."organizationId" AND x."reversalOfId" = c.id) > -c.amount
    OR (SELECT coalesce(sum(x.amount), 0) FROM public.tuition_ledger_entries x
      WHERE x."organizationId" = e."organizationId" AND x."sourceType" = 'REFUND' AND x."sourceId" = f.id)
      > f.amount - (SELECT coalesce(sum(r.amount), 0) FROM public.refund_returns r
        WHERE r."organizationId" = e."organizationId" AND r."refundId" = f.id) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_HISTORICAL_PROOF_REQUIRES_REVIEW';
  END IF;
  IF e."tuitionLedgerId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.tuition_ledgers WHERE id = e."tuitionLedgerId" AND "organizationId" = e."organizationId"
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_INVALID_LEDGER_BINDING';
  END IF;
END;
$function$;

CREATE FUNCTION public.stuvin_guard_tuition_reversal_insert()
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
  SELECT coalesce(sum(e.amount), 0) INTO reversed FROM public.tuition_ledger_entries e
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
  SELECT coalesce(sum(e.amount), 0) INTO reversed FROM public.tuition_ledger_entries e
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
CREATE TRIGGER stuvin_tuition_reversal_insert BEFORE INSERT ON public.tuition_ledger_entries
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_tuition_reversal_insert();

CREATE FUNCTION public.stuvin_guard_tuition_reversal_evidence()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $function$
DECLARE
  before_row jsonb := to_jsonb(OLD);
  after_row jsonb;
  identity_columns text[];
  linked boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    after_row := to_jsonb(NEW);
    IF after_row IS NOT DISTINCT FROM before_row THEN RETURN NEW; END IF;
  END IF;
  IF TG_TABLE_NAME = 'tuition_ledger_entries' THEN
    IF OLD.type = 'DEBIT_REFUND' OR OLD."reversalOfId" IS NOT NULL
      OR (TG_OP = 'UPDATE' AND (NEW.type = 'DEBIT_REFUND' OR NEW."reversalOfId" IS NOT NULL)) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_APPEND_ONLY';
    END IF;
    IF OLD.type <> 'CREDIT_PAYMENT' THEN
      IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'payments' THEN
    -- Refund status is a projection, while capture facts remain historical proof.
    IF TG_OP = 'UPDATE' AND (after_row - 'status') IS NOT DISTINCT FROM (before_row - 'status') THEN RETURN NEW; END IF;
  ELSIF TG_TABLE_NAME = 'invoices' THEN
    IF TG_OP = 'UPDATE' AND (after_row - ARRAY['status', 'paidAt', 'dueAt', 'updatedAt'])
      IS NOT DISTINCT FROM (before_row - ARRAY['status', 'paidAt', 'dueAt', 'updatedAt']) THEN RETURN NEW; END IF;
  ELSIF TG_TABLE_NAME = 'refunds' THEN
    IF TG_OP = 'UPDATE' AND (after_row - 'updatedAt') IS NOT DISTINCT FROM (before_row - 'updatedAt') THEN RETURN NEW; END IF;
  ELSIF TG_TABLE_NAME = 'payment_plans' THEN
    identity_columns := ARRAY['id', 'organizationId', 'invoiceId', 'customerId', 'customerProfileId'];
  ELSIF TG_TABLE_NAME = 'payment_plan_installments' THEN
    identity_columns := ARRAY['id', 'organizationId', 'planId'];
  END IF;
  IF TG_OP = 'UPDATE' AND identity_columns IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM unnest(identity_columns) column_name
      WHERE after_row -> column_name IS DISTINCT FROM before_row -> column_name
  ) THEN RETURN NEW; END IF;

  -- This check MUST precede EXISTS. An RR transaction may retain a snapshot from
  -- before another transaction recorded a reversal while holding no row lock.
  -- A no-op UPDATE of the source would corrupt evidence and is deliberately absent.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_EVIDENCE_REQUIRES_READ_COMMITTED';
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.tuition_ledger_entries r
      LEFT JOIN public.tuition_ledger_entries c ON c.id = r."reversalOfId" AND c."organizationId" = r."organizationId"
    WHERE r."organizationId" = before_row ->> 'organizationId'
      AND (r."reversalOfId" IS NOT NULL OR r.type = 'DEBIT_REFUND')
      AND CASE TG_TABLE_NAME
        WHEN 'tuition_ledger_entries' THEN r."reversalOfId" = before_row ->> 'id'
        WHEN 'invoices' THEN r."invoiceId" = before_row ->> 'id' OR c."invoiceId" = before_row ->> 'id'
        WHEN 'payments' THEN r."paymentId" = before_row ->> 'id' OR c."paymentId" = before_row ->> 'id'
        WHEN 'refunds' THEN r."sourceId" = before_row ->> 'id' AND r."sourceType" = 'REFUND'
        WHEN 'payment_plans' THEN r."invoiceId" = before_row ->> 'invoiceId' OR c."invoiceId" = before_row ->> 'invoiceId'
        WHEN 'payment_plan_installments' THEN r."installmentId" = before_row ->> 'id' OR c."installmentId" = before_row ->> 'id'
        WHEN 'payment_allocations' THEN
          c.metadata ->> 'allocationId' = before_row ->> 'id'
          OR c."idempotencyKey" = 'ledger_' || (before_row ->> 'idempotencyKey')
          OR ((c."paymentId" = before_row ->> 'paymentId' OR r."paymentId" = before_row ->> 'paymentId')
            AND (c."invoiceId" IS NOT DISTINCT FROM (before_row ->> 'invoiceId')
              OR r."invoiceId" IS NOT DISTINCT FROM (before_row ->> 'invoiceId'))
            AND (c."installmentId" IS NOT DISTINCT FROM (before_row ->> 'installmentId')
              OR r."installmentId" IS NOT DISTINCT FROM (before_row ->> 'installmentId')))
        ELSE false
      END
  ) INTO linked;
  IF linked THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_IMMUTABLE_EVIDENCE';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$function$;

-- Sort before the existing recognition trigger so these guards report a precise
-- reversal violation; that older trigger continues to protect all successful facts.
CREATE TRIGGER stuvin_a_tuition_evidence_guard BEFORE UPDATE OR DELETE ON public.tuition_ledger_entries
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_tuition_reversal_evidence();
CREATE TRIGGER stuvin_a_tuition_evidence_guard BEFORE UPDATE OR DELETE ON public.payment_allocations
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_tuition_reversal_evidence();
CREATE TRIGGER stuvin_a_tuition_evidence_guard BEFORE UPDATE OR DELETE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_tuition_reversal_evidence();
CREATE TRIGGER stuvin_a_tuition_evidence_guard BEFORE UPDATE OR DELETE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_tuition_reversal_evidence();
CREATE TRIGGER stuvin_a_tuition_evidence_guard BEFORE UPDATE OR DELETE ON public.refunds
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_tuition_reversal_evidence();
CREATE TRIGGER stuvin_a_tuition_evidence_guard BEFORE UPDATE OR DELETE ON public.payment_plans
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_tuition_reversal_evidence();
CREATE TRIGGER stuvin_a_tuition_evidence_guard BEFORE UPDATE OR DELETE ON public.payment_plan_installments
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_tuition_reversal_evidence();

CREATE FUNCTION public.stuvin_guard_tuition_refund_return_budget()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $function$
DECLARE
  refund public.refunds%ROWTYPE;
  prior public.tuition_ledger_entries%ROWTYPE;
  consumed numeric;
BEGIN
  -- Both reversal creation and return recognition serialize on this refund row.
  -- Return validation only reads capture/invoice and does not reverse the lock order.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_RETURN_REQUIRES_READ_COMMITTED';
  END IF;
  SELECT * INTO refund FROM public.refunds
    WHERE id = NEW."refundId" AND "organizationId" = NEW."organizationId" FOR UPDATE;
  FOR prior IN SELECT e.* FROM public.tuition_ledger_entries e
    WHERE e."organizationId" = NEW."organizationId" AND e."sourceType" = 'REFUND' AND e."sourceId" = NEW."refundId"
  LOOP
    PERFORM public.stuvin_tuition_reversal_proof(prior);
  END LOOP;
  SELECT coalesce(sum(e.amount), 0) INTO consumed FROM public.tuition_ledger_entries e
    WHERE e."organizationId" = NEW."organizationId" AND e."sourceType" = 'REFUND' AND e."sourceId" = NEW."refundId";
  IF consumed > refund.amount - NEW.amount - coalesce((
      SELECT sum(r.amount) FROM public.refund_returns r
      WHERE r."organizationId" = NEW."organizationId" AND r."refundId" = NEW."refundId"
    ), 0) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TUITION_REVERSAL_RETURN_CAP_EXCEEDED';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER stuvin_tuition_refund_return_budget BEFORE INSERT ON public.refund_returns
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_tuition_refund_return_budget();

COMMENT ON FUNCTION public.stuvin_tuition_reversal_proof(public.tuition_ledger_entries)
  IS 'STUVIN canonical tuition reversal proof; invoker privileges, RLS preserved, no historical repair.';
COMMENT ON FUNCTION public.stuvin_guard_tuition_reversal_evidence()
  IS 'STUVIN prospective evidence immutability; fixed-snapshot evidence writes fail before existence checks.';
-- Report unresolved history without leaking tenant identifiers or modifying facts.
-- The migration owner runs this census; app writes still use invoker/RLS guards.
DO $history$
DECLARE
  historical public.tuition_ledger_entries%ROWTYPE;
  inspected bigint := 0;
  unresolved bigint := 0;
BEGIN
  FOR historical IN SELECT * FROM public.tuition_ledger_entries
    WHERE "reversalOfId" IS NOT NULL OR type = 'DEBIT_REFUND'
  LOOP
    inspected := inspected + 1;
    BEGIN
      PERFORM public.stuvin_tuition_reversal_proof(historical);
    EXCEPTION WHEN check_violation THEN
      unresolved := unresolved + 1;
    END;
  END LOOP;
  RAISE NOTICE 'STUVIN tuition reversal historical census: inspected=%, unresolved=%. Historical rows retained; new linked writes require canonical proof.', inspected, unresolved;
END;
$history$;
COMMIT;
