-- STUVIN: PostgreSQL character length and ECMAScript trim boundaries agree for board names.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE FUNCTION public.stuvin_appointment_board_trim(value TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT btrim(value,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
$fn$;
-- Legacy data needing an operator decision is preserved; it never becomes an empty/fabricated board.
DO $review$
DECLARE affected TEXT;
BEGIN
 SELECT "organizationId" INTO affected FROM public.appointment_boards
 WHERE char_length(public.stuvin_appointment_board_trim(name))=0 OR name IS DISTINCT FROM public.stuvin_appointment_board_trim(name) LIMIT 1;
 IF FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_LEGACY_REVIEW_REQUIRED:'||affected;END IF;
END $review$;
ALTER TABLE public.appointment_boards ADD CONSTRAINT appointment_board_unicode_name
 CHECK(name=public.stuvin_appointment_board_trim(name) AND char_length(name) BETWEEN 1 AND 100);
CREATE OR REPLACE FUNCTION public.stuvin_appointment_board_intent() RETURNS JSONB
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
  IF jsonb_typeof(value->'value') IS DISTINCT FROM 'object' OR ((value->'value')-ARRAY['name','slotInterval','color','serviceIds'])<>'{}'::JSONB
   OR jsonb_typeof(value#>'{value,name}') IS DISTINCT FROM 'string' OR length(value#>>'{value,name}') NOT BETWEEN 1 AND 100
   OR value#>>'{value,name}' IS DISTINCT FROM public.stuvin_appointment_board_trim(value#>>'{value,name}') OR value#>>'{value,name}' ~ '[[:cntrl:]]'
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

REVOKE ALL ON FUNCTION public.stuvin_appointment_board_trim(TEXT) FROM PUBLIC,stuvin_platform_admin;
GRANT EXECUTE ON FUNCTION public.stuvin_appointment_board_trim(TEXT) TO stuvin_app;
COMMIT;
