-- STUVIN: restrict new appointment quotes and bindings to the current studio subscription lifecycle.
-- History and explicit unbound-request closure retain their separate authority.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE OR REPLACE FUNCTION public.stuvin_appointment_actor(kind TEXT) RETURNS BOOLEAN LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org TEXT:=NULLIF(current_setting('app.current_organization_id',true),''); sub_status TEXT;
BEGIN
 PERFORM public.stuvin_appointment_history_actor(kind);
 SELECT p.status::TEXT INTO sub_status FROM public.platform_subscriptions p WHERE p."organizationId"=org FOR SHARE;
 IF COALESCE(sub_status,'ACTIVE') IN ('SUSPENDED','CANCELLED','TRIAL_EXPIRED','ARCHIVED') THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_STUDIO_RESTRICTED'; END IF;
 PERFORM id FROM public.feature_flags WHERE "organizationId"=org AND (key='feature_appointments_enabled' OR (kind='PORTAL' AND key='feature_customer_portal_enabled')) ORDER BY id FOR SHARE;
 IF EXISTS(SELECT 1 FROM public.feature_flags WHERE "organizationId"=org AND key='feature_appointments_enabled' AND NOT enabled)
  OR (kind='PORTAL' AND NOT EXISTS(SELECT 1 FROM public.feature_flags WHERE "organizationId"=org AND key='feature_customer_portal_enabled' AND enabled)) THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='APPOINTMENT_CATALOG_FEATURE_DISABLED'; END IF;
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION public.stuvin_appointment_actor(TEXT) FROM PUBLIC,stuvin_platform_admin;
GRANT EXECUTE ON FUNCTION public.stuvin_appointment_actor(TEXT) TO stuvin_app;
COMMIT;
