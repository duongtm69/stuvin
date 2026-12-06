-- STUVIN preserves the original successful refund and appends verified returned funds.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE UNIQUE INDEX refunds_organizationId_id_key ON public.refunds ("organizationId", id);
CREATE TABLE public.refund_returns (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "refundId" TEXT NOT NULL UNIQUE,
  amount NUMERIC(19,4) NOT NULL CHECK (amount > 0),
  currency VARCHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  provider public."PaymentProvider" NOT NULL CHECK (provider = 'STRIPE'),
  "providerAccountId" VARCHAR(255) NOT NULL CHECK ("providerAccountId" ~ '^acct_[A-Za-z0-9]+$'),
  livemode BOOLEAN NOT NULL,
  "providerRefundId" VARCHAR(255) NOT NULL,
  "providerEventId" VARCHAR(255) NOT NULL,
  "providerOriginalBalanceTransactionId" VARCHAR(255) NOT NULL,
  "providerBalanceTransactionId" VARCHAR(255) NOT NULL,
  "balanceAmount" NUMERIC(19,4) NOT NULL CHECK ("balanceAmount" > 0),
  "balanceCurrency" VARCHAR(3) NOT NULL CHECK ("balanceCurrency" ~ '^[A-Z]{3}$'),
  "providerCreatedAt" TIMESTAMP(3) NOT NULL,
  "proofHash" VARCHAR(64) NOT NULL CHECK ("proofHash" ~ '^[a-f0-9]{64}$'),
  evidence JSONB NOT NULL CHECK (jsonb_typeof(evidence) = 'object'),
  "recognizedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT refund_returns_refund_tenant_fk FOREIGN KEY ("organizationId", "refundId")
    REFERENCES public.refunds ("organizationId", id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT refund_returns_distinct_balance_proof CHECK ("providerOriginalBalanceTransactionId" <> "providerBalanceTransactionId")
);
CREATE UNIQUE INDEX refund_returns_provider_proof_key ON public.refund_returns
  (provider,"providerAccountId",livemode,"providerBalanceTransactionId");
CREATE INDEX "refund_returns_organizationId_recognizedAt_idx" ON public.refund_returns ("organizationId","recognizedAt");

CREATE FUNCTION public.stuvin_guard_refund_return() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $function$
DECLARE original public.refunds; capture public.payments; invoice_currency TEXT;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='IMMUTABLE_REFUND_RETURN';
  END IF;
  IF NEW."recognizedAt" IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='REFUND_RETURN_RECOGNITION_IS_DATABASE_MANAGED';
  END IF;
  SELECT * INTO original FROM public.refunds
    WHERE id=NEW."refundId" AND "organizationId"=NEW."organizationId" FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='REFUND_RETURN_ORIGINAL_REQUIRED'; END IF;
  SELECT * INTO capture FROM public.payments
    WHERE id=original."paymentId" AND "organizationId"=NEW."organizationId";
  SELECT currency INTO invoice_currency FROM public.invoices
    WHERE id=capture."invoiceId" AND "organizationId"=NEW."organizationId";
  IF original.status <> 'SUCCEEDED' OR original."recognizedAt" IS NULL
    OR original.provider <> 'STRIPE' OR capture.provider <> 'STRIPE' OR capture.amount <= 0
    OR capture.id IS NULL OR invoice_currency IS NULL OR NEW.currency <> invoice_currency
    OR NEW.currency <> original.currency OR NEW.amount <> original.amount
    OR NEW."providerRefundId" IS DISTINCT FROM original."providerRefundId"
    OR NEW."providerAccountId" IS DISTINCT FROM original.metadata->>'stripeAccountId'
    OR NEW."providerAccountId" IS DISTINCT FROM capture.metadata->>'stripeAccountId'
    OR NEW.evidence->>'kind' IS DISTINCT FROM 'STRIPE_REFUND_RETURN_V1'
    OR NEW.evidence->>'paymentIntentId' IS DISTINCT FROM capture.metadata->>'providerPaymentIntentId'
    OR NEW.evidence->>'refundStatus' IS DISTINCT FROM 'failed'
    OR NEW.evidence->>'returnBalanceTransactionId' IS DISTINCT FROM NEW."providerBalanceTransactionId"
    OR NEW.evidence->>'originalBalanceTransactionId' IS DISTINCT FROM NEW."providerOriginalBalanceTransactionId" THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='REFUND_RETURN_BINDING_MISMATCH';
  END IF;
  NEW."recognizedAt" := pg_catalog.statement_timestamp() AT TIME ZONE 'UTC';
  IF NEW."recognizedAt" < original."recognizedAt" OR original."recognizedAt" < capture."receivedAt" THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='REFUND_RETURN_CLOCK_RECONCILIATION_REQUIRED';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER stuvin_refund_return_immutable
BEFORE INSERT OR UPDATE OR DELETE ON public.refund_returns
FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_refund_return();

ALTER TABLE public.refund_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refund_returns FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_refund_returns ON public.refund_returns FOR ALL TO stuvin_app
  USING ("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''))
  WITH CHECK ("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''));
REVOKE ALL ON public.refund_returns FROM PUBLIC,stuvin_app,stuvin_platform_admin;
GRANT SELECT,INSERT ON public.refund_returns TO stuvin_app,stuvin_platform_admin;
COMMIT;
