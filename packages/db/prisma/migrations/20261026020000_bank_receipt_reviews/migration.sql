-- STUVIN keeps conflicting delivery and settlement evidence separate from immutable received cash.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE public.bank_receipt_reviews (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "bankReceiptId" TEXT,
  "providerAccountId" TEXT NOT NULL,
  "accountVersion" TIMESTAMP(3) NOT NULL,
  "externalTransactionId" TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('DELIVERY_CONFLICT','LEGACY_PROOF_CONFLICT','SETTLEMENT_CONFLICT')),
  amount NUMERIC(19,4) NOT NULL CHECK (amount>0 AND amount=trunc(amount)),
  currency VARCHAR(3) NOT NULL CHECK (currency='VND'),
  "receivedAt" TIMESTAMP(3) NOT NULL,
  "bodyHash" VARCHAR(64) NOT NULL CHECK ("bodyHash" ~ '^[a-f0-9]{64}$'),
  "proofHash" VARCHAR(64) NOT NULL CHECK ("proofHash" ~ '^[a-f0-9]{64}$'),
  details JSONB NOT NULL CHECK (jsonb_typeof(details)='object'),
  "recordedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT bank_receipt_reviews_receipt_tenant_fk FOREIGN KEY ("bankReceiptId","organizationId") REFERENCES public.bank_receipts(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT bank_receipt_reviews_account_tenant_fk FOREIGN KEY ("providerAccountId","organizationId") REFERENCES public.payment_provider_accounts(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX "bank_receipt_reviews_id_organizationId_key" ON public.bank_receipt_reviews(id,"organizationId");
CREATE UNIQUE INDEX "bank_receipt_reviews_organizationId_proofHash_key" ON public.bank_receipt_reviews("organizationId","proofHash");
CREATE INDEX "bank_receipt_reviews_organizationId_externalTransactionId_idx" ON public.bank_receipt_reviews("organizationId","externalTransactionId");
CREATE INDEX "bank_receipt_reviews_bankReceiptId_organizationId_idx" ON public.bank_receipt_reviews("bankReceiptId","organizationId");
CREATE FUNCTION public.stuvin_guard_bank_receipt_review() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
DECLARE account public.payment_provider_accounts; receipt public.bank_receipts;
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='IMMUTABLE_BANK_RECEIPT_REVIEW'; END IF;
  IF NEW."recordedAt" IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_REVIEW_TIME_IS_DATABASE_MANAGED'; END IF;
  SELECT * INTO account FROM public.payment_provider_accounts WHERE id=NEW."providerAccountId" AND "organizationId"=NEW."organizationId" FOR SHARE;
  IF account.id IS NULL OR account.provider<>'SEPAY' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_REVIEW_ACCOUNT_MISMATCH'; END IF;
  IF NEW."bankReceiptId" IS NOT NULL THEN
    SELECT * INTO receipt FROM public.bank_receipts WHERE id=NEW."bankReceiptId" AND "organizationId"=NEW."organizationId";
    IF receipt.id IS NULL OR receipt."externalTransactionId"<>NEW."externalTransactionId" THEN
      RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_REVIEW_RECEIPT_MISMATCH';
    END IF;
  END IF;
  IF NEW.reason='SETTLEMENT_CONFLICT' THEN
    IF receipt.id IS NULL OR receipt."providerAccountId"<>NEW."providerAccountId"
      OR receipt."accountVersion"<>NEW."accountVersion" OR receipt.amount<>NEW.amount OR receipt.currency<>NEW.currency
      OR receipt."receivedAt"<>NEW."receivedAt" OR receipt."bodyHash"<>NEW."bodyHash" THEN
      RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_REVIEW_SETTLEMENT_BINDING_MISMATCH';
    END IF;
  ELSIF NOT account."isActive" OR account."updatedAt"<>NEW."accountVersion" THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_REVIEW_AUTHENTICATION_VERSION_CHANGED';
  END IF;
  NEW."recordedAt":=pg_catalog.statement_timestamp() AT TIME ZONE 'UTC';
  RETURN NEW;
END;
$function$;
CREATE TRIGGER stuvin_bank_receipt_review_immutable BEFORE INSERT OR UPDATE OR DELETE ON public.bank_receipt_reviews
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_bank_receipt_review();
ALTER TABLE public.bank_receipt_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_receipt_reviews FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_bank_receipt_reviews ON public.bank_receipt_reviews FOR ALL TO stuvin_app
  USING("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''))
  WITH CHECK("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''));
REVOKE ALL ON public.bank_receipt_reviews FROM PUBLIC,stuvin_app,stuvin_platform_admin;
GRANT SELECT,INSERT ON public.bank_receipt_reviews TO stuvin_app,stuvin_platform_admin;
COMMIT;
