-- STUVIN Appointments catalog and immutable quotes. Existing services require explicit duration configuration.

BEGIN;

SET LOCAL lock_timeout='5s';

CREATE TABLE public.appointment_catalog_revisions ("organizationId" TEXT PRIMARY KEY, version INTEGER NOT NULL DEFAULT 1 CHECK(version>0), "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT now());

ALTER TABLE public.appointment_catalog_revisions ADD CONSTRAINT appointment_catalog_revisions_organization_fk FOREIGN KEY ("organizationId") REFERENCES public.organizations(id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_catalog_revisions ENABLE ROW LEVEL SECURITY; ALTER TABLE public.appointment_catalog_revisions FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_catalog ON public.appointment_catalog_revisions FOR ALL TO stuvin_app USING("organizationId"=NULLIF(current_setting('app.current_organization_id',true),'')) WITH CHECK("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''));

REVOKE ALL ON public.appointment_catalog_revisions FROM PUBLIC,stuvin_app,stuvin_platform_admin;

GRANT SELECT,INSERT,UPDATE ON public.appointment_catalog_revisions TO stuvin_app; GRANT SELECT ON public.appointment_catalog_revisions TO stuvin_platform_admin;

CREATE TABLE public.appointment_catalog_categories (id TEXT PRIMARY KEY,"organizationId" TEXT NOT NULL,name TEXT NOT NULL,description TEXT,color VARCHAR(7) NOT NULL CHECK(color ~ '^#[0-9A-Fa-f]{6}$'),status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','ARCHIVED')),version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT now(),"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT now(),UNIQUE("organizationId",id),UNIQUE("organizationId",name));

ALTER TABLE public.appointment_catalog_categories ADD CONSTRAINT appointment_catalog_categories_organization_fk FOREIGN KEY ("organizationId") REFERENCES public.organizations(id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_catalog_categories ENABLE ROW LEVEL SECURITY; ALTER TABLE public.appointment_catalog_categories FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_catalog ON public.appointment_catalog_categories FOR ALL TO stuvin_app USING("organizationId"=NULLIF(current_setting('app.current_organization_id',true),'')) WITH CHECK("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''));

REVOKE ALL ON public.appointment_catalog_categories FROM PUBLIC,stuvin_app,stuvin_platform_admin;

GRANT SELECT,INSERT,UPDATE ON public.appointment_catalog_categories TO stuvin_app; GRANT SELECT ON public.appointment_catalog_categories TO stuvin_platform_admin;

CREATE TABLE public.appointment_service_profiles (id TEXT PRIMARY KEY,"organizationId" TEXT NOT NULL,"offeringId" TEXT NOT NULL UNIQUE,"categoryId" TEXT,"durationMinutes" INTEGER NOT NULL CHECK("durationMinutes" BETWEEN 1 AND 1440),version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','ARCHIVED')),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT now(),"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT now(),UNIQUE("organizationId",id),UNIQUE("organizationId","offeringId"));

ALTER TABLE public.appointment_service_profiles ADD CONSTRAINT appointment_service_profiles_organization_fk FOREIGN KEY ("organizationId") REFERENCES public.organizations(id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_service_profiles ENABLE ROW LEVEL SECURITY; ALTER TABLE public.appointment_service_profiles FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_catalog ON public.appointment_service_profiles FOR ALL TO stuvin_app USING("organizationId"=NULLIF(current_setting('app.current_organization_id',true),'')) WITH CHECK("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''));

REVOKE ALL ON public.appointment_service_profiles FROM PUBLIC,stuvin_app,stuvin_platform_admin;

GRANT SELECT,INSERT,UPDATE ON public.appointment_service_profiles TO stuvin_app; GRANT SELECT ON public.appointment_service_profiles TO stuvin_platform_admin;

CREATE TABLE public.appointment_catalog_addons (id TEXT PRIMARY KEY,"organizationId" TEXT NOT NULL,name TEXT NOT NULL,description TEXT,amount NUMERIC(19,4) NOT NULL CHECK(amount>=0 AND amount::text NOT IN ('NaN','Infinity','-Infinity')),currency VARCHAR(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),"durationMinutes" INTEGER NOT NULL DEFAULT 0 CHECK("durationMinutes" BETWEEN 0 AND 1440),status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','ARCHIVED')),version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT now(),"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT now(),UNIQUE("organizationId",id),UNIQUE("organizationId",name));

ALTER TABLE public.appointment_catalog_addons ADD CONSTRAINT appointment_catalog_addons_organization_fk FOREIGN KEY ("organizationId") REFERENCES public.organizations(id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_catalog_addons ENABLE ROW LEVEL SECURITY; ALTER TABLE public.appointment_catalog_addons FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_catalog ON public.appointment_catalog_addons FOR ALL TO stuvin_app USING("organizationId"=NULLIF(current_setting('app.current_organization_id',true),'')) WITH CHECK("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''));

REVOKE ALL ON public.appointment_catalog_addons FROM PUBLIC,stuvin_app,stuvin_platform_admin;

GRANT SELECT,INSERT,UPDATE ON public.appointment_catalog_addons TO stuvin_app; GRANT SELECT ON public.appointment_catalog_addons TO stuvin_platform_admin;

CREATE TABLE public.appointment_service_addons (id TEXT PRIMARY KEY,"organizationId" TEXT NOT NULL,"serviceId" TEXT NOT NULL,"addonId" TEXT NOT NULL,"maxQuantity" INTEGER NOT NULL DEFAULT 1 CHECK("maxQuantity" BETWEEN 1 AND 20),enabled BOOLEAN NOT NULL DEFAULT true,version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT now(),"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT now(),UNIQUE("organizationId","serviceId","addonId"));

ALTER TABLE public.appointment_service_addons ADD CONSTRAINT appointment_service_addons_organization_fk FOREIGN KEY ("organizationId") REFERENCES public.organizations(id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_service_addons ENABLE ROW LEVEL SECURITY; ALTER TABLE public.appointment_service_addons FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_catalog ON public.appointment_service_addons FOR ALL TO stuvin_app USING("organizationId"=NULLIF(current_setting('app.current_organization_id',true),'')) WITH CHECK("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''));

REVOKE ALL ON public.appointment_service_addons FROM PUBLIC,stuvin_app,stuvin_platform_admin;

GRANT SELECT,INSERT,UPDATE ON public.appointment_service_addons TO stuvin_app; GRANT SELECT ON public.appointment_service_addons TO stuvin_platform_admin;

CREATE TABLE public.appointment_price_levels (id TEXT PRIMARY KEY,"organizationId" TEXT NOT NULL,name TEXT NOT NULL,description TEXT,status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','ARCHIVED')),version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT now(),"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT now(),UNIQUE("organizationId",id),UNIQUE("organizationId",name));

ALTER TABLE public.appointment_price_levels ADD CONSTRAINT appointment_price_levels_organization_fk FOREIGN KEY ("organizationId") REFERENCES public.organizations(id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_price_levels ENABLE ROW LEVEL SECURITY; ALTER TABLE public.appointment_price_levels FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_catalog ON public.appointment_price_levels FOR ALL TO stuvin_app USING("organizationId"=NULLIF(current_setting('app.current_organization_id',true),'')) WITH CHECK("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''));

REVOKE ALL ON public.appointment_price_levels FROM PUBLIC,stuvin_app,stuvin_platform_admin;

GRANT SELECT,INSERT,UPDATE ON public.appointment_price_levels TO stuvin_app; GRANT SELECT ON public.appointment_price_levels TO stuvin_platform_admin;

CREATE TABLE public.appointment_instructor_levels (id TEXT PRIMARY KEY,"organizationId" TEXT NOT NULL,"instructorId" TEXT NOT NULL,"levelId" TEXT,version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT now(),"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT now(),UNIQUE("organizationId","instructorId"));

ALTER TABLE public.appointment_instructor_levels ADD CONSTRAINT appointment_instructor_levels_organization_fk FOREIGN KEY ("organizationId") REFERENCES public.organizations(id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_instructor_levels ENABLE ROW LEVEL SECURITY; ALTER TABLE public.appointment_instructor_levels FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_catalog ON public.appointment_instructor_levels FOR ALL TO stuvin_app USING("organizationId"=NULLIF(current_setting('app.current_organization_id',true),'')) WITH CHECK("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''));

REVOKE ALL ON public.appointment_instructor_levels FROM PUBLIC,stuvin_app,stuvin_platform_admin;

GRANT SELECT,INSERT,UPDATE ON public.appointment_instructor_levels TO stuvin_app; GRANT SELECT ON public.appointment_instructor_levels TO stuvin_platform_admin;

CREATE TABLE public.appointment_service_level_rates (id TEXT PRIMARY KEY,"organizationId" TEXT NOT NULL,"serviceId" TEXT NOT NULL,"levelId" TEXT NOT NULL,amount NUMERIC(19,4) NOT NULL CHECK(amount>=0 AND amount::text NOT IN ('NaN','Infinity','-Infinity')),currency VARCHAR(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','ARCHIVED')),version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT now(),"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT now(),UNIQUE("organizationId","serviceId","levelId"));

ALTER TABLE public.appointment_service_level_rates ADD CONSTRAINT appointment_service_level_rates_organization_fk FOREIGN KEY ("organizationId") REFERENCES public.organizations(id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_service_level_rates ENABLE ROW LEVEL SECURITY; ALTER TABLE public.appointment_service_level_rates FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_catalog ON public.appointment_service_level_rates FOR ALL TO stuvin_app USING("organizationId"=NULLIF(current_setting('app.current_organization_id',true),'')) WITH CHECK("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''));

REVOKE ALL ON public.appointment_service_level_rates FROM PUBLIC,stuvin_app,stuvin_platform_admin;

GRANT SELECT,INSERT,UPDATE ON public.appointment_service_level_rates TO stuvin_app; GRANT SELECT ON public.appointment_service_level_rates TO stuvin_platform_admin;

CREATE TABLE public.appointment_instructor_service_rates (id TEXT PRIMARY KEY,"organizationId" TEXT NOT NULL,"serviceId" TEXT NOT NULL,"instructorId" TEXT NOT NULL,amount NUMERIC(19,4) NOT NULL CHECK(amount>=0 AND amount::text NOT IN ('NaN','Infinity','-Infinity')),currency VARCHAR(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','ARCHIVED')),version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT now(),"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT now(),UNIQUE("organizationId","serviceId","instructorId"));

ALTER TABLE public.appointment_instructor_service_rates ADD CONSTRAINT appointment_instructor_service_rates_organization_fk FOREIGN KEY ("organizationId") REFERENCES public.organizations(id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_instructor_service_rates ENABLE ROW LEVEL SECURITY; ALTER TABLE public.appointment_instructor_service_rates FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_catalog ON public.appointment_instructor_service_rates FOR ALL TO stuvin_app USING("organizationId"=NULLIF(current_setting('app.current_organization_id',true),'')) WITH CHECK("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''));

REVOKE ALL ON public.appointment_instructor_service_rates FROM PUBLIC,stuvin_app,stuvin_platform_admin;

GRANT SELECT,INSERT,UPDATE ON public.appointment_instructor_service_rates TO stuvin_app; GRANT SELECT ON public.appointment_instructor_service_rates TO stuvin_platform_admin;

CREATE TABLE public.appointment_catalog_quotes (id TEXT PRIMARY KEY,"organizationId" TEXT NOT NULL,"actorUserId" TEXT NOT NULL,"actorSessionId" TEXT NOT NULL,"actorKind" VARCHAR(10) NOT NULL CHECK("actorKind" IN ('STAFF','PORTAL')),"serviceId" TEXT NOT NULL,"offeringId" TEXT NOT NULL,"instructorId" TEXT NOT NULL,"locationId" TEXT NOT NULL,"roomId" TEXT,"startAt" TIMESTAMP(3) NOT NULL,"endAt" TIMESTAMP(3) NOT NULL,"durationMinutes" INTEGER NOT NULL CHECK("durationMinutes" BETWEEN 1 AND 1440),amount NUMERIC(19,4) NOT NULL CHECK(amount>=0 AND amount::text NOT IN ('NaN','Infinity','-Infinity')),currency VARCHAR(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),snapshot JSONB NOT NULL,"snapshotHash" VARCHAR(64) NOT NULL CHECK("snapshotHash" ~ '^[a-f0-9]{64}$'),"issuedAt" TIMESTAMP(3) NOT NULL DEFAULT now(),"expiresAt" TIMESTAMP(3) NOT NULL,"boundAppointmentId" TEXT UNIQUE,"revokedAt" TIMESTAMP(3),"revokedBySessionId" TEXT,CHECK(("revokedAt" IS NULL)=("revokedBySessionId" IS NULL)),CHECK("revokedAt" IS NULL OR "boundAppointmentId" IS NULL),UNIQUE("organizationId",id));

ALTER TABLE public.appointment_catalog_quotes ADD CONSTRAINT appointment_catalog_quotes_organization_fk FOREIGN KEY ("organizationId") REFERENCES public.organizations(id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_catalog_quotes ENABLE ROW LEVEL SECURITY; ALTER TABLE public.appointment_catalog_quotes FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_catalog ON public.appointment_catalog_quotes FOR ALL TO stuvin_app USING("organizationId"=NULLIF(current_setting('app.current_organization_id',true),'')) WITH CHECK("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''));

REVOKE ALL ON public.appointment_catalog_quotes FROM PUBLIC,stuvin_app,stuvin_platform_admin;

GRANT SELECT,INSERT,UPDATE ON public.appointment_catalog_quotes TO stuvin_app; GRANT SELECT ON public.appointment_catalog_quotes TO stuvin_platform_admin;

CREATE UNIQUE INDEX IF NOT EXISTS appointment_catalog_offerings_tenant_uq ON public.offerings("organizationId",id);

CREATE UNIQUE INDEX IF NOT EXISTS appointment_catalog_instructor_profiles_tenant_uq ON public.instructor_profiles("organizationId",id);

CREATE UNIQUE INDEX IF NOT EXISTS appointment_catalog_locations_tenant_uq ON public.locations("organizationId",id);

CREATE UNIQUE INDEX IF NOT EXISTS appointment_catalog_rooms_tenant_uq ON public.rooms("organizationId",id);

CREATE UNIQUE INDEX IF NOT EXISTS appointment_catalog_appointments_tenant_uq ON public.appointments("organizationId",id);

ALTER TABLE public.appointment_service_profiles ADD CONSTRAINT appointment_catalog_binding_0_fk FOREIGN KEY ("organizationId","offeringId") REFERENCES public.offerings("organizationId",id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_service_profiles ADD CONSTRAINT appointment_catalog_binding_1_fk FOREIGN KEY ("organizationId","categoryId") REFERENCES public.appointment_catalog_categories("organizationId",id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_service_addons ADD CONSTRAINT appointment_catalog_binding_2_fk FOREIGN KEY ("organizationId","serviceId") REFERENCES public.appointment_service_profiles("organizationId",id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_service_addons ADD CONSTRAINT appointment_catalog_binding_3_fk FOREIGN KEY ("organizationId","addonId") REFERENCES public.appointment_catalog_addons("organizationId",id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_instructor_levels ADD CONSTRAINT appointment_catalog_binding_4_fk FOREIGN KEY ("organizationId","instructorId") REFERENCES public.instructor_profiles("organizationId",id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_instructor_levels ADD CONSTRAINT appointment_catalog_binding_5_fk FOREIGN KEY ("organizationId","levelId") REFERENCES public.appointment_price_levels("organizationId",id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_service_level_rates ADD CONSTRAINT appointment_catalog_binding_6_fk FOREIGN KEY ("organizationId","serviceId") REFERENCES public.appointment_service_profiles("organizationId",id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_service_level_rates ADD CONSTRAINT appointment_catalog_binding_7_fk FOREIGN KEY ("organizationId","levelId") REFERENCES public.appointment_price_levels("organizationId",id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_instructor_service_rates ADD CONSTRAINT appointment_catalog_binding_8_fk FOREIGN KEY ("organizationId","serviceId") REFERENCES public.appointment_service_profiles("organizationId",id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_instructor_service_rates ADD CONSTRAINT appointment_catalog_binding_9_fk FOREIGN KEY ("organizationId","instructorId") REFERENCES public.instructor_profiles("organizationId",id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_catalog_quotes ADD CONSTRAINT appointment_catalog_binding_10_fk FOREIGN KEY ("organizationId","serviceId") REFERENCES public.appointment_service_profiles("organizationId",id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_catalog_quotes ADD CONSTRAINT appointment_catalog_binding_11_fk FOREIGN KEY ("organizationId","offeringId") REFERENCES public.offerings("organizationId",id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_catalog_quotes ADD CONSTRAINT appointment_catalog_binding_12_fk FOREIGN KEY ("organizationId","instructorId") REFERENCES public.instructor_profiles("organizationId",id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_catalog_quotes ADD CONSTRAINT appointment_catalog_binding_13_fk FOREIGN KEY ("organizationId","locationId") REFERENCES public.locations("organizationId",id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_catalog_quotes ADD CONSTRAINT appointment_catalog_binding_14_fk FOREIGN KEY ("organizationId","roomId") REFERENCES public.rooms("organizationId",id) ON DELETE RESTRICT;

ALTER TABLE public.appointments ADD COLUMN "catalogQuoteId" TEXT;

CREATE UNIQUE INDEX appointment_catalog_quote_once ON public.appointments("catalogQuoteId");

ALTER TABLE public.appointments ADD CONSTRAINT appointment_catalog_quote_fk FOREIGN KEY ("organizationId","catalogQuoteId") REFERENCES public.appointment_catalog_quotes("organizationId",id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_catalog_quotes ADD CONSTRAINT appointment_catalog_bound_appointment_fk FOREIGN KEY ("organizationId","boundAppointmentId") REFERENCES public.appointments("organizationId",id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;



CREATE FUNCTION public.stuvin_appointment_money_scale(currency TEXT) RETURNS INTEGER LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $fn$ SELECT CASE WHEN currency IN ('BIF','CLP','DJF','GNF','JPY','KMF','KRW','MGA','PYG','RWF','UGX','VND','VUV','XAF','XOF','XPF') THEN 0 WHEN currency IN ('BHD','JOD','KWD','OMR','TND') THEN 3 ELSE 2 END $fn$;

CREATE FUNCTION public.stuvin_appointment_quote_hash(value JSONB) RETURNS TEXT LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $fn$ SELECT encode(sha256(convert_to(value::TEXT,'UTF8')),'hex') $fn$;

CREATE FUNCTION public.stuvin_appointment_permission_match(granted TEXT, required TEXT) RETURNS BOOLEAN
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
CREATE FUNCTION public.stuvin_appointment_staff_context(required TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org_id TEXT:=NULLIF(current_setting('app.current_organization_id',true),'');
 actor_id TEXT:=NULLIF(current_setting('app.current_user_id',true),'');
 session_id TEXT:=NULLIF(current_setting('app.current_session_id',true),'');
 member_role TEXT; custom_id TEXT; assignment JSONB; settings JSONB; custom_role JSONB; granted TEXT[]:=ARRAY[]::TEXT[]; needed TEXT; sub_status TEXT;
BEGIN
 IF current_user<>'stuvin_app' OR org_id IS NULL OR actor_id IS NULL OR session_id IS NULL
  OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_APP_CONTEXT_REQUIRED'; END IF;
 IF required NOT IN ('offering.read','offering.manage','pricing.manage','appointment.read','appointment.manage') THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_PERMISSION_INVALID'; END IF;
 IF required IN ('offering.manage','pricing.manage','appointment.manage') AND current_setting('transaction_isolation')<>'read committed' THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_CATALOG_READ_COMMITTED_REQUIRED'; END IF;
 PERFORM u.id FROM public.users u JOIN public.sessions s ON s."userId"=u.id
  WHERE u.id=actor_id AND u."disabledAt" IS NULL AND s.id=session_id AND s."expiresAt">clock_timestamp() FOR SHARE OF u,s;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_SESSION_UNAVAILABLE'; END IF;
 SELECT m.role::TEXT,NULLIF(m."customRoleId",'') INTO member_role,custom_id FROM public.memberships m
  WHERE m."organizationId"=org_id AND m."userId"=actor_id AND m."deletedAt" IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_MEMBERSHIP_UNAVAILABLE'; END IF;
 SELECT o.settings INTO settings FROM public.organizations o WHERE o.id=org_id AND o."deletedAt" IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_ORGANIZATION_UNAVAILABLE'; END IF;
 SELECT p.status::TEXT INTO sub_status FROM public.platform_subscriptions p WHERE p."organizationId"=org_id FOR SHARE;
 IF COALESCE(sub_status,'ACTIVE') IN ('SUSPENDED','CANCELLED','TRIAL_EXPIRED','ARCHIVED') THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_STUDIO_RESTRICTED'; END IF;
 settings:=COALESCE(settings,'{}'::JSONB);
 IF custom_id IS NULL THEN
  -- Supported assignments are an object keyed by user ID; malformed truthy containers require review.
  IF settings->'customRoleAssignments' IS NOT NULL
   AND settings->'customRoleAssignments' NOT IN ('null'::JSONB,'false'::JSONB,'0'::JSONB,'""'::JSONB)
   AND jsonb_typeof(settings->'customRoleAssignments')<>'object' THEN
   RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_CUSTOM_ROLE_UNAVAILABLE';
  END IF;
  assignment:=settings->'customRoleAssignments'->actor_id;
  -- Mirror JavaScript truthiness without falling back to ADMIN for malformed assignments.
  IF assignment IS NOT NULL AND assignment NOT IN ('null'::JSONB,'false'::JSONB,'0'::JSONB,'""'::JSONB) THEN
   IF jsonb_typeof(assignment)<>'string' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_CUSTOM_ROLE_UNAVAILABLE'; END IF;
   custom_id:=settings->'customRoleAssignments'->>actor_id;
  END IF;
 END IF;
 IF custom_id IS NULL AND member_role NOT IN ('ADMIN','OPERATOR','FRONT_DESK','INSTRUCTOR','OWNER','MANAGER','RECEPTIONIST','TEACHER') THEN custom_id:=member_role; END IF;
 member_role:=CASE member_role WHEN 'OWNER' THEN 'ADMIN' WHEN 'MANAGER' THEN 'OPERATOR' WHEN 'RECEPTIONIST' THEN 'FRONT_DESK' WHEN 'TEACHER' THEN 'INSTRUCTOR' ELSE member_role END;
 IF custom_id IS NOT NULL THEN
  SELECT value INTO custom_role FROM jsonb_array_elements(CASE WHEN jsonb_typeof(settings->'customRoles')='array' THEN settings->'customRoles' ELSE '[]'::JSONB END)
   WHERE (jsonb_typeof(value->'id')='string' AND value->>'id'=custom_id)
    OR (jsonb_typeof(value->'key')='string' AND value->>'key'=custom_id)
    OR (jsonb_typeof(value->'slug')='string' AND value->>'slug'=custom_id) LIMIT 1;
  IF custom_role IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_CUSTOM_ROLE_UNAVAILABLE'; END IF;
  IF jsonb_typeof(custom_role->'permissions')='array' AND jsonb_array_length(custom_role->'permissions')>0 THEN
   SELECT COALESCE(array_agg(value),ARRAY[]::TEXT[]) INTO granted FROM jsonb_array_elements_text(custom_role->'permissions')
    WHERE value IN ('*','org.admin','offering.read','offering.manage','pricing.manage','appointment.read','appointment.manage');
  ELSE
   SELECT COALESCE(array_agg(permission),ARRAY[]::TEXT[]) INTO granted FROM unnest(ARRAY['offering.read','offering.manage','pricing.manage','appointment.read','appointment.manage']) AS p(permission)
    WHERE EXISTS(SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(custom_role->'grantedGroups')='array' THEN custom_role->'grantedGroups' ELSE '[]'::JSONB END) AS g(value)
      WHERE permission=g.value OR starts_with(permission,g.value||'.'));
  END IF;
 ELSIF member_role='ADMIN' THEN granted:=ARRAY['*'];
 ELSIF jsonb_typeof(settings->'roleOverrides'->member_role)='array' THEN
  SELECT COALESCE(array_agg(permission),ARRAY[]::TEXT[]) INTO granted FROM unnest(ARRAY['offering.read','offering.manage','pricing.manage','appointment.read','appointment.manage']) AS p(permission)
   WHERE EXISTS(SELECT 1 FROM jsonb_array_elements_text(settings->'roleOverrides'->member_role) AS g(value) WHERE permission=g.value OR starts_with(permission,g.value||'.'));
 ELSE
  SELECT COALESCE(array_agg(r."permissionKey"),ARRAY[]::TEXT[]) INTO granted FROM (SELECT "permissionKey" FROM public.role_permissions WHERE role::TEXT=member_role FOR SHARE) r;
  -- Match the permission engine: a nonempty database preset replaces defaults completely.
  IF cardinality(granted)=0 THEN
   granted:=CASE member_role
    WHEN 'OPERATOR' THEN ARRAY['offering.read','offering.manage','pricing.manage','appointment.read','appointment.manage']
    WHEN 'FRONT_DESK' THEN ARRAY['offering.read','appointment.read']
    WHEN 'INSTRUCTOR' THEN ARRAY['offering.read','appointment.read']
    ELSE ARRAY[]::TEXT[] END;
  END IF;
 END IF;
 FOREACH needed IN ARRAY ARRAY[required] LOOP
  IF NOT EXISTS(SELECT 1 FROM unnest(granted) AS p(permission) WHERE public.stuvin_appointment_permission_match(permission,needed)) THEN
   RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_PERMISSION_REQUIRED'; END IF;
 END LOOP;
 RETURN true;
END;
$fn$;


CREATE FUNCTION public.stuvin_appointment_history_actor(kind TEXT) RETURNS BOOLEAN LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org TEXT:=NULLIF(current_setting('app.current_organization_id',true),''); actor TEXT:=NULLIF(current_setting('app.current_user_id',true),''); sid TEXT:=NULLIF(current_setting('app.current_session_id',true),'');
BEGIN
 IF kind='STAFF' THEN RETURN public.stuvin_appointment_staff_context('appointment.read'); END IF;
 IF kind<>'PORTAL' OR current_user<>'stuvin_app' OR org IS NULL OR actor IS NULL OR sid IS NULL
  OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_APP_CONTEXT_REQUIRED'; END IF;
 PERFORM u.id FROM public.users u JOIN public.sessions se ON se."userId"=u.id WHERE u.id=actor AND u."disabledAt" IS NULL AND se.id=sid AND se."expiresAt">clock_timestamp() FOR SHARE OF u,se;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_SESSION_UNAVAILABLE'; END IF;
 PERFORM id FROM public.organizations WHERE id=org AND "deletedAt" IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_STUDIO_UNAVAILABLE'; END IF;
 PERFORM a.id FROM public.customer_portal_accesses a JOIN public.customer_profiles c ON c.id=a."customerProfileId" AND c."organizationId"=org
  WHERE a."organizationId"=org AND a."userId"=actor AND a.status='ACTIVE' AND a."deletedAt" IS NULL AND c.status='ACTIVE' AND c."deletedAt" IS NULL FOR SHARE OF a,c;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_PORTAL_ACCESS_REQUIRED'; END IF;
 RETURN true;
END $fn$;

CREATE FUNCTION public.stuvin_appointment_actor(kind TEXT) RETURNS BOOLEAN LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org TEXT:=NULLIF(current_setting('app.current_organization_id',true),'');
BEGIN
 PERFORM public.stuvin_appointment_history_actor(kind);
 PERFORM id FROM public.feature_flags WHERE "organizationId"=org AND (key='feature_appointments_enabled' OR (kind='PORTAL' AND key='feature_customer_portal_enabled')) ORDER BY id FOR SHARE;
 IF EXISTS(SELECT 1 FROM public.feature_flags WHERE "organizationId"=org AND key='feature_appointments_enabled' AND NOT enabled)
  OR (kind='PORTAL' AND NOT EXISTS(SELECT 1 FROM public.feature_flags WHERE "organizationId"=org AND key='feature_customer_portal_enabled' AND enabled)) THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_FEATURE_DISABLED'; END IF;
 RETURN true;
END $fn$;

CREATE FUNCTION public.stuvin_appointment_revision_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF pg_trigger_depth()<2 OR TG_OP='DELETE' OR NEW."organizationId" IS DISTINCT FROM NULLIF(current_setting('app.current_organization_id',true),'') THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_CATALOG_REVISION_PROTOCOL_REQUIRED'; END IF;
 IF TG_OP='UPDATE' AND (NEW."organizationId"<>OLD."organizationId" OR NEW.version<>OLD.version+1) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_CATALOG_REVISION_INVALID'; END IF;
 NEW."updatedAt":=clock_timestamp() AT TIME ZONE 'UTC'; RETURN NEW;
END $fn$;
CREATE TRIGGER appointment_catalog_revision_protocol BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_catalog_revisions FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_revision_guard();

CREATE FUNCTION public.stuvin_appointment_catalog_mutation() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org TEXT:=NULLIF(current_setting('app.current_organization_id',true),'');
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_CATALOG_ARCHIVE_REQUIRED'; END IF;
 IF NEW."organizationId" IS DISTINCT FROM org THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_TENANT_REQUIRED'; END IF;
 PERFORM id FROM public.organizations WHERE id=org AND "deletedAt" IS NULL FOR UPDATE;
 PERFORM public.stuvin_appointment_staff_context('offering.manage');
 IF TG_TABLE_NAME IN ('appointment_catalog_addons','appointment_service_level_rates','appointment_instructor_service_rates','appointment_instructor_levels') THEN PERFORM public.stuvin_appointment_staff_context('pricing.manage'); END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.version<>1 THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_CATALOG_VERSION_INVALID'; END IF;
  NEW."createdAt":=clock_timestamp() AT TIME ZONE 'UTC';
 ELSE
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW."organizationId" IS DISTINCT FROM OLD."organizationId" OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" OR NEW.version<>OLD.version+1 THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_CATALOG_BINDING_IMMUTABLE'; END IF;
  -- Catalog identity stays stable while prices, eligibility and assignments change by version.
  IF TG_TABLE_NAME='appointment_service_profiles' THEN
   IF NEW."offeringId" IS DISTINCT FROM OLD."offeringId" THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_CATALOG_BINDING_IMMUTABLE'; END IF;
  END IF;
  IF TG_TABLE_NAME IN ('appointment_service_addons','appointment_service_level_rates','appointment_instructor_service_rates') THEN
   IF NEW."serviceId" IS DISTINCT FROM OLD."serviceId" THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_CATALOG_BINDING_IMMUTABLE'; END IF;
  END IF;
  IF TG_TABLE_NAME='appointment_service_addons' THEN
   IF NEW."addonId" IS DISTINCT FROM OLD."addonId" THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_CATALOG_BINDING_IMMUTABLE'; END IF;
  END IF;
  IF TG_TABLE_NAME='appointment_service_level_rates' THEN
   IF NEW."levelId" IS DISTINCT FROM OLD."levelId" THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_CATALOG_BINDING_IMMUTABLE'; END IF;
  END IF;
  IF TG_TABLE_NAME IN ('appointment_instructor_levels','appointment_instructor_service_rates') THEN
   IF NEW."instructorId" IS DISTINCT FROM OLD."instructorId" THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_CATALOG_BINDING_IMMUTABLE'; END IF;
  END IF;
 END IF;
 NEW."updatedAt":=clock_timestamp() AT TIME ZONE 'UTC';
 IF TG_TABLE_NAME IN ('appointment_catalog_addons','appointment_service_level_rates','appointment_instructor_service_rates') THEN
 IF NEW.amount<>round(NEW.amount,public.stuvin_appointment_money_scale(NEW.currency)) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_CATALOG_MONEY_PRECISION_INVALID'; END IF; END IF;
 INSERT INTO public.appointment_catalog_revisions("organizationId",version,"updatedAt") VALUES(org,1,clock_timestamp() AT TIME ZONE 'UTC')
  ON CONFLICT("organizationId") DO UPDATE SET version=appointment_catalog_revisions.version+1;
 RETURN NEW;
END $fn$;
CREATE TRIGGER appointment_catalog_categories_mutation BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_catalog_categories FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_catalog_mutation();
CREATE TRIGGER appointment_service_profiles_mutation BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_service_profiles FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_catalog_mutation();
CREATE TRIGGER appointment_catalog_addons_mutation BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_catalog_addons FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_catalog_mutation();
CREATE TRIGGER appointment_service_addons_mutation BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_service_addons FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_catalog_mutation();
CREATE TRIGGER appointment_price_levels_mutation BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_price_levels FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_catalog_mutation();
CREATE TRIGGER appointment_instructor_levels_mutation BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_instructor_levels FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_catalog_mutation();
CREATE TRIGGER appointment_service_level_rates_mutation BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_service_level_rates FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_catalog_mutation();
CREATE TRIGGER appointment_instructor_service_rates_mutation BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_instructor_service_rates FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_catalog_mutation();

CREATE FUNCTION public.stuvin_appointment_quote_terms(service_id TEXT,instructor_id TEXT,location_id TEXT,room_id TEXT,resource_ids JSONB,addon_choices JSONB,start_utc TIMESTAMP(3),actor_kind TEXT)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org TEXT:=NULLIF(current_setting('app.current_organization_id',true),''); actor TEXT:=NULLIF(current_setting('app.current_user_id',true),'');
 service public.appointment_service_profiles; offering public.offerings; instructor public.instructor_profiles; staff public.staff_profiles;
 base public.offering_prices; level_rate public.appointment_service_level_rates; instructor_rate public.appointment_instructor_service_rates;
 level_id TEXT; level_name TEXT; category_name TEXT; revision INTEGER; source_kind TEXT:='BASE'; source_id TEXT; source_version INTEGER;
 total NUMERIC; minutes INTEGER; base_amount NUMERIC; chosen JSONB; addon public.appointment_catalog_addons; eligibility public.appointment_service_addons;
 quantity INTEGER; addons JSONB:='[]'::JSONB; normalized_resources JSONB; moment TIMESTAMP(3):=statement_timestamp() AT TIME ZONE 'UTC';
BEGIN
 PERFORM public.stuvin_appointment_actor(actor_kind);
 IF current_setting('transaction_isolation')<>'read committed' OR start_utc IS NULL OR start_utc<=clock_timestamp() AT TIME ZONE 'UTC'
  OR jsonb_typeof(resource_ids) IS DISTINCT FROM 'array' OR jsonb_array_length(resource_ids)>50
  OR jsonb_typeof(addon_choices) IS DISTINCT FROM 'array' OR jsonb_array_length(addon_choices)>20 THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_QUOTE_INPUT_INVALID'; END IF;
 SELECT * INTO service FROM public.appointment_service_profiles WHERE id=service_id AND "organizationId"=org AND status='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_SERVICE_CONFIGURATION_REQUIRED'; END IF;
 SELECT * INTO offering FROM public.offerings WHERE id=service."offeringId" AND "organizationId"=org AND type='SERVICE' AND status='ACTIVE' AND "deletedAt" IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_SERVICE_UNAVAILABLE'; END IF;
 IF actor_kind='PORTAL' AND NOT offering."featuredAtCheckout" THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_SERVICE_NOT_PUBLIC'; END IF;
 IF service."categoryId" IS NOT NULL THEN
  SELECT name INTO category_name FROM public.appointment_catalog_categories WHERE id=service."categoryId" AND "organizationId"=org AND status='ACTIVE' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_CATEGORY_UNAVAILABLE'; END IF;
 END IF;
 PERFORM id FROM public.locations WHERE id=location_id AND "organizationId"=org AND status='ACTIVE' AND "deletedAt" IS NULL FOR SHARE;
 IF NOT FOUND OR (NOT offering."isAllLocations" AND NOT EXISTS(SELECT 1 FROM public.offering_location_availabilities WHERE "offeringId"=offering.id AND "organizationId"=org AND "locationId"=location_id)) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_LOCATION_UNAVAILABLE'; END IF;
 SELECT * INTO instructor FROM public.instructor_profiles WHERE id=instructor_id AND "organizationId"=org AND status='ACTIVE' AND "deletedAt" IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_INSTRUCTOR_UNAVAILABLE'; END IF;
 IF instructor."userId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.users WHERE id=instructor."userId" AND "disabledAt" IS NULL) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_INSTRUCTOR_UNAVAILABLE'; END IF;
 IF instructor."staffProfileId" IS NOT NULL THEN
  SELECT * INTO staff FROM public.staff_profiles WHERE id=instructor."staffProfileId" AND "organizationId"=org AND status='ACTIVE' AND "deletedAt" IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_INSTRUCTOR_UNAVAILABLE'; END IF;
 END IF;
 IF staff."userId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.users WHERE id=staff."userId" AND "disabledAt" IS NULL) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_INSTRUCTOR_UNAVAILABLE'; END IF;
 IF room_id IS NOT NULL THEN
  PERFORM id FROM public.rooms WHERE id=room_id AND "organizationId"=org AND "locationId"=location_id AND status='ACTIVE' AND "deletedAt" IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_ROOM_UNAVAILABLE'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(resource_ids) value WHERE jsonb_typeof(value) IS DISTINCT FROM 'string')
  OR jsonb_array_length(resource_ids)<>(SELECT count(DISTINCT value) FROM jsonb_array_elements_text(resource_ids)) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_RESOURCE_INPUT_INVALID'; END IF;
 PERFORM id FROM public.resources WHERE "organizationId"=org AND id IN (SELECT value FROM jsonb_array_elements_text(resource_ids)) ORDER BY id FOR SHARE;
 IF (SELECT count(*) FROM public.resources WHERE "organizationId"=org AND id IN (SELECT value FROM jsonb_array_elements_text(resource_ids)) AND "locationId"=location_id AND "deletedAt" IS NULL AND status='ACTIVE' AND ("roomId" IS NULL OR "roomId"=room_id))<>jsonb_array_length(resource_ids) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_RESOURCE_UNAVAILABLE'; END IF;
 SELECT COALESCE(jsonb_agg(value ORDER BY value),'[]'::jsonb) INTO normalized_resources FROM jsonb_array_elements_text(resource_ids);
 IF (SELECT count(*) FROM public.offering_prices WHERE "organizationId"=org AND "offeringId"=offering.id AND status='ACTIVE' AND "deletedAt" IS NULL AND "effectiveFrom"<=moment AND ("effectiveTo" IS NULL OR "effectiveTo">moment))<>1 THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BASE_PRICE_NOT_UNIQUE'; END IF;
 SELECT * INTO base FROM public.offering_prices WHERE "organizationId"=org AND "offeringId"=offering.id AND status='ACTIVE' AND "deletedAt" IS NULL AND "effectiveFrom"<=moment AND ("effectiveTo" IS NULL OR "effectiveTo">moment) FOR SHARE;
 SELECT "levelId" INTO level_id FROM public.appointment_instructor_levels WHERE "organizationId"=org AND "instructorId"=instructor_id FOR SHARE;
 IF level_id IS NOT NULL THEN
  SELECT name INTO level_name FROM public.appointment_price_levels WHERE id=level_id AND "organizationId"=org AND status='ACTIVE' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_PRICE_LEVEL_UNAVAILABLE'; END IF;
 END IF;
 SELECT * INTO instructor_rate FROM public.appointment_instructor_service_rates WHERE "organizationId"=org AND "serviceId"=service_id AND "instructorId"=instructor_id AND status='ACTIVE' FOR SHARE;
 IF FOUND THEN
  IF instructor_rate.currency<>base.currency THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_PRICE_CURRENCY_MISMATCH'; END IF;
  base_amount:=instructor_rate.amount; source_kind:='INSTRUCTOR'; source_id:=instructor_rate.id; source_version:=instructor_rate.version;
 ELSIF level_id IS NOT NULL THEN
  SELECT * INTO level_rate FROM public.appointment_service_level_rates WHERE "organizationId"=org AND "serviceId"=service_id AND "levelId"=level_id AND status='ACTIVE' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_LEVEL_PRICE_NOT_CONFIGURED'; END IF;
  IF level_rate.currency<>base.currency THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_PRICE_CURRENCY_MISMATCH'; END IF;
  base_amount:=level_rate.amount; source_kind:='LEVEL'; source_id:=level_rate.id; source_version:=level_rate.version;
 ELSE base_amount:=base.amount; source_id:=base.id; source_version:=NULL;
 END IF;
 total:=base_amount; minutes:=service."durationMinutes";
 IF jsonb_array_length(addon_choices)<>(SELECT count(DISTINCT value->>'addonId') FROM jsonb_array_elements(addon_choices)) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_DUPLICATE_ADDON'; END IF;
 FOR chosen IN SELECT value FROM jsonb_array_elements(addon_choices) ORDER BY value->>'addonId' LOOP
  IF jsonb_typeof(chosen) IS DISTINCT FROM 'object' OR jsonb_typeof(chosen->'addonId') IS DISTINCT FROM 'string' OR (chosen->>'quantity') IS NULL OR (chosen->>'quantity') !~ '^[1-9][0-9]?$' THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_ADDON_INPUT_INVALID'; END IF;
  quantity:=(chosen->>'quantity')::INTEGER;
  SELECT * INTO addon FROM public.appointment_catalog_addons WHERE "organizationId"=org AND id=chosen->>'addonId' AND status='ACTIVE' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_ADDON_UNAVAILABLE'; END IF;
  SELECT * INTO eligibility FROM public.appointment_service_addons WHERE "organizationId"=org AND "serviceId"=service_id AND "addonId"=addon.id AND enabled FOR SHARE;
  IF NOT FOUND OR quantity>eligibility."maxQuantity" OR addon.currency<>base.currency THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_ADDON_NOT_ELIGIBLE'; END IF;
  total:=total+addon.amount*quantity; minutes:=minutes+addon."durationMinutes"*quantity;
  addons:=addons||jsonb_build_array(jsonb_build_object('addonId',addon.id,'version',addon.version,'name',addon.name,'quantity',quantity,'unitAmount',addon.amount::TEXT,'durationMinutes',addon."durationMinutes"));
 END LOOP;
 IF total<0 OR total>999999999999999.9999 OR total<>round(total,public.stuvin_appointment_money_scale(base.currency)) OR minutes<1 OR minutes>1440 THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_QUOTE_TOTAL_INVALID'; END IF;
 SELECT COALESCE((SELECT version FROM public.appointment_catalog_revisions WHERE "organizationId"=org),0) INTO revision;
 RETURN jsonb_build_object('schemaVersion',1,'organizationId',org,'actorUserId',actor,'actorKind',actor_kind,'catalogRevision',revision,
  'offeringId',offering.id,'offeringVersion',offering.version,'serviceId',service.id,'serviceVersion',service.version,'name',offering.name,'description',offering.description,'basePriceId',base.id,
  'categoryId',service."categoryId",'categoryName',category_name,'instructorId',instructor.id,'instructorName',COALESCE(staff."fullName",instructor."fullName"),
  'locationId',location_id,'roomId',room_id,'resourceIds',normalized_resources,'startAt',to_char(start_utc,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'endAt',to_char(start_utc+make_interval(mins=>minutes),'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'baseDurationMinutes',service."durationMinutes",'durationMinutes',minutes,
  'baseAmount',base_amount::NUMERIC(19,4)::TEXT,'amount',total::NUMERIC(19,4)::TEXT,'currency',base.currency,
  'priceSource',jsonb_build_object('kind',source_kind,'id',source_id,'version',source_version,'levelId',level_id,'levelName',level_name),'addons',addons);
END $fn$;

CREATE FUNCTION public.stuvin_appointment_quote_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE actual JSONB; booking public.appointments; resources JSONB; org TEXT:=NULLIF(current_setting('app.current_organization_id',true),'');
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='IMMUTABLE_APPOINTMENT_QUOTE_HISTORY'; END IF;
 IF TG_OP='UPDATE' THEN
  IF (to_jsonb(NEW)-ARRAY['boundAppointmentId','revokedAt','revokedBySessionId']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['boundAppointmentId','revokedAt','revokedBySessionId']) OR OLD."boundAppointmentId" IS NOT NULL OR OLD."revokedAt" IS NOT NULL THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='IMMUTABLE_APPOINTMENT_QUOTE'; END IF;
  PERFORM public.stuvin_appointment_history_actor(NEW."actorKind");
  IF NEW."organizationId" IS DISTINCT FROM org OR NEW."actorUserId" IS DISTINCT FROM NULLIF(current_setting('app.current_user_id',true),'') THEN
   RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_QUOTE_BINDING_UNAVAILABLE'; END IF;
  IF NEW."boundAppointmentId" IS NULL THEN
   -- Explicit current-owner close of an unbound quote. Commercial terms never change.
   IF NEW."revokedAt" IS DISTINCT FROM (statement_timestamp() AT TIME ZONE 'UTC')::TIMESTAMP(3) OR NEW."revokedBySessionId" IS DISTINCT FROM NULLIF(current_setting('app.current_session_id',true),'') THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_QUOTE_CLOSE_PROTOCOL_REQUIRED'; END IF;
   RETURN NEW;
  END IF;
  PERFORM public.stuvin_appointment_actor(NEW."actorKind");
  IF NEW."revokedAt" IS NOT NULL OR NEW."revokedBySessionId" IS NOT NULL OR NEW."actorSessionId" IS DISTINCT FROM NULLIF(current_setting('app.current_session_id',true),'') OR NEW."expiresAt"<=clock_timestamp() AT TIME ZONE 'UTC' THEN
   RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_QUOTE_BINDING_UNAVAILABLE'; END IF;
  IF NEW."actorKind"='STAFF' THEN PERFORM public.stuvin_appointment_staff_context('appointment.manage'); END IF;
  IF (NEW.snapshot->>'catalogRevision')::INTEGER IS DISTINCT FROM COALESCE((SELECT version FROM public.appointment_catalog_revisions WHERE "organizationId"=org),0)
   OR (NEW.snapshot->>'offeringVersion')::INTEGER IS DISTINCT FROM (SELECT version FROM public.offerings WHERE "organizationId"=org AND id=NEW."offeringId" AND status='ACTIVE' AND "deletedAt" IS NULL)
   OR (NEW.snapshot->>'serviceVersion')::INTEGER IS DISTINCT FROM (SELECT version FROM public.appointment_service_profiles WHERE "organizationId"=org AND id=NEW."serviceId" AND status='ACTIVE') THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_QUOTE_STALE'; END IF;
  SELECT * INTO booking FROM public.appointments WHERE "organizationId"=org AND id=NEW."boundAppointmentId";
  SELECT COALESCE(jsonb_agg("resourceId" ORDER BY "resourceId"),'[]'::JSONB) INTO resources FROM public.appointment_resources WHERE "organizationId"=org AND "appointmentId"=booking.id;
  IF booking.id IS NULL OR booking."catalogQuoteId" IS DISTINCT FROM NEW.id OR booking."offeringId" IS DISTINCT FROM NEW."offeringId" OR booking."instructorProfileId" IS DISTINCT FROM NEW."instructorId"
   OR booking."locationId" IS DISTINCT FROM NEW."locationId" OR booking."roomId" IS DISTINCT FROM NEW."roomId" OR booking."startAt" IS DISTINCT FROM NEW."startAt" OR booking."endAt" IS DISTINCT FROM NEW."endAt"
   OR booking."durationMinutes" IS DISTINCT FROM NEW."durationMinutes" OR booking."priceAmount" IS DISTINCT FROM NEW.amount OR booking.currency IS DISTINCT FROM NEW.currency OR resources IS DISTINCT FROM NEW.snapshot->'resourceIds' THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_QUOTE_APPOINTMENT_MISMATCH'; END IF;
  -- Current PortalAccessService.assertDependentAuthorized parity; requalify against main's live authority changes.
  PERFORM id FROM public.customer_profiles WHERE "organizationId"=org AND id IN (booking."customerId",booking."customerProfileId") ORDER BY id FOR SHARE;
  IF EXISTS(SELECT 1 FROM unnest(ARRAY[booking."customerId",booking."customerProfileId"]) selected(id) WHERE selected.id IS NOT NULL
   AND NOT EXISTS(SELECT 1 FROM public.customer_profiles c WHERE c.id=selected.id AND c."organizationId"=org AND c.status='ACTIVE' AND c."deletedAt" IS NULL AND c."archivedAt" IS NULL)) THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_PARTICIPANT_UNAVAILABLE'; END IF;
  IF NEW."actorKind"='PORTAL' THEN
   IF booking."customerId" IS NULL OR booking."customerProfileId" IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_BUYER_ACCESS_REQUIRED'; END IF;
   PERFORM a.id FROM public.customer_portal_accesses a JOIN public.customer_profiles c ON c.id=a."customerProfileId" AND c."organizationId"=org
    WHERE a."organizationId"=org AND a."userId"=NEW."actorUserId" AND a."customerProfileId"=booking."customerId" AND a.status='ACTIVE' AND a."deletedAt" IS NULL AND c.status='ACTIVE' AND c."deletedAt" IS NULL FOR SHARE OF a,c;
   IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_BUYER_ACCESS_REQUIRED'; END IF;
   IF booking."customerProfileId"<>booking."customerId" THEN
    PERFORM id FROM public.customer_relationships WHERE "organizationId"=org AND "customerId"=booking."customerId" AND "relatedCustomerId"=booking."customerProfileId" AND "relationshipType" IN ('PARENT','GUARDIAN') AND status='ACTIVE' AND "deletedAt" IS NULL
     AND "effectiveDate"<=clock_timestamp() AT TIME ZONE 'UTC' AND ("endDate" IS NULL OR "endDate">clock_timestamp() AT TIME ZONE 'UTC') ORDER BY id FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_DEPENDENT_ACCESS_REQUIRED'; END IF;
   END IF;
  END IF;
  RETURN NEW;
 END IF;
 IF NEW."organizationId" IS DISTINCT FROM org OR NEW."actorUserId" IS DISTINCT FROM NULLIF(current_setting('app.current_user_id',true),'') OR NEW."actorSessionId" IS DISTINCT FROM NULLIF(current_setting('app.current_session_id',true),'') THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_QUOTE_ACTOR_REQUIRED'; END IF;
 IF NEW."boundAppointmentId" IS NOT NULL OR NEW."revokedAt" IS NOT NULL OR NEW."revokedBySessionId" IS NOT NULL OR NEW."issuedAt" IS DISTINCT FROM (statement_timestamp() AT TIME ZONE 'UTC')::TIMESTAMP(3) OR NEW."expiresAt" IS DISTINCT FROM LEAST((statement_timestamp() AT TIME ZONE 'UTC')::TIMESTAMP(3)+interval '10 minutes',NEW."startAt") THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_QUOTE_TIME_PROTOCOL_REQUIRED'; END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('addonId',v->>'addonId','quantity',(v->>'quantity')::INTEGER) ORDER BY v->>'addonId'),'[]'::JSONB) INTO actual FROM jsonb_array_elements(NEW.snapshot->'addons') v;
 actual:=public.stuvin_appointment_quote_terms(NEW."serviceId",NEW."instructorId",NEW."locationId",NEW."roomId",NEW.snapshot->'resourceIds',actual,NEW."startAt",NEW."actorKind");
 IF NEW."offeringId" IS DISTINCT FROM actual->>'offeringId' OR NEW.snapshot IS DISTINCT FROM actual OR NEW."snapshotHash" IS DISTINCT FROM public.stuvin_appointment_quote_hash(actual) OR NEW.amount IS DISTINCT FROM (actual->>'amount')::NUMERIC
  OR NEW.currency IS DISTINCT FROM actual->>'currency' OR NEW."durationMinutes" IS DISTINCT FROM (actual->>'durationMinutes')::INTEGER OR NEW."endAt" IS DISTINCT FROM (actual->>'endAt')::TIMESTAMPTZ AT TIME ZONE 'UTC' THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_QUOTE_SNAPSHOT_INVALID'; END IF;
 RETURN NEW;
END $fn$;
CREATE TRIGGER appointment_catalog_quote_protocol BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_catalog_quotes FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_quote_guard();
REVOKE UPDATE ON public.appointment_catalog_quotes FROM stuvin_app;
GRANT UPDATE("boundAppointmentId","revokedAt","revokedBySessionId") ON public.appointment_catalog_quotes TO stuvin_app;
REVOKE ALL ON FUNCTION public.stuvin_appointment_permission_match(TEXT,TEXT),public.stuvin_appointment_staff_context(TEXT),public.stuvin_appointment_actor(TEXT),public.stuvin_appointment_history_actor(TEXT),public.stuvin_appointment_money_scale(TEXT),public.stuvin_appointment_quote_hash(JSONB),public.stuvin_appointment_quote_terms(TEXT,TEXT,TEXT,TEXT,JSONB,JSONB,TIMESTAMP,TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.stuvin_appointment_permission_match(TEXT,TEXT),public.stuvin_appointment_staff_context(TEXT),public.stuvin_appointment_actor(TEXT),public.stuvin_appointment_history_actor(TEXT),public.stuvin_appointment_money_scale(TEXT),public.stuvin_appointment_quote_hash(JSONB),public.stuvin_appointment_quote_terms(TEXT,TEXT,TEXT,TEXT,JSONB,JSONB,TIMESTAMP,TEXT) TO stuvin_app;

-- Only rows that explicitly adopt the quote protocol are guarded here.
-- A universal new-booking requirement must wait for the approved public guest adapter.
CREATE FUNCTION public.stuvin_appointment_bound_commercial_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE quote public.appointment_catalog_quotes;
BEGIN
 IF TG_OP='DELETE' THEN
  IF OLD."catalogQuoteId" IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='IMMUTABLE_APPOINTMENT_COMMERCIAL_HISTORY'; END IF;
  RETURN OLD;
 END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW."catalogQuoteId" IS DISTINCT FROM OLD."catalogQuoteId" THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_QUOTE_AMENDMENT_REQUIRED'; END IF;
  IF OLD."catalogQuoteId" IS NOT NULL AND (
   NEW."organizationId" IS DISTINCT FROM OLD."organizationId" OR NEW."offeringId" IS DISTINCT FROM OLD."offeringId"
   OR NEW."instructorProfileId" IS DISTINCT FROM OLD."instructorProfileId" OR NEW."customerId" IS DISTINCT FROM OLD."customerId"
   OR NEW."customerProfileId" IS DISTINCT FROM OLD."customerProfileId" OR NEW."durationMinutes" IS DISTINCT FROM OLD."durationMinutes"
   OR NEW."priceAmount" IS DISTINCT FROM OLD."priceAmount" OR NEW.currency IS DISTINCT FROM OLD.currency
   OR NEW."serviceSnapshot"->'catalogQuote' IS DISTINCT FROM OLD."serviceSnapshot"->'catalogQuote'
   OR NEW."idempotencyKey" IS DISTINCT FROM OLD."idempotencyKey"
   OR NEW."serviceSnapshot"->'intentHash' IS DISTINCT FROM OLD."serviceSnapshot"->'intentHash'
   OR NEW."serviceSnapshot"->'actorUserId' IS DISTINCT FROM OLD."serviceSnapshot"->'actorUserId'
   OR NEW."serviceSnapshot"->'bookingMode' IS DISTINCT FROM OLD."serviceSnapshot"->'bookingMode'
   OR NEW."serviceSnapshot"->'catalogRequest' IS DISTINCT FROM OLD."serviceSnapshot"->'catalogRequest' 
   OR NEW."endAt"-NEW."startAt" IS DISTINCT FROM make_interval(mins=>OLD."durationMinutes")) THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_QUOTE_AMENDMENT_REQUIRED'; END IF;
  RETURN NEW;
 END IF;
 IF NEW."catalogQuoteId" IS NULL THEN RETURN NEW; END IF;
 SELECT * INTO quote FROM public.appointment_catalog_quotes WHERE id=NEW."catalogQuoteId" AND "organizationId"=NEW."organizationId" FOR UPDATE;
 IF NOT FOUND OR quote."boundAppointmentId" IS NOT NULL OR quote."revokedAt" IS NOT NULL OR quote."actorUserId" IS DISTINCT FROM NULLIF(current_setting('app.current_user_id',true),'')
  OR quote."actorSessionId" IS DISTINCT FROM NULLIF(current_setting('app.current_session_id',true),'') OR quote."expiresAt"<=clock_timestamp() AT TIME ZONE 'UTC' THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_QUOTE_BINDING_UNAVAILABLE'; END IF;
 RETURN NEW;
END $fn$;
CREATE TRIGGER appointment_bound_commercial_protocol BEFORE INSERT OR UPDATE OR DELETE ON public.appointments FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_bound_commercial_guard();

CREATE FUNCTION public.stuvin_appointment_bound_quote_evidence() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE booking public.appointments; quote public.appointment_catalog_quotes;
BEGIN
 SELECT * INTO booking FROM public.appointments WHERE id=NEW.id AND "organizationId"=NEW."organizationId";
 IF NOT FOUND OR booking."catalogQuoteId" IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO quote FROM public.appointment_catalog_quotes WHERE id=booking."catalogQuoteId" AND "organizationId"=booking."organizationId";
 IF NOT FOUND OR quote."boundAppointmentId" IS DISTINCT FROM booking.id OR quote."offeringId" IS DISTINCT FROM booking."offeringId"
  OR quote."instructorId" IS DISTINCT FROM booking."instructorProfileId" OR quote.amount IS DISTINCT FROM booking."priceAmount"
  OR quote.currency IS DISTINCT FROM booking.currency OR quote."durationMinutes" IS DISTINCT FROM booking."durationMinutes"
  OR booking."serviceSnapshot"->'catalogQuote' IS DISTINCT FROM jsonb_build_object('id',quote.id,'hash',quote."snapshotHash",'terms',quote.snapshot)
  OR quote."snapshotHash" IS DISTINCT FROM public.stuvin_appointment_quote_hash(quote.snapshot) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_QUOTE_BINDING_EVIDENCE_REQUIRED'; END IF;
 RETURN NULL;
END $fn$;
CREATE CONSTRAINT TRIGGER appointment_bound_quote_evidence AFTER INSERT OR UPDATE ON public.appointments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_bound_quote_evidence();
REVOKE ALL ON FUNCTION public.stuvin_appointment_bound_commercial_guard(),public.stuvin_appointment_bound_quote_evidence() FROM PUBLIC;

REVOKE ALL ON FUNCTION public.stuvin_appointment_revision_guard(),public.stuvin_appointment_catalog_mutation(),public.stuvin_appointment_quote_guard(),public.stuvin_appointment_bound_commercial_guard(),public.stuvin_appointment_bound_quote_evidence() FROM PUBLIC,stuvin_app,stuvin_platform_admin;
-- No category, duration or price-level inference/backfill from legacy free-form descriptions.
COMMIT;
