BEGIN;

CREATE TYPE "ClassCheckoutReviewStatus" AS ENUM ('OPEN','RESOLVED');
CREATE TYPE "ClassCheckoutReviewOutcome" AS ENUM ('COMPLETED','REVIEW_REQUIRED');
CREATE UNIQUE INDEX checkout_session_tenant_key ON public.online_checkout_sessions(id,"organizationId");

CREATE TABLE public.class_checkout_review_cases (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "checkoutSessionId" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  status "ClassCheckoutReviewStatus" NOT NULL DEFAULT 'OPEN',
  "initialReason" VARCHAR(100) NOT NULL,
  reason VARCHAR(100) NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  "resolvedByUserId" TEXT,
  "enrollmentId" TEXT,
  CONSTRAINT class_review_organization_fkey FOREIGN KEY ("organizationId") REFERENCES public.organizations(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT class_review_checkout_tenant_fkey FOREIGN KEY ("checkoutSessionId","organizationId") REFERENCES public.online_checkout_sessions(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT class_review_invoice_tenant_fkey FOREIGN KEY ("invoiceId","organizationId") REFERENCES public.invoices(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT class_review_resolution_actor_fkey FOREIGN KEY ("resolvedByUserId") REFERENCES public.users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT class_review_enrollment_tenant_fkey FOREIGN KEY ("enrollmentId","organizationId") REFERENCES public.enrollments(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT class_review_version_positive CHECK (version > 0),
  CONSTRAINT class_review_reason_codes CHECK (reason ~ '^[A-Z][A-Z0-9_]{1,99}$' AND "initialReason" ~ '^[A-Z][A-Z0-9_]{1,99}$'),
  CONSTRAINT class_review_resolution_shape CHECK (
    (status='OPEN' AND "resolvedAt" IS NULL AND "resolvedByUserId" IS NULL AND "enrollmentId" IS NULL)
    OR (status='RESOLVED' AND "resolvedAt" IS NOT NULL AND "resolvedByUserId" IS NOT NULL AND "enrollmentId" IS NOT NULL)
  )
);
CREATE UNIQUE INDEX class_review_case_tenant_key ON public.class_checkout_review_cases(id,"organizationId");
CREATE UNIQUE INDEX class_review_checkout_key ON public.class_checkout_review_cases("organizationId","checkoutSessionId");
CREATE INDEX class_review_queue_idx ON public.class_checkout_review_cases("organizationId",status,"openedAt",id);
CREATE INDEX class_review_invoice_idx ON public.class_checkout_review_cases("invoiceId","organizationId");

CREATE TABLE public.class_checkout_review_commands (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "caseId" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "commandKey" VARCHAR(100) NOT NULL,
  "requestHash" VARCHAR(64) NOT NULL,
  "expectedVersion" INTEGER NOT NULL,
  "resultVersion" INTEGER NOT NULL,
  note VARCHAR(2000) NOT NULL,
  outcome "ClassCheckoutReviewOutcome" NOT NULL,
  reason VARCHAR(100),
  "enrollmentId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT class_review_command_case_fkey FOREIGN KEY ("caseId","organizationId") REFERENCES public.class_checkout_review_cases(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT class_review_command_actor_fkey FOREIGN KEY ("actorUserId") REFERENCES public.users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT class_review_command_enrollment_fkey FOREIGN KEY ("enrollmentId","organizationId") REFERENCES public.enrollments(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT class_review_command_intent CHECK (length(btrim("commandKey"))>0 AND "requestHash" ~ '^[0-9a-f]{64}$' AND length(btrim(note)) BETWEEN 5 AND 2000),
  CONSTRAINT class_review_command_version CHECK ("expectedVersion">0 AND "resultVersion"="expectedVersion"+1),
  CONSTRAINT class_review_command_result CHECK (
    (outcome='COMPLETED' AND "enrollmentId" IS NOT NULL AND reason IS NULL)
    OR (outcome='REVIEW_REQUIRED' AND "enrollmentId" IS NULL AND reason ~ '^[A-Z][A-Z0-9_]{1,99}$' AND reason IS NOT NULL)
  )
);
CREATE UNIQUE INDEX class_review_command_key ON public.class_checkout_review_commands("organizationId","commandKey");
CREATE UNIQUE INDEX class_review_command_version_key ON public.class_checkout_review_commands("caseId","organizationId","expectedVersion");
CREATE INDEX class_review_command_history_idx ON public.class_checkout_review_commands("organizationId","caseId","createdAt");

CREATE FUNCTION public.class_review_case_binding() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.version<>1 OR NEW.status<>'OPEN' OR NEW.reason<>NEW."initialReason" THEN
      RAISE EXCEPTION 'Class review must open at its original version and reason' USING ERRCODE='23514';
    END IF;
  ELSE
    IF ROW(NEW.id,NEW."organizationId",NEW."checkoutSessionId",NEW."invoiceId",NEW."initialReason",NEW."openedAt")
      IS DISTINCT FROM ROW(OLD.id,OLD."organizationId",OLD."checkoutSessionId",OLD."invoiceId",OLD."initialReason",OLD."openedAt") THEN
      RAISE EXCEPTION 'Class review obligation binding is immutable' USING ERRCODE='23514';
    END IF;
    IF NEW.version<>OLD.version+1 THEN
      RAISE EXCEPTION 'Class review version must advance by one' USING ERRCODE='23514';
    END IF;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.online_checkout_sessions c WHERE c.id=NEW."checkoutSessionId" AND c."organizationId"=NEW."organizationId" AND c."invoiceId"=NEW."invoiceId" AND c."sessionType"='CLASS_ENROLLMENT') THEN
    RAISE EXCEPTION 'Class review checkout and invoice binding does not match' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER class_review_case_binding BEFORE INSERT OR UPDATE ON public.class_checkout_review_cases
  FOR EACH ROW EXECUTE FUNCTION public.class_review_case_binding();

CREATE FUNCTION public.class_review_command_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Class review command evidence is immutable' USING ERRCODE='23514';
END $$;
CREATE TRIGGER class_review_command_immutable BEFORE UPDATE ON public.class_checkout_review_commands
  FOR EACH ROW EXECUTE FUNCTION public.class_review_command_immutable();

-- Case state and operator evidence must commit together, including failed retries.
CREATE FUNCTION public.class_review_case_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.class_checkout_review_commands c
    WHERE c."caseId"=NEW.id AND c."organizationId"=NEW."organizationId" AND c."resultVersion"=NEW.version
      AND ((NEW.status='OPEN' AND c.outcome='REVIEW_REQUIRED' AND c.reason=NEW.reason)
        OR (NEW.status='RESOLVED' AND c.outcome='COMPLETED' AND c."enrollmentId"=NEW."enrollmentId" AND c."actorUserId"=NEW."resolvedByUserId"))) THEN
    RAISE EXCEPTION 'Class review transition requires committed operator evidence' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER class_review_case_evidence AFTER UPDATE ON public.class_checkout_review_cases
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.class_review_case_evidence();

CREATE FUNCTION public.class_review_command_consistent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.class_checkout_review_cases c
    WHERE c.id=NEW."caseId" AND c."organizationId"=NEW."organizationId" AND c.version=NEW."resultVersion"
      AND ((c.status='OPEN' AND NEW.outcome='REVIEW_REQUIRED' AND c.reason=NEW.reason)
        OR (c.status='RESOLVED' AND NEW.outcome='COMPLETED' AND c."enrollmentId"=NEW."enrollmentId" AND c."resolvedByUserId"=NEW."actorUserId"))) THEN
    RAISE EXCEPTION 'Class review command does not match committed case version' USING ERRCODE='23514';
  END IF;
  IF NEW.outcome='COMPLETED' AND NOT EXISTS(
    SELECT 1 FROM public.class_checkout_review_cases r
    JOIN public.online_checkout_sessions c ON c.id=r."checkoutSessionId" AND c."organizationId"=r."organizationId"
    JOIN public.invoices i ON i.id=r."invoiceId" AND i."organizationId"=r."organizationId"
    JOIN public.enrollments e ON e.id=NEW."enrollmentId" AND e."organizationId"=r."organizationId"
    WHERE r.id=NEW."caseId" AND r."organizationId"=NEW."organizationId"
      AND c.status='COMPLETED' AND i.status='PAID' AND i."paidAt" IS NOT NULL AND i.amount>0 AND i."sourceId"=e.id
      AND e."customerProfileId"=c."customerProfileId" AND e."classSessionId"=c."classSessionId" AND e."classScheduleId"=c."classScheduleId"
      AND e."deletedAt" IS NULL AND e.status IN ('BOOKED','ACTIVE','ATTENDED')
      AND e."enrollmentFeeAmountSnapshot"=i.amount AND e."enrollmentFeeCurrencySnapshot"=i.currency
  ) THEN
    RAISE EXCEPTION 'Class review completion requires the actual settled enrollment binding' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER class_review_command_consistent AFTER INSERT ON public.class_checkout_review_commands
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.class_review_command_consistent();

ALTER TABLE public.class_checkout_review_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_checkout_review_cases FORCE ROW LEVEL SECURITY;
ALTER TABLE public.class_checkout_review_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_checkout_review_commands FORCE ROW LEVEL SECURITY;
DO $$
DECLARE t TEXT;
BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='stuvin_app') THEN
    FOREACH t IN ARRAY ARRAY['class_checkout_review_cases','class_checkout_review_commands'] LOOP
      EXECUTE format($policy$CREATE POLICY %I ON public.%I FOR ALL TO stuvin_app USING ("organizationId"=NULLIF(current_setting('app.current_organization_id',true),'')) WITH CHECK ("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''))$policy$,'tenant_isolation_'||t,t);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC,stuvin_app',t);
      EXECUTE format('GRANT SELECT,INSERT ON TABLE public.%I TO stuvin_app',t);
    END LOOP;
    GRANT UPDATE ON public.class_checkout_review_cases TO stuvin_app;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='stuvin_platform_admin') THEN
    REVOKE ALL ON public.class_checkout_review_commands FROM stuvin_platform_admin;
    GRANT SELECT,INSERT,DELETE ON public.class_checkout_review_commands TO stuvin_platform_admin;
    REVOKE ALL ON public.class_checkout_review_cases FROM stuvin_platform_admin;
    GRANT SELECT,INSERT,UPDATE,DELETE ON public.class_checkout_review_cases TO stuvin_platform_admin;
  END IF;
END $$;
COMMIT;
