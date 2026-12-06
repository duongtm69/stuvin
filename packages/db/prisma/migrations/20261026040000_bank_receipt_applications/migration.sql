-- STUVIN keeps received bank cash separate from each immutable application to invoice debt.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE public.bank_receipt_applications (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "receiptId" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL UNIQUE,
  "customerProfileId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "commandKey" VARCHAR(100) NOT NULL CHECK ("commandKey" ~ '^[A-Za-z0-9_-]{16,100}$'),
  "intentHash" VARCHAR(64) NOT NULL CHECK ("intentHash" ~ '^[a-f0-9]{64}$'),
  "receiptProofHash" VARCHAR(64) NOT NULL CHECK ("receiptProofHash" ~ '^[a-f0-9]{64}$'),
  amount NUMERIC(19,4) NOT NULL CHECK (amount>0 AND amount=trunc(amount)),
  currency VARCHAR(3) NOT NULL CHECK (currency='VND'),
  "invoiceBalanceBefore" NUMERIC(19,4) NOT NULL CHECK ("invoiceBalanceBefore">0 AND "invoiceBalanceBefore"=trunc("invoiceBalanceBefore")),
  "invoiceBalanceAfter" NUMERIC(19,4) NOT NULL CHECK ("invoiceBalanceAfter">=0 AND "invoiceBalanceBefore"-"invoiceBalanceAfter"=amount),
  "receiptBalanceAfter" NUMERIC(19,4) NOT NULL CHECK ("receiptBalanceAfter">=0),
  note VARCHAR(1000) NOT NULL CHECK (length(btrim(note))>=5),
  result JSONB NOT NULL CHECK (jsonb_typeof(result)='object'),
  "recordedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT bank_application_receipt_tenant_fk FOREIGN KEY ("receiptId","organizationId") REFERENCES public.bank_receipts(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT bank_application_invoice_tenant_fk FOREIGN KEY ("invoiceId","organizationId") REFERENCES public.invoices(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT bank_application_payment_tenant_fk FOREIGN KEY ("paymentId","organizationId") REFERENCES public.payments(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT bank_application_customer_tenant_fk FOREIGN KEY ("customerProfileId","organizationId") REFERENCES public.customer_profiles(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX "bank_receipt_applications_id_organizationId_key" ON public.bank_receipt_applications(id,"organizationId");
CREATE UNIQUE INDEX bank_receipt_application_command_key ON public.bank_receipt_applications("organizationId","commandKey");
CREATE INDEX "bank_application_receipt_history_idx" ON public.bank_receipt_applications("receiptId","organizationId","recordedAt");
CREATE INDEX "bank_application_invoice_idx" ON public.bank_receipt_applications("invoiceId","organizationId");
CREATE INDEX "bank_application_customer_idx" ON public.bank_receipt_applications("customerProfileId","organizationId");
CREATE INDEX "bank_application_actor_idx" ON public.bank_receipt_applications("actorId");
CREATE FUNCTION public.stuvin_guard_bank_receipt_application() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
DECLARE receipt public.bank_receipts; fact public.payment_transactions; bill public.invoices; paid public.payments;
  applied NUMERIC; legacy NUMERIC; applications INTEGER; collected NUMERIC;
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='IMMUTABLE_BANK_RECEIPT_APPLICATION'; END IF;
  IF current_user<>'stuvin_app' OR NULLIF(current_setting('app.current_organization_id',true),'') IS DISTINCT FROM NEW."organizationId"
    OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper AND NOT rolbypassrls) THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='BANK_APPLICATION_TENANT_ROLE_REQUIRED'; END IF;
  IF NEW."recordedAt" IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_APPLICATION_TIME_IS_DATABASE_MANAGED'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.users u JOIN public.memberships m ON m."userId"=u.id
    WHERE u.id=NEW."actorId" AND u."disabledAt" IS NULL AND m."organizationId"=NEW."organizationId" AND m."deletedAt" IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_APPLICATION_ACTOR_UNAVAILABLE'; END IF;
  SELECT * INTO receipt FROM public.bank_receipts WHERE id=NEW."receiptId" AND "organizationId"=NEW."organizationId";
  IF receipt.id IS NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_APPLICATION_RECEIPT_UNAVAILABLE'; END IF;
  -- Immutable receipts intentionally have no UPDATE grant; serialize through the same ingress fence instead of widening it.
  PERFORM pg_advisory_xact_lock(hashtextextended('bank-ingress:SEPAY:'||receipt."externalTransactionId",0));
  SELECT * INTO fact FROM public.payment_transactions WHERE id=receipt."transactionId" AND "organizationId"=NEW."organizationId" FOR SHARE;
  SELECT * INTO bill FROM public.invoices WHERE id=NEW."invoiceId" AND "organizationId"=NEW."organizationId" FOR SHARE;
  SELECT * INTO paid FROM public.payments WHERE id=NEW."paymentId" AND "organizationId"=NEW."organizationId" FOR SHARE;
  IF receipt.id IS NULL OR fact.id IS NULL OR bill.id IS NULL OR paid.id IS NULL
    OR receipt.provider<>'SEPAY' OR receipt.currency<>NEW.currency OR receipt."proofHash"<>NEW."receiptProofHash"
    OR receipt.amount<>fact.amount OR receipt.currency<>fact.currency OR receipt.provider<>fact.provider
    OR receipt."externalTransactionId"<>fact."externalTransactionId" OR receipt."receivedAt"<>fact."receivedAt"
    OR fact."rawPayload"->>'transferType' IS DISTINCT FROM 'in'
    OR EXISTS(SELECT 1 FROM public.bank_receipt_reviews r WHERE r."organizationId"=NEW."organizationId" AND r."externalTransactionId"=receipt."externalTransactionId")
    OR bill.amount<=0 OR bill.amount<>trunc(bill.amount) OR bill.currency<>NEW.currency OR bill."customerProfileId" IS DISTINCT FROM NEW."customerProfileId" OR bill."sourceType"='POS_CHECKOUT'
    OR paid."invoiceId" IS DISTINCT FROM bill.id OR paid.provider<>'SEPAY' OR paid.amount<>NEW.amount OR paid.status<>'COMPLETED'
    OR paid."posOrderId" IS NOT NULL OR paid."receivedAt"<>receipt."receivedAt"
    OR paid.metadata->>'kind' IS DISTINCT FROM 'STUVIN_BANK_APPLICATION_V1'
    OR paid.metadata->>'applicationId' IS DISTINCT FROM NEW.id OR paid.metadata->>'receiptId' IS DISTINCT FROM receipt.id
    OR paid.metadata->>'receiptProofHash' IS DISTINCT FROM receipt."proofHash" OR paid.metadata->>'currency' IS DISTINCT FROM NEW.currency
    OR NOT EXISTS(SELECT 1 FROM public.customer_profiles c WHERE c.id=NEW."customerProfileId" AND c."organizationId"=NEW."organizationId"
      AND c."deletedAt" IS NULL AND c."archivedAt" IS NULL AND c.status='ACTIVE') THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_APPLICATION_BINDING_MISMATCH'; END IF;
  SELECT count(*)::int,COALESCE(sum(a.amount),0) INTO applications,applied FROM public.bank_receipt_applications a
    WHERE a."receiptId"=receipt.id AND a."organizationId"=NEW."organizationId";
  IF EXISTS(SELECT 1 FROM public.bank_receipt_applications a WHERE a."receiptId"=receipt.id AND a."organizationId"=NEW."organizationId"
    AND a."customerProfileId"<>NEW."customerProfileId") THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_APPLICATION_OWNER_CONFLICT'; END IF;
  IF paid."externalTransactionId" IS DISTINCT FROM (CASE WHEN applications=0 THEN receipt."externalTransactionId" ELSE 'bank-application:'||NEW.id END) THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_APPLICATION_PAYMENT_IDENTITY_MISMATCH'; END IF;
  SELECT COALESCE(sum(p.amount),0) INTO legacy FROM public.payments p
    WHERE p."organizationId"=NEW."organizationId" AND p.provider=receipt.provider AND p."externalTransactionId"=receipt."externalTransactionId"
      AND p.id<>NEW."paymentId" AND NOT EXISTS(SELECT 1 FROM public.bank_receipt_applications a WHERE a."paymentId"=p.id AND a."organizationId"=NEW."organizationId");
  IF legacy<0 OR applied+legacy+NEW.amount>receipt.amount OR NEW."receiptBalanceAfter"<>receipt.amount-applied-legacy-NEW.amount THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_APPLICATION_EXCEEDS_RECEIPT'; END IF;
  SELECT COALESCE(sum(p.amount),0) INTO collected FROM public.payments p WHERE p."organizationId"=NEW."organizationId" AND p."invoiceId"=bill.id;
  IF bill.amount-collected<>NEW."invoiceBalanceAfter" OR bill.status::text<>(CASE WHEN NEW."invoiceBalanceAfter"=0 THEN 'PAID' ELSE 'PENDING' END)
    OR EXISTS(SELECT 1 FROM public.payments p WHERE p."organizationId"=NEW."organizationId" AND p."invoiceId"=bill.id AND (p.amount<=0 OR p.amount<>trunc(p.amount) OR p.status<>'COMPLETED'
      OR (p.metadata->>'currency' IS NOT NULL AND p.metadata->>'currency'<>NEW.currency)))
    OR EXISTS(SELECT 1 FROM public.refunds r JOIN public.payments p ON p.id=r."paymentId" AND p."organizationId"=r."organizationId"
      WHERE r."organizationId"=NEW."organizationId" AND p."invoiceId"=bill.id AND r.status<>'FAILED') THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_APPLICATION_OBLIGATION_MISMATCH'; END IF;
  IF NEW.result->>'applicationId' IS DISTINCT FROM NEW.id OR NEW.result->>'receiptId' IS DISTINCT FROM receipt.id
    OR NEW.result->>'invoiceId' IS DISTINCT FROM bill.id OR NEW.result->>'paymentId' IS DISTINCT FROM paid.id
    OR NEW.result->>'currency' IS DISTINCT FROM NEW.currency OR jsonb_typeof(NEW.result->'amount') IS DISTINCT FROM 'string'
    OR (NEW.result->>'amount')::NUMERIC IS DISTINCT FROM NEW.amount
    OR jsonb_typeof(NEW.result->'receiptBalanceAfter') IS DISTINCT FROM 'string'
    OR jsonb_typeof(NEW.result->'invoiceBalanceAfter') IS DISTINCT FROM 'string'
    OR (NEW.result->>'receiptBalanceAfter')::NUMERIC IS DISTINCT FROM NEW."receiptBalanceAfter"
    OR (NEW.result->>'invoiceBalanceAfter')::NUMERIC IS DISTINCT FROM NEW."invoiceBalanceAfter" THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_APPLICATION_RESULT_MISMATCH'; END IF;
  NEW."recordedAt":=statement_timestamp() AT TIME ZONE 'UTC'; RETURN NEW;
END;
$function$;
CREATE TRIGGER stuvin_bank_receipt_application_immutable BEFORE INSERT OR UPDATE OR DELETE ON public.bank_receipt_applications
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_bank_receipt_application();
CREATE FUNCTION public.stuvin_guard_bank_application_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
BEGIN
  IF NEW.metadata->>'kind'='STUVIN_BANK_APPLICATION_V1' AND OLD.metadata->>'kind' IS DISTINCT FROM 'STUVIN_BANK_APPLICATION_V1' THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_APPLICATION_PAYMENT_MUST_BE_NEW'; END IF;
  IF TG_OP='UPDATE' AND (OLD.metadata->>'kind'='STUVIN_BANK_APPLICATION_V1'
    OR EXISTS(SELECT 1 FROM public.bank_receipt_applications a WHERE a."paymentId"=OLD.id AND a."organizationId"=OLD."organizationId"))
    AND (NEW."organizationId",NEW."invoiceId",NEW.amount,NEW.provider,NEW."externalTransactionId",NEW."receivedAt",NEW."posOrderId",NEW.metadata->'kind',NEW.metadata->'applicationId',NEW.metadata->'receiptId',NEW.metadata->'receiptProofHash',NEW.metadata->'currency')
      IS DISTINCT FROM (OLD."organizationId",OLD."invoiceId",OLD.amount,OLD.provider,OLD."externalTransactionId",OLD."receivedAt",OLD."posOrderId",OLD.metadata->'kind',OLD.metadata->'applicationId',OLD.metadata->'receiptId',OLD.metadata->'receiptProofHash',OLD.metadata->'currency') THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='IMMUTABLE_BANK_APPLICATION_PAYMENT_BINDING'; END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER stuvin_bank_application_payment_binding BEFORE UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_bank_application_payment();
CREATE FUNCTION public.stuvin_require_bank_payment_application() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
BEGIN
  IF NEW.metadata->>'kind'='STUVIN_BANK_APPLICATION_V1' AND NOT EXISTS(SELECT 1 FROM public.bank_receipt_applications a
    WHERE a.id=NEW.metadata->>'applicationId' AND a."paymentId"=NEW.id AND a."organizationId"=NEW."organizationId"
      AND a."receiptId"=NEW.metadata->>'receiptId') THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_APPLICATION_PAYMENT_JOURNAL_REQUIRED'; END IF;
  RETURN NEW;
END;
$function$;
CREATE CONSTRAINT TRIGGER stuvin_bank_application_payment_journal AFTER INSERT OR UPDATE ON public.payments
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_require_bank_payment_application();
ALTER TABLE public.bank_receipt_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_receipt_applications FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_bank_receipt_applications ON public.bank_receipt_applications FOR ALL TO stuvin_app
  USING("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''))
  WITH CHECK("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''));
REVOKE ALL ON public.bank_receipt_applications FROM PUBLIC,stuvin_app,stuvin_platform_admin;
GRANT SELECT,INSERT ON public.bank_receipt_applications TO stuvin_app;
GRANT SELECT ON public.bank_receipt_applications TO stuvin_platform_admin;
COMMIT;
