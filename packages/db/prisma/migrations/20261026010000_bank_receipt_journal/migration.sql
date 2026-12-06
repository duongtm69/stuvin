-- STUVIN records verified bank cash once, even before it can be applied to an invoice.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE UNIQUE INDEX "payment_transactions_id_organizationId_key" ON public.payment_transactions (id,"organizationId");
CREATE UNIQUE INDEX "payment_provider_accounts_id_organizationId_key" ON public.payment_provider_accounts (id,"organizationId");
CREATE TABLE public.bank_receipts (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "transactionId" TEXT NOT NULL UNIQUE,
  "providerAccountId" TEXT NOT NULL,
  provider public."PaymentProvider" NOT NULL CHECK (provider='SEPAY'),
  "externalTransactionId" TEXT NOT NULL,
  amount NUMERIC(19,4) NOT NULL CHECK (amount>0 AND amount=trunc(amount)),
  currency VARCHAR(3) NOT NULL CHECK (currency='VND'),
  "receivedAt" TIMESTAMP(3) NOT NULL,
  "accountVersion" TIMESTAMP(3) NOT NULL,
  "bodyHash" VARCHAR(64) NOT NULL CHECK ("bodyHash" ~ '^[a-f0-9]{64}$'),
  "proofHash" VARCHAR(64) NOT NULL CHECK ("proofHash" ~ '^[a-f0-9]{64}$'),
  "recordedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT bank_receipts_raw_tenant_fk FOREIGN KEY ("transactionId","organizationId") REFERENCES public.payment_transactions(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT bank_receipts_account_tenant_fk FOREIGN KEY ("providerAccountId","organizationId") REFERENCES public.payment_provider_accounts(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX "bank_receipts_id_organizationId_key" ON public.bank_receipts(id,"organizationId");
CREATE UNIQUE INDEX "bank_receipts_transactionId_organizationId_key" ON public.bank_receipts("transactionId","organizationId");
CREATE UNIQUE INDEX "bank_receipts_provider_externalTransactionId_key" ON public.bank_receipts(provider,"externalTransactionId");
CREATE INDEX "bank_receipts_organizationId_receivedAt_idx" ON public.bank_receipts("organizationId","receivedAt");
CREATE INDEX "bank_receipts_providerAccountId_organizationId_idx" ON public.bank_receipts("providerAccountId","organizationId");
CREATE FUNCTION public.stuvin_guard_bank_receipt() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
DECLARE fact public.payment_transactions; account public.payment_provider_accounts;
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='IMMUTABLE_BANK_RECEIPT'; END IF;
  IF NEW."recordedAt" IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_RECEIPT_RECOGNITION_IS_DATABASE_MANAGED'; END IF;
  SELECT * INTO fact FROM public.payment_transactions WHERE id=NEW."transactionId" AND "organizationId"=NEW."organizationId" FOR SHARE;
  SELECT * INTO account FROM public.payment_provider_accounts WHERE id=NEW."providerAccountId" AND "organizationId"=NEW."organizationId" FOR SHARE;
  IF fact.id IS NULL OR account.id IS NULL OR account.provider<>'SEPAY' OR NOT account."isActive"
    OR account."updatedAt" IS DISTINCT FROM NEW."accountVersion"
    OR fact.provider<>'SEPAY' OR fact."externalTransactionId"<>NEW."externalTransactionId"
    OR fact.amount<>NEW.amount OR fact.currency<>NEW.currency OR fact."receivedAt"<>NEW."receivedAt"
    OR COALESCE(fact."rawPayload"->>'transferType','')<>'in'
    OR COALESCE(fact."rawPayload"->>'accountNumber',fact."rawPayload"->>'bankAccountNumber','') IS DISTINCT FROM account."bankAccount" THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_RECEIPT_BINDING_MISMATCH';
  END IF;
  NEW."recordedAt":=pg_catalog.statement_timestamp() AT TIME ZONE 'UTC';
  RETURN NEW;
END;
$function$;
CREATE TRIGGER stuvin_bank_receipt_immutable BEFORE INSERT OR UPDATE OR DELETE ON public.bank_receipts
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_bank_receipt();
CREATE FUNCTION public.stuvin_guard_bank_receipt_raw() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
BEGIN
  IF EXISTS(SELECT 1 FROM public.bank_receipts b WHERE b."transactionId"=OLD.id AND b."organizationId"=OLD."organizationId")
    AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='IMMUTABLE_AUTHENTICATED_BANK_FACT'; END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER stuvin_bank_receipt_raw_immutable BEFORE UPDATE ON public.payment_transactions
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_bank_receipt_raw();
ALTER TABLE public.bank_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_bank_receipts ON public.bank_receipts FOR ALL TO stuvin_app
  USING("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''))
  WITH CHECK("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''));
REVOKE ALL ON public.bank_receipts FROM PUBLIC,stuvin_app,stuvin_platform_admin;
GRANT SELECT,INSERT ON public.bank_receipts TO stuvin_app,stuvin_platform_admin;
COMMIT;
