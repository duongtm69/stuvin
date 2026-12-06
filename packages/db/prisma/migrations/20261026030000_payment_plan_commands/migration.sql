-- STUVIN preserves financial command identity independently of mutable plan state and audit retention.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE UNIQUE INDEX payment_plans_id_tenant_key ON public.payment_plans(id,"organizationId");
CREATE UNIQUE INDEX payments_id_tenant_key ON public.payments(id,"organizationId");
CREATE TABLE public.payment_plan_commands (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "actorId" TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "commandKey" VARCHAR(100) NOT NULL CHECK ("commandKey" ~ '^[A-Za-z0-9_-]{16,100}$'),
  "intentHash" VARCHAR(64) NOT NULL CHECK ("intentHash" ~ '^[a-f0-9]{64}$'),
  operation VARCHAR(10) NOT NULL CHECK (operation IN ('CREATE','ACTIVATE','CANCEL','ALLOCATE')),
  "planId" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "expectedVersion" INTEGER NOT NULL CHECK ("expectedVersion">=0),
  version INTEGER NOT NULL CHECK (version="expectedVersion"+1),
  status VARCHAR(16) NOT NULL CHECK (status IN ('DRAFT','ACTIVE','COMPLETED','DEFAULTED','CANCELLED')),
  "paymentId" TEXT,
  amount NUMERIC(19,4),
  currency VARCHAR(3),
  result JSONB NOT NULL CHECK (jsonb_typeof(result)='object'),
  "recordedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT payment_plan_command_plan_tenant_fk FOREIGN KEY ("planId","organizationId") REFERENCES public.payment_plans(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT payment_plan_command_invoice_tenant_fk FOREIGN KEY ("invoiceId","organizationId") REFERENCES public.invoices(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT payment_plan_command_payment_tenant_fk FOREIGN KEY ("paymentId","organizationId") REFERENCES public.payments(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT payment_plan_command_money CHECK (CASE WHEN operation='ALLOCATE' THEN "paymentId" IS NOT NULL AND amount IS NOT NULL AND amount>0 AND currency IS NOT NULL AND currency ~ '^[A-Z]{3}$' ELSE "paymentId" IS NULL AND amount IS NULL AND currency IS NULL END)
);
CREATE UNIQUE INDEX payment_plan_command_key ON public.payment_plan_commands("organizationId","commandKey");
CREATE UNIQUE INDEX payment_plan_command_version_key ON public.payment_plan_commands("planId","organizationId",version);
CREATE INDEX "payment_plan_commands_invoiceId_organizationId_idx" ON public.payment_plan_commands("invoiceId","organizationId");
CREATE INDEX "payment_plan_commands_actorId_idx" ON public.payment_plan_commands("actorId");
CREATE FUNCTION public.stuvin_guard_payment_plan_command() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
DECLARE plan public.payment_plans; bill public.invoices; paid public.payments; allocated NUMERIC;
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='IMMUTABLE_PAYMENT_PLAN_COMMAND'; END IF;
  IF current_user<>'stuvin_app' OR NULLIF(current_setting('app.current_organization_id',true),'') IS DISTINCT FROM NEW."organizationId"
    OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper AND NOT rolbypassrls) THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='PAYMENT_PLAN_COMMAND_TENANT_ROLE_REQUIRED';
  END IF;
  IF NEW."recordedAt" IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='PAYMENT_PLAN_COMMAND_TIME_IS_DATABASE_MANAGED'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.users u JOIN public.memberships m ON m."userId"=u.id
    WHERE u.id=NEW."actorId" AND u."disabledAt" IS NULL AND m."organizationId"=NEW."organizationId" AND m."deletedAt" IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='PAYMENT_PLAN_COMMAND_ACTOR_UNAVAILABLE';
  END IF;
  SELECT * INTO bill FROM public.invoices WHERE id=NEW."invoiceId" AND "organizationId"=NEW."organizationId" FOR SHARE;
  SELECT * INTO plan FROM public.payment_plans WHERE id=NEW."planId" AND "organizationId"=NEW."organizationId" FOR SHARE;
  IF bill.id IS NULL OR plan.id IS NULL OR plan."invoiceId"<>bill.id OR plan.version<>NEW.version OR plan.status::text<>NEW.status
    OR NEW.result->>'id' IS DISTINCT FROM NEW."planId" OR NEW.result->>'invoiceId' IS DISTINCT FROM NEW."invoiceId"
    OR NEW.result->>'status' IS DISTINCT FROM NEW.status OR NEW.result->>'version' IS DISTINCT FROM NEW.version::text
    OR NEW.result->>'operation' IS DISTINCT FROM NEW.operation THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='PAYMENT_PLAN_COMMAND_RESULT_MISMATCH';
  END IF;
  IF (NEW.operation='CREATE' AND (NEW."expectedVersion"<>0 OR NEW.status<>'DRAFT'))
    OR (NEW.operation<>'CREATE' AND NEW."expectedVersion"<1)
    OR (NEW.operation='ACTIVATE' AND NEW.status<>'ACTIVE') OR (NEW.operation='CANCEL' AND NEW.status<>'CANCELLED') THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='PAYMENT_PLAN_COMMAND_OPERATION_MISMATCH';
  END IF;
  IF NEW.operation='ALLOCATE' THEN
    SELECT * INTO paid FROM public.payments WHERE id=NEW."paymentId" AND "organizationId"=NEW."organizationId" FOR SHARE;
    SELECT sum(a.amount) INTO allocated FROM public.payment_allocations a JOIN public.payment_plan_installments i ON i.id=a."installmentId" AND i."organizationId"=a."organizationId"
      WHERE a."organizationId"=NEW."organizationId" AND a."invoiceId"=NEW."invoiceId" AND a."paymentId"=NEW."paymentId" AND i."planId"=NEW."planId"
        AND starts_with(a."idempotencyKey",'plan-command:'||NEW.id||':');
    IF paid.id IS NULL OR paid."invoiceId" IS DISTINCT FROM bill.id OR paid.status<>'COMPLETED' OR bill.currency<>NEW.currency OR allocated IS DISTINCT FROM NEW.amount
      OR NEW.result->>'paymentId' IS DISTINCT FROM NEW."paymentId" OR (NEW.result->>'allocatedAmount')::NUMERIC IS DISTINCT FROM NEW.amount THEN
      RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='PAYMENT_PLAN_COMMAND_ALLOCATION_MISMATCH';
    END IF;
  END IF;
  NEW."recordedAt":=statement_timestamp() AT TIME ZONE 'UTC';
  RETURN NEW;
END;
$function$;
CREATE TRIGGER stuvin_payment_plan_command_immutable BEFORE INSERT OR UPDATE OR DELETE ON public.payment_plan_commands
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_payment_plan_command();
ALTER TABLE public.payment_plan_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_plan_commands FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_payment_plan_commands ON public.payment_plan_commands FOR ALL TO stuvin_app
  USING("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''))
  WITH CHECK("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''));
REVOKE ALL ON public.payment_plan_commands FROM PUBLIC,stuvin_app,stuvin_platform_admin;
GRANT SELECT,INSERT ON public.payment_plan_commands TO stuvin_app;
GRANT SELECT ON public.payment_plan_commands TO stuvin_platform_admin;
COMMIT;
