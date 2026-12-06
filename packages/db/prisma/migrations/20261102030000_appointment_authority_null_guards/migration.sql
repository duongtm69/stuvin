-- STUVIN: NULL is never a valid appointment actor kind or required permission.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE OR REPLACE FUNCTION public.stuvin_appointment_staff_context(required TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org_id TEXT:=NULLIF(current_setting('app.current_organization_id',true),'');
 actor_id TEXT:=NULLIF(current_setting('app.current_user_id',true),'');
 session_id TEXT:=NULLIF(current_setting('app.current_session_id',true),'');
 member_role TEXT; custom_id TEXT; assignment JSONB; settings JSONB; custom_role JSONB; granted TEXT[]:=ARRAY[]::TEXT[]; needed TEXT; sub_status TEXT;
BEGIN
 IF current_user<>'stuvin_app' OR org_id IS NULL OR actor_id IS NULL OR session_id IS NULL
  OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_APP_CONTEXT_REQUIRED'; END IF;
 IF required IS NULL OR required NOT IN ('offering.read','offering.manage','pricing.manage','appointment.read','appointment.manage') THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_PERMISSION_INVALID'; END IF;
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
CREATE OR REPLACE FUNCTION public.stuvin_appointment_history_actor(kind TEXT) RETURNS BOOLEAN LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org TEXT:=NULLIF(current_setting('app.current_organization_id',true),''); actor TEXT:=NULLIF(current_setting('app.current_user_id',true),''); sid TEXT:=NULLIF(current_setting('app.current_session_id',true),'');
BEGIN
 IF kind='STAFF' THEN RETURN public.stuvin_appointment_staff_context('appointment.read'); END IF;
 IF kind IS DISTINCT FROM 'PORTAL' OR current_user<>'stuvin_app' OR org IS NULL OR actor IS NULL OR sid IS NULL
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
REVOKE ALL ON FUNCTION public.stuvin_appointment_staff_context(TEXT),public.stuvin_appointment_history_actor(TEXT) FROM PUBLIC,stuvin_platform_admin;
GRANT EXECUTE ON FUNCTION public.stuvin_appointment_staff_context(TEXT),public.stuvin_appointment_history_actor(TEXT) TO stuvin_app;
COMMIT;
