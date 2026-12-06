BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE UNIQUE INDEX "enrollments_id_organizationId_key" ON enrollments(id, "organizationId");
CREATE UNIQUE INDEX "customer_relationships_id_organizationId_key" ON customer_relationships(id, "organizationId");

CREATE TABLE enrollment_billing_agreements (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "enrollmentId" TEXT NOT NULL,
  "studentCustomerProfileId" TEXT NOT NULL,
  "payerCustomerProfileId" TEXT NOT NULL,
  "financialRelationshipId" TEXT,
  "invoiceId" TEXT NOT NULL,
  amount DECIMAL(19,4) NOT NULL,
  currency VARCHAR(3) NOT NULL,
  "pricingSourceType" VARCHAR(50) NOT NULL,
  "pricingSourceId" TEXT NOT NULL,
  "dueAt" TIMESTAMP(3),
  "recordedByUserId" TEXT NOT NULL,
  "confirmationSource" VARCHAR(30) NOT NULL DEFAULT 'STAFF_RECORDED',
  "confirmationNote" VARCHAR(2000) NOT NULL,
  "schemaVersion" INTEGER NOT NULL DEFAULT 1,
  snapshot JSONB NOT NULL,
  "quoteHash" VARCHAR(64) NOT NULL,
  "intentHash" VARCHAR(64) NOT NULL,
  "commandKey" VARCHAR(100) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT enrollment_billing_organization_fkey FOREIGN KEY ("organizationId") REFERENCES organizations(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT enrollment_billing_enrollment_fkey FOREIGN KEY ("enrollmentId","organizationId") REFERENCES enrollments(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT enrollment_billing_student_fkey FOREIGN KEY ("studentCustomerProfileId","organizationId") REFERENCES customer_profiles(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT enrollment_billing_payer_fkey FOREIGN KEY ("payerCustomerProfileId","organizationId") REFERENCES customer_profiles(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT enrollment_billing_relationship_fkey FOREIGN KEY ("financialRelationshipId","organizationId") REFERENCES customer_relationships(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT enrollment_billing_invoice_fkey FOREIGN KEY ("invoiceId","organizationId") REFERENCES invoices(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT enrollment_billing_actor_fkey FOREIGN KEY ("recordedByUserId") REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT enrollment_billing_fields CHECK (
    amount > 0 AND currency ~ '^[A-Z]{3}$'
    AND amount = round(amount, CASE
      WHEN currency IN ('BIF','CLP','DJF','GNF','JPY','KMF','KRW','MGA','PYG','RWF','UGX','VND','VUV','XAF','XOF','XPF') THEN 0
      WHEN currency IN ('BHD','JOD','KWD','OMR','TND') THEN 3
      ELSE 2 END)
    AND length(btrim("pricingSourceType")) > 0 AND length(btrim("pricingSourceId")) > 0
    AND "confirmationSource" = 'STAFF_RECORDED' AND "schemaVersion" = 1
    AND length(btrim("confirmationNote")) BETWEEN 10 AND 2000
    AND "quoteHash" ~ '^[a-f0-9]{64}$' AND "intentHash" ~ '^[a-f0-9]{64}$'
    AND "commandKey" ~ '^[A-Za-z0-9_-]{16,100}$'
    AND jsonb_typeof(snapshot) = 'object'
    AND (("payerCustomerProfileId" = "studentCustomerProfileId" AND "financialRelationshipId" IS NULL)
      OR ("payerCustomerProfileId" <> "studentCustomerProfileId" AND "financialRelationshipId" IS NOT NULL))
  ),
  CONSTRAINT enrollment_billing_snapshot CHECK ((
    snapshot ?& ARRAY['schemaVersion','confirmationSource','organizationId','actorId','enrollmentId','studentCustomerProfileId','payerCustomerProfileId','financialRelationshipId','amount','currency','pricingSourceType','pricingSourceId','confirmationNote','dueAt']
    AND snapshot->>'schemaVersion' = '1'
    AND snapshot->>'confirmationSource' = "confirmationSource"
    AND snapshot->>'organizationId' = "organizationId"
    AND snapshot->>'actorId' = "recordedByUserId"
    AND snapshot->>'enrollmentId' = "enrollmentId"
    AND snapshot->>'studentCustomerProfileId' = "studentCustomerProfileId"
    AND snapshot->>'payerCustomerProfileId' = "payerCustomerProfileId"
    AND snapshot->>'financialRelationshipId' IS NOT DISTINCT FROM "financialRelationshipId"
    AND (snapshot->>'amount')::numeric = amount
    AND snapshot->>'currency' = currency
    AND snapshot->>'pricingSourceType' = "pricingSourceType"
    AND snapshot->>'pricingSourceId' = "pricingSourceId"
    AND snapshot->>'confirmationNote' = "confirmationNote"
    AND ((snapshot->>'dueAt')::timestamptz AT TIME ZONE 'UTC') IS NOT DISTINCT FROM "dueAt"
  ) IS TRUE)
);
CREATE UNIQUE INDEX "enrollment_billing_enrollment_key" ON enrollment_billing_agreements("enrollmentId","organizationId");
CREATE UNIQUE INDEX "enrollment_billing_invoice_key" ON enrollment_billing_agreements("invoiceId","organizationId");
CREATE UNIQUE INDEX "enrollment_billing_command_key" ON enrollment_billing_agreements("organizationId","commandKey");
CREATE INDEX "enrollment_billing_tenant_created_idx" ON enrollment_billing_agreements("organizationId","createdAt");
CREATE INDEX "enrollment_billing_student_idx" ON enrollment_billing_agreements("studentCustomerProfileId","organizationId");
CREATE INDEX "enrollment_billing_payer_idx" ON enrollment_billing_agreements("payerCustomerProfileId","organizationId");
CREATE INDEX "enrollment_billing_relationship_idx" ON enrollment_billing_agreements("financialRelationshipId","organizationId");
CREATE INDEX "enrollment_billing_actor_idx" ON enrollment_billing_agreements("recordedByUserId");

ALTER TABLE enrollment_billing_agreements ENABLE ROW LEVEL SECURITY;
ALTER TABLE enrollment_billing_agreements FORCE ROW LEVEL SECURITY;
CREATE POLICY enrollment_billing_tenant ON enrollment_billing_agreements FOR ALL TO stuvin_app
  USING ("organizationId" = current_setting('app.current_organization_id', true))
  WITH CHECK ("organizationId" = current_setting('app.current_organization_id', true));
REVOKE ALL ON enrollment_billing_agreements FROM PUBLIC, stuvin_app;
GRANT SELECT,INSERT ON enrollment_billing_agreements TO stuvin_app;
GRANT SELECT,INSERT,DELETE ON enrollment_billing_agreements TO stuvin_platform_admin;

CREATE FUNCTION enrollment_billing_validate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Recorded enrollment billing instructions are immutable' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM invoices i JOIN enrollments e ON e.id=NEW."enrollmentId" AND e."organizationId"=NEW."organizationId"
    JOIN class_schedules c ON c.id=e."classScheduleId" AND c."organizationId"=NEW."organizationId"
    JOIN customer_profiles s ON s.id=NEW."studentCustomerProfileId" AND s."organizationId"=NEW."organizationId"
    JOIN customer_profiles p ON p.id=NEW."payerCustomerProfileId" AND p."organizationId"=NEW."organizationId"
    WHERE i.id=NEW."invoiceId" AND i."organizationId"=NEW."organizationId"
      AND i."sourceType"='ENROLLMENT' AND i."sourceId"=e.id AND i."sourceKey"='enrollment:'||e.id||':activation'
      AND i."customerProfileId"=p.id AND i.amount=NEW.amount AND i.currency=NEW.currency
      AND i."pricingSourceType"=NEW."pricingSourceType" AND i."pricingSourceId"=NEW."pricingSourceId"
      AND i."dueAt" IS NOT DISTINCT FROM NEW."dueAt" AND i.status='PENDING' AND i."paidAt" IS NULL
      AND e."customerProfileId"=s.id AND e."deletedAt" IS NULL AND e."entitlementId" IS NULL
      AND e.status IN ('BOOKED','ACTIVE','ATTENDED','NO_SHOW','COMPLETED')
      AND e."enrollmentFeeAmountSnapshot"=NEW.amount AND e."enrollmentFeeCurrencySnapshot"=NEW.currency
      AND e."pricingSourceType"=NEW."pricingSourceType" AND e."pricingSourceId"=NEW."pricingSourceId"
      AND e."pricingSourceType"='CLASS_SCHEDULE' AND e."pricingSourceId"=c.id
      AND c."deletedAt" IS NULL AND c.status<>'CANCELLED' AND c."tuitionLedgerId" IS NULL
      AND NEW.snapshot->>'studentName'=s."fullName" AND NEW.snapshot->>'payerName'=p."fullName"
      AND NEW.snapshot->>'className'=c.name AND NEW.snapshot->>'classScheduleId'=c.id
      AND s."deletedAt" IS NULL AND s."archivedAt" IS NULL AND s.status='ACTIVE'
      AND p."deletedAt" IS NULL AND p."archivedAt" IS NULL AND p.status='ACTIVE'
  ) THEN
    RAISE EXCEPTION 'Billing instructions do not match their enrollment and invoice' USING ERRCODE = '23514';
  END IF;
  IF NEW."financialRelationshipId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM customer_relationships r WHERE r.id=NEW."financialRelationshipId" AND r."organizationId"=NEW."organizationId"
      AND r."customerId"=NEW."payerCustomerProfileId" AND r."relatedCustomerId"=NEW."studentCustomerProfileId"
      AND r."isFinancialContact" AND r.status='ACTIVE' AND r."deletedAt" IS NULL
      AND r."effectiveDate" <= CURRENT_TIMESTAMP AND (r."endDate" IS NULL OR r."endDate">CURRENT_TIMESTAMP)
  ) THEN
    RAISE EXCEPTION 'Billing payer requires a current financial relationship' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER enrollment_billing_validate BEFORE INSERT OR UPDATE ON enrollment_billing_agreements
  FOR EACH ROW EXECUTE FUNCTION enrollment_billing_validate();

CREATE FUNCTION enrollment_billing_invoice_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM enrollment_billing_agreements a WHERE a."invoiceId"=OLD.id AND a."organizationId"=OLD."organizationId")
    AND ROW(NEW.id,NEW."organizationId",NEW."customerProfileId",NEW."sourceType",NEW."sourceId",NEW."sourceKey",NEW.amount,NEW.currency,NEW."pricingSourceType",NEW."pricingSourceId",NEW."dueAt")
      IS DISTINCT FROM ROW(OLD.id,OLD."organizationId",OLD."customerProfileId",OLD."sourceType",OLD."sourceId",OLD."sourceKey",OLD.amount,OLD.currency,OLD."pricingSourceType",OLD."pricingSourceId",OLD."dueAt") THEN
    RAISE EXCEPTION 'Agreed invoice identity, payer and pricing are immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER enrollment_billing_invoice_immutable BEFORE UPDATE ON invoices
  FOR EACH ROW EXECUTE FUNCTION enrollment_billing_invoice_immutable();

CREATE FUNCTION enrollment_billing_enrollment_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM enrollment_billing_agreements a WHERE a."enrollmentId"=OLD.id AND a."organizationId"=OLD."organizationId")
    AND ROW(NEW.id,NEW."organizationId",NEW."customerProfileId",NEW."enrollmentFeeAmountSnapshot",NEW."enrollmentFeeCurrencySnapshot",NEW."pricingSourceType",NEW."pricingSourceId")
      IS DISTINCT FROM ROW(OLD.id,OLD."organizationId",OLD."customerProfileId",OLD."enrollmentFeeAmountSnapshot",OLD."enrollmentFeeCurrencySnapshot",OLD."pricingSourceType",OLD."pricingSourceId") THEN
    RAISE EXCEPTION 'Agreed enrollment identity and pricing are immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER enrollment_billing_enrollment_immutable BEFORE UPDATE ON enrollments
  FOR EACH ROW EXECUTE FUNCTION enrollment_billing_enrollment_immutable();
COMMIT;
