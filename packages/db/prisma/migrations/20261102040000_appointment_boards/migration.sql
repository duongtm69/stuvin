-- STUVIN: tenant boards and durable commands are separate from mutable organization settings.
BEGIN;
SET LOCAL lock_timeout='5s';

CREATE TABLE public.appointment_boards (
 "organizationId" TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
 id TEXT NOT NULL CHECK(id ~ '^[A-Za-z0-9_-]{1,200}$'),
 name VARCHAR(100) NOT NULL CHECK(length(btrim(name))>0 AND name=btrim(name) AND name !~ '[[:cntrl:]]'),
 "slotInterval" INTEGER NOT NULL CHECK("slotInterval" BETWEEN 15 AND 240),
 color VARCHAR(7) NOT NULL CHECK(color ~ '^#[0-9A-F]{6}$'),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 source VARCHAR(30) NOT NULL DEFAULT 'STUDIO' CHECK(source IN ('STUDIO','LEGACY_SETTINGS')),
 "lastCommandKey" TEXT, "lastActorUserId" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT now(), "deletedAt" TIMESTAMP(3), "deletedBy" TEXT,
 PRIMARY KEY("organizationId",id),
 CHECK(("lastCommandKey" IS NULL)=("lastActorUserId" IS NULL))
);
CREATE INDEX appointment_boards_visible_idx ON public.appointment_boards("organizationId","deletedAt",name);
CREATE TABLE public.appointment_board_services (
 "organizationId" TEXT NOT NULL, "boardId" TEXT NOT NULL, "offeringId" TEXT NOT NULL,
 PRIMARY KEY("organizationId","boardId","offeringId"),
 FOREIGN KEY("organizationId","boardId") REFERENCES public.appointment_boards("organizationId",id) ON DELETE RESTRICT,
 FOREIGN KEY("organizationId","offeringId") REFERENCES public.offerings("organizationId",id) ON DELETE RESTRICT
);
CREATE INDEX appointment_board_services_offering_idx ON public.appointment_board_services("organizationId","offeringId");
CREATE TABLE public.appointment_board_commands (
 "organizationId" TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
 "actorUserId" TEXT NOT NULL, "commandKey" TEXT NOT NULL CHECK("commandKey" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
 "actorSessionId" TEXT NOT NULL, "boardId" TEXT NOT NULL,
 operation VARCHAR(10) NOT NULL CHECK(operation IN ('CREATE','UPDATE','DELETE')),
 state VARCHAR(10) NOT NULL CHECK(state IN ('APPLIED','CLOSED')),
 intent JSONB NOT NULL, "intentHash" VARCHAR(64) NOT NULL CHECK("intentHash" ~ '^[0-9a-f]{64}$'), result JSONB NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT now(),
 PRIMARY KEY("organizationId","actorUserId","commandKey"),
 CHECK((state='APPLIED' AND jsonb_typeof(result)='object') OR (state='CLOSED' AND result='null'::JSONB))
);
CREATE INDEX appointment_board_commands_board_idx ON public.appointment_board_commands("organizationId","boardId","createdAt");

-- Import only actual stored boards. A malformed/foreign assignment stops the upgrade for review.
-- Original settings and descriptions remain byte-for-byte untouched.
DO $legacy$
DECLARE org RECORD; item JSONB; service JSONB; board_id TEXT; ids TEXT[];
BEGIN
 FOR org IN SELECT id,settings FROM public.organizations WHERE settings ? 'appointmentBoards' LOOP
  IF org.settings->'appointmentBoards'='null'::JSONB THEN CONTINUE; END IF;
  IF jsonb_typeof(org.settings->'appointmentBoards') IS DISTINCT FROM 'array' THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_LEGACY_REVIEW_REQUIRED:'||org.id; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(org.settings->'appointmentBoards') LOOP
   IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR (item-ARRAY['id','name','slotInterval','color','serviceIds'])<>'{}'::JSONB
    OR jsonb_typeof(item->'id') IS DISTINCT FROM 'string' OR (item->>'id') !~ '^[A-Za-z0-9_-]{1,200}$'
    OR jsonb_typeof(item->'name') IS DISTINCT FROM 'string' OR length(btrim(item->>'name')) NOT BETWEEN 1 AND 100 OR (item->>'name') ~ '[[:cntrl:]]'
    OR jsonb_typeof(item->'slotInterval') IS DISTINCT FROM 'number' OR (item->>'slotInterval') !~ '^[0-9]+$'
    OR (item->>'slotInterval')::NUMERIC NOT BETWEEN 15 AND 240
    OR jsonb_typeof(item->'color') IS DISTINCT FROM 'string' OR (item->>'color') !~ '^#[0-9A-Fa-f]{6}$'
    OR jsonb_typeof(item->'serviceIds') IS DISTINCT FROM 'array' OR jsonb_array_length(item->'serviceIds')>500 THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_LEGACY_REVIEW_REQUIRED:'||org.id; END IF;
   board_id:=item->>'id'; ids:=ARRAY[]::TEXT[];
   IF EXISTS(SELECT 1 FROM public.appointment_boards WHERE "organizationId"=org.id AND id=board_id) THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_LEGACY_REVIEW_REQUIRED:'||org.id; END IF;
   INSERT INTO public.appointment_boards("organizationId",id,name,"slotInterval",color,source)
    VALUES(org.id,board_id,btrim(item->>'name'),(item->>'slotInterval')::INTEGER,upper(item->>'color'),'LEGACY_SETTINGS');
   FOR service IN SELECT value FROM jsonb_array_elements(item->'serviceIds') LOOP
    IF jsonb_typeof(service) IS DISTINCT FROM 'string' OR (service#>>'{}') !~ '^[A-Za-z0-9_-]{1,200}$' OR (service#>>'{}')=ANY(ids)
     OR NOT EXISTS(SELECT 1 FROM public.offerings WHERE "organizationId"=org.id AND id=service#>>'{}' AND type='SERVICE') THEN
     RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_LEGACY_REVIEW_REQUIRED:'||org.id; END IF;
    ids:=array_append(ids,service#>>'{}');
    INSERT INTO public.appointment_board_services("organizationId","boardId","offeringId") VALUES(org.id,board_id,service#>>'{}');
   END LOOP;
  END LOOP;
 END LOOP;
END $legacy$;

ALTER TABLE public.appointment_boards ADD CONSTRAINT appointment_board_last_command_fk
 FOREIGN KEY("organizationId","lastActorUserId","lastCommandKey")
 REFERENCES public.appointment_board_commands("organizationId","actorUserId","commandKey") DEFERRABLE INITIALLY DEFERRED;


DO $rls$
DECLARE table_name TEXT;
BEGIN
 FOREACH table_name IN ARRAY ARRAY['appointment_boards','appointment_board_services','appointment_board_commands'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',table_name);
  EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',table_name);
  EXECUTE format('CREATE POLICY tenant_board ON public.%I FOR ALL TO stuvin_app USING ("organizationId"=NULLIF(current_setting(''app.current_organization_id'',true),'''')) WITH CHECK ("organizationId"=NULLIF(current_setting(''app.current_organization_id'',true),''''))',table_name);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,stuvin_app,stuvin_platform_admin',table_name);
  EXECUTE format('GRANT SELECT ON public.%I TO stuvin_app,stuvin_platform_admin',table_name);
 END LOOP;
END $rls$;
GRANT INSERT,UPDATE ON public.appointment_boards TO stuvin_app;
GRANT INSERT,DELETE ON public.appointment_board_services TO stuvin_app;
GRANT INSERT ON public.appointment_board_commands TO stuvin_app;

-- Credentials lock user -> session; configuration writers then lock organization -> board.
CREATE FUNCTION public.stuvin_appointment_board_actor(required TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org TEXT:=NULLIF(current_setting('app.current_organization_id',true),''); actor TEXT:=NULLIF(current_setting('app.current_user_id',true),''); sid TEXT:=NULLIF(current_setting('app.current_session_id',true),'');
BEGIN
 IF current_user<>'stuvin_app' OR org IS NULL OR actor IS NULL OR sid IS NULL
  OR required IS NULL OR required NOT IN ('appointment.read','appointment.manage','appointment.history')
  OR current_setting('transaction_isolation')<>'read committed'
  OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_BOARD_CONTEXT_REQUIRED'; END IF;
 PERFORM id FROM public.users WHERE id=actor AND "disabledAt" IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_SESSION_UNAVAILABLE'; END IF;
 PERFORM id FROM public.sessions WHERE id=sid AND "userId"=actor FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_SESSION_UNAVAILABLE'; END IF;
 IF required='appointment.manage' THEN
  PERFORM id FROM public.organizations WHERE id=org AND "deletedAt" IS NULL FOR UPDATE;
 ELSE
  PERFORM id FROM public.organizations WHERE id=org AND "deletedAt" IS NULL FOR SHARE;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_ORGANIZATION_UNAVAILABLE'; END IF;
 PERFORM public.stuvin_appointment_staff_context(CASE WHEN required='appointment.history' THEN 'appointment.read' ELSE required END);
 PERFORM id FROM public.feature_flags WHERE "organizationId"=org AND key='feature_appointments_enabled' ORDER BY id FOR SHARE;
 IF required<>'appointment.history' AND EXISTS(SELECT 1 FROM public.feature_flags WHERE "organizationId"=org AND key='feature_appointments_enabled' AND NOT enabled) THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_FEATURE_DISABLED'; END IF;
 -- A session can expire while waiting for membership, organization or feature locks.
 IF NOT EXISTS(SELECT 1 FROM public.sessions WHERE id=sid AND "userId"=actor AND "expiresAt">clock_timestamp()) THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_SESSION_UNAVAILABLE'; END IF;
 RETURN true;
END $fn$;

CREATE FUNCTION public.stuvin_appointment_board_intent() RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE value JSONB; key TEXT:=NULLIF(current_setting('app.appointment_board_command_key',true),''); ids JSONB;
BEGIN
 IF key IS NULL OR key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_COMMAND_REQUIRED'; END IF;
 BEGIN value:=NULLIF(current_setting('app.appointment_board_intent',true),'')::JSONB;
 EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_COMMAND_REQUIRED'; END;
 IF value IS NULL OR jsonb_typeof(value) IS DISTINCT FROM 'object' OR value->>'operation' IS NULL
  OR value->>'operation' NOT IN ('CREATE','UPDATE','DELETE') OR (value-ARRAY['operation','id','expectedVersion','value'])<>'{}'::JSONB
  OR jsonb_typeof(value->'id') IS DISTINCT FROM 'string' OR (value->>'id') !~ '^[A-Za-z0-9_-]{1,200}$'
  OR jsonb_typeof(value->'expectedVersion') IS DISTINCT FROM 'number' OR (value->>'expectedVersion') !~ '^[0-9]+$'
  OR (value->>'expectedVersion')::NUMERIC NOT BETWEEN 0 AND 2147483646
  OR ((value->>'operation'='CREATE') IS DISTINCT FROM ((value->>'expectedVersion')::INTEGER=0)) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_INPUT_INVALID'; END IF;
 IF value->>'operation'='DELETE' THEN
  IF value ? 'value' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_INPUT_INVALID'; END IF;
 ELSE
  IF jsonb_typeof(value->'value') IS DISTINCT FROM 'object' OR (value->'value'-ARRAY['name','slotInterval','color','serviceIds'])<>'{}'::JSONB
   OR jsonb_typeof(value#>'{value,name}') IS DISTINCT FROM 'string' OR length(value#>>'{value,name}') NOT BETWEEN 1 AND 100
   OR value#>>'{value,name}' IS DISTINCT FROM btrim(value#>>'{value,name}') OR value#>>'{value,name}' ~ '[[:cntrl:]]'
   OR jsonb_typeof(value#>'{value,slotInterval}') IS DISTINCT FROM 'number' OR value#>>'{value,slotInterval}' !~ '^[0-9]+$'
   OR (value#>>'{value,slotInterval}')::NUMERIC NOT BETWEEN 15 AND 240
   OR jsonb_typeof(value#>'{value,color}') IS DISTINCT FROM 'string' OR value#>>'{value,color}' !~ '^#[0-9A-F]{6}$'
   OR jsonb_typeof(value#>'{value,serviceIds}') IS DISTINCT FROM 'array' OR jsonb_array_length(value#>'{value,serviceIds}')>500 THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_INPUT_INVALID'; END IF;
  ids:=value#>'{value,serviceIds}';
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(ids) x WHERE jsonb_typeof(x) IS DISTINCT FROM 'string' OR x#>>'{}' !~ '^[A-Za-z0-9_-]{1,200}$')
   OR jsonb_array_length(ids)<>(SELECT count(DISTINCT x) FROM jsonb_array_elements_text(ids) x) THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_INPUT_INVALID'; END IF;
 END IF;
 RETURN value;
END $fn$;

CREATE FUNCTION public.stuvin_appointment_board_write_guard() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE value JSONB; org TEXT:=NULLIF(current_setting('app.current_organization_id',true),''); actor TEXT:=NULLIF(current_setting('app.current_user_id',true),''); key TEXT:=NULLIF(current_setting('app.appointment_board_command_key',true),'');
BEGIN
 PERFORM public.stuvin_appointment_board_actor('appointment.manage'); value:=public.stuvin_appointment_board_intent();
 IF NEW."organizationId" IS DISTINCT FROM org OR NEW.id IS DISTINCT FROM value->>'id'
  OR NEW."lastActorUserId" IS DISTINCT FROM actor OR NEW."lastCommandKey" IS DISTINCT FROM key THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_COMMAND_REQUIRED'; END IF;
 IF TG_OP='INSERT' THEN
  IF value->>'operation'<>'CREATE' OR NEW.version<>1 OR NEW.source<>'STUDIO' OR NEW."deletedAt" IS NOT NULL OR NEW."deletedBy" IS NOT NULL THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_VERSION_CONFLICT'; END IF;
 ELSE
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId" OR NEW.id IS DISTINCT FROM OLD.id OR NEW.source IS DISTINCT FROM OLD.source
   OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" OR OLD."deletedAt" IS NOT NULL OR NEW.version<>OLD.version+1
   OR (value->>'expectedVersion')::INTEGER<>OLD.version OR value->>'operation'='CREATE'
   OR (NEW."lastCommandKey" IS NOT DISTINCT FROM OLD."lastCommandKey" AND NEW."lastActorUserId" IS NOT DISTINCT FROM OLD."lastActorUserId") THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_VERSION_CONFLICT'; END IF;
 END IF;
 IF value->>'operation'='DELETE' THEN
  IF NEW.name IS DISTINCT FROM OLD.name OR NEW.color IS DISTINCT FROM OLD.color OR NEW."slotInterval" IS DISTINCT FROM OLD."slotInterval" THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_INPUT_INVALID'; END IF;
  NEW."deletedAt":=clock_timestamp() AT TIME ZONE 'UTC';
  NEW."deletedBy":=actor;
 ELSE
  IF NEW.name IS DISTINCT FROM value#>>'{value,name}' OR NEW.color IS DISTINCT FROM value#>>'{value,color}'
   OR NEW."slotInterval" IS DISTINCT FROM (value#>>'{value,slotInterval}')::INTEGER OR NEW."deletedAt" IS NOT NULL OR NEW."deletedBy" IS NOT NULL THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_INPUT_INVALID'; END IF;
 END IF;
 NEW."updatedAt":=clock_timestamp() AT TIME ZONE 'UTC';
 RETURN NEW;
END $fn$;
CREATE TRIGGER appointment_board_write BEFORE INSERT OR UPDATE ON public.appointment_boards FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_board_write_guard();

CREATE FUNCTION public.stuvin_appointment_board_service_guard() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE row_value RECORD; board public.appointment_boards%ROWTYPE; value JSONB; org TEXT:=NULLIF(current_setting('app.current_organization_id',true),'');
BEGIN
 PERFORM public.stuvin_appointment_board_actor('appointment.manage');value:=public.stuvin_appointment_board_intent();
 IF TG_OP='DELETE' THEN row_value:=OLD; ELSE row_value:=NEW; END IF;
 SELECT * INTO board FROM public.appointment_boards WHERE "organizationId"=row_value."organizationId" AND id=row_value."boardId" FOR UPDATE;
 IF NOT FOUND OR board."deletedAt" IS NOT NULL OR board."organizationId" IS DISTINCT FROM org OR board.id IS DISTINCT FROM value->>'id'
  OR board."lastCommandKey" IS DISTINCT FROM current_setting('app.appointment_board_command_key',true)
  OR board."lastActorUserId" IS DISTINCT FROM current_setting('app.current_user_id',true) OR value->>'operation' NOT IN ('CREATE','UPDATE') THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_COMMAND_REQUIRED'; END IF;
 IF TG_OP='INSERT' THEN
  PERFORM id FROM public.offerings WHERE id=NEW."offeringId" AND "organizationId"=org AND type='SERVICE' AND status='ACTIVE' AND "deletedAt" IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_SERVICE_UNAVAILABLE'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $fn$;
CREATE TRIGGER appointment_board_service_write BEFORE INSERT OR DELETE ON public.appointment_board_services FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_board_service_guard();

CREATE FUNCTION public.stuvin_appointment_board_result(org TEXT,board_id TEXT) RETURNS JSONB
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT jsonb_build_object('id',b.id,'name',b.name,'slotInterval',b."slotInterval",'color',b.color,'version',b.version,
  'deletedAt',CASE WHEN b."deletedAt" IS NULL THEN NULL ELSE to_char(b."deletedAt",'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  'serviceIds',COALESCE((SELECT jsonb_agg(s."offeringId" ORDER BY s."offeringId" COLLATE "C") FROM public.appointment_board_services s WHERE s."organizationId"=org AND s."boardId"=board_id),'[]'::JSONB))
 FROM public.appointment_boards b WHERE b."organizationId"=org AND b.id=board_id
$fn$;

CREATE FUNCTION public.stuvin_appointment_board_command_guard() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE value JSONB; board public.appointment_boards%ROWTYPE; actual JSONB;
BEGIN
 PERFORM public.stuvin_appointment_board_actor(CASE WHEN NEW.state='CLOSED' THEN 'appointment.history' ELSE 'appointment.manage' END);
 value:=public.stuvin_appointment_board_intent();
 IF NEW."organizationId" IS DISTINCT FROM NULLIF(current_setting('app.current_organization_id',true),'')
  OR NEW."actorUserId" IS DISTINCT FROM NULLIF(current_setting('app.current_user_id',true),'')
  OR NEW."actorSessionId" IS DISTINCT FROM NULLIF(current_setting('app.current_session_id',true),'')
  OR NEW."commandKey" IS DISTINCT FROM NULLIF(current_setting('app.appointment_board_command_key',true),'')
  OR NEW."boardId" IS DISTINCT FROM value->>'id' OR NEW.operation IS DISTINCT FROM value->>'operation'
  OR NEW.intent IS DISTINCT FROM value OR NEW."intentHash" IS DISTINCT FROM public.stuvin_appointment_quote_hash(value) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_COMMAND_REQUIRED'; END IF;
 IF NEW.state='APPLIED' THEN
  SELECT * INTO board FROM public.appointment_boards WHERE "organizationId"=NEW."organizationId" AND id=NEW."boardId";
  actual:=public.stuvin_appointment_board_result(NEW."organizationId",NEW."boardId");
  IF NOT FOUND OR board."lastActorUserId" IS DISTINCT FROM NEW."actorUserId" OR board."lastCommandKey" IS DISTINCT FROM NEW."commandKey"
   OR board.version IS DISTINCT FROM (value->>'expectedVersion')::INTEGER+1 OR NEW.result IS DISTINCT FROM actual
   OR ((value->>'operation'='DELETE') IS DISTINCT FROM (board."deletedAt" IS NOT NULL))
   OR (value->>'operation'<>'DELETE' AND (value#>'{value,serviceIds}') IS DISTINCT FROM actual->'serviceIds') THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_EVIDENCE_REQUIRED'; END IF;
 END IF;
 RETURN NEW;
END $fn$;
CREATE TRIGGER appointment_board_command_write BEFORE INSERT ON public.appointment_board_commands FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_board_command_guard();

CREATE FUNCTION public.stuvin_appointment_board_evidence() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org TEXT; board_id TEXT; board public.appointment_boards%ROWTYPE; command public.appointment_board_commands%ROWTYPE;
BEGIN
 PERFORM public.stuvin_appointment_board_actor('appointment.manage');
 IF TG_TABLE_NAME='appointment_boards' THEN org:=NEW."organizationId";board_id:=NEW.id;
 ELSIF TG_OP='DELETE' THEN org:=OLD."organizationId";board_id:=OLD."boardId";
 ELSE org:=NEW."organizationId";board_id:=NEW."boardId"; END IF;
 SELECT * INTO board FROM public.appointment_boards WHERE "organizationId"=org AND id=board_id;
 SELECT * INTO command FROM public.appointment_board_commands WHERE "organizationId"=org AND "actorUserId"=board."lastActorUserId" AND "commandKey"=board."lastCommandKey";
 IF NOT FOUND OR command.state<>'APPLIED' OR command."boardId" IS DISTINCT FROM board_id
  OR command.result IS DISTINCT FROM public.stuvin_appointment_board_result(org,board_id) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_EVIDENCE_REQUIRED'; END IF;
 RETURN NULL;
END $fn$;
CREATE CONSTRAINT TRIGGER appointment_board_has_command AFTER INSERT OR UPDATE ON public.appointment_boards DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_board_evidence();
CREATE CONSTRAINT TRIGGER appointment_board_services_have_command AFTER INSERT OR DELETE ON public.appointment_board_services DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_board_evidence();

CREATE FUNCTION public.stuvin_appointment_board_audit() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 INSERT INTO public.audit_logs_business(id,"organizationId","actorId",entity,"entityId",action,metadata,"createdAt")
 VALUES('board_command_'||public.stuvin_appointment_quote_hash(jsonb_build_array(NEW."organizationId",NEW."actorUserId",NEW."commandKey")),NEW."organizationId",NEW."actorUserId",'AppointmentBoard',NEW."boardId",
  CASE WHEN NEW.state='CLOSED' THEN 'APPOINTMENT_BOARD_COMMAND_CLOSED' ELSE 'APPOINTMENT_BOARD_'||NEW.operation||'_APPLIED' END,
  jsonb_build_object('commandKey',NEW."commandKey",'intentHash',NEW."intentHash",'operation',NEW.operation,'state',NEW.state,'version',NEW.result->'version'),NEW."createdAt");
 RETURN NULL;
END $fn$;
CREATE TRIGGER appointment_board_command_audit AFTER INSERT ON public.appointment_board_commands FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_board_audit();

REVOKE ALL ON FUNCTION public.stuvin_appointment_board_actor(TEXT),public.stuvin_appointment_board_intent(),public.stuvin_appointment_board_write_guard(),public.stuvin_appointment_board_service_guard(),public.stuvin_appointment_board_result(TEXT,TEXT),public.stuvin_appointment_board_command_guard(),public.stuvin_appointment_board_evidence(),public.stuvin_appointment_board_audit() FROM PUBLIC,stuvin_platform_admin;
GRANT EXECUTE ON FUNCTION public.stuvin_appointment_board_actor(TEXT),public.stuvin_appointment_board_intent(),public.stuvin_appointment_board_write_guard(),public.stuvin_appointment_board_service_guard(),public.stuvin_appointment_board_result(TEXT,TEXT),public.stuvin_appointment_board_command_guard(),public.stuvin_appointment_board_evidence(),public.stuvin_appointment_board_audit() TO stuvin_app;
COMMIT;
