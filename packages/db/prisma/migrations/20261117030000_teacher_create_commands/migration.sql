-- STUVIN durable actor-bound Teacher CREATE journal; contact profiles grant no login.
BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE public.staff_profiles ADD CONSTRAINT staff_profiles_id_organization_teacher_create_key UNIQUE(id,"organizationId");
ALTER TABLE public.instructor_profiles ADD CONSTRAINT instructor_profiles_id_organization_teacher_create_key UNIQUE(id,"organizationId");
CREATE TABLE public.teacher_create_commands (
 id TEXT PRIMARY KEY,
 "organizationId" TEXT NOT NULL,
 "actorUserId" TEXT NOT NULL,
 "actorSessionId" TEXT NOT NULL,
 "commandKey" UUID NOT NULL,
 "payloadHash" VARCHAR(64) NOT NULL,
 "canonicalPayload" TEXT NOT NULL,
 "instructorProfileId" TEXT NOT NULL,
 "staffProfileId" TEXT NOT NULL,
 "auditLogId" TEXT NOT NULL UNIQUE,
 result JSONB NOT NULL,
 "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT teacher_create_command_actor_key UNIQUE("organizationId","actorUserId","commandKey"),
 CONSTRAINT teacher_create_command_instructor_result_key UNIQUE("instructorProfileId","organizationId"),
 CONSTRAINT teacher_create_command_staff_result_key UNIQUE("staffProfileId","organizationId"),
 CONSTRAINT teacher_create_command_organization_fk FOREIGN KEY("organizationId") REFERENCES public.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CONSTRAINT teacher_create_command_actor_fk FOREIGN KEY("actorUserId") REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CONSTRAINT teacher_create_command_instructor_fk FOREIGN KEY("instructorProfileId","organizationId") REFERENCES public.instructor_profiles(id,"organizationId") ON UPDATE RESTRICT ON DELETE RESTRICT,
 CONSTRAINT teacher_create_command_staff_fk FOREIGN KEY("staffProfileId","organizationId") REFERENCES public.staff_profiles(id,"organizationId") ON UPDATE RESTRICT ON DELETE RESTRICT,
 CONSTRAINT teacher_create_command_audit_fk FOREIGN KEY("auditLogId") REFERENCES public.audit_logs_business(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CONSTRAINT teacher_create_command_payload_hash CHECK("payloadHash" ~ '^[a-f0-9]{64}$' AND "payloadHash"=encode(sha256(convert_to("canonicalPayload",'UTF8')),'hex')),
 CONSTRAINT teacher_create_command_result_object CHECK(jsonb_typeof(result)='object')
);
CREATE INDEX teacher_create_commands_actor_time_idx ON public.teacher_create_commands("organizationId","actorUserId","recordedAt");

-- This helper governs only the new command journal; it is not a replacement for
-- shared Auth. The service also uses requirePermission(...,'team.write',tx).
CREATE FUNCTION public.stuvin_teacher_create_actor() RETURNS BOOLEAN
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org TEXT:=NULLIF(current_setting('app.current_organization_id',true),''); actor TEXT:=NULLIF(current_setting('app.current_user_id',true),''); sid TEXT:=NULLIF(current_setting('app.current_session_id',true),'');
 settings JSONB; member_role TEXT; custom_id TEXT; assignment JSONB; custom_role JSONB; granted TEXT[]:=ARRAY[]::TEXT[]; sub_status TEXT;
BEGIN
 IF current_user<>'stuvin_app' OR org IS NULL OR actor IS NULL OR sid IS NULL
  OR current_setting('transaction_isolation')<>'read committed'
  OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='TEACHER_CREATE_PERMISSION_REQUIRED'; END IF;
 SELECT o.settings INTO settings FROM public.organizations o WHERE o.id=org AND o."deletedAt" IS NULL FOR UPDATE NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='TEACHER_CREATE_PERMISSION_REQUIRED'; END IF;
 SELECT p.status::text INTO sub_status FROM public.platform_subscriptions p WHERE p."organizationId"=org FOR SHARE NOWAIT;
 IF COALESCE(sub_status,'ACTIVE') IN ('SUSPENDED','CANCELLED','TRIAL_EXPIRED','ARCHIVED') THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='TEACHER_CREATE_PERMISSION_REQUIRED'; END IF;
 PERFORM u.id FROM public.users u WHERE u.id=actor AND u."disabledAt" IS NULL FOR SHARE NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='TEACHER_CREATE_SESSION_UNAVAILABLE'; END IF;
 PERFORM s.id FROM public.sessions s WHERE s.id=sid AND s."userId"=actor AND s."expiresAt">clock_timestamp() FOR SHARE NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='TEACHER_CREATE_SESSION_UNAVAILABLE'; END IF;
 SELECT m.role::text,NULLIF(m."customRoleId",'') INTO member_role,custom_id FROM public.memberships m WHERE m."organizationId"=org AND m."userId"=actor AND m."deletedAt" IS NULL FOR SHARE NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='TEACHER_CREATE_PERMISSION_REQUIRED'; END IF;
 settings:=COALESCE(settings,'{}'::jsonb);
 IF custom_id IS NULL THEN
  IF settings->'customRoleAssignments' IS NOT NULL AND settings->'customRoleAssignments' NOT IN ('null'::jsonb,'false'::jsonb,'0'::jsonb,'""'::jsonb)
   AND jsonb_typeof(settings->'customRoleAssignments')<>'object' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='TEACHER_CREATE_PERMISSION_REQUIRED'; END IF;
  assignment:=settings->'customRoleAssignments'->actor;
  IF assignment IS NOT NULL AND assignment NOT IN ('null'::jsonb,'false'::jsonb,'0'::jsonb,'""'::jsonb) THEN
   IF jsonb_typeof(assignment)<>'string' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='TEACHER_CREATE_PERMISSION_REQUIRED'; END IF;
   custom_id:=settings->'customRoleAssignments'->>actor;
  END IF;
 END IF;
 IF custom_id IS NOT NULL THEN
  SELECT value INTO custom_role FROM jsonb_array_elements(CASE WHEN jsonb_typeof(settings->'customRoles')='array' THEN settings->'customRoles' ELSE '[]'::jsonb END)
   WHERE (jsonb_typeof(value->'id')='string' AND value->>'id'=custom_id) OR (jsonb_typeof(value->'key')='string' AND value->>'key'=custom_id) OR (jsonb_typeof(value->'slug')='string' AND value->>'slug'=custom_id) LIMIT 1;
  IF custom_role IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='TEACHER_CREATE_PERMISSION_REQUIRED'; END IF;
  IF jsonb_typeof(custom_role->'permissions')='array' AND jsonb_array_length(custom_role->'permissions')>0 THEN
   SELECT COALESCE(array_agg(value),ARRAY[]::text[]) INTO granted FROM jsonb_array_elements_text(custom_role->'permissions') WHERE value IN ('*','org.admin','team.read','team.write','team.manage');
  ELSE
   SELECT COALESCE(array_agg(permission),ARRAY[]::text[]) INTO granted FROM unnest(ARRAY['team.read','team.write','team.manage']) AS p(permission)
    WHERE EXISTS(SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(custom_role->'grantedGroups')='array' THEN custom_role->'grantedGroups' ELSE '[]'::jsonb END) AS g(value)
      WHERE permission=g.value OR starts_with(permission,g.value||'.') OR g.value='org.members');
  END IF;
 ELSIF member_role='ADMIN' THEN granted:=ARRAY['*'];
 ELSIF jsonb_typeof(settings->'roleOverrides'->member_role)='array' THEN
  SELECT COALESCE(array_agg(permission),ARRAY[]::text[]) INTO granted FROM unnest(ARRAY['team.read','team.write','team.manage']) AS p(permission)
   WHERE EXISTS(SELECT 1 FROM jsonb_array_elements_text(settings->'roleOverrides'->member_role) AS g(value) WHERE permission=g.value OR starts_with(permission,g.value||'.') OR g.value='org.members');
 ELSE
  SELECT COALESCE(array_agg(r."permissionKey"),ARRAY[]::text[]) INTO granted FROM (SELECT "permissionKey" FROM public.role_permissions WHERE role::text=member_role ORDER BY id FOR SHARE NOWAIT) r;
  IF cardinality(granted)=0 AND member_role='OPERATOR' THEN granted:=ARRAY['team.read','team.write']; END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM unnest(granted) AS p(permission) WHERE permission IN ('*','org.admin','team.write') OR (split_part(permission,'.',1)='team' AND split_part(permission,'.',2) IN ('write','manage','*'))) THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='TEACHER_CREATE_PERMISSION_REQUIRED'; END IF;
 RETURN true;
END;
$fn$;
CREATE FUNCTION public.stuvin_guard_teacher_create_command() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE staff public.staff_profiles; teacher public.instructor_profiles; payload JSONB;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='IMMUTABLE_TEACHER_CREATE_COMMAND'; END IF;
 PERFORM public.stuvin_teacher_create_actor();
 IF NEW."organizationId" IS DISTINCT FROM NULLIF(current_setting('app.current_organization_id',true),'')
  OR NEW."actorUserId" IS DISTINCT FROM NULLIF(current_setting('app.current_user_id',true),'')
  OR NEW."actorSessionId" IS DISTINCT FROM NULLIF(current_setting('app.current_session_id',true),'') THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='TEACHER_CREATE_PERMISSION_REQUIRED'; END IF;
 SELECT * INTO staff FROM public.staff_profiles WHERE id=NEW."staffProfileId" AND "organizationId"=NEW."organizationId" AND "deletedAt" IS NULL FOR SHARE;
 SELECT * INTO teacher FROM public.instructor_profiles WHERE id=NEW."instructorProfileId" AND "organizationId"=NEW."organizationId" AND "deletedAt" IS NULL FOR SHARE;
 payload:=NEW."canonicalPayload"::jsonb;
 IF staff.id IS NULL OR teacher.id IS NULL OR teacher."staffProfileId" IS DISTINCT FROM staff.id
  OR staff."userId" IS NOT NULL OR teacher."userId" IS NOT NULL OR staff.status::text<>'ACTIVE' OR teacher.status::text<>'ACTIVE'
  OR payload->>'operation' IS DISTINCT FROM 'TEACHER_CREATE' OR payload->>'version' IS DISTINCT FROM '1'
  OR payload->>'fullName' IS DISTINCT FROM staff."fullName" OR teacher."fullName" IS DISTINCT FROM staff."fullName"
  OR payload->>'email' IS DISTINCT FROM staff.email OR payload->>'phone' IS DISTINCT FROM staff.phone
  OR payload->>'notes' IS DISTINCT FROM staff.notes OR teacher.bio IS DISTINCT FROM staff.notes
  OR payload->'specialties' IS DISTINCT FROM to_jsonb(teacher.specialties)
  OR NEW.result->>'id' IS DISTINCT FROM teacher.id OR NEW.result->>'organizationId' IS DISTINCT FROM NEW."organizationId"
  OR NEW.result->>'staffProfileId' IS DISTINCT FROM staff.id OR NEW.result->>'fullName' IS DISTINCT FROM staff."fullName"
  OR NEW.result->>'email' IS DISTINCT FROM staff.email OR NEW.result->>'phone' IS DISTINCT FROM staff.phone
  OR NEW.result->>'notes' IS DISTINCT FROM staff.notes OR NEW.result->>'bio' IS DISTINCT FROM teacher.bio
  OR NEW.result->'specialties' IS DISTINCT FROM to_jsonb(teacher.specialties)
  OR NEW.result->>'status' IS DISTINCT FROM 'ACTIVE' OR NEW.result->>'defaultPayRate' IS DISTINCT FROM '-'
  OR NEW.result->>'appointmentPriceLevel' IS DISTINCT FROM '-' OR NEW.result->>'classCount' IS DISTINCT FROM '0' OR NEW.result->>'appointmentCount' IS DISTINCT FROM '0'
  OR (NEW.result->>'createdAt')::timestamptz AT TIME ZONE 'UTC' IS DISTINCT FROM teacher."createdAt"
  OR (NEW.result->>'updatedAt')::timestamptz AT TIME ZONE 'UTC' IS DISTINCT FROM teacher."updatedAt" THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TEACHER_CREATE_COMMAND_INVALID'; END IF;
 PERFORM id FROM public.audit_logs_business WHERE id=NEW."auditLogId" AND "organizationId"=NEW."organizationId" AND "actorId"=NEW."actorUserId"
  AND entity='InstructorProfile' AND "entityId"=teacher.id AND action='teacher.created' AND metadata->>'teacherCreateCommandId'=NEW.id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='TEACHER_CREATE_COMMAND_INVALID'; END IF;
 NEW."recordedAt":=clock_timestamp() AT TIME ZONE 'UTC';
 RETURN NEW;
END;
$fn$;
CREATE TRIGGER stuvin_teacher_create_command_immutable BEFORE INSERT OR UPDATE OR DELETE ON public.teacher_create_commands FOR EACH ROW EXECUTE FUNCTION public.stuvin_guard_teacher_create_command();
ALTER TABLE public.teacher_create_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_create_commands FORCE ROW LEVEL SECURITY;
CREATE POLICY teacher_create_command_read ON public.teacher_create_commands FOR SELECT TO stuvin_app USING(
 "organizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND "actorUserId"=NULLIF(current_setting('app.current_user_id',true),'') AND public.stuvin_teacher_create_actor());
CREATE POLICY teacher_create_command_insert ON public.teacher_create_commands FOR INSERT TO stuvin_app WITH CHECK(
 "organizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND "actorUserId"=NULLIF(current_setting('app.current_user_id',true),'') AND public.stuvin_teacher_create_actor());
REVOKE ALL ON public.teacher_create_commands FROM PUBLIC,stuvin_app,stuvin_platform_admin;
GRANT SELECT,INSERT ON public.teacher_create_commands TO stuvin_app;
GRANT SELECT ON public.teacher_create_commands TO stuvin_platform_admin;
REVOKE ALL ON FUNCTION public.stuvin_teacher_create_actor(),public.stuvin_guard_teacher_create_command() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.stuvin_teacher_create_actor(),public.stuvin_guard_teacher_create_command() TO stuvin_app;
COMMIT;
