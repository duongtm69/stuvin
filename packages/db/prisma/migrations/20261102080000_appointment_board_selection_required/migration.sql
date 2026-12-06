-- STUVIN: every new/unbound booking requires an explicit Board; retain already-bound history.
BEGIN;
SET LOCAL lock_timeout='5s';
ALTER FUNCTION public.stuvin_board_eligibility(TEXT,TEXT,TEXT,TEXT,TIMESTAMP,TIMESTAMP,TEXT) RENAME TO stuvin_board_assignment_eligibility;
CREATE FUNCTION public.stuvin_board_eligibility(board_id TEXT,offering_id TEXT,instructor_id TEXT,location_id TEXT,start_utc TIMESTAMP,end_utc TIMESTAMP,actor_kind TEXT) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE value JSONB;zone TEXT;step INTEGER;wall TIMESTAMP;
BEGIN
 value:=public.stuvin_board_assignment_eligibility(board_id,offering_id,instructor_id,location_id,start_utc,end_utc,actor_kind);
 IF value IS NULL THEN RETURN NULL;END IF;
 SELECT c.timezone,b."slotInterval" INTO zone,step FROM public.appointment_board_configurations c JOIN public.appointment_boards b ON b."organizationId"=c."organizationId" AND b.id=c."boardId"
  WHERE c."organizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND c."boardId"=board_id;
 wall:=start_utc AT TIME ZONE 'UTC' AT TIME ZONE zone;
 IF extract(second FROM wall)<>0 OR mod(extract(hour FROM wall)::INTEGER*60+extract(minute FROM wall)::INTEGER,step)<>0 THEN RETURN NULL;END IF;
 RETURN value;
END $fn$;
REVOKE ALL ON FUNCTION public.stuvin_board_eligibility(TEXT,TEXT,TEXT,TEXT,TIMESTAMP,TIMESTAMP,TEXT) FROM PUBLIC,stuvin_app,stuvin_platform_admin;
GRANT EXECUTE ON FUNCTION public.stuvin_board_eligibility(TEXT,TEXT,TEXT,TEXT,TIMESTAMP,TIMESTAMP,TEXT) TO stuvin_app;

CREATE OR REPLACE FUNCTION public.stuvin_board_quote_binding_guard() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE actual JSONB;
BEGIN
 -- Historical bound quotes retain their original board and commercial terms. The existing immutable quote guard also runs.
 IF TG_OP='UPDATE' THEN
  IF NEW."boardId" IS DISTINCT FROM OLD."boardId" OR NEW."boardVersion" IS DISTINCT FROM OLD."boardVersion" OR NEW."boardConfigurationVersion" IS DISTINCT FROM OLD."boardConfigurationVersion" THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='IMMUTABLE_APPOINTMENT_QUOTE';END IF;
  IF OLD."boundAppointmentId" IS NOT NULL OR NEW."boundAppointmentId" IS NULL THEN RETURN NEW;END IF;
 END IF;
 IF NEW."boardId" IS NULL THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_SELECTION_REQUIRED';
 END IF;
 actual:=public.stuvin_board_eligibility(NEW."boardId",NEW."offeringId",NEW."instructorId",NEW."locationId",NEW."startAt",NEW."endAt",NEW."actorKind");
 IF actual IS NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_SELECTION_UNAVAILABLE';END IF;
 IF TG_OP='INSERT' THEN
  IF NEW."boardVersion" IS NOT NULL OR NEW."boardConfigurationVersion" IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_CONFIGURATION_INVALID';END IF;
  NEW."boardVersion":=(actual->>'boardVersion')::INTEGER;NEW."boardConfigurationVersion":=(actual->>'configurationVersion')::INTEGER;
 ELSE
  IF NEW."boardVersion" IS DISTINCT FROM (actual->>'boardVersion')::INTEGER OR NEW."boardConfigurationVersion" IS DISTINCT FROM (actual->>'configurationVersion')::INTEGER THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_SELECTION_STALE';END IF;
 END IF;
 RETURN NEW;
END $fn$;
COMMIT;
