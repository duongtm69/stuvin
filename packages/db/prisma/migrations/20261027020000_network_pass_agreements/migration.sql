-- C1 governance. Existing membership ACTIVE rows never become pass consent.
BEGIN;
SET LOCAL lock_timeout='5s';

CREATE TYPE public."NetworkPassIssuerState" AS ENUM ('LEGACY_REVIEW','RECORDED');
CREATE TYPE public."NetworkPassAgreementStatus" AS ENUM ('INVITED','ACCEPTED','DECLINED','REVOKED');
CREATE TYPE public."NetworkPassCommandOperation" AS ENUM ('CREATE_PASS','INVITE','ACCEPT','DECLINE','REVOKE');
ALTER TABLE public.network_membership_passes
 ADD COLUMN "issuerOrganizationId" TEXT,
 ADD COLUMN "issuerState" public."NetworkPassIssuerState" NOT NULL DEFAULT 'LEGACY_REVIEW',
 ADD COLUMN "issuerRecordedById" TEXT,
 ADD COLUMN "issuerRecordedAt" TIMESTAMP(3),
 ADD COLUMN version INTEGER NOT NULL DEFAULT 1,
 ADD CONSTRAINT network_pass_issuer_fk FOREIGN KEY("issuerOrganizationId") REFERENCES public.organizations(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 ADD CONSTRAINT network_pass_issuer_actor_fk FOREIGN KEY("issuerRecordedById") REFERENCES public.users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 ADD CONSTRAINT network_pass_issuer_provenance CHECK (
  ("issuerState"='LEGACY_REVIEW' AND "issuerOrganizationId" IS NULL AND "issuerRecordedById" IS NULL AND "issuerRecordedAt" IS NULL)
  OR ("issuerState"='RECORDED' AND "issuerOrganizationId" IS NOT NULL AND "issuerRecordedById" IS NOT NULL AND "issuerRecordedAt" IS NOT NULL)
 ), ADD CONSTRAINT network_pass_version_positive CHECK(version>=1);
CREATE UNIQUE INDEX network_pass_id_issuer_key ON public.network_membership_passes(id,"issuerOrganizationId");
CREATE INDEX "network_membership_passes_issuerOrganizationId_issuerState_idx" ON public.network_membership_passes("issuerOrganizationId","issuerState");

-- Preserve orphan evidence, but prevent new invalid ownership. Verification
-- remains OPEN if either legacy constraint cannot yet be validated.
ALTER TABLE public.network_membership_networks ADD CONSTRAINT network_owner_organization_fk
 FOREIGN KEY("ownerOrgId") REFERENCES public.organizations(id) ON DELETE RESTRICT ON UPDATE RESTRICT NOT VALID;
ALTER TABLE public.network_studio_members ADD CONSTRAINT network_member_organization_fk
 FOREIGN KEY("organizationId") REFERENCES public.organizations(id) ON DELETE RESTRICT ON UPDATE RESTRICT NOT VALID;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.network_membership_networks n LEFT JOIN public.organizations o ON o.id=n."ownerOrgId" WHERE o.id IS NULL) THEN
  ALTER TABLE public.network_membership_networks VALIDATE CONSTRAINT network_owner_organization_fk;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.network_studio_members m LEFT JOIN public.organizations o ON o.id=m."organizationId" WHERE o.id IS NULL) THEN
  ALTER TABLE public.network_studio_members VALIDATE CONSTRAINT network_member_organization_fk;
 END IF;
END $$;

CREATE TABLE public.network_pass_agreements (
 id TEXT PRIMARY KEY,
 "passId" TEXT NOT NULL,
 "issuerOrganizationId" TEXT NOT NULL,
 "partnerOrganizationId" TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 status public."NetworkPassAgreementStatus" NOT NULL DEFAULT 'INVITED',
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1),
 "termsHash" VARCHAR(64) NOT NULL CHECK("termsHash" ~ '^[a-f0-9]{64}$'),
 "termsSnapshot" JSONB NOT NULL CHECK(jsonb_typeof("termsSnapshot")='object'),
 "createdAt" TIMESTAMP(3) NOT NULL,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT network_pass_agreement_distinct_parties CHECK("issuerOrganizationId"<>"partnerOrganizationId"),
 CONSTRAINT network_pass_agreement_pass_fk FOREIGN KEY("passId","issuerOrganizationId") REFERENCES public.network_membership_passes(id,"issuerOrganizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
 CONSTRAINT network_pass_agreement_parties_key UNIQUE("passId","issuerOrganizationId","partnerOrganizationId"),
 CONSTRAINT network_pass_agreement_binding_key UNIQUE(id,"passId","issuerOrganizationId","partnerOrganizationId")
);
CREATE INDEX "network_pass_agreements_partnerOrganizationId_status_updatedAt_idx" ON public.network_pass_agreements("partnerOrganizationId",status,"updatedAt");
CREATE INDEX "network_pass_agreements_issuerOrganizationId_status_updatedAt_idx" ON public.network_pass_agreements("issuerOrganizationId",status,"updatedAt");

CREATE TABLE public.network_pass_commands (
 id TEXT PRIMARY KEY,
 "organizationId" TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "actorId" TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 -- An historical session identifier, never its credential/token. No FK blocks logout/retention.
 "sessionId" TEXT NOT NULL,
 "commandKey" VARCHAR(100) NOT NULL CHECK("commandKey" ~ '^[A-Za-z0-9_-]{16,100}$'),
 "intentHash" VARCHAR(64) NOT NULL CHECK("intentHash" ~ '^[a-f0-9]{64}$'),
 "intentSnapshot" JSONB NOT NULL CHECK(jsonb_typeof("intentSnapshot")='object'),
 operation public."NetworkPassCommandOperation" NOT NULL,
 "passId" TEXT NOT NULL,
 "issuerOrganizationId" TEXT NOT NULL,
 "partnerOrganizationId" TEXT,
 "agreementId" TEXT,
 "expectedVersion" INTEGER NOT NULL CHECK("expectedVersion">=0),
 version INTEGER NOT NULL CHECK(version="expectedVersion"+1),
 "previousStatus" public."NetworkPassAgreementStatus",
 status public."NetworkPassAgreementStatus",
 "termsHash" VARCHAR(64),
 reason VARCHAR(1000),
 result JSONB NOT NULL CHECK(jsonb_typeof(result)='object'),
 "recordedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT network_pass_command_pass_fk FOREIGN KEY("passId","issuerOrganizationId") REFERENCES public.network_membership_passes(id,"issuerOrganizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
 CONSTRAINT network_pass_command_agreement_fk FOREIGN KEY("agreementId","passId","issuerOrganizationId","partnerOrganizationId") REFERENCES public.network_pass_agreements(id,"passId","issuerOrganizationId","partnerOrganizationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
 CONSTRAINT network_pass_command_binding CHECK(
  (operation='CREATE_PASS' AND "agreementId" IS NULL AND "partnerOrganizationId" IS NULL AND "previousStatus" IS NULL AND status IS NULL AND "termsHash" IS NULL AND "expectedVersion"=0 AND version=1)
  OR (operation<>'CREATE_PASS' AND "agreementId" IS NOT NULL AND "partnerOrganizationId" IS NOT NULL AND status IS NOT NULL AND "termsHash" IS NOT NULL AND "termsHash" ~ '^[a-f0-9]{64}$')
 ),
 CONSTRAINT network_pass_command_reason CHECK(
  (operation IN ('DECLINE','REVOKE') AND reason IS NOT NULL AND char_length(btrim(reason)) BETWEEN 5 AND 1000)
  OR (operation NOT IN ('DECLINE','REVOKE') AND reason IS NULL)
 ),
 CONSTRAINT network_pass_command_key UNIQUE("organizationId","commandKey"),
 CONSTRAINT network_pass_command_version_key UNIQUE("agreementId",version)
);
CREATE UNIQUE INDEX network_pass_creation_command_key ON public.network_pass_commands("passId") WHERE operation='CREATE_PASS';
CREATE INDEX "network_pass_commands_passId_recordedAt_idx" ON public.network_pass_commands("passId","recordedAt");
CREATE INDEX "network_pass_commands_actorId_recordedAt_idx" ON public.network_pass_commands("actorId","recordedAt");

CREATE FUNCTION public.stuvin_network_permission_match(granted TEXT, required TEXT) RETURNS BOOLEAN
LANGUAGE SQL IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT granted IN ('*','org.admin') OR granted=required OR (
  split_part(granted,'.',1)=split_part(required,'.',1)
  AND (split_part(granted,'.',2)=split_part(required,'.',2) OR split_part(granted,'.',2)='*'
   OR (split_part(granted,'.',2)='manage' AND split_part(required,'.',2) IN ('read','write','delete','create','update','view')))
  AND (split_part(granted,'.',3)='' OR split_part(required,'.',3)='' OR split_part(granted,'.',3) IN ('*','workspace',split_part(required,'.',3)))
 );
$fn$;

-- GUCs are context from a signed server request, not standalone identity proof.
-- SQL additionally checks the live session, actor, tenant membership and current
-- settings permission. The app role cannot use a platform/owner writer.
CREATE FUNCTION public.stuvin_network_context(required TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org_id TEXT:=NULLIF(current_setting('app.current_organization_id',true),'');
 actor_id TEXT:=NULLIF(current_setting('app.current_user_id',true),'');
 session_id TEXT:=NULLIF(current_setting('app.current_session_id',true),'');
 member_role TEXT; custom_id TEXT; settings JSONB; custom_role JSONB; granted TEXT[]:=ARRAY[]::TEXT[]; needed TEXT; sub_status TEXT;
BEGIN
 IF current_user<>'stuvin_app' OR org_id IS NULL OR actor_id IS NULL OR session_id IS NULL
  OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PASS_APP_CONTEXT_REQUIRED'; END IF;
 IF required NOT IN ('org.settings.read','org.settings.write') THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PASS_PERMISSION_INVALID'; END IF;
 IF required='org.settings.write' AND current_setting('transaction_isolation')<>'read committed' THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_READ_COMMITTED_REQUIRED'; END IF;
 PERFORM u.id FROM public.users u JOIN public.sessions s ON s."userId"=u.id
  WHERE u.id=actor_id AND u."disabledAt" IS NULL AND s.id=session_id AND s."expiresAt">statement_timestamp() FOR SHARE OF u,s;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PASS_SESSION_UNAVAILABLE'; END IF;
 SELECT m.role::TEXT,m."customRoleId" INTO member_role,custom_id FROM public.memberships m
  WHERE m."organizationId"=org_id AND m."userId"=actor_id AND m."deletedAt" IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PASS_MEMBERSHIP_UNAVAILABLE'; END IF;
 SELECT o.settings INTO settings FROM public.organizations o WHERE o.id=org_id AND o."deletedAt" IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PASS_ORGANIZATION_UNAVAILABLE'; END IF;
 SELECT p.status::TEXT INTO sub_status FROM public.platform_subscriptions p WHERE p."organizationId"=org_id FOR SHARE;
 IF COALESCE(sub_status,'ACTIVE') IN ('SUSPENDED','CANCELLED','TRIAL_EXPIRED','ARCHIVED') THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PASS_STUDIO_RESTRICTED'; END IF;
 settings:=COALESCE(settings,'{}'::JSONB);
 IF custom_id IS NULL AND jsonb_typeof(settings->'customRoleAssignments'->actor_id)='string' THEN custom_id:=settings->'customRoleAssignments'->>actor_id; END IF;
 IF custom_id IS NULL AND member_role NOT IN ('ADMIN','OPERATOR','FRONT_DESK','INSTRUCTOR','OWNER','MANAGER','RECEPTIONIST','TEACHER') THEN custom_id:=member_role; END IF;
 member_role:=CASE member_role WHEN 'OWNER' THEN 'ADMIN' WHEN 'MANAGER' THEN 'OPERATOR' WHEN 'RECEPTIONIST' THEN 'FRONT_DESK' WHEN 'TEACHER' THEN 'INSTRUCTOR' ELSE member_role END;
 IF custom_id IS NOT NULL THEN
  SELECT value INTO custom_role FROM jsonb_array_elements(CASE WHEN jsonb_typeof(settings->'customRoles')='array' THEN settings->'customRoles' ELSE '[]'::JSONB END)
   WHERE value->>'id'=custom_id OR value->>'key'=custom_id OR value->>'slug'=custom_id LIMIT 1;
  IF custom_role IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PASS_CUSTOM_ROLE_UNAVAILABLE'; END IF;
  IF jsonb_typeof(custom_role->'permissions')='array' AND jsonb_array_length(custom_role->'permissions')>0 THEN
   SELECT COALESCE(array_agg(value),ARRAY[]::TEXT[]) INTO granted FROM jsonb_array_elements_text(custom_role->'permissions')
    WHERE value IN ('*','org.admin','org.settings.read','org.settings.write','org.settings.update');
  ELSE
   SELECT COALESCE(array_agg(permission),ARRAY[]::TEXT[]) INTO granted FROM unnest(ARRAY['org.settings.read','org.settings.write']) AS p(permission)
    WHERE EXISTS(SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(custom_role->'grantedGroups')='array' THEN custom_role->'grantedGroups' ELSE '[]'::JSONB END) AS g(value)
      WHERE permission=g.value OR starts_with(permission,g.value||'.'));
  END IF;
 ELSIF member_role='ADMIN' THEN granted:=ARRAY['*'];
 ELSIF jsonb_typeof(settings->'roleOverrides'->member_role)='array' THEN
  SELECT COALESCE(array_agg(permission),ARRAY[]::TEXT[]) INTO granted FROM unnest(ARRAY['org.settings.read','org.settings.write']) AS p(permission)
   WHERE EXISTS(SELECT 1 FROM jsonb_array_elements_text(settings->'roleOverrides'->member_role) AS g(value) WHERE permission=g.value OR starts_with(permission,g.value||'.'));
 ELSE
  SELECT COALESCE(array_agg(r."permissionKey"),ARRAY[]::TEXT[]) INTO granted FROM (SELECT "permissionKey" FROM public.role_permissions WHERE role::TEXT=member_role FOR SHARE) r;
  -- Non-admin default presets do not include org.settings.*. An empty role table therefore denies this boundary.
 END IF;
 FOREACH needed IN ARRAY CASE WHEN required='org.settings.write' THEN ARRAY['org.settings.read','org.settings.write'] ELSE ARRAY['org.settings.read'] END LOOP
  IF NOT EXISTS(SELECT 1 FROM unnest(granted) AS p(permission) WHERE public.stuvin_network_permission_match(permission,needed)) THEN
   RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PASS_PERMISSION_REQUIRED'; END IF;
 END LOOP;
 RETURN true;
END;
$fn$;

-- PostgreSQL jsonb text is the single canonical representation used for every
-- intent/terms hash. Use the built-in SHA-256; no pgcrypto extension is required.
CREATE FUNCTION public.stuvin_network_hash(snapshot JSONB) RETURNS TEXT
LANGUAGE SQL IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT encode(sha256(convert_to(snapshot::TEXT,'UTF8')),'hex');
$fn$;
CREATE FUNCTION public.stuvin_network_terms(pass public.network_membership_passes,partner_id TEXT) RETURNS JSONB
LANGUAGE SQL IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT jsonb_build_object('schemaVersion',1,'passId',($1).id,'passVersion',($1).version,
  'issuerOrganizationId',($1)."issuerOrganizationId",'partnerOrganizationId',$2,
  'name',($1).name,'description',($1).description,'price',($1).price::TEXT,'currency',($1).currency,
  'validDays',($1)."validDays",'credits',($1).credits,'revenueModel','ISSUER_RECEIVES_ALL',
  'partnerSettlement','EXTERNAL_BETWEEN_STUDIOS','checkoutAvailable',false,'eligibility','NOT_CONFIGURED');
$fn$;

CREATE FUNCTION public.stuvin_guard_network_pass() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE issuer TEXT; org_id TEXT:=NULLIF(current_setting('app.current_organization_id',true),''); digits INTEGER;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='IMMUTABLE_NETWORK_PASS_DEFINITION'; END IF;
 PERFORM public.stuvin_network_context('org.settings.write');
 SELECT n."ownerOrgId" INTO issuer FROM public.network_membership_networks n WHERE n.id=NEW."networkId" AND n."deletedAt" IS NULL;
 IF issuer IS NULL OR issuer<>org_id OR NEW."issuerOrganizationId" IS NOT NULL OR NEW."issuerRecordedById" IS NOT NULL
  OR NEW."issuerRecordedAt" IS NOT NULL OR NEW."issuerState"<>'LEGACY_REVIEW' OR NEW.version<>1 THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_ISSUER_PROOF_INVALID'; END IF;
 digits:=CASE WHEN NEW.currency IN ('BIF','CLP','DJF','GNF','JPY','KMF','KRW','MGA','PYG','RWF','UGX','VND','VUV','XAF','XOF','XPF') THEN 0
  WHEN NEW.currency IN ('BHD','JOD','KWD','OMR','TND') THEN 3 ELSE 2 END;
 IF NEW.price::TEXT IN ('NaN','Infinity','-Infinity') OR NEW.price<0 OR NEW.price<>round(NEW.price,digits) OR NEW.currency !~ '^[A-Z]{3}$' OR NEW."validDays" NOT BETWEEN 1 AND 3660
  OR (NEW.credits IS NOT NULL AND NEW.credits NOT BETWEEN 1 AND 1000000) OR char_length(btrim(NEW.name)) NOT BETWEEN 1 AND 200 OR (NEW.description IS NOT NULL AND char_length(NEW.description)>2000) OR NEW.status<>'ACTIVE' OR NEW."deletedAt" IS NOT NULL THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_DEFINITION_INVALID'; END IF;
 NEW."issuerOrganizationId":=issuer; NEW."issuerState":='RECORDED'; NEW."issuerRecordedById":=current_setting('app.current_user_id',true);
 NEW."issuerRecordedAt":=statement_timestamp() AT TIME ZONE 'UTC'; RETURN NEW;
END;
$fn$;
CREATE TRIGGER stuvin_network_pass_immutable BEFORE INSERT OR UPDATE OR DELETE ON public.network_membership_passes FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_network_pass();

CREATE FUNCTION public.stuvin_guard_network_root() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='IMMUTABLE_NETWORK_OWNER'; END IF;
 PERFORM public.stuvin_network_context('org.settings.write');
 IF NEW."ownerOrgId" IS DISTINCT FROM NULLIF(current_setting('app.current_organization_id',true),'') OR NEW."deletedAt" IS NOT NULL THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_OWNER_CONTEXT_MISMATCH'; END IF;
 RETURN NEW;
END;
$fn$;
CREATE TRIGGER stuvin_network_root_immutable BEFORE INSERT OR UPDATE OR DELETE ON public.network_membership_networks FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_network_root();

CREATE FUNCTION public.stuvin_guard_network_agreement() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE pass public.network_membership_passes; org_id TEXT:=NULLIF(current_setting('app.current_organization_id',true),'');
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='IMMUTABLE_NETWORK_AGREEMENT_HISTORY'; END IF;
 PERFORM public.stuvin_network_context('org.settings.write');
 PERFORM pg_advisory_xact_lock(hashtextextended('network-pass:'||NEW."passId",0));
 SELECT * INTO pass FROM public.network_membership_passes WHERE id=NEW."passId" AND "issuerOrganizationId"=NEW."issuerOrganizationId";
 IF pass.id IS NULL OR pass."issuerState"<>'RECORDED' OR pass.status<>'ACTIVE' OR pass."deletedAt" IS NOT NULL
  OR NEW."issuerOrganizationId"=NEW."partnerOrganizationId" THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_AGREEMENT_PARTIES_INVALID'; END IF;
 PERFORM id FROM public.organizations WHERE id=NEW."partnerOrganizationId" AND "deletedAt" IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_AGREEMENT_PARTIES_INVALID'; END IF;
 IF TG_OP='INSERT' THEN
  IF org_id<>NEW."issuerOrganizationId" OR NEW.status<>'INVITED' OR NEW.version<>1 OR NEW."createdAt" IS NOT NULL OR NEW."updatedAt" IS NOT NULL THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_AGREEMENT_INVITE_INVALID'; END IF;
  NEW."createdAt":=statement_timestamp() AT TIME ZONE 'UTC';
 ELSE
  IF NEW.id<>OLD.id OR NEW."passId"<>OLD."passId" OR NEW."issuerOrganizationId"<>OLD."issuerOrganizationId"
   OR NEW."partnerOrganizationId"<>OLD."partnerOrganizationId" OR NEW."createdAt"<>OLD."createdAt" OR NEW."updatedAt"<>OLD."updatedAt" OR NEW.version<>OLD.version+1 THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_AGREEMENT_BINDING_IMMUTABLE'; END IF;
  IF NEW.status='INVITED' AND OLD.status IN ('DECLINED','REVOKED') AND org_id=NEW."issuerOrganizationId" THEN NULL;
  ELSIF OLD.status='INVITED' AND NEW.status IN ('ACCEPTED','DECLINED') AND org_id=NEW."partnerOrganizationId" THEN
   IF NEW."termsHash"<>OLD."termsHash" OR NEW."termsSnapshot"<>OLD."termsSnapshot" THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_AGREEMENT_TERMS_CHANGED'; END IF;
  ELSIF OLD.status IN ('INVITED','ACCEPTED') AND NEW.status='REVOKED'
   AND (org_id=NEW."issuerOrganizationId" OR (OLD.status='ACCEPTED' AND org_id=NEW."partnerOrganizationId")) THEN
   IF NEW."termsHash"<>OLD."termsHash" OR NEW."termsSnapshot"<>OLD."termsSnapshot" THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_AGREEMENT_TERMS_CHANGED'; END IF;
  ELSE RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_AGREEMENT_TRANSITION_FORBIDDEN'; END IF;
 END IF;
 IF NEW."termsSnapshot" IS DISTINCT FROM public.stuvin_network_terms(pass,NEW."partnerOrganizationId")
  OR NEW."termsHash" IS DISTINCT FROM public.stuvin_network_hash(NEW."termsSnapshot")
  OR NEW."termsHash" IS DISTINCT FROM public.stuvin_network_hash(public.stuvin_network_terms(pass,NEW."partnerOrganizationId")) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_AGREEMENT_SNAPSHOT_INVALID'; END IF;
 NEW."updatedAt":=statement_timestamp() AT TIME ZONE 'UTC'; RETURN NEW;
END;
$fn$;
CREATE TRIGGER stuvin_network_agreement_transition BEFORE INSERT OR UPDATE OR DELETE ON public.network_pass_agreements FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_network_agreement();

CREATE FUNCTION public.stuvin_guard_network_command() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE pass public.network_membership_passes; agreement public.network_pass_agreements; previous public.network_pass_commands;
 org_id TEXT:=NULLIF(current_setting('app.current_organization_id',true),'');
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='IMMUTABLE_NETWORK_PASS_COMMAND'; END IF;
 PERFORM public.stuvin_network_context('org.settings.write');
 IF NEW."organizationId" IS DISTINCT FROM org_id OR NEW."actorId" IS DISTINCT FROM NULLIF(current_setting('app.current_user_id',true),'')
  OR NEW."sessionId" IS DISTINCT FROM NULLIF(current_setting('app.current_session_id',true),'') OR NEW."recordedAt" IS NOT NULL THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PASS_COMMAND_CONTEXT_INVALID'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('network-pass-command:'||org_id||':'||NEW."commandKey",0));
 IF NEW."intentHash" IS DISTINCT FROM public.stuvin_network_hash(NEW."intentSnapshot")
  OR NEW."intentSnapshot"->>'schemaVersion' IS DISTINCT FROM '1'
  OR NEW."intentSnapshot"->>'organizationId' IS DISTINCT FROM NEW."organizationId"
  OR NEW."intentSnapshot"->>'actorId' IS DISTINCT FROM NEW."actorId"
  OR NEW."intentSnapshot"->>'operation' IS DISTINCT FROM NEW.operation::TEXT
  OR NEW."intentSnapshot"->>'targetId' IS DISTINCT FROM (CASE WHEN NEW.operation='CREATE_PASS' THEN NULL WHEN NEW.operation='INVITE' THEN NEW."passId" ELSE NEW."agreementId" END)
  OR jsonb_typeof(NEW."intentSnapshot"->'input') IS DISTINCT FROM 'object'
  OR NEW."intentSnapshot"->'input'->>'commandKey' IS DISTINCT FROM NEW."commandKey"
  OR NEW."intentSnapshot"->'input'->'confirmed' IS DISTINCT FROM 'true'::JSONB THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_COMMAND_INTENT_INVALID'; END IF;
 SELECT * INTO pass FROM public.network_membership_passes WHERE id=NEW."passId" AND "issuerOrganizationId"=NEW."issuerOrganizationId" AND "issuerState"='RECORDED';
 IF pass.id IS NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_COMMAND_ISSUER_INVALID'; END IF;
 IF NEW.operation='CREATE_PASS' THEN
  IF NEW."intentSnapshot"->'input'->>'name' IS DISTINCT FROM pass.name
   OR NEW."intentSnapshot"->'input'->'description' IS DISTINCT FROM COALESCE(to_jsonb(pass.description),'null'::JSONB)
   OR NEW."intentSnapshot"->'input'->>'price' IS DISTINCT FROM pass.price::TEXT
   OR NEW."intentSnapshot"->'input'->>'currency' IS DISTINCT FROM pass.currency
   OR NEW."intentSnapshot"->'input'->'validDays' IS DISTINCT FROM to_jsonb(pass."validDays")
   OR NEW."intentSnapshot"->'input'->'credits' IS DISTINCT FROM COALESCE(to_jsonb(pass.credits),'null'::JSONB) THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_CREATE_INTENT_MISMATCH'; END IF;
  IF org_id<>NEW."issuerOrganizationId" OR pass.version<>NEW.version OR pass."issuerRecordedById"<>NEW."actorId"
   OR NEW.result->>'status' IS DISTINCT FROM 'ACTIVE' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_CREATE_COMMAND_INVALID'; END IF;
 ELSE
  SELECT * INTO agreement FROM public.network_pass_agreements WHERE id=NEW."agreementId" AND "passId"=NEW."passId"
   AND "issuerOrganizationId"=NEW."issuerOrganizationId" AND "partnerOrganizationId"=NEW."partnerOrganizationId";
  IF NEW."intentSnapshot"->'input'->'expectedVersion' IS DISTINCT FROM to_jsonb(NEW."expectedVersion")
   OR NEW."intentSnapshot"->'input'->>'termsHash' IS DISTINCT FROM NEW."termsHash"
   OR (NEW.operation='INVITE' AND NEW."intentSnapshot"->'input'->>'partnerOrganizationId' IS DISTINCT FROM NEW."partnerOrganizationId")
   OR (NEW.operation<>'INVITE' AND (NEW."intentSnapshot"->'input'->>'operation' IS DISTINCT FROM NEW.operation::TEXT
    OR NEW."intentSnapshot"->'input'->>'passId' IS DISTINCT FROM NEW."passId"
    OR NEW."intentSnapshot"->'input'->'reason' IS DISTINCT FROM COALESCE(to_jsonb(NEW.reason),'null'::JSONB))) THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_COMMAND_INPUT_MISMATCH'; END IF;
  IF agreement.id IS NULL OR agreement.version IS DISTINCT FROM NEW.version OR agreement.status IS DISTINCT FROM NEW.status OR agreement."termsHash" IS DISTINCT FROM NEW."termsHash" THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_COMMAND_PROJECTION_INVALID'; END IF;
  IF NEW."expectedVersion"=0 THEN
   IF NEW.operation<>'INVITE' OR NEW."previousStatus" IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_INITIAL_COMMAND_INVALID'; END IF;
  ELSE
   SELECT * INTO previous FROM public.network_pass_commands WHERE "agreementId"=NEW."agreementId" AND version=NEW."expectedVersion";
   IF previous.id IS NULL OR previous.status IS DISTINCT FROM NEW."previousStatus" THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_COMMAND_HISTORY_MISSING'; END IF;
  END IF;
  IF (NEW.operation='INVITE' AND (org_id<>NEW."issuerOrganizationId" OR NEW.status<>'INVITED' OR (NEW."expectedVersion">0 AND NEW."previousStatus" NOT IN ('DECLINED','REVOKED'))))
   OR (NEW.operation='ACCEPT' AND (org_id<>NEW."partnerOrganizationId" OR NEW.status<>'ACCEPTED' OR NEW."previousStatus"<>'INVITED'))
   OR (NEW.operation='DECLINE' AND (org_id<>NEW."partnerOrganizationId" OR NEW.status<>'DECLINED' OR NEW."previousStatus"<>'INVITED'))
   OR (NEW.operation='REVOKE' AND (NEW.status<>'REVOKED' OR NEW."previousStatus" NOT IN ('INVITED','ACCEPTED') OR NOT(org_id=NEW."issuerOrganizationId" OR (NEW."previousStatus"='ACCEPTED' AND org_id=NEW."partnerOrganizationId")))) THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_COMMAND_ACTOR_FORBIDDEN'; END IF;
 END IF;
 IF NEW.result->>'commandId' IS DISTINCT FROM NEW.id OR NEW.result->>'commandKey' IS DISTINCT FROM NEW."commandKey"
  OR NEW.result->>'organizationId' IS DISTINCT FROM org_id OR NEW.result->>'actorId' IS DISTINCT FROM NEW."actorId"
  OR NEW.result->>'operation' IS DISTINCT FROM NEW.operation::TEXT OR NEW.result->>'passId' IS DISTINCT FROM NEW."passId"
  OR NEW.result->>'issuerOrganizationId' IS DISTINCT FROM NEW."issuerOrganizationId"
  OR NEW.result->>'partnerOrganizationId' IS DISTINCT FROM NEW."partnerOrganizationId" OR NEW.result->>'agreementId' IS DISTINCT FROM NEW."agreementId"
  OR NEW.result->>'version' IS DISTINCT FROM NEW.version::TEXT OR NEW.result->>'termsHash' IS DISTINCT FROM NEW."termsHash"
  OR NEW.result->>'checkoutAvailable' IS DISTINCT FROM 'false' OR NEW.result->>'replayed' IS DISTINCT FROM 'false'
  OR (NEW.operation<>'CREATE_PASS' AND NEW.result->>'status' IS DISTINCT FROM NEW.status::TEXT) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_COMMAND_RESULT_INVALID'; END IF;
 NEW."recordedAt":=statement_timestamp() AT TIME ZONE 'UTC'; RETURN NEW;
END;
$fn$;
CREATE TRIGGER stuvin_network_command_immutable BEFORE INSERT OR UPDATE OR DELETE ON public.network_pass_commands FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_network_command();

CREATE FUNCTION public.stuvin_network_projection_evidence() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE command public.network_pass_commands;
BEGIN
 IF TG_TABLE_NAME='network_membership_passes' THEN
  SELECT * INTO command FROM public.network_pass_commands WHERE "passId"=NEW.id AND operation='CREATE_PASS';
  IF NEW."issuerState"='RECORDED' AND command.id IS NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_CREATE_JOURNAL_REQUIRED'; END IF;
 ELSE
  SELECT * INTO command FROM public.network_pass_commands WHERE "agreementId"=NEW.id AND version=NEW.version;
  IF command.id IS NULL OR command.status IS DISTINCT FROM NEW.status OR command."termsHash" IS DISTINCT FROM NEW."termsHash"
   OR (TG_OP='UPDATE' AND command."previousStatus" IS DISTINCT FROM OLD.status) THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_AGREEMENT_JOURNAL_REQUIRED'; END IF;
 END IF;
 RETURN NULL;
END;
$fn$;
CREATE CONSTRAINT TRIGGER stuvin_network_pass_journal AFTER INSERT ON public.network_membership_passes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_projection_evidence();
CREATE CONSTRAINT TRIGGER stuvin_network_agreement_journal AFTER INSERT OR UPDATE ON public.network_pass_agreements DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_projection_evidence();
CREATE FUNCTION public.stuvin_network_command_evidence() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 PERFORM public.stuvin_network_context('org.settings.write');
 IF NOT EXISTS(SELECT 1 FROM public.audit_logs_business a WHERE a."organizationId"=NEW."organizationId" AND a."actorId"=NEW."actorId"
  AND a.entity='NetworkPass' AND a."entityId"=NEW."passId" AND a.action='network.pass.'||lower(NEW.operation::TEXT)
  AND a.metadata->>'networkPassCommandId'=NEW.id)
  OR NOT EXISTS(SELECT 1 FROM public.outbox_events e WHERE e."organizationId"=NEW."organizationId"
   AND e."idempotencyKey"='network-pass-command:'||NEW.id AND e."eventType"='NETWORK_PASS_GOVERNANCE_RECORDED'
   AND e.payload->>'commandId'=NEW.id AND e.payload->>'actorId'=NEW."actorId" AND e.payload->>'passId'=NEW."passId") THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_AUDIT_OUTBOX_REQUIRED'; END IF;
 RETURN NULL;
END;
$fn$;
CREATE CONSTRAINT TRIGGER stuvin_network_command_evidence AFTER INSERT ON public.network_pass_commands DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_command_evidence();

REVOKE ALL ON FUNCTION public.stuvin_network_permission_match(TEXT,TEXT),public.stuvin_network_context(TEXT),public.stuvin_network_hash(JSONB),public.stuvin_network_terms(public.network_membership_passes,TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.stuvin_network_permission_match(TEXT,TEXT),public.stuvin_network_context(TEXT),public.stuvin_network_hash(JSONB),public.stuvin_network_terms(public.network_membership_passes,TEXT) TO stuvin_app;

-- RLS dependency DAG: network owner only; agreements/commands use direct parties;
-- passes may read agreements; holder policy never reads agreements.
-- Permissive policies combine with OR. Replace prior network policies in this
-- transaction so migration alone has the same boundary as the RLS installer.
DO $$ DECLARE item TEXT; policy_row RECORD; BEGIN
 FOREACH item IN ARRAY ARRAY['network_membership_networks','network_membership_passes','network_pass_agreements','network_pass_commands','customer_network_pass_holders'] LOOP
  FOR policy_row IN SELECT polname FROM pg_catalog.pg_policy WHERE polrelid=to_regclass(format('public.%I',item)) LOOP
   EXECUTE format('DROP POLICY %I ON public.%I',policy_row.polname,item);
  END LOOP;
 END LOOP;
END $$;
ALTER TABLE public.network_membership_networks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_membership_networks FORCE ROW LEVEL SECURITY;
CREATE POLICY network_owner_read ON public.network_membership_networks FOR SELECT TO stuvin_app USING("ownerOrgId"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_context('org.settings.read'));
CREATE POLICY network_owner_insert ON public.network_membership_networks FOR INSERT TO stuvin_app WITH CHECK("ownerOrgId"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_context('org.settings.write'));
ALTER TABLE public.network_pass_agreements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_pass_agreements FORCE ROW LEVEL SECURITY;
CREATE POLICY network_agreement_read ON public.network_pass_agreements FOR SELECT TO stuvin_app USING(
 NULLIF(current_setting('app.current_organization_id',true),'') IN ("issuerOrganizationId","partnerOrganizationId") AND public.stuvin_network_context('org.settings.read'));
CREATE POLICY network_agreement_insert ON public.network_pass_agreements FOR INSERT TO stuvin_app WITH CHECK(
 NULLIF(current_setting('app.current_organization_id',true),'') IN ("issuerOrganizationId","partnerOrganizationId") AND public.stuvin_network_context('org.settings.write'));
CREATE POLICY network_agreement_update ON public.network_pass_agreements FOR UPDATE TO stuvin_app USING(
 NULLIF(current_setting('app.current_organization_id',true),'') IN ("issuerOrganizationId","partnerOrganizationId") AND public.stuvin_network_context('org.settings.write')) WITH CHECK(
 NULLIF(current_setting('app.current_organization_id',true),'') IN ("issuerOrganizationId","partnerOrganizationId") AND public.stuvin_network_context('org.settings.write'));
ALTER TABLE public.network_pass_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_pass_commands FORCE ROW LEVEL SECURITY;
CREATE POLICY network_command_read ON public.network_pass_commands FOR SELECT TO stuvin_app USING(
 NULLIF(current_setting('app.current_organization_id',true),'') IN ("issuerOrganizationId","partnerOrganizationId") AND public.stuvin_network_context('org.settings.read'));
CREATE POLICY network_command_insert ON public.network_pass_commands FOR INSERT TO stuvin_app WITH CHECK(
 "organizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND "actorId"=NULLIF(current_setting('app.current_user_id',true),'')
 AND "sessionId"=NULLIF(current_setting('app.current_session_id',true),'') AND public.stuvin_network_context('org.settings.write'));
ALTER TABLE public.network_membership_passes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_membership_passes FORCE ROW LEVEL SECURITY;
CREATE POLICY network_pass_read ON public.network_membership_passes FOR SELECT TO stuvin_app USING(public.stuvin_network_context('org.settings.read') AND (
 "issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'')
 OR ("issuerState"='LEGACY_REVIEW' AND EXISTS(SELECT 1 FROM public.network_membership_networks n WHERE n.id="networkId" AND n."ownerOrgId"=NULLIF(current_setting('app.current_organization_id',true),'')))
 OR EXISTS(SELECT 1 FROM public.network_pass_agreements a WHERE a."passId"=network_membership_passes.id AND a."partnerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),''))
));
CREATE POLICY network_pass_insert ON public.network_membership_passes FOR INSERT TO stuvin_app WITH CHECK("issuerState"='RECORDED' AND "issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_context('org.settings.write'));
ALTER TABLE public.customer_network_pass_holders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_network_pass_holders FORCE ROW LEVEL SECURITY;
CREATE POLICY network_holder_customer_owner_read ON public.customer_network_pass_holders FOR SELECT TO stuvin_app USING(EXISTS(
 SELECT 1 FROM public.customer_profiles c WHERE c.id="customerId" AND c."organizationId"=NULLIF(current_setting('app.current_organization_id',true),'')
 AND CASE WHEN c."userId"=NULLIF(current_setting('app.current_user_id',true),'') THEN EXISTS(
  SELECT 1 FROM public.sessions s JOIN public.users u ON u.id=s."userId" WHERE s.id=NULLIF(current_setting('app.current_session_id',true),'')
   AND u.id=c."userId" AND u."disabledAt" IS NULL AND s."expiresAt">statement_timestamp()) ELSE public.stuvin_network_context('org.settings.read') END
));
DO $$ DECLARE item TEXT; columns TEXT; BEGIN
 FOREACH item IN ARRAY ARRAY['network_membership_networks','network_membership_passes','network_pass_agreements','network_pass_commands','customer_network_pass_holders'] LOOP
  SELECT string_agg(format('%I',attname),',' ORDER BY attnum) INTO columns FROM pg_attribute WHERE attrelid=to_regclass(format('public.%I',item)) AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE SELECT (%s),INSERT (%s),UPDATE (%s),REFERENCES (%s) ON TABLE public.%I FROM PUBLIC,stuvin_app,stuvin_platform_admin',columns,columns,columns,columns,item);
 END LOOP;
END $$;
REVOKE ALL ON public.network_membership_networks,public.network_membership_passes,public.network_pass_agreements,public.network_pass_commands,public.customer_network_pass_holders FROM PUBLIC,stuvin_app,stuvin_platform_admin;
GRANT SELECT,INSERT ON public.network_membership_networks,public.network_membership_passes,public.network_pass_commands TO stuvin_app;
GRANT SELECT,INSERT,UPDATE ON public.network_pass_agreements TO stuvin_app;
GRANT SELECT ON public.customer_network_pass_holders TO stuvin_app;
GRANT SELECT ON public.network_membership_networks,public.network_membership_passes,public.network_pass_agreements,public.network_pass_commands,public.customer_network_pass_holders TO stuvin_platform_admin;
COMMIT;
