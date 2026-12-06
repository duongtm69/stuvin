BEGIN;

CREATE TABLE public.bank_application_cancellations (
  id TEXT NOT NULL PRIMARY KEY,
  "organizationId" TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "receiptId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "commandKey" VARCHAR(100) NOT NULL CHECK ("commandKey" ~ '^[A-Za-z0-9_-]{16,100}$'),
  "intentHash" VARCHAR(64) NOT NULL CHECK ("intentHash" ~ '^[a-f0-9]{64}$'),
  "cancellationHash" VARCHAR(64) NOT NULL CHECK ("cancellationHash" ~ '^[a-f0-9]{64}$'),
  reason VARCHAR(1000) NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 5 AND 1000),
  "recordedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT bank_app_cancel_id_org_key UNIQUE(id,"organizationId"),
  CONSTRAINT bank_application_cancel_command_key UNIQUE("organizationId","commandKey"),
  CONSTRAINT bank_app_cancel_receipt_tenant_fk FOREIGN KEY("receiptId","organizationId")
    REFERENCES public.bank_receipts(id,"organizationId") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX bank_app_cancel_receipt_history_idx ON public.bank_application_cancellations("receiptId","organizationId","recordedAt");
CREATE INDEX bank_app_cancel_actor_idx ON public.bank_application_cancellations("actorId");

CREATE FUNCTION public.stuvin_guard_bank_application_command_state() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='IMMUTABLE_BANK_APPLICATION_CANCELLATION'; END IF;
  IF current_user<>'stuvin_app' OR NULLIF(current_setting('app.current_organization_id',true),'') IS DISTINCT FROM NEW."organizationId"
    OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper AND NOT rolbypassrls) THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='BANK_APPLICATION_TENANT_ROLE_REQUIRED'; END IF;
  IF current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_APPLICATION_READ_COMMITTED_REQUIRED'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('bank-application-command:'||NEW."organizationId"||':'||NEW."commandKey",0));
  IF TG_TABLE_NAME='bank_application_cancellations' THEN
    IF NEW."recordedAt" IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_APPLICATION_CANCELLATION_TIME_IS_DATABASE_MANAGED'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.users u JOIN public.memberships m ON m."userId"=u.id
      WHERE u.id=NEW."actorId" AND u."disabledAt" IS NULL AND m."organizationId"=NEW."organizationId" AND m."deletedAt" IS NULL) THEN
      RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_APPLICATION_ACTOR_UNAVAILABLE'; END IF;
    IF EXISTS(SELECT 1 FROM public.bank_receipt_applications a WHERE a."organizationId"=NEW."organizationId" AND a."commandKey"=NEW."commandKey") THEN
      RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_APPLICATION_ALREADY_COMMITTED'; END IF;
    NEW."recordedAt":=statement_timestamp() AT TIME ZONE 'UTC';
  ELSIF TG_TABLE_NAME='bank_receipt_applications' THEN
    IF EXISTS(SELECT 1 FROM public.bank_application_cancellations c WHERE c."organizationId"=NEW."organizationId" AND c."commandKey"=NEW."commandKey") THEN
      RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_APPLICATION_COMMAND_CANCELLED'; END IF;
  ELSE RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_APPLICATION_COMMAND_INVALID_TABLE';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER stuvin_bank_application_cancellation_immutable BEFORE INSERT OR UPDATE OR DELETE ON public.bank_application_cancellations
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_bank_application_command_state();
CREATE TRIGGER stuvin_bank_application_command_state BEFORE INSERT ON public.bank_receipt_applications
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_bank_application_command_state();

ALTER TABLE public.bank_application_cancellations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_application_cancellations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_bank_application_cancellations ON public.bank_application_cancellations
  FOR ALL TO stuvin_app USING ("organizationId"=current_setting('app.current_organization_id',true))
  WITH CHECK ("organizationId"=current_setting('app.current_organization_id',true));
CREATE POLICY platform_admin_bank_application_cancellations ON public.bank_application_cancellations FOR ALL TO stuvin_platform_admin
  USING (true) WITH CHECK (true);
REVOKE ALL ON public.bank_application_cancellations FROM PUBLIC,stuvin_app,stuvin_platform_admin;
GRANT SELECT,INSERT ON public.bank_application_cancellations TO stuvin_app;
GRANT SELECT ON public.bank_application_cancellations TO stuvin_platform_admin;
COMMIT;
