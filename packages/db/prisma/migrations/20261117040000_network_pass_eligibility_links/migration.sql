-- STUVIN Network Pass C2: explicit host eligibility and unlisted source links.
-- No C1 terms, price, holder, payment or redemption definition is rewritten.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE UNIQUE INDEX network_c2_class_tenant_key ON public.class_schedules("organizationId",id);
CREATE UNIQUE INDEX network_c2_profile_offering_key ON public.appointment_service_profiles("organizationId",id,"offeringId");

CREATE TABLE public.network_pass_c2_commands (
 id TEXT PRIMARY KEY, "organizationId" TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
 "actorId" TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 "sessionId" TEXT NOT NULL, "commandKey" UUID NOT NULL,
 "passId" TEXT NOT NULL, "issuerOrganizationId" TEXT NOT NULL,
 operation TEXT NOT NULL CHECK(operation IN ('SAVE_CONFIG','REVOKE_CONFIG','PUBLISH_LINK','REVOKE_LINK')),
 "intentHash" VARCHAR(64) NOT NULL CHECK("intentHash"~'^[a-f0-9]{64}$'), intent JSONB NOT NULL,
 result JSONB NOT NULL, "encryptedToken" JSONB, "recordedAt" TIMESTAMP(3) NOT NULL,
 UNIQUE("organizationId","commandKey"), UNIQUE(id,"organizationId"),
 FOREIGN KEY("passId","issuerOrganizationId") REFERENCES public.network_membership_passes(id,"issuerOrganizationId") ON DELETE RESTRICT,
 CHECK(jsonb_typeof(intent)='object' AND jsonb_typeof(result)='object'),
 CHECK((operation='PUBLISH_LINK' AND jsonb_typeof("encryptedToken")='object') OR (operation<>'PUBLISH_LINK' AND "encryptedToken" IS NULL))
);
CREATE TABLE public.network_pass_c2_configs (
 id TEXT PRIMARY KEY, "passId" TEXT NOT NULL, "issuerOrganizationId" TEXT NOT NULL,
 "serviceOrganizationId" TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
 version INTEGER NOT NULL CHECK(version>0), binding JSONB NOT NULL,
 "agreementId" TEXT, "agreementVersion" INTEGER, "termsHash" VARCHAR(64),
 snapshot JSONB NOT NULL, "scopeHash" VARCHAR(64) NOT NULL, "catalogEvidence" JSONB NOT NULL,
 "catalogEvidenceHash" VARCHAR(64) NOT NULL, "commandId" TEXT NOT NULL UNIQUE,
 "confirmedAt" TIMESTAMP(3) NOT NULL,
 UNIQUE("passId","serviceOrganizationId",version), UNIQUE(id,"serviceOrganizationId"),
 UNIQUE(id,"serviceOrganizationId",version,"scopeHash"),
 FOREIGN KEY("passId","issuerOrganizationId") REFERENCES public.network_membership_passes(id,"issuerOrganizationId") ON DELETE RESTRICT,
 FOREIGN KEY("agreementId","passId","issuerOrganizationId","serviceOrganizationId") REFERENCES public.network_pass_agreements(id,"passId","issuerOrganizationId","partnerOrganizationId") ON DELETE RESTRICT,
 FOREIGN KEY("commandId","serviceOrganizationId") REFERENCES public.network_pass_c2_commands(id,"organizationId") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 CHECK(("serviceOrganizationId"="issuerOrganizationId" AND binding->>'kind'='ISSUER_LOCAL' AND "agreementId" IS NULL AND "agreementVersion" IS NULL AND "termsHash" IS NULL)
  OR ("serviceOrganizationId"<>"issuerOrganizationId" AND binding->>'kind'='PARTNER' AND "agreementId" IS NOT NULL AND "agreementVersion" IS NOT NULL AND "agreementVersion">0 AND "termsHash" IS NOT NULL AND "termsHash"~'^[a-f0-9]{64}$')),
 CHECK("scopeHash"~'^[a-f0-9]{64}$' AND "catalogEvidenceHash"~'^[a-f0-9]{64}$')
);
CREATE TABLE public.network_pass_c2_targets (
 "configId" TEXT NOT NULL, "serviceOrganizationId" TEXT NOT NULL, ordinal INTEGER NOT NULL CHECK(ordinal BETWEEN 0 AND 99),
 kind TEXT NOT NULL CHECK(kind IN ('CLASS_SCHEDULE','APPOINTMENT_SERVICE')),
 "classScheduleId" TEXT, "serviceProfileId" TEXT, "offeringId" TEXT,
 "venueMode" TEXT NOT NULL CHECK("venueMode" IN ('LOCATIONS','ONLINE')),
 "catalogSnapshot" JSONB NOT NULL,
 PRIMARY KEY("configId",ordinal), UNIQUE("configId","serviceOrganizationId",ordinal),
 FOREIGN KEY("configId","serviceOrganizationId") REFERENCES public.network_pass_c2_configs(id,"serviceOrganizationId") ON DELETE RESTRICT,
 FOREIGN KEY("serviceOrganizationId","classScheduleId") REFERENCES public.class_schedules("organizationId",id) ON DELETE RESTRICT,
 FOREIGN KEY("serviceOrganizationId","serviceProfileId","offeringId") REFERENCES public.appointment_service_profiles("organizationId",id,"offeringId") ON DELETE RESTRICT,
 FOREIGN KEY("serviceOrganizationId","offeringId") REFERENCES public.offerings("organizationId",id) ON DELETE RESTRICT,
 CHECK((kind='CLASS_SCHEDULE' AND "classScheduleId" IS NOT NULL AND "serviceProfileId" IS NULL AND "offeringId" IS NULL)
  OR (kind='APPOINTMENT_SERVICE' AND "classScheduleId" IS NULL AND "serviceProfileId" IS NOT NULL AND "offeringId" IS NOT NULL AND "venueMode"='LOCATIONS'))
);
CREATE UNIQUE INDEX network_c2_unique_class_target ON public.network_pass_c2_targets("configId","classScheduleId") WHERE kind='CLASS_SCHEDULE';
CREATE UNIQUE INDEX network_c2_unique_service_target ON public.network_pass_c2_targets("configId","serviceProfileId") WHERE kind='APPOINTMENT_SERVICE';
CREATE UNIQUE INDEX network_c2_unique_offering_target ON public.network_pass_c2_targets("configId","offeringId") WHERE kind='APPOINTMENT_SERVICE';
CREATE TABLE public.network_pass_c2_target_locations (
 "configId" TEXT NOT NULL, "serviceOrganizationId" TEXT NOT NULL, ordinal INTEGER NOT NULL,
 "locationId" TEXT NOT NULL,
 PRIMARY KEY("configId",ordinal,"locationId"),
 FOREIGN KEY("configId","serviceOrganizationId",ordinal) REFERENCES public.network_pass_c2_targets("configId","serviceOrganizationId",ordinal) ON DELETE RESTRICT,
 FOREIGN KEY("serviceOrganizationId","locationId") REFERENCES public.locations("organizationId",id) ON DELETE RESTRICT
);
CREATE TABLE public.network_pass_c2_config_revocations (
 "configId" TEXT PRIMARY KEY, "serviceOrganizationId" TEXT NOT NULL,
 "commandId" TEXT NOT NULL UNIQUE, reason TEXT NOT NULL CHECK(octet_length(reason)<=1000 AND char_length(btrim(reason))>=5),
 "revokedAt" TIMESTAMP(3) NOT NULL,
 FOREIGN KEY("configId","serviceOrganizationId") REFERENCES public.network_pass_c2_configs(id,"serviceOrganizationId") ON DELETE RESTRICT,
 FOREIGN KEY("commandId","serviceOrganizationId") REFERENCES public.network_pass_c2_commands(id,"organizationId") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE public.network_pass_c2_links (
 id TEXT PRIMARY KEY, "passId" TEXT NOT NULL, "issuerOrganizationId" TEXT NOT NULL,
 "sourceOrganizationId" TEXT NOT NULL, "configId" TEXT NOT NULL, "configVersion" INTEGER NOT NULL,
 "scopeHash" VARCHAR(64) NOT NULL, version INTEGER NOT NULL CHECK(version>0),
 "tokenDigest" VARCHAR(64) NOT NULL UNIQUE CHECK("tokenDigest"~'^[a-f0-9]{64}$'),
 "commandId" TEXT NOT NULL UNIQUE, "publishedAt" TIMESTAMP(3) NOT NULL,
 UNIQUE(id,"sourceOrganizationId"), UNIQUE("passId","sourceOrganizationId",version),
 FOREIGN KEY("passId","issuerOrganizationId") REFERENCES public.network_membership_passes(id,"issuerOrganizationId") ON DELETE RESTRICT,
 FOREIGN KEY("configId","sourceOrganizationId","configVersion","scopeHash") REFERENCES public.network_pass_c2_configs(id,"serviceOrganizationId",version,"scopeHash") ON DELETE RESTRICT,
 FOREIGN KEY("commandId","sourceOrganizationId") REFERENCES public.network_pass_c2_commands(id,"organizationId") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE public.network_pass_c2_link_revocations (
 "linkId" TEXT PRIMARY KEY, "sourceOrganizationId" TEXT NOT NULL,
 "commandId" TEXT NOT NULL UNIQUE, reason TEXT NOT NULL CHECK(octet_length(reason)<=1000 AND char_length(btrim(reason))>=5),
 "revokedAt" TIMESTAMP(3) NOT NULL,
 FOREIGN KEY("linkId","sourceOrganizationId") REFERENCES public.network_pass_c2_links(id,"sourceOrganizationId") ON DELETE RESTRICT,
 FOREIGN KEY("commandId","sourceOrganizationId") REFERENCES public.network_pass_c2_commands(id,"organizationId") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);

CREATE FUNCTION public.stuvin_network_c2_fresh(required TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 PERFORM public.stuvin_network_context(required);
 -- C1 uses statement_timestamp. Natural expiry during any command/pass/catalog wait
 -- must additionally be checked against the actual post-wait wall clock.
 IF NOT EXISTS(SELECT 1 FROM public.sessions s JOIN public.users u ON u.id=s."userId"
  WHERE s.id=NULLIF(current_setting('app.current_session_id',true),'')
   AND u.id=NULLIF(current_setting('app.current_user_id',true),'') AND u."disabledAt" IS NULL AND s."expiresAt">clock_timestamp()) THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PASS_C2_SESSION_UNAVAILABLE'; END IF;
 RETURN true;
END $fn$;
CREATE FUNCTION public.stuvin_network_c2_class_facts(c public.class_schedules) RETURNS JSONB
LANGUAGE SQL IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT jsonb_build_object('classType',($1)."classType",'deliveryMode',($1)."deliveryMode",'isPrivate',($1)."isPrivate",'maxCapacity',($1)."maxCapacity",
  'status',($1).status,'deletedAt',($1)."deletedAt",'locationId',($1)."locationId",'roomId',($1)."roomId",'offeringId',($1)."offeringId");
$fn$;
CREATE FUNCTION public.stuvin_network_c2_service_facts(s public.appointment_service_profiles,o public.offerings) RETURNS JSONB
LANGUAGE SQL IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT jsonb_build_object('serviceVersion',($1).version,'serviceStatus',($1).status,'durationMinutes',($1)."durationMinutes",'offeringId',($1)."offeringId",
  'offeringVersion',($2).version,'offeringStatus',($2).status,'offeringType',($2).type,'offeringDeletedAt',($2)."deletedAt",'isAllLocations',($2)."isAllLocations");
$fn$;
-- Readonly point-scoped metadata locks use the same explicit reader role as C1.
-- Their preexisting metadata SELECT/UPDATE (row-lock) privilege is not widened here.
-- NEW admission locks BOTH issuer and acting host orgs exclusively NOWAIT, including when no subscription
-- exists: this conflicts with the FK KEY SHARE lock of a concurrent first insert.
-- NOWAIT avoids waiting for an upgrade while another caller holds C1 context SHARE.
-- This also closes the acting host first-subscription gap inherited from a SHARE-only C1 context.
-- History/revoke/replay/copy use non-admitting binding reads and the live projection.
CREATE VIEW public.stuvin_network_c2_issuer_org_rows WITH (security_barrier=true) AS
 SELECT issuer.id,(issuer."deletedAt" IS NULL) ready
 FROM public.network_membership_passes p JOIN public.organizations issuer ON issuer.id IN (p."issuerOrganizationId",NULLIF(current_setting('app.current_organization_id',true),''))
 WHERE p.id=NULLIF(current_setting('app.network_c2_issuer_pass_id',true),'')
 AND (p."issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') OR EXISTS(SELECT 1 FROM public.network_pass_agreements a WHERE a."passId"=p.id AND a."partnerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'')))
 AND public.stuvin_network_c2_fresh('org.settings.read') ORDER BY issuer.id FOR UPDATE OF issuer NOWAIT;
CREATE VIEW public.stuvin_network_c2_issuer_subscription_rows WITH (security_barrier=true) AS
 SELECT sub."organizationId" id,(sub.status::TEXT NOT IN ('SUSPENDED','CANCELLED','TRIAL_EXPIRED','ARCHIVED')) ready
 FROM public.network_membership_passes p JOIN public.platform_subscriptions sub ON sub."organizationId" IN (p."issuerOrganizationId",NULLIF(current_setting('app.current_organization_id',true),''))
 WHERE p.id=NULLIF(current_setting('app.network_c2_issuer_pass_id',true),'')
 AND (p."issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') OR EXISTS(SELECT 1 FROM public.network_pass_agreements a WHERE a."passId"=p.id AND a."partnerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'')))
 AND public.stuvin_network_c2_fresh('org.settings.read') ORDER BY sub."organizationId" FOR SHARE OF sub NOWAIT;
ALTER VIEW public.stuvin_network_c2_issuer_org_rows OWNER TO stuvin_platform_admin;
ALTER VIEW public.stuvin_network_c2_issuer_subscription_rows OWNER TO stuvin_platform_admin;
REVOKE ALL ON public.stuvin_network_c2_issuer_org_rows,public.stuvin_network_c2_issuer_subscription_rows FROM PUBLIC,stuvin_app;
GRANT SELECT ON public.stuvin_network_c2_issuer_org_rows,public.stuvin_network_c2_issuer_subscription_rows TO stuvin_app,stuvin_platform_admin;
CREATE FUNCTION public.stuvin_network_c2_issuer_ready(pass_id TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE previous TEXT:=current_setting('app.network_c2_issuer_pass_id',true); org_ready BOOLEAN; sub_ready BOOLEAN;
BEGIN
 PERFORM public.stuvin_network_c2_fresh('org.settings.read');
 PERFORM set_config('app.network_c2_issuer_pass_id',pass_id,true);
 SELECT bool_and(ready) INTO org_ready FROM public.stuvin_network_c2_issuer_org_rows;
 SELECT bool_and(ready) INTO sub_ready FROM public.stuvin_network_c2_issuer_subscription_rows;
 PERFORM set_config('app.network_c2_issuer_pass_id',COALESCE(previous,''),true);
 PERFORM public.stuvin_network_c2_fresh('org.settings.read');
 -- An absent row here is actual owner-reader absence, never app RLS filtering.
 RETURN COALESCE(org_ready,false) AND COALESCE(sub_ready,true);
EXCEPTION WHEN OTHERS THEN
 PERFORM set_config('app.network_c2_issuer_pass_id',COALESCE(previous,''),true); RAISE;
END $fn$;

CREATE FUNCTION public.stuvin_network_c2_binding(pass_id TEXT, requested JSONB, require_live BOOLEAN DEFAULT true) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE p public.network_membership_passes; a public.network_pass_agreements; org TEXT:=NULLIF(current_setting('app.current_organization_id',true),''); result JSONB;
BEGIN
 SELECT * INTO p FROM public.network_membership_passes WHERE id=pass_id;
 IF p.id IS NULL OR p."issuerState"<>'RECORDED' OR (require_live AND (p.status<>'ACTIVE' OR p."deletedAt" IS NOT NULL)) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_UNAVAILABLE'; END IF;
 IF require_live AND NOT public.stuvin_network_c2_issuer_ready(pass_id) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_UNAVAILABLE'; END IF;
 IF org=p."issuerOrganizationId" THEN result:=jsonb_build_object('kind','ISSUER_LOCAL','passVersion',p.version);
 ELSE
  SELECT * INTO a FROM public.network_pass_agreements WHERE "passId"=p.id AND "issuerOrganizationId"=p."issuerOrganizationId" AND "partnerOrganizationId"=org;
  IF a.id IS NULL OR (require_live AND a.status<>'ACCEPTED') THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_UNAVAILABLE'; END IF;
  result:=jsonb_build_object('kind','PARTNER','passVersion',p.version,'agreementId',a.id,'agreementVersion',a.version,'termsHash',a."termsHash");
 END IF;
 IF requested IS NOT NULL AND requested IS DISTINCT FROM result THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_BINDING_CHANGED'; END IF;
 RETURN result;
END $fn$;

-- Canonical selections are an explicit finite allowlist. Empty targets mean no
-- eligible target; ONLINE never derives from a missing physical location.
CREATE FUNCTION public.stuvin_network_c2_catalog(org TEXT, targets JSONB, lock_rows BOOLEAN DEFAULT true) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE target JSONB; venue JSONB; loc TEXT; previous_key TEXT:=''; target_key TEXT; seen_offerings TEXT[]:=ARRAY[]::TEXT[];
 c public.class_schedules; s public.appointment_service_profiles; o public.offerings; r public.rooms; l public.locations;
 facts JSONB; locations JSONB; evidence JSONB:='[]'::JSONB; resolved_location TEXT; index_no INTEGER:=0; allowed BOOLEAN;
BEGIN
 IF org IS DISTINCT FROM NULLIF(current_setting('app.current_organization_id',true),'') THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PASS_C2_CONTEXT_REQUIRED'; END IF;
 PERFORM public.stuvin_network_c2_fresh('org.settings.read');
 IF jsonb_typeof(targets) IS DISTINCT FROM 'array' OR jsonb_array_length(targets)>100 THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_INPUT_INVALID'; END IF;
 FOR target IN SELECT value FROM jsonb_array_elements(targets) LOOP
  venue:=target->'venueScope'; locations:='[]'::JSONB; resolved_location:=NULL;
  IF jsonb_typeof(target) IS DISTINCT FROM 'object' OR jsonb_typeof(venue) IS DISTINCT FROM 'object'
   OR EXISTS(SELECT 1 FROM jsonb_object_keys(venue) AS k(key) WHERE k.key NOT IN ('mode','locationIds')) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_INPUT_INVALID'; END IF;
  IF target->>'kind'='CLASS_SCHEDULE' THEN
   IF (SELECT count(*) FROM jsonb_object_keys(target))<>3 OR EXISTS(SELECT 1 FROM jsonb_object_keys(target) AS k(key) WHERE k.key NOT IN ('kind','classScheduleId','venueScope')) OR jsonb_typeof(target->'classScheduleId') IS DISTINCT FROM 'string' OR COALESCE(target->>'classScheduleId','')!~'^[A-Za-z0-9_-]{1,200}$' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_INPUT_INVALID'; END IF;
   IF lock_rows THEN SELECT * INTO c FROM public.class_schedules WHERE "organizationId"=org AND id=target->>'classScheduleId' FOR SHARE NOWAIT;
   ELSE SELECT * INTO c FROM public.class_schedules WHERE "organizationId"=org AND id=target->>'classScheduleId'; END IF;
   IF c.id IS NULL OR c."deletedAt" IS NOT NULL OR c.status::TEXT NOT IN ('SCHEDULED','ONGOING') OR c."classType" NOT IN ('CLASS','COURSE','SEMESTER','PRIVATE_CLASS','WORKSHOP')
    OR c."deliveryMode" NOT IN ('IN_PERSON','ONLINE') OR ((c."isPrivate" OR c."classType"='PRIVATE_CLASS') AND COALESCE(c."maxCapacity",0)<1) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_CATALOG_UNAVAILABLE'; END IF;
   IF c."roomId" IS NOT NULL THEN
    IF lock_rows THEN SELECT * INTO r FROM public.rooms WHERE "organizationId"=org AND id=c."roomId" FOR SHARE NOWAIT;
    ELSE SELECT * INTO r FROM public.rooms WHERE "organizationId"=org AND id=c."roomId"; END IF;
    IF r.id IS NULL OR r."deletedAt" IS NOT NULL OR r.status::TEXT<>'ACTIVE' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_CATALOG_UNAVAILABLE'; END IF;
    IF c."locationId" IS NOT NULL AND c."locationId" IS DISTINCT FROM r."locationId" THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_CATALOG_UNAVAILABLE'; END IF;
    resolved_location:=r."locationId";
   ELSE resolved_location:=c."locationId"; END IF;
   facts:=public.stuvin_network_c2_class_facts(c)||jsonb_build_object('resolvedLocationId',resolved_location);
   target_key:='CLASS_SCHEDULE:'||c.id;
   IF (venue->>'mode'='ONLINE' AND (venue<>jsonb_build_object('mode','ONLINE') OR c."deliveryMode"<>'ONLINE'))
    OR (venue->>'mode'='LOCATIONS' AND c."deliveryMode"<>'IN_PERSON') THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_CATALOG_UNAVAILABLE'; END IF;
  ELSIF target->>'kind'='APPOINTMENT_SERVICE' THEN
   IF (SELECT count(*) FROM jsonb_object_keys(target))<>4 OR EXISTS(SELECT 1 FROM jsonb_object_keys(target) AS k(key) WHERE k.key NOT IN ('kind','serviceProfileId','offeringId','venueScope')) OR jsonb_typeof(target->'serviceProfileId') IS DISTINCT FROM 'string' OR jsonb_typeof(target->'offeringId') IS DISTINCT FROM 'string' OR COALESCE(target->>'serviceProfileId','')!~'^[A-Za-z0-9_-]{1,200}$' OR COALESCE(target->>'offeringId','')!~'^[A-Za-z0-9_-]{1,200}$' OR target->>'offeringId'=ANY(seen_offerings) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_INPUT_INVALID'; END IF;
   seen_offerings:=array_append(seen_offerings,target->>'offeringId');
   IF lock_rows THEN
    SELECT * INTO s FROM public.appointment_service_profiles WHERE "organizationId"=org AND id=target->>'serviceProfileId' AND "offeringId"=target->>'offeringId' FOR SHARE NOWAIT;
    SELECT * INTO o FROM public.offerings WHERE "organizationId"=org AND id=target->>'offeringId' FOR SHARE NOWAIT;
   ELSE SELECT * INTO s FROM public.appointment_service_profiles WHERE "organizationId"=org AND id=target->>'serviceProfileId' AND "offeringId"=target->>'offeringId'; SELECT * INTO o FROM public.offerings WHERE "organizationId"=org AND id=target->>'offeringId'; END IF;
   IF s.id IS NULL OR o.id IS NULL OR s.status<>'ACTIVE' OR o.status::TEXT<>'ACTIVE' OR o.type::TEXT<>'SERVICE' OR o."deletedAt" IS NOT NULL OR venue->>'mode' IS DISTINCT FROM 'LOCATIONS' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_CATALOG_UNAVAILABLE'; END IF;
   facts:=public.stuvin_network_c2_service_facts(s,o); target_key:='APPOINTMENT_SERVICE:'||s.id;
  ELSE RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_INPUT_INVALID'; END IF;
  IF target_key COLLATE "C" <=previous_key COLLATE "C" THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_INPUT_INVALID'; END IF; previous_key:=target_key;
  IF venue->>'mode'='LOCATIONS' THEN
   IF (SELECT count(*) FROM jsonb_object_keys(venue))<>2 OR jsonb_typeof(venue->'locationIds') IS DISTINCT FROM 'array' OR jsonb_array_length(venue->'locationIds') NOT BETWEEN 1 AND 50
    OR (SELECT jsonb_agg(v ORDER BY v COLLATE "C") FROM (SELECT DISTINCT value v FROM jsonb_array_elements_text(venue->'locationIds')) q) IS DISTINCT FROM venue->'locationIds' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_INPUT_INVALID'; END IF;
   FOR loc IN SELECT value FROM jsonb_array_elements_text(venue->'locationIds') LOOP
    IF loc!~'^[A-Za-z0-9_-]{1,200}$' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_INPUT_INVALID'; END IF;
    IF lock_rows THEN SELECT * INTO l FROM public.locations WHERE "organizationId"=org AND id=loc FOR SHARE NOWAIT;
    ELSE SELECT * INTO l FROM public.locations WHERE "organizationId"=org AND id=loc; END IF;
    IF l.id IS NULL OR l.status::TEXT<>'ACTIVE' OR l."deletedAt" IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_CATALOG_UNAVAILABLE'; END IF;
    IF target->>'kind'='APPOINTMENT_SERVICE' AND NOT o."isAllLocations" THEN
     IF lock_rows THEN PERFORM id FROM public.offering_location_availabilities WHERE "organizationId"=org AND "offeringId"=o.id AND "locationId"=loc FOR SHARE NOWAIT; allowed:=FOUND;
     ELSE SELECT EXISTS(SELECT 1 FROM public.offering_location_availabilities WHERE "organizationId"=org AND "offeringId"=o.id AND "locationId"=loc) INTO allowed; END IF;
     IF NOT allowed THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_CATALOG_UNAVAILABLE'; END IF;
    END IF;
    locations:=locations||jsonb_build_array(jsonb_build_object('id',l.id,'status',l.status,'deletedAt',l."deletedAt"));
   END LOOP;
   IF target->>'kind'='CLASS_SCHEDULE' AND (resolved_location IS NULL OR NOT (venue->'locationIds' ? resolved_location)) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_CATALOG_UNAVAILABLE'; END IF;
  ELSIF venue IS DISTINCT FROM jsonb_build_object('mode','ONLINE') OR target->>'kind'<>'CLASS_SCHEDULE' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_INPUT_INVALID'; END IF;
  evidence:=evidence||jsonb_build_array(jsonb_build_object('ordinal',index_no,'target',target,'facts',facts,'locations',locations)); index_no:=index_no+1;
 END LOOP;
 RETURN evidence;
END $fn$;

CREATE FUNCTION public.stuvin_network_c2_preview(pass_id TEXT,binding JSONB,expected_version INTEGER,targets JSONB) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org TEXT:=NULLIF(current_setting('app.current_organization_id',true),''); p public.network_membership_passes; current_binding JSONB; snap JSONB; evidence JSONB;
BEGIN
 PERFORM public.stuvin_network_c2_fresh('org.settings.write');
 PERFORM pg_advisory_xact_lock(hashtextextended('network-pass:'||pass_id,0));
 PERFORM public.stuvin_network_c2_fresh('org.settings.write');
 IF expected_version IS NULL OR expected_version<0 OR expected_version>2147483645 THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_INPUT_INVALID'; END IF;
 current_binding:=public.stuvin_network_c2_binding(pass_id,binding,true);
 SELECT * INTO p FROM public.network_membership_passes WHERE id=pass_id;
 evidence:=public.stuvin_network_c2_catalog(org,targets,true);
 snap:=jsonb_build_object('schemaVersion',1,'configVersion',expected_version+1,'passId',p.id,'passVersion',p.version,
  'issuerOrganizationId',p."issuerOrganizationId",'serviceOrganizationId',org,'binding',current_binding,'targets',targets);
 PERFORM public.stuvin_network_c2_fresh('org.settings.write');
 RETURN jsonb_build_object('scopeSnapshot',snap,'scopeHash',public.stuvin_network_hash(snap),'catalogEvidenceHash',public.stuvin_network_hash(evidence),'publishable',jsonb_array_length(targets)>0,'checkoutAvailable',false);
END $fn$;
CREATE FUNCTION public.stuvin_network_c2_config_view(c public.network_pass_c2_configs) RETURNS JSONB
LANGUAGE SQL VOLATILE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT jsonb_build_object('id',($1).id,'version',($1).version,
  'status',CASE WHEN EXISTS(SELECT 1 FROM public.network_pass_c2_config_revocations r WHERE r."configId"=($1).id) THEN 'REVOKED' ELSE 'CONFIRMED' END,
  'scopeHash',($1)."scopeHash",'catalogEvidenceHash',($1)."catalogEvidenceHash",'snapshot',($1).snapshot,'checkoutAvailable',false);
$fn$;
CREATE FUNCTION public.stuvin_network_c2_link_view(l public.network_pass_c2_links) RETURNS JSONB
LANGUAGE SQL VOLATILE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT jsonb_build_object('id',($1).id,'version',($1).version,
  'status',CASE WHEN EXISTS(SELECT 1 FROM public.network_pass_c2_link_revocations r WHERE r."linkId"=($1).id) THEN 'REVOKED' ELSE 'PUBLISHED' END,
  'visibility','UNLISTED','configId',($1)."configId",'configVersion',($1)."configVersion",'scopeHash',($1)."scopeHash",'binding',(SELECT c.snapshot->'binding' FROM public.network_pass_c2_configs c WHERE c.id=($1)."configId" AND c."serviceOrganizationId"=($1)."sourceOrganizationId"),'checkoutAvailable',false);
$fn$;
CREATE FUNCTION public.stuvin_network_c2_encrypted_token(value JSONB) RETURNS BOOLEAN
LANGUAGE SQL IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT COALESCE(jsonb_typeof(value)='object' AND octet_length(value::TEXT)<=1024 AND value->'version'='1'::JSONB
  AND (SELECT count(*)=5 AND bool_and(k.key IN ('version','keyId','iv','ciphertext','tag')) FROM jsonb_object_keys(value) AS k(key))
  AND value->>'keyId'~'^[A-Za-z0-9_-]{1,32}$' AND value->>'iv'~'^[A-Za-z0-9_-]{16}$'
  AND value->>'tag'~'^[A-Za-z0-9_-]{21}[AQgw]$' AND value->>'ciphertext'~'^[A-Za-z0-9_-]{57}[AQgw]$'
  AND jsonb_typeof(value->'keyId')='string' AND jsonb_typeof(value->'iv')='string' AND jsonb_typeof(value->'ciphertext')='string' AND jsonb_typeof(value->'tag')='string',false);
$fn$;

CREATE FUNCTION public.stuvin_guard_network_c2_effect() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org TEXT:=NULLIF(current_setting('app.current_organization_id',true),''); c public.network_pass_c2_configs; l public.network_pass_c2_links;
 view JSONB; target JSONB; e JSONB; latest INTEGER; current_hash TEXT; source_org TEXT; pass_id TEXT;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='IMMUTABLE_NETWORK_PASS_C2_HISTORY'; END IF;
 PERFORM public.stuvin_network_c2_fresh('org.settings.write');
 IF TG_TABLE_NAME='network_pass_c2_configs' THEN
  IF NEW."serviceOrganizationId" IS DISTINCT FROM org THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PASS_C2_CONTEXT_REQUIRED'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('network-pass:'||NEW."passId",0));
  SELECT max(version) INTO latest FROM public.network_pass_c2_configs WHERE "passId"=NEW."passId" AND "serviceOrganizationId"=org;
  IF NEW.version<>COALESCE(latest,0)+1 THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_VERSION_CONFLICT'; END IF;
  view:=public.stuvin_network_c2_preview(NEW."passId",NEW.binding,NEW.version-1,NEW.snapshot->'targets');
  e:=public.stuvin_network_c2_catalog(org,NEW.snapshot->'targets',true);
  IF NEW.snapshot IS DISTINCT FROM view->'scopeSnapshot' OR NEW."scopeHash" IS DISTINCT FROM view->>'scopeHash'
   OR NEW."catalogEvidence" IS DISTINCT FROM e OR NEW."catalogEvidenceHash" IS DISTINCT FROM view->>'catalogEvidenceHash'
   OR NEW."issuerOrganizationId" IS DISTINCT FROM NEW.snapshot->>'issuerOrganizationId'
   OR NEW."agreementId" IS DISTINCT FROM NEW.binding->>'agreementId'
   OR NEW."agreementVersion" IS DISTINCT FROM (NEW.binding->>'agreementVersion')::INTEGER
   OR NEW."termsHash" IS DISTINCT FROM NEW.binding->>'termsHash' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_EVIDENCE_INVALID'; END IF;
  NEW."confirmedAt":=clock_timestamp() AT TIME ZONE 'UTC';
 ELSIF TG_TABLE_NAME IN ('network_pass_c2_targets','network_pass_c2_target_locations') THEN
  SELECT * INTO c FROM public.network_pass_c2_configs WHERE id=NEW."configId" AND "serviceOrganizationId"=org;
  IF c.id IS NULL OR NEW."serviceOrganizationId" IS DISTINCT FROM org THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PASS_C2_CONTEXT_REQUIRED'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('network-pass:'||c."passId",0));
  target:=c.snapshot->'targets'->NEW.ordinal; e:=c."catalogEvidence"->NEW.ordinal;
  IF target IS NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_EVIDENCE_INVALID'; END IF;
  IF TG_TABLE_NAME='network_pass_c2_targets' THEN
   IF NEW.kind IS DISTINCT FROM target->>'kind' OR NEW."classScheduleId" IS DISTINCT FROM target->>'classScheduleId'
    OR NEW."serviceProfileId" IS DISTINCT FROM target->>'serviceProfileId' OR NEW."offeringId" IS DISTINCT FROM target->>'offeringId'
    OR NEW."venueMode" IS DISTINCT FROM target->'venueScope'->>'mode' OR NEW."catalogSnapshot" IS DISTINCT FROM e THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_EVIDENCE_INVALID'; END IF;
  ELSIF target->'venueScope'->>'mode' IS DISTINCT FROM 'LOCATIONS' OR NOT (target->'venueScope'->'locationIds' ? NEW."locationId") THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_EVIDENCE_INVALID'; END IF;
 ELSIF TG_TABLE_NAME='network_pass_c2_links' THEN
  IF NEW."sourceOrganizationId" IS DISTINCT FROM org THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PASS_C2_CONTEXT_REQUIRED'; END IF;
  SELECT * INTO c FROM public.network_pass_c2_configs WHERE id=NEW."configId" AND "serviceOrganizationId"=org;
  IF c.id IS NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_UNAVAILABLE'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('network-pass:'||c."passId",0));
  PERFORM public.stuvin_network_c2_binding(c."passId",c.binding,true);
  IF NEW."passId" IS DISTINCT FROM c."passId" OR NEW."issuerOrganizationId" IS DISTINCT FROM c."issuerOrganizationId"
   OR NEW."configVersion"<>c.version OR NEW."scopeHash" IS DISTINCT FROM c."scopeHash"
   OR EXISTS(SELECT 1 FROM public.network_pass_c2_config_revocations r WHERE r."configId"=c.id)
   OR EXISTS(SELECT 1 FROM public.network_pass_c2_configs n WHERE n."passId"=c."passId" AND n."serviceOrganizationId"=org AND n.version>c.version)
   OR jsonb_array_length(c.snapshot->'targets')=0
   OR public.stuvin_network_c2_catalog(org,c.snapshot->'targets',true) IS DISTINCT FROM c."catalogEvidence" THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_CONFIG_CHANGED'; END IF;
  SELECT COALESCE(max(version),0)+1 INTO latest FROM public.network_pass_c2_links WHERE "passId"=c."passId" AND "sourceOrganizationId"=org;
  IF NEW.version<>latest THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_VERSION_CONFLICT'; END IF;
  NEW."publishedAt":=clock_timestamp() AT TIME ZONE 'UTC';
 ELSE
  IF TG_TABLE_NAME='network_pass_c2_config_revocations' THEN
   SELECT * INTO c FROM public.network_pass_c2_configs WHERE id=NEW."configId" AND "serviceOrganizationId"=org; source_org:=NEW."serviceOrganizationId";pass_id:=c."passId";
  ELSE SELECT * INTO l FROM public.network_pass_c2_links WHERE id=NEW."linkId" AND "sourceOrganizationId"=org;source_org:=NEW."sourceOrganizationId";pass_id:=l."passId"; END IF;
  IF pass_id IS NULL OR source_org IS DISTINCT FROM org THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PASS_C2_CONTEXT_REQUIRED'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('network-pass:'||pass_id,0)); NEW."revokedAt":=clock_timestamp() AT TIME ZONE 'UTC';
 END IF;
 PERFORM public.stuvin_network_c2_fresh('org.settings.write'); RETURN NEW;
END $fn$;
DO $create_guards$ DECLARE tab TEXT; BEGIN
 FOREACH tab IN ARRAY ARRAY['network_pass_c2_configs','network_pass_c2_targets','network_pass_c2_target_locations','network_pass_c2_config_revocations','network_pass_c2_links','network_pass_c2_link_revocations'] LOOP
  EXECUTE format('CREATE TRIGGER stuvin_network_c2_effect_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_network_c2_effect()',tab);
 END LOOP;
END $create_guards$;

CREATE FUNCTION public.stuvin_network_c2_receipt(command public.network_pass_c2_commands) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE c public.network_pass_c2_configs; l public.network_pass_c2_links; value JSONB;
BEGIN
 IF command.operation IN ('SAVE_CONFIG','REVOKE_CONFIG') THEN
  IF command.operation='SAVE_CONFIG' THEN SELECT * INTO c FROM public.network_pass_c2_configs WHERE "commandId"=command.id;
  ELSE SELECT x.* INTO c FROM public.network_pass_c2_configs x JOIN public.network_pass_c2_config_revocations r ON r."configId"=x.id WHERE r."commandId"=command.id; END IF;
  IF c.id IS NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_JOURNAL_REQUIRED'; END IF;
  value:=jsonb_build_object('config',public.stuvin_network_c2_config_view(c)||jsonb_build_object('status',CASE WHEN command.operation='SAVE_CONFIG' THEN 'CONFIRMED' ELSE 'REVOKED' END));
 ELSE
  IF command.operation='PUBLISH_LINK' THEN SELECT * INTO l FROM public.network_pass_c2_links WHERE "commandId"=command.id;
  ELSE SELECT x.* INTO l FROM public.network_pass_c2_links x JOIN public.network_pass_c2_link_revocations r ON r."linkId"=x.id WHERE r."commandId"=command.id; END IF;
  SELECT * INTO c FROM public.network_pass_c2_configs WHERE id=l."configId";
  IF l.id IS NULL OR c.id IS NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_JOURNAL_REQUIRED'; END IF;
  value:=jsonb_build_object('link',public.stuvin_network_c2_link_view(l)||jsonb_build_object('status',CASE WHEN command.operation='PUBLISH_LINK' THEN 'PUBLISHED' ELSE 'REVOKED' END));
 END IF;
 RETURN value||jsonb_build_object('schemaVersion',1,'commandId',command.id,'commandKey',command."commandKey",'organizationId',command."organizationId",'actorId',command."actorId",'intentHash',command."intentHash",
  'operation',command.operation,'passId',command."passId",'issuerOrganizationId',command."issuerOrganizationId",'serviceOrganizationId',command."organizationId",'binding',c.binding,'checkoutAvailable',false);
END $fn$;
CREATE FUNCTION public.stuvin_guard_network_c2_command() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE c public.network_pass_c2_configs; l public.network_pass_c2_links; intent JSONB; expected_hash TEXT; previous public.network_pass_c2_configs; allowed_keys TEXT[];
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='IMMUTABLE_NETWORK_PASS_C2_COMMAND'; END IF;
 PERFORM public.stuvin_network_c2_fresh('org.settings.write');
 IF NEW."organizationId" IS DISTINCT FROM NULLIF(current_setting('app.current_organization_id',true),'') OR NEW."actorId" IS DISTINCT FROM NULLIF(current_setting('app.current_user_id',true),'') OR NEW."sessionId" IS DISTINCT FROM NULLIF(current_setting('app.current_session_id',true),'')
  OR NEW.id!~'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  OR NEW."commandKey"::TEXT!~'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PASS_C2_CONTEXT_REQUIRED'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('network-pass:'||NEW."passId",0));
 intent:=NEW.intent;
 allowed_keys:=ARRAY['schemaVersion','operation','passId','expectedBinding']||CASE NEW.operation
  WHEN 'SAVE_CONFIG' THEN ARRAY['expectedConfigVersion','expectedConfigHash','scopeHash','catalogEvidenceHash','targets']
  WHEN 'REVOKE_CONFIG' THEN ARRAY['expectedConfigVersion','expectedConfigHash','reason']
  WHEN 'PUBLISH_LINK' THEN ARRAY['configVersion','scopeHash','expectedLinkVersion']
  ELSE ARRAY['linkId','expectedLinkVersion','reason'] END;
 IF NOT (intent ?& allowed_keys) OR EXISTS(SELECT 1 FROM jsonb_object_keys(intent) AS k(key) WHERE NOT (k.key=ANY(allowed_keys))) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_INTENT_INVALID'; END IF;
 IF jsonb_typeof(intent->'passId') IS DISTINCT FROM 'string' OR jsonb_typeof(intent->'operation') IS DISTINCT FROM 'string' OR intent->'schemaVersion' IS DISTINCT FROM '1'::JSONB OR intent->>'operation' IS DISTINCT FROM NEW.operation OR intent->>'passId' IS DISTINCT FROM NEW."passId"
  OR NEW."intentHash" IS DISTINCT FROM public.stuvin_network_hash(intent) OR octet_length(intent::TEXT)>65536
  OR intent ?| ARRAY['expectedScope','organizationId','actorId','sessionId','price','currency','issuerOrganizationId','sourceOrganizationId','token','tokenDigest','delivery','encryptedToken'] THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_INTENT_INVALID'; END IF;
 IF NEW.operation IN ('SAVE_CONFIG','REVOKE_CONFIG') AND (jsonb_typeof(intent->'expectedConfigVersion') IS DISTINCT FROM 'number' OR (NEW.operation='REVOKE_CONFIG' AND jsonb_typeof(intent->'reason') IS DISTINCT FROM 'string'))
  OR NEW.operation='PUBLISH_LINK' AND (jsonb_typeof(intent->'configVersion') IS DISTINCT FROM 'number' OR jsonb_typeof(intent->'expectedLinkVersion') IS DISTINCT FROM 'number')
  OR NEW.operation='REVOKE_LINK' AND (jsonb_typeof(intent->'linkId') IS DISTINCT FROM 'string' OR jsonb_typeof(intent->'expectedLinkVersion') IS DISTINCT FROM 'number' OR jsonb_typeof(intent->'reason') IS DISTINCT FROM 'string') THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_INTENT_INVALID'; END IF;
 IF NEW.operation IN ('SAVE_CONFIG','REVOKE_CONFIG') THEN
  IF NEW.operation='SAVE_CONFIG' THEN SELECT * INTO c FROM public.network_pass_c2_configs WHERE "commandId"=NEW.id;
  ELSE SELECT x.* INTO c FROM public.network_pass_c2_configs x JOIN public.network_pass_c2_config_revocations r ON r."configId"=x.id WHERE r."commandId"=NEW.id AND r.reason=intent->>'reason'; END IF;
 ELSE
  IF NEW.operation='PUBLISH_LINK' THEN SELECT * INTO l FROM public.network_pass_c2_links WHERE "commandId"=NEW.id;
  ELSE SELECT x.* INTO l FROM public.network_pass_c2_links x JOIN public.network_pass_c2_link_revocations r ON r."linkId"=x.id WHERE r."commandId"=NEW.id AND r.reason=intent->>'reason' AND x.id=intent->>'linkId'; END IF;
  SELECT * INTO c FROM public.network_pass_c2_configs WHERE id=l."configId";
  IF l.id IS NULL OR l."passId" IS DISTINCT FROM NEW."passId" OR l."sourceOrganizationId" IS DISTINCT FROM NEW."organizationId" THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_JOURNAL_REQUIRED'; END IF;
 END IF;
 IF c.id IS NULL OR c."passId" IS DISTINCT FROM NEW."passId" OR c."issuerOrganizationId" IS DISTINCT FROM NEW."issuerOrganizationId" OR c."serviceOrganizationId" IS DISTINCT FROM NEW."organizationId" OR c.binding IS DISTINCT FROM intent->'expectedBinding' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_EVIDENCE_INVALID'; END IF;
 IF NEW.operation='SAVE_CONFIG' THEN
  SELECT * INTO previous FROM public.network_pass_c2_configs WHERE "passId"=c."passId" AND "serviceOrganizationId"=c."serviceOrganizationId" AND version=c.version-1;
  IF (intent->>'expectedConfigVersion')::INTEGER IS DISTINCT FROM c.version-1 OR intent->>'expectedConfigHash' IS DISTINCT FROM previous."scopeHash"
   OR intent->>'scopeHash' IS DISTINCT FROM c."scopeHash" OR intent->>'catalogEvidenceHash' IS DISTINCT FROM c."catalogEvidenceHash" OR intent->'targets' IS DISTINCT FROM c.snapshot->'targets' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_EVIDENCE_INVALID'; END IF;
 ELSIF NEW.operation='REVOKE_CONFIG' THEN
  IF (intent->>'expectedConfigVersion')::INTEGER IS DISTINCT FROM c.version OR intent->>'expectedConfigHash' IS DISTINCT FROM c."scopeHash" THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_VERSION_CONFLICT'; END IF;
 ELSIF NEW.operation='PUBLISH_LINK' THEN
  IF (intent->>'configVersion')::INTEGER IS DISTINCT FROM c.version OR intent->>'scopeHash' IS DISTINCT FROM c."scopeHash" OR (intent->>'expectedLinkVersion')::INTEGER IS DISTINCT FROM l.version-1 OR NOT public.stuvin_network_c2_encrypted_token(NEW."encryptedToken") THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_EVIDENCE_INVALID'; END IF;
 ELSE IF (intent->>'expectedLinkVersion')::INTEGER IS DISTINCT FROM l.version THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_VERSION_CONFLICT'; END IF;
 END IF;
 IF NEW.result IS DISTINCT FROM public.stuvin_network_c2_receipt(NEW) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_RECEIPT_INVALID'; END IF;
 NEW."recordedAt":=clock_timestamp() AT TIME ZONE 'UTC'; RETURN NEW;
END $fn$;
CREATE TRIGGER stuvin_network_c2_command_guard BEFORE INSERT OR UPDATE OR DELETE ON public.network_pass_c2_commands FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_network_c2_command();

CREATE FUNCTION public.stuvin_network_c2_projection_evidence() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE command public.network_pass_c2_commands; c public.network_pass_c2_configs; effect JSONB:=to_jsonb(NEW); operation TEXT; target JSONB; number INTEGER; count_rows INTEGER;
BEGIN
 IF TG_TABLE_NAME='network_pass_c2_configs' THEN
  operation:='SAVE_CONFIG'; c:=NEW;
  IF (SELECT count(*) FROM public.network_pass_c2_targets t WHERE t."configId"=c.id)<>jsonb_array_length(c.snapshot->'targets') THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_TYPED_TARGETS_REQUIRED'; END IF;
  FOR target,number IN SELECT value,(ordinality-1)::INTEGER FROM jsonb_array_elements(c.snapshot->'targets') WITH ORDINALITY LOOP
   SELECT count(*) INTO count_rows FROM public.network_pass_c2_target_locations tl WHERE tl."configId"=c.id AND tl.ordinal=number;
   IF count_rows<>(CASE WHEN target->'venueScope'->>'mode'='LOCATIONS' THEN jsonb_array_length(target->'venueScope'->'locationIds') ELSE 0 END) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_TYPED_LOCATIONS_REQUIRED'; END IF;
  END LOOP;
 ELSIF TG_TABLE_NAME='network_pass_c2_links' THEN operation:='PUBLISH_LINK';
 ELSIF TG_TABLE_NAME='network_pass_c2_config_revocations' THEN operation:='REVOKE_CONFIG';
 ELSE operation:='REVOKE_LINK'; END IF;
 SELECT * INTO command FROM public.network_pass_c2_commands x WHERE x.id=effect->>'commandId';
 IF command.id IS NULL OR command.operation<>operation OR command."organizationId" IS DISTINCT FROM COALESCE(effect->>'serviceOrganizationId',effect->>'sourceOrganizationId') THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_JOURNAL_REQUIRED'; END IF;
 RETURN NULL;
END $fn$;
DO $evidence$ DECLARE tab TEXT; BEGIN
 FOREACH tab IN ARRAY ARRAY['network_pass_c2_configs','network_pass_c2_links','network_pass_c2_config_revocations','network_pass_c2_link_revocations'] LOOP
  EXECUTE format('CREATE CONSTRAINT TRIGGER stuvin_network_c2_projection_evidence AFTER INSERT ON public.%I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_c2_projection_evidence()',tab);
 END LOOP;
END $evidence$;
CREATE FUNCTION public.stuvin_network_c2_command_evidence() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 PERFORM public.stuvin_network_c2_fresh('org.settings.write');
 IF NOT EXISTS(SELECT 1 FROM public.audit_logs_business a WHERE a.id='nwc2a_'||NEW.id AND a."organizationId"=NEW."organizationId" AND a."actorId"=NEW."actorId"
  AND a.entity='NetworkPassC2' AND a."entityId"=NEW."passId" AND a.action='network.pass.c2.'||lower(NEW.operation) AND a.after=NEW.result
  AND a.metadata=jsonb_build_object('networkPassC2CommandId',NEW.id,'intentHash',NEW."intentHash"))
 OR NOT EXISTS(SELECT 1 FROM public.outbox_events e WHERE e.id='nwc2e_'||NEW.id AND e."organizationId"=NEW."organizationId" AND e."eventType"='NETWORK_PASS_C2_GOVERNANCE_RECORDED'
  AND e."aggregateType"='NETWORK_PASS' AND e."aggregateId"=NEW."passId" AND e."idempotencyKey"='network-pass-c2:'||NEW.id AND e.payload=NEW.result) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_AUDIT_OUTBOX_REQUIRED'; END IF;
 RETURN NULL;
END $fn$;
CREATE CONSTRAINT TRIGGER stuvin_network_c2_command_evidence AFTER INSERT ON public.network_pass_c2_commands DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_c2_command_evidence();

CREATE FUNCTION public.stuvin_network_c2_command(command_id TEXT,command_key UUID,intent JSONB,delivery JSONB DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org TEXT:=NULLIF(current_setting('app.current_organization_id',true),''); actor TEXT:=NULLIF(current_setting('app.current_user_id',true),'');
 pass_id TEXT:=intent->>'passId'; op TEXT:=intent->>'operation'; previous public.network_pass_c2_commands; cmd public.network_pass_c2_commands;
 c public.network_pass_c2_configs; l public.network_pass_c2_links; p public.network_membership_passes; binding JSONB; view JSONB; evidence JSONB; target JSONB; ordinal_no INTEGER; loc TEXT; latest INTEGER;
BEGIN
 PERFORM public.stuvin_network_c2_fresh('org.settings.write');
 IF jsonb_typeof(intent) IS DISTINCT FROM 'object' OR op NOT IN ('SAVE_CONFIG','REVOKE_CONFIG','PUBLISH_LINK','REVOKE_LINK') OR COALESCE(pass_id,'')!~'^[A-Za-z0-9_-]{1,200}$'
  OR command_key::TEXT!~'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_INPUT_INVALID'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('network-pass-c2-command:'||org||':'||command_key::TEXT,0));
 PERFORM public.stuvin_network_c2_fresh('org.settings.write');
 SELECT * INTO previous FROM public.network_pass_c2_commands WHERE "organizationId"=org AND "commandKey"=command_key;
 IF previous.id IS NOT NULL THEN
  IF previous."actorId"<>actor OR previous."passId"<>pass_id OR previous."intentHash"<>public.stuvin_network_hash(intent) OR previous.intent IS DISTINCT FROM intent THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_COMMAND_CONFLICT'; END IF;
  RETURN jsonb_build_object('result',previous.result,'encryptedToken',previous."encryptedToken",'replayed',true,'intent',previous.intent);
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('network-pass:'||pass_id,0));
 PERFORM public.stuvin_network_c2_fresh('org.settings.write');
 IF command_id IS NULL OR command_id!~'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_INPUT_INVALID'; END IF;
 -- History-closing commands may revoke already-invalidated bindings. New scope/link
 -- commands must prove current accepted generation, never just a historical SELECT.
 binding:=public.stuvin_network_c2_binding(pass_id,CASE WHEN op IN ('SAVE_CONFIG','PUBLISH_LINK') THEN intent->'expectedBinding' ELSE NULL END,op IN ('SAVE_CONFIG','PUBLISH_LINK'));
 SELECT * INTO p FROM public.network_membership_passes WHERE id=pass_id;
 SELECT * INTO c FROM public.network_pass_c2_configs WHERE "passId"=pass_id AND "serviceOrganizationId"=org ORDER BY version DESC LIMIT 1;
 IF op='SAVE_CONFIG' THEN
  IF COALESCE(c.version,0) IS DISTINCT FROM (intent->>'expectedConfigVersion')::INTEGER OR c."scopeHash" IS DISTINCT FROM intent->>'expectedConfigHash' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_VERSION_CONFLICT'; END IF;
  view:=public.stuvin_network_c2_preview(pass_id,binding,COALESCE(c.version,0),intent->'targets'); evidence:=public.stuvin_network_c2_catalog(org,intent->'targets',true);
  IF intent->>'scopeHash' IS DISTINCT FROM view->>'scopeHash' OR intent->>'catalogEvidenceHash' IS DISTINCT FROM view->>'catalogEvidenceHash' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_CATALOG_CHANGED'; END IF;
  INSERT INTO public.network_pass_c2_configs(id,"passId","issuerOrganizationId","serviceOrganizationId",version,binding,"agreementId","agreementVersion","termsHash",snapshot,"scopeHash","catalogEvidence","catalogEvidenceHash","commandId","confirmedAt")
   VALUES(command_id,pass_id,p."issuerOrganizationId",org,COALESCE(c.version,0)+1,binding,binding->>'agreementId',(binding->>'agreementVersion')::INTEGER,binding->>'termsHash',view->'scopeSnapshot',view->>'scopeHash',evidence,view->>'catalogEvidenceHash',command_id,clock_timestamp() AT TIME ZONE 'UTC') RETURNING * INTO c;
  FOR target,ordinal_no IN SELECT value,(ordinality-1)::INTEGER FROM jsonb_array_elements(intent->'targets') WITH ORDINALITY LOOP
   INSERT INTO public.network_pass_c2_targets("configId","serviceOrganizationId",ordinal,kind,"classScheduleId","serviceProfileId","offeringId","venueMode","catalogSnapshot")
    VALUES(c.id,org,ordinal_no,target->>'kind',target->>'classScheduleId',target->>'serviceProfileId',target->>'offeringId',target->'venueScope'->>'mode',evidence->ordinal_no);
   IF target->'venueScope'->>'mode'='LOCATIONS' THEN
    FOR loc IN SELECT value FROM jsonb_array_elements_text(target->'venueScope'->'locationIds') LOOP INSERT INTO public.network_pass_c2_target_locations VALUES(c.id,org,ordinal_no,loc); END LOOP;
   END IF;
  END LOOP;
 ELSIF op='REVOKE_CONFIG' THEN
  IF c.id IS NULL OR c.version IS DISTINCT FROM (intent->>'expectedConfigVersion')::INTEGER OR c."scopeHash" IS DISTINCT FROM intent->>'expectedConfigHash' OR c.binding IS DISTINCT FROM intent->'expectedBinding' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_VERSION_CONFLICT'; END IF;
  INSERT INTO public.network_pass_c2_config_revocations VALUES(c.id,org,command_id,intent->>'reason',clock_timestamp() AT TIME ZONE 'UTC');
 ELSIF op='PUBLISH_LINK' THEN
  IF c.id IS NULL OR c.version IS DISTINCT FROM (intent->>'configVersion')::INTEGER OR c."scopeHash" IS DISTINCT FROM intent->>'scopeHash' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_CONFIG_CHANGED'; END IF;
  SELECT COALESCE(max(version),0) INTO latest FROM public.network_pass_c2_links WHERE "passId"=pass_id AND "sourceOrganizationId"=org;
  IF (intent->>'expectedLinkVersion')::INTEGER IS DISTINCT FROM latest OR jsonb_typeof(delivery) IS DISTINCT FROM 'object'
   OR (SELECT count(*) FROM jsonb_object_keys(delivery))<>3 OR EXISTS(SELECT 1 FROM jsonb_object_keys(delivery) AS k(key) WHERE k.key NOT IN ('linkId','tokenDigest','encryptedToken'))
   OR COALESCE(delivery->>'linkId','')!~'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
   OR NOT public.stuvin_network_c2_encrypted_token(delivery->'encryptedToken') THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_DELIVERY_INVALID'; END IF;
  INSERT INTO public.network_pass_c2_links VALUES(delivery->>'linkId',pass_id,p."issuerOrganizationId",org,c.id,c.version,c."scopeHash",latest+1,delivery->>'tokenDigest',command_id,clock_timestamp() AT TIME ZONE 'UTC') RETURNING * INTO l;
 ELSE
  SELECT * INTO l FROM public.network_pass_c2_links WHERE id=intent->>'linkId' AND "passId"=pass_id AND "sourceOrganizationId"=org;
  SELECT * INTO c FROM public.network_pass_c2_configs WHERE id=l."configId";
  IF l.id IS NULL OR l.version IS DISTINCT FROM (intent->>'expectedLinkVersion')::INTEGER OR c.binding IS DISTINCT FROM intent->'expectedBinding' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_VERSION_CONFLICT'; END IF;
  INSERT INTO public.network_pass_c2_link_revocations VALUES(l.id,org,command_id,intent->>'reason',clock_timestamp() AT TIME ZONE 'UTC');
 END IF;
 IF op<>'PUBLISH_LINK' AND delivery IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_DELIVERY_INVALID'; END IF;
 cmd.id:=command_id;cmd."organizationId":=org;cmd."actorId":=actor;cmd."sessionId":=current_setting('app.current_session_id',true);cmd."commandKey":=command_key;cmd."passId":=pass_id;cmd."issuerOrganizationId":=p."issuerOrganizationId";cmd.operation:=op;cmd.intent:=intent;cmd."intentHash":=public.stuvin_network_hash(intent);cmd."encryptedToken":=delivery->'encryptedToken';cmd."recordedAt":=clock_timestamp() AT TIME ZONE 'UTC';cmd.result:=public.stuvin_network_c2_receipt(cmd);
 INSERT INTO public.network_pass_c2_commands SELECT (cmd).*;
 INSERT INTO public.audit_logs_business(id,"organizationId","actorId",entity,"entityId",action,after,metadata,"createdAt")
  VALUES('nwc2a_'||cmd.id,org,actor,'NetworkPassC2',pass_id,'network.pass.c2.'||lower(op),cmd.result,jsonb_build_object('networkPassC2CommandId',cmd.id,'intentHash',cmd."intentHash"),clock_timestamp() AT TIME ZONE 'UTC');
 INSERT INTO public.outbox_events(id,"organizationId","eventType","aggregateType","aggregateId","idempotencyKey",payload,status,"createdAt","updatedAt")
  VALUES('nwc2e_'||cmd.id,org,'NETWORK_PASS_C2_GOVERNANCE_RECORDED','NETWORK_PASS',pass_id,'network-pass-c2:'||cmd.id,cmd.result,'PENDING',clock_timestamp() AT TIME ZONE 'UTC',clock_timestamp() AT TIME ZONE 'UTC');
 PERFORM public.stuvin_network_c2_fresh('org.settings.write');
 RETURN jsonb_build_object('result',cmd.result,'encryptedToken',cmd."encryptedToken",'replayed',false,'intent',cmd.intent);
END $fn$;
CREATE FUNCTION public.stuvin_network_c2_recover(pass_id TEXT,command_key UUID) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE c public.network_pass_c2_commands;
BEGIN
 PERFORM public.stuvin_network_c2_fresh('org.settings.read');
 SELECT * INTO c FROM public.network_pass_c2_commands WHERE "organizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND "actorId"=NULLIF(current_setting('app.current_user_id',true),'') AND "passId"=pass_id AND "commandKey"=command_key;
 IF c.id IS NULL THEN RETURN NULL; END IF;
 PERFORM public.stuvin_network_c2_fresh('org.settings.read'); RETURN jsonb_build_object('result',c.result,'encryptedToken',c."encryptedToken",'replayed',true,'intent',c.intent);
END $fn$;
CREATE FUNCTION public.stuvin_network_c2_read(pass_id TEXT,links_before_version INTEGER DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE p public.network_membership_passes; c public.network_pass_c2_configs; org TEXT:=NULLIF(current_setting('app.current_organization_id',true),''); binding JSONB; links JSONB; next_before INTEGER;
BEGIN
 PERFORM public.stuvin_network_c2_fresh('org.settings.read');
 binding:=public.stuvin_network_c2_binding(pass_id,NULL,false);
 SELECT * INTO p FROM public.network_membership_passes WHERE id=pass_id;
 SELECT * INTO c FROM public.network_pass_c2_configs WHERE "passId"=pass_id AND "serviceOrganizationId"=org ORDER BY version DESC LIMIT 1;
 IF links_before_version IS NOT NULL AND links_before_version<1 THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_INPUT_INVALID'; END IF;
 WITH page AS (SELECT l.*,row_number() OVER(ORDER BY l.version DESC) rn FROM public.network_pass_c2_links l WHERE l."passId"=pass_id AND l."sourceOrganizationId"=org AND (links_before_version IS NULL OR l.version<links_before_version) ORDER BY l.version DESC LIMIT 51)
 SELECT COALESCE(jsonb_agg(public.stuvin_network_c2_link_view(l) ORDER BY l.version DESC) FILTER(WHERE page.rn<=50),'[]'::JSONB),CASE WHEN max(page.rn)>50 THEN min(page.version) FILTER(WHERE page.rn<=50) ELSE NULL END INTO links,next_before
 FROM page JOIN public.network_pass_c2_links l ON l.id=page.id;
 PERFORM public.stuvin_network_c2_fresh('org.settings.read');
 RETURN jsonb_build_object('schemaVersion',1,'passId',p.id,'issuerOrganizationId',p."issuerOrganizationId",'serviceOrganizationId',org,'binding',binding,'config',CASE WHEN c.id IS NULL THEN NULL ELSE public.stuvin_network_c2_config_view(c) END,'links',links,'nextLinkBeforeVersion',next_before,'checkoutAvailable',false);
END $fn$;

-- Explicit readonly platform-reader boundary, matching C1 partner lookup. The
-- view owner may only expose this hard-coded minimal projection, never a writer.
CREATE VIEW public.stuvin_network_c2_live_links WITH (security_barrier=true) AS
 SELECT l.id,l."tokenDigest",l."passId",l."sourceOrganizationId",l."commandId",
  jsonb_build_object('available',true,'checkoutAvailable',false,'visibility','UNLISTED',
   'pass',jsonb_build_object('id',p.id,'name',p.name),'seller',jsonb_build_object('organizationId',issuer.id,'name',issuer.name)) projection
 FROM public.network_pass_c2_links l
 JOIN public.network_pass_c2_configs cfg ON cfg.id=l."configId" AND cfg."serviceOrganizationId"=l."sourceOrganizationId" AND cfg.version=l."configVersion" AND cfg."scopeHash"=l."scopeHash"
 JOIN public.network_membership_passes p ON p.id=l."passId" AND p."issuerOrganizationId"=l."issuerOrganizationId"
 JOIN public.organizations issuer ON issuer.id=p."issuerOrganizationId" AND issuer."deletedAt" IS NULL
 JOIN public.organizations source ON source.id=l."sourceOrganizationId" AND source."deletedAt" IS NULL
 WHERE p."issuerState"='RECORDED' AND p.status='ACTIVE' AND p."deletedAt" IS NULL AND p.version=(cfg.snapshot->>'passVersion')::INTEGER
 AND NOT EXISTS(SELECT 1 FROM public.platform_subscriptions sub WHERE sub."organizationId" IN (issuer.id,source.id) AND sub.status::TEXT IN ('SUSPENDED','CANCELLED','TRIAL_EXPIRED','ARCHIVED'))
 AND NOT EXISTS(SELECT 1 FROM public.network_pass_c2_link_revocations r WHERE r."linkId"=l.id)
 AND NOT EXISTS(SELECT 1 FROM public.network_pass_c2_config_revocations r WHERE r."configId"=cfg.id)
 AND NOT EXISTS(SELECT 1 FROM public.network_pass_c2_configs n WHERE n."passId"=cfg."passId" AND n."serviceOrganizationId"=cfg."serviceOrganizationId" AND n.version>cfg.version)
 AND ((cfg."serviceOrganizationId"=cfg."issuerOrganizationId" AND cfg.binding->>'kind'='ISSUER_LOCAL')
  OR (cfg."serviceOrganizationId"<>cfg."issuerOrganizationId" AND cfg.binding->>'kind'='PARTNER' AND EXISTS(
   SELECT 1 FROM public.network_pass_agreements a WHERE a.id=cfg."agreementId" AND a."passId"=cfg."passId" AND a."issuerOrganizationId"=cfg."issuerOrganizationId"
    AND a."partnerOrganizationId"=cfg."serviceOrganizationId" AND a.status='ACCEPTED' AND a.version=cfg."agreementVersion" AND a."termsHash"=cfg."termsHash")))
 AND EXISTS(SELECT 1 FROM public.network_pass_c2_targets any_target WHERE any_target."configId"=cfg.id)
 AND NOT EXISTS(SELECT 1 FROM public.network_pass_c2_targets target WHERE target."configId"=cfg.id AND target."serviceOrganizationId"=cfg."serviceOrganizationId"
  AND (NOT EXISTS(SELECT 1 FROM public.network_pass_c2_target_locations tl LEFT JOIN public.locations loc ON loc.id=tl."locationId" AND loc."organizationId"=tl."serviceOrganizationId"
   WHERE tl."configId"=target."configId" AND tl.ordinal=target.ordinal AND (loc.id IS NULL OR loc.status::TEXT<>'ACTIVE' OR loc."deletedAt" IS NOT NULL))
  AND ((target.kind='CLASS_SCHEDULE' AND EXISTS(
   SELECT 1 FROM public.class_schedules cs LEFT JOIN public.rooms room ON room.id=cs."roomId" AND room."organizationId"=cs."organizationId"
   WHERE cs.id=target."classScheduleId" AND cs."organizationId"=target."serviceOrganizationId" AND cs."deletedAt" IS NULL AND cs.status::TEXT IN ('SCHEDULED','ONGOING')
    AND cs."classType" IN ('CLASS','COURSE','SEMESTER','PRIVATE_CLASS','WORKSHOP')
    AND (cs."roomId" IS NULL OR (room.id IS NOT NULL AND room.status::TEXT='ACTIVE' AND room."deletedAt" IS NULL AND (cs."locationId" IS NULL OR cs."locationId"=room."locationId")))
    AND (public.stuvin_network_c2_class_facts(cs)||jsonb_build_object('resolvedLocationId',CASE WHEN cs."roomId" IS NULL THEN cs."locationId" ELSE room."locationId" END))=target."catalogSnapshot"->'facts'
    AND ((target."venueMode"='ONLINE' AND cs."deliveryMode"='ONLINE') OR (target."venueMode"='LOCATIONS' AND cs."deliveryMode"='IN_PERSON'
      AND EXISTS(SELECT 1 FROM public.network_pass_c2_target_locations tl WHERE tl."configId"=target."configId" AND tl.ordinal=target.ordinal AND tl."locationId"=CASE WHEN cs."roomId" IS NULL THEN cs."locationId" ELSE room."locationId" END)))
  )) OR (target.kind='APPOINTMENT_SERVICE' AND target."venueMode"='LOCATIONS' AND EXISTS(
   SELECT 1 FROM public.appointment_service_profiles sp JOIN public.offerings offer ON offer.id=sp."offeringId" AND offer."organizationId"=sp."organizationId"
   WHERE sp.id=target."serviceProfileId" AND sp."organizationId"=target."serviceOrganizationId" AND sp."offeringId"=target."offeringId" AND sp.status='ACTIVE' AND offer.type::TEXT='SERVICE' AND offer.status::TEXT='ACTIVE' AND offer."deletedAt" IS NULL
    AND public.stuvin_network_c2_service_facts(sp,offer)=target."catalogSnapshot"->'facts'
    AND EXISTS(SELECT 1 FROM public.network_pass_c2_target_locations tl WHERE tl."configId"=target."configId" AND tl.ordinal=target.ordinal)
    AND (offer."isAllLocations" OR NOT EXISTS(SELECT 1 FROM public.network_pass_c2_target_locations tl WHERE tl."configId"=target."configId" AND tl.ordinal=target.ordinal
      AND NOT EXISTS(SELECT 1 FROM public.offering_location_availabilities av WHERE av."organizationId"=target."serviceOrganizationId" AND av."offeringId"=offer.id AND av."locationId"=tl."locationId")))
  )))) IS NOT TRUE);
ALTER VIEW public.stuvin_network_c2_live_links OWNER TO stuvin_platform_admin;
REVOKE ALL ON public.stuvin_network_c2_live_links FROM PUBLIC,stuvin_app;
GRANT SELECT ON public.stuvin_network_c2_live_links TO stuvin_platform_admin;
-- Owner implicit rights remain; app cannot enumerate internal IDs or digests.
CREATE VIEW public.stuvin_network_c2_public_rows WITH (security_barrier=true) AS
 SELECT live.projection FROM public.stuvin_network_c2_live_links live
 WHERE live."tokenDigest"=NULLIF(current_setting('app.network_c2_public_digest',true),'');
ALTER VIEW public.stuvin_network_c2_public_rows OWNER TO stuvin_platform_admin;
REVOKE ALL ON public.stuvin_network_c2_public_rows FROM PUBLIC,stuvin_app;
GRANT SELECT ON public.stuvin_network_c2_public_rows TO stuvin_platform_admin;
GRANT SELECT ON public.stuvin_network_c2_public_rows TO stuvin_app;
CREATE VIEW public.stuvin_network_c2_delivery_rows WITH (security_barrier=true) AS
 SELECT cmd."organizationId",cmd."actorId",cmd.id "commandId",live.id "linkId",cmd."encryptedToken"
 FROM public.stuvin_network_c2_live_links live JOIN public.network_pass_c2_commands cmd ON cmd.id=live."commandId" AND cmd."organizationId"=live."sourceOrganizationId" AND cmd.operation='PUBLISH_LINK'
  AND cmd.result->'link'->>'id'=live.id
 WHERE live.id=NULLIF(current_setting('app.network_c2_delivery_link_id',true),'')
 AND live."sourceOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'')
 AND public.stuvin_network_c2_fresh('org.settings.read');
ALTER VIEW public.stuvin_network_c2_delivery_rows OWNER TO stuvin_platform_admin;
REVOKE ALL ON public.stuvin_network_c2_delivery_rows FROM PUBLIC,stuvin_app;
GRANT SELECT ON public.stuvin_network_c2_delivery_rows TO stuvin_platform_admin;
GRANT SELECT ON public.stuvin_network_c2_delivery_rows TO stuvin_app;
CREATE FUNCTION public.stuvin_network_c2_resolve_digest(token_digest TEXT) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE previous TEXT:=current_setting('app.network_c2_public_digest',true); projection JSONB;
BEGIN
 IF current_user<>'stuvin_app' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper AND NOT rolbypassrls) OR token_digest IS NULL OR token_digest!~'^[a-f0-9]{64}$' THEN RETURN jsonb_build_object('available',false,'checkoutAvailable',false); END IF;
 PERFORM set_config('app.network_c2_public_digest',token_digest,true);
 SELECT row.projection INTO projection FROM public.stuvin_network_c2_public_rows row;
 PERFORM set_config('app.network_c2_public_digest',COALESCE(previous,''),true);
 RETURN COALESCE(projection,jsonb_build_object('available',false,'checkoutAvailable',false));
EXCEPTION WHEN OTHERS THEN
 PERFORM set_config('app.network_c2_public_digest',COALESCE(previous,''),true); RAISE;
END $fn$;
CREATE FUNCTION public.stuvin_network_c2_link_delivery(pass_id TEXT,link_id TEXT) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE previous TEXT:=current_setting('app.network_c2_delivery_link_id',true); l public.network_pass_c2_links; c public.network_pass_c2_configs; result JSONB;
BEGIN
 PERFORM public.stuvin_network_c2_fresh('org.settings.read');
 PERFORM pg_advisory_xact_lock(hashtextextended('network-pass:'||pass_id,0));
 PERFORM public.stuvin_network_c2_fresh('org.settings.read');
 SELECT * INTO l FROM public.network_pass_c2_links WHERE id=link_id AND "passId"=pass_id AND "sourceOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'');
 SELECT * INTO c FROM public.network_pass_c2_configs WHERE id=l."configId";
 IF l.id IS NULL OR c.id IS NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_LINK_UNAVAILABLE'; END IF;
 PERFORM public.stuvin_network_c2_binding(pass_id,c.binding,false);
 PERFORM set_config('app.network_c2_delivery_link_id',link_id,true);
 SELECT to_jsonb(row) INTO result FROM public.stuvin_network_c2_delivery_rows row;
 PERFORM set_config('app.network_c2_delivery_link_id',COALESCE(previous,''),true);
 IF result IS NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PASS_C2_LINK_UNAVAILABLE'; END IF;
 PERFORM public.stuvin_network_c2_fresh('org.settings.read'); RETURN result;
EXCEPTION WHEN OTHERS THEN
 PERFORM set_config('app.network_c2_delivery_link_id',COALESCE(previous,''),true); RAISE;
END $fn$;

-- Private RLS: journal/delivery is original actor only; confirmed local scope may
-- be read by its recorded issuer, without granting the issuer the host's catalog.
DO $rls$ DECLARE tab TEXT; pol RECORD; columns TEXT; BEGIN
 FOREACH tab IN ARRAY ARRAY['network_pass_c2_commands','network_pass_c2_configs','network_pass_c2_targets','network_pass_c2_target_locations','network_pass_c2_config_revocations','network_pass_c2_links','network_pass_c2_link_revocations'] LOOP
  FOR pol IN SELECT polname FROM pg_policy WHERE polrelid=to_regclass('public.'||tab) LOOP EXECUTE format('DROP POLICY %I ON public.%I',pol.polname,tab); END LOOP;
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',tab);
  SELECT string_agg(format('%I',attname),',' ORDER BY attnum) INTO columns FROM pg_attribute WHERE attrelid=to_regclass('public.'||tab) AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE SELECT (%s),INSERT (%s),UPDATE (%s),REFERENCES (%s) ON public.%I FROM PUBLIC,stuvin_app,stuvin_platform_admin',columns,columns,columns,columns,tab);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,stuvin_app,stuvin_platform_admin',tab);
  EXECUTE format('GRANT SELECT,INSERT ON public.%I TO stuvin_app',tab);
  EXECUTE format('GRANT SELECT ON public.%I TO stuvin_platform_admin',tab);
 END LOOP;
END $rls$;
CREATE POLICY network_c2_command_read ON public.network_pass_c2_commands FOR SELECT TO stuvin_app USING("organizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND "actorId"=NULLIF(current_setting('app.current_user_id',true),'') AND public.stuvin_network_c2_fresh('org.settings.read'));
CREATE POLICY network_c2_command_insert ON public.network_pass_c2_commands FOR INSERT TO stuvin_app WITH CHECK("organizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND "actorId"=NULLIF(current_setting('app.current_user_id',true),'') AND "sessionId"=NULLIF(current_setting('app.current_session_id',true),'') AND public.stuvin_network_c2_fresh('org.settings.write'));
CREATE POLICY network_c2_config_read ON public.network_pass_c2_configs FOR SELECT TO stuvin_app USING(NULLIF(current_setting('app.current_organization_id',true),'') IN ("serviceOrganizationId","issuerOrganizationId") AND public.stuvin_network_c2_fresh('org.settings.read'));
CREATE POLICY network_c2_config_insert ON public.network_pass_c2_configs FOR INSERT TO stuvin_app WITH CHECK("serviceOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_c2_fresh('org.settings.write'));
DO $child_policies$ DECLARE tab TEXT; BEGIN
 FOREACH tab IN ARRAY ARRAY['network_pass_c2_targets','network_pass_c2_target_locations','network_pass_c2_config_revocations'] LOOP
  EXECUTE format('CREATE POLICY network_c2_child_read ON public.%I FOR SELECT TO stuvin_app USING(public.stuvin_network_c2_fresh(''org.settings.read'') AND EXISTS(SELECT 1 FROM public.network_pass_c2_configs c WHERE c.id=%I."configId" AND c."serviceOrganizationId"=%I."serviceOrganizationId"))',tab,tab,tab);
  EXECUTE format('CREATE POLICY network_c2_child_insert ON public.%I FOR INSERT TO stuvin_app WITH CHECK("serviceOrganizationId"=NULLIF(current_setting(''app.current_organization_id'',true),'''') AND public.stuvin_network_c2_fresh(''org.settings.write''))',tab);
 END LOOP;
END $child_policies$;
CREATE POLICY network_c2_link_read ON public.network_pass_c2_links FOR SELECT TO stuvin_app USING("sourceOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_c2_fresh('org.settings.read'));
CREATE POLICY network_c2_link_insert ON public.network_pass_c2_links FOR INSERT TO stuvin_app WITH CHECK("sourceOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_c2_fresh('org.settings.write'));
CREATE POLICY network_c2_link_revoke_read ON public.network_pass_c2_link_revocations FOR SELECT TO stuvin_app USING("sourceOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_c2_fresh('org.settings.read'));
CREATE POLICY network_c2_link_revoke_insert ON public.network_pass_c2_link_revocations FOR INSERT TO stuvin_app WITH CHECK("sourceOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_c2_fresh('org.settings.write'));
DO $function_acl$ DECLARE fn RECORD; BEGIN
 FOR fn IN SELECT p.oid::regprocedure signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND (p.proname LIKE 'stuvin_network_c2_%' OR p.proname LIKE 'stuvin_guard_network_c2_%') LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,stuvin_app,stuvin_platform_admin',fn.signature);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO stuvin_app',fn.signature);
 END LOOP;
END $function_acl$;
-- The readonly view evaluates only these pure composite-row projection helpers.
GRANT EXECUTE ON FUNCTION public.stuvin_network_c2_class_facts(public.class_schedules),public.stuvin_network_c2_service_facts(public.appointment_service_profiles,public.offerings) TO stuvin_platform_admin;
COMMIT;
