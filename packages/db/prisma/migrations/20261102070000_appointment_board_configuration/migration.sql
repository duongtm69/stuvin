-- STUVIN: explicit Board staff/venue/service availability, independent immutable command history.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE public.appointment_board_configurations (
 "organizationId" TEXT NOT NULL,"boardId" TEXT NOT NULL,"boardVersion" INTEGER NOT NULL CHECK("boardVersion">0),
 version INTEGER NOT NULL CHECK(version>0),timezone VARCHAR(100) NOT NULL,"isPublic" BOOLEAN NOT NULL,services JSONB NOT NULL,
 "lastCommandKey" TEXT NOT NULL,"lastActorUserId" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT now(),"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT now(),
 PRIMARY KEY("organizationId","boardId"),
 FOREIGN KEY("organizationId","boardId") REFERENCES public.appointment_boards("organizationId",id) ON DELETE RESTRICT
);
CREATE TABLE public.appointment_board_instructors (
 "organizationId" TEXT NOT NULL,"boardId" TEXT NOT NULL,"instructorId" TEXT NOT NULL,windows JSONB NOT NULL,
 PRIMARY KEY("organizationId","boardId","instructorId"),
 FOREIGN KEY("organizationId","boardId") REFERENCES public.appointment_board_configurations("organizationId","boardId") ON DELETE RESTRICT,
 FOREIGN KEY("organizationId","instructorId") REFERENCES public.instructor_profiles("organizationId",id) ON DELETE RESTRICT
);
CREATE INDEX appointment_board_instructors_reverse_idx ON public.appointment_board_instructors("organizationId","instructorId");
CREATE TABLE public.appointment_board_locations (
 "organizationId" TEXT NOT NULL,"boardId" TEXT NOT NULL,"locationId" TEXT NOT NULL,windows JSONB NOT NULL,
 PRIMARY KEY("organizationId","boardId","locationId"),
 FOREIGN KEY("organizationId","boardId") REFERENCES public.appointment_board_configurations("organizationId","boardId") ON DELETE RESTRICT,
 FOREIGN KEY("organizationId","locationId") REFERENCES public.locations("organizationId",id) ON DELETE RESTRICT
);
CREATE INDEX appointment_board_locations_reverse_idx ON public.appointment_board_locations("organizationId","locationId");
CREATE TABLE public.appointment_board_configuration_commands (
 "organizationId" TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
 "actorUserId" TEXT NOT NULL,"commandKey" TEXT NOT NULL CHECK("commandKey" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
 "actorSessionId" TEXT NOT NULL,"boardId" TEXT NOT NULL,state VARCHAR(10) NOT NULL CHECK(state IN ('APPLIED','CLOSED')),
 intent JSONB NOT NULL,"intentHash" VARCHAR(64) NOT NULL CHECK("intentHash" ~ '^[0-9a-f]{64}$'),result JSONB NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT now(),PRIMARY KEY("organizationId","actorUserId","commandKey"),
 CHECK((state='APPLIED' AND jsonb_typeof(result)='object') OR (state='CLOSED' AND result='null'::JSONB))
);
CREATE INDEX appointment_board_configuration_commands_reverse_idx ON public.appointment_board_configuration_commands("organizationId","boardId","createdAt");
ALTER TABLE public.appointment_board_configurations ADD CONSTRAINT appointment_board_configuration_command_fk
 FOREIGN KEY("organizationId","lastActorUserId","lastCommandKey") REFERENCES public.appointment_board_configuration_commands("organizationId","actorUserId","commandKey") DEFERRABLE INITIALLY DEFERRED;
DO $rls$
DECLARE t TEXT;
BEGIN
 FOREACH t IN ARRAY ARRAY['appointment_board_configurations','appointment_board_instructors','appointment_board_locations','appointment_board_configuration_commands'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY tenant_board_configuration ON public.%I FOR ALL TO stuvin_app USING ("organizationId"=NULLIF(current_setting(''app.current_organization_id'',true),'''')) WITH CHECK ("organizationId"=NULLIF(current_setting(''app.current_organization_id'',true),''''))',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,stuvin_app,stuvin_platform_admin',t);
  EXECUTE format('GRANT SELECT ON public.%I TO stuvin_app,stuvin_platform_admin',t);
 END LOOP;
END $rls$;
GRANT INSERT,UPDATE ON public.appointment_board_configurations TO stuvin_app;
GRANT INSERT,DELETE ON public.appointment_board_instructors,public.appointment_board_locations TO stuvin_app;
GRANT INSERT ON public.appointment_board_configuration_commands TO stuvin_app;

CREATE FUNCTION public.stuvin_board_windows_valid(value JSONB) RETURNS BOOLEAN
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE w JSONB;d NUMERIC;s NUMERIC;e NUMERIC;last_day INTEGER:=0;last_end INTEGER:=-1;
BEGIN
 IF jsonb_typeof(value) IS DISTINCT FROM 'array' THEN RETURN false;END IF;
 IF jsonb_array_length(value)>56 THEN RETURN false;END IF;
 FOR w IN SELECT x FROM jsonb_array_elements(value) x LOOP
  IF jsonb_typeof(w) IS DISTINCT FROM 'object' OR (w-ARRAY['day','startMinute','endMinute'])<>'{}'::JSONB
   OR jsonb_typeof(w->'day') IS DISTINCT FROM 'number' OR jsonb_typeof(w->'startMinute') IS DISTINCT FROM 'number' OR jsonb_typeof(w->'endMinute') IS DISTINCT FROM 'number'
   OR w->>'day' !~ '^[0-9]+$' OR w->>'startMinute' !~ '^[0-9]+$' OR w->>'endMinute' !~ '^[0-9]+$' THEN RETURN false;END IF;
  d:=(w->>'day')::NUMERIC;s:=(w->>'startMinute')::NUMERIC;e:=(w->>'endMinute')::NUMERIC;
  IF d NOT BETWEEN 1 AND 7 OR s NOT BETWEEN 0 AND 1439 OR e NOT BETWEEN 1 AND 1440 OR s>=e THEN RETURN false;END IF;
  -- Overlapping/adjacent windows are merged by the browser-safe parser; stored SQL must already be canonical.
  IF d<last_day OR (d=last_day AND s<=last_end) THEN RETURN false;END IF;
  last_day:=d::INTEGER;last_end:=e::INTEGER;
 END LOOP;
 RETURN true;
END $fn$;
CREATE FUNCTION public.stuvin_board_configuration_fields_valid(value JSONB) RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE kind TEXT;item JSONB;prior TEXT;lim INTEGER;
BEGIN
 IF jsonb_typeof(value) IS DISTINCT FROM 'object' OR (value-ARRAY['timezone','isPublic','instructors','locations','services'])<>'{}'::JSONB
  OR jsonb_typeof(value->'timezone') IS DISTINCT FROM 'string' OR length(value->>'timezone') NOT BETWEEN 1 AND 100
  OR value->>'timezone' !~ '^[A-Za-z0-9_+./-]+$' OR jsonb_typeof(value->'isPublic') IS DISTINCT FROM 'boolean'
  OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=value->>'timezone') THEN RETURN false;END IF;
 FOREACH kind IN ARRAY ARRAY['instructors','locations','services'] LOOP
  IF jsonb_typeof(value->kind) IS DISTINCT FROM 'array' THEN RETURN false;END IF;
  lim:=CASE kind WHEN 'instructors' THEN 200 WHEN 'locations' THEN 100 ELSE 500 END;
  IF jsonb_array_length(value->kind)>lim THEN RETURN false;END IF;
  prior:=NULL;
  FOR item IN SELECT x FROM jsonb_array_elements(value->kind) x LOOP
   IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR (item-ARRAY['id','windows'])<>'{}'::JSONB
    OR jsonb_typeof(item->'id') IS DISTINCT FROM 'string' OR item->>'id' !~ '^[A-Za-z0-9_-]{1,200}$'
    OR NOT public.stuvin_board_windows_valid(item->'windows') THEN RETURN false;END IF;
   IF prior IS NOT NULL AND (item->>'id') COLLATE "C"<=prior COLLATE "C" THEN RETURN false;END IF;
   prior:=item->>'id';
  END LOOP;
 END LOOP;
 RETURN true;
END $fn$;
CREATE FUNCTION public.stuvin_board_configuration_intent() RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE value JSONB;key TEXT:=NULLIF(current_setting('app.board_configuration_key',true),'');
BEGIN
 IF key IS NULL OR key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_CONFIGURATION_COMMAND_REQUIRED';END IF;
 BEGIN value:=NULLIF(current_setting('app.board_configuration_intent',true),'')::JSONB;
 EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_CONFIGURATION_INVALID';END;
 IF value IS NULL OR jsonb_typeof(value) IS DISTINCT FROM 'object' OR (value-ARRAY['boardId','expectedBoardVersion','expectedVersion','value'])<>'{}'::JSONB
  OR jsonb_typeof(value->'boardId') IS DISTINCT FROM 'string' OR value->>'boardId' !~ '^[A-Za-z0-9_-]{1,200}$'
  OR jsonb_typeof(value->'expectedBoardVersion') IS DISTINCT FROM 'number' OR value->>'expectedBoardVersion' !~ '^[0-9]+$'
  OR jsonb_typeof(value->'expectedVersion') IS DISTINCT FROM 'number' OR value->>'expectedVersion' !~ '^[0-9]+$' THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_CONFIGURATION_INVALID';END IF;
 IF (value->>'expectedBoardVersion')::NUMERIC NOT BETWEEN 1 AND 2147483646 OR (value->>'expectedVersion')::NUMERIC NOT BETWEEN 0 AND 2147483646
  OR NOT public.stuvin_board_configuration_fields_valid(value->'value') THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_CONFIGURATION_INVALID';END IF;
 RETURN value;
END $fn$;
CREATE FUNCTION public.stuvin_board_configuration_result(org TEXT,board TEXT) RETURNS JSONB
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT jsonb_build_object('boardId',c."boardId",'boardVersion',c."boardVersion",'version',c.version,'value',jsonb_build_object(
  'timezone',c.timezone,'isPublic',c."isPublic",'services',c.services,
  'instructors',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',i."instructorId",'windows',i.windows) ORDER BY i."instructorId" COLLATE "C") FROM public.appointment_board_instructors i WHERE i."organizationId"=org AND i."boardId"=board),'[]'::JSONB),
  'locations',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',l."locationId",'windows',l.windows) ORDER BY l."locationId" COLLATE "C") FROM public.appointment_board_locations l WHERE l."organizationId"=org AND l."boardId"=board),'[]'::JSONB)))
 FROM public.appointment_board_configurations c WHERE c."organizationId"=org AND c."boardId"=board
$fn$;
CREATE FUNCTION public.stuvin_board_configuration_write_guard() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE intent JSONB;v JSONB;item JSONB;org TEXT:=NULLIF(current_setting('app.current_organization_id',true),'');actor TEXT:=NULLIF(current_setting('app.current_user_id',true),'');staff TEXT;board public.appointment_boards%ROWTYPE;
BEGIN
 PERFORM public.stuvin_appointment_board_actor('appointment.manage');intent:=public.stuvin_board_configuration_intent();v:=intent->'value';
 SELECT * INTO board FROM public.appointment_boards WHERE "organizationId"=org AND id=intent->>'boardId' FOR UPDATE;
 IF NOT FOUND OR board."deletedAt" IS NOT NULL OR board.version<>(intent->>'expectedBoardVersion')::INTEGER THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_CONFIGURATION_CONFLICT';END IF;
 IF NEW."organizationId" IS DISTINCT FROM org OR NEW."boardId" IS DISTINCT FROM board.id OR NEW."boardVersion" IS DISTINCT FROM board.version
  OR NEW.version IS DISTINCT FROM (intent->>'expectedVersion')::INTEGER+1 OR NEW.timezone IS DISTINCT FROM v->>'timezone'
  OR NEW."isPublic" IS DISTINCT FROM (v->>'isPublic')::BOOLEAN OR NEW.services IS DISTINCT FROM v->'services'
  OR NEW."lastActorUserId" IS DISTINCT FROM actor OR NEW."lastCommandKey" IS DISTINCT FROM current_setting('app.board_configuration_key',true) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_CONFIGURATION_COMMAND_REQUIRED';END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.version<>1 THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_CONFIGURATION_CONFLICT';END IF;
  NEW."createdAt":=clock_timestamp() AT TIME ZONE 'UTC';
 ELSE
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId" OR NEW."boardId" IS DISTINCT FROM OLD."boardId"
   OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" OR OLD.version<>(intent->>'expectedVersion')::INTEGER
   OR (NEW."lastCommandKey" IS NOT DISTINCT FROM OLD."lastCommandKey" AND NEW."lastActorUserId" IS NOT DISTINCT FROM OLD."lastActorUserId") THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_CONFIGURATION_CONFLICT';END IF;
 END IF;
 -- Lock actual same-tenant entities before replacing assignments. Removed inactive assignments need no invented identity.
 FOR item IN SELECT x FROM jsonb_array_elements(v->'instructors') x LOOP
  SELECT "staffProfileId" INTO staff FROM public.instructor_profiles WHERE "organizationId"=org AND id=item->>'id' AND status='ACTIVE' AND "deletedAt" IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_INSTRUCTOR_UNAVAILABLE';END IF;
  IF staff IS NOT NULL THEN
   PERFORM id FROM public.staff_profiles WHERE "organizationId"=org AND id=staff AND status='ACTIVE' AND "deletedAt" IS NULL FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_INSTRUCTOR_UNAVAILABLE';END IF;
  END IF;
 END LOOP;
 FOR item IN SELECT x FROM jsonb_array_elements(v->'locations') x LOOP
  PERFORM id FROM public.locations WHERE "organizationId"=org AND id=item->>'id' AND status='ACTIVE' AND "deletedAt" IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_LOCATION_UNAVAILABLE';END IF;
 END LOOP;
 FOR item IN SELECT x FROM jsonb_array_elements(v->'services') x LOOP
  PERFORM o.id FROM public.offerings o JOIN public.appointment_board_services s ON s."organizationId"=org AND s."boardId"=board.id AND s."offeringId"=o.id
   WHERE o."organizationId"=org AND o.id=item->>'id' AND o.type='SERVICE' AND o.status='ACTIVE' AND o."deletedAt" IS NULL FOR SHARE OF o;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_SERVICE_UNAVAILABLE';END IF;
 END LOOP;
 NEW."updatedAt":=clock_timestamp() AT TIME ZONE 'UTC';RETURN NEW;
END $fn$;
CREATE TRIGGER board_configuration_write BEFORE INSERT OR UPDATE ON public.appointment_board_configurations FOR EACH ROW EXECUTE FUNCTION public.stuvin_board_configuration_write_guard();

CREATE FUNCTION public.stuvin_board_assignment_write_guard() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE row_value JSONB;intent JSONB;config public.appointment_board_configurations%ROWTYPE;kind TEXT;entity TEXT;
BEGIN
 PERFORM public.stuvin_appointment_board_actor('appointment.manage');intent:=public.stuvin_board_configuration_intent();
 row_value:=CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
 SELECT * INTO config FROM public.appointment_board_configurations WHERE "organizationId"=row_value->>'organizationId' AND "boardId"=row_value->>'boardId' FOR UPDATE;
 IF NOT FOUND OR config."organizationId" IS DISTINCT FROM NULLIF(current_setting('app.current_organization_id',true),'') OR config."boardId" IS DISTINCT FROM intent->>'boardId'
  OR config.version<>(intent->>'expectedVersion')::INTEGER+1 OR config."lastCommandKey" IS DISTINCT FROM current_setting('app.board_configuration_key',true)
  OR config."lastActorUserId" IS DISTINCT FROM current_setting('app.current_user_id',true) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_CONFIGURATION_COMMAND_REQUIRED';END IF;
 IF TG_OP='INSERT' THEN
  kind:=CASE WHEN TG_TABLE_NAME='appointment_board_instructors' THEN 'instructors' ELSE 'locations' END;
  entity:=CASE WHEN kind='instructors' THEN row_value->>'instructorId' ELSE row_value->>'locationId' END;
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(intent#>ARRAY['value',kind]) x WHERE x->>'id'=entity AND x->'windows'=row_value->'windows') THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_CONFIGURATION_INVALID';END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;ELSE RETURN NEW;END IF;
END $fn$;
CREATE TRIGGER board_instructor_write BEFORE INSERT OR DELETE ON public.appointment_board_instructors FOR EACH ROW EXECUTE FUNCTION public.stuvin_board_assignment_write_guard();
CREATE TRIGGER board_location_write BEFORE INSERT OR DELETE ON public.appointment_board_locations FOR EACH ROW EXECUTE FUNCTION public.stuvin_board_assignment_write_guard();

CREATE FUNCTION public.stuvin_board_configuration_command_guard() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE value JSONB;config public.appointment_board_configurations%ROWTYPE;actual JSONB;
BEGIN
 PERFORM public.stuvin_appointment_board_actor(CASE WHEN NEW.state='CLOSED' THEN 'appointment.history' ELSE 'appointment.manage' END);
 value:=public.stuvin_board_configuration_intent();
 IF NEW."organizationId" IS DISTINCT FROM NULLIF(current_setting('app.current_organization_id',true),'')
  OR NEW."actorUserId" IS DISTINCT FROM NULLIF(current_setting('app.current_user_id',true),'') OR NEW."actorSessionId" IS DISTINCT FROM NULLIF(current_setting('app.current_session_id',true),'')
  OR NEW."commandKey" IS DISTINCT FROM NULLIF(current_setting('app.board_configuration_key',true),'') OR NEW."boardId" IS DISTINCT FROM value->>'boardId'
  OR NEW.intent IS DISTINCT FROM value OR NEW."intentHash" IS DISTINCT FROM public.stuvin_appointment_quote_hash(value) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_CONFIGURATION_COMMAND_REQUIRED';END IF;
 IF NEW.state='APPLIED' THEN
  SELECT * INTO config FROM public.appointment_board_configurations WHERE "organizationId"=NEW."organizationId" AND "boardId"=NEW."boardId";
  actual:=public.stuvin_board_configuration_result(NEW."organizationId",NEW."boardId");
  IF NOT FOUND OR config."lastActorUserId" IS DISTINCT FROM NEW."actorUserId" OR config."lastCommandKey" IS DISTINCT FROM NEW."commandKey"
   OR actual->'value' IS DISTINCT FROM value->'value' OR config.version<>(value->>'expectedVersion')::INTEGER+1
   OR config."boardVersion"<>(value->>'expectedBoardVersion')::INTEGER OR NEW.result IS DISTINCT FROM actual THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_CONFIGURATION_EVIDENCE_REQUIRED';END IF;
 END IF;
 NEW."createdAt":=clock_timestamp() AT TIME ZONE 'UTC';RETURN NEW;
END $fn$;
CREATE TRIGGER board_configuration_command_write BEFORE INSERT ON public.appointment_board_configuration_commands FOR EACH ROW EXECUTE FUNCTION public.stuvin_board_configuration_command_guard();
CREATE FUNCTION public.stuvin_board_configuration_evidence() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE value JSONB;config public.appointment_board_configurations%ROWTYPE;command public.appointment_board_configuration_commands%ROWTYPE;
BEGIN
 PERFORM public.stuvin_appointment_board_actor('appointment.manage');value:=CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
 SELECT * INTO config FROM public.appointment_board_configurations WHERE "organizationId"=value->>'organizationId' AND "boardId"=value->>'boardId';
 SELECT * INTO command FROM public.appointment_board_configuration_commands WHERE "organizationId"=config."organizationId" AND "actorUserId"=config."lastActorUserId" AND "commandKey"=config."lastCommandKey";
 IF NOT FOUND OR command.state<>'APPLIED' OR command.result IS DISTINCT FROM public.stuvin_board_configuration_result(config."organizationId",config."boardId") THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_CONFIGURATION_EVIDENCE_REQUIRED';END IF;
 RETURN NULL;
END $fn$;
CREATE CONSTRAINT TRIGGER board_configuration_has_command AFTER INSERT OR UPDATE ON public.appointment_board_configurations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_board_configuration_evidence();
CREATE CONSTRAINT TRIGGER board_instructors_have_command AFTER INSERT OR DELETE ON public.appointment_board_instructors DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_board_configuration_evidence();
CREATE CONSTRAINT TRIGGER board_locations_have_command AFTER INSERT OR DELETE ON public.appointment_board_locations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_board_configuration_evidence();
CREATE FUNCTION public.stuvin_board_configuration_audit() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 INSERT INTO public.audit_logs_business(id,"organizationId","actorId",entity,"entityId",action,metadata,"createdAt")
 VALUES('board_config_'||public.stuvin_appointment_quote_hash(jsonb_build_array(NEW."organizationId",NEW."actorUserId",NEW."commandKey")),NEW."organizationId",NEW."actorUserId",'AppointmentBoardConfiguration',NEW."boardId",'APPOINTMENT_BOARD_CONFIGURATION_'||NEW.state,
  jsonb_build_object('commandKey',NEW."commandKey",'intentHash',NEW."intentHash",'state',NEW.state,'version',NEW.result->'version'),NEW."createdAt");
 RETURN NULL;
END $fn$;
CREATE TRIGGER board_configuration_command_audit AFTER INSERT ON public.appointment_board_configuration_commands FOR EACH ROW EXECUTE FUNCTION public.stuvin_board_configuration_audit();
REVOKE ALL ON FUNCTION public.stuvin_board_windows_valid(JSONB),public.stuvin_board_configuration_fields_valid(JSONB),public.stuvin_board_configuration_intent(),public.stuvin_board_configuration_result(TEXT,TEXT),public.stuvin_board_configuration_write_guard(),public.stuvin_board_assignment_write_guard(),public.stuvin_board_configuration_command_guard(),public.stuvin_board_configuration_evidence(),public.stuvin_board_configuration_audit() FROM PUBLIC,stuvin_app,stuvin_platform_admin;
GRANT EXECUTE ON FUNCTION public.stuvin_board_windows_valid(JSONB),public.stuvin_board_configuration_fields_valid(JSONB),public.stuvin_board_configuration_intent(),public.stuvin_board_configuration_result(TEXT,TEXT) TO stuvin_app;

-- Check the entire actual UTC interval, including DST repeats/gaps and a partial final minute.
-- Weekly windows have minute boundaries; sampling each elapsed minute plus end-epsilon covers every boundary.
CREATE FUNCTION public.stuvin_board_windows_cover(windows JSONB,zone TEXT,start_utc TIMESTAMP,end_utc TIMESTAMP) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT CASE WHEN start_utc IS NULL OR end_utc IS NULL OR end_utc<=start_utc OR end_utc>start_utc+interval '1 day' THEN false ELSE
  NOT EXISTS(SELECT 1 FROM (
   SELECT point AT TIME ZONE 'UTC' AT TIME ZONE zone AS wall FROM generate_series(start_utc,end_utc-interval '1 microsecond',interval '1 minute') point
   UNION ALL SELECT (end_utc-interval '1 microsecond') AT TIME ZONE 'UTC' AT TIME ZONE zone
  ) points WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(windows) w
   WHERE (w->>'day')::INTEGER=extract(isodow FROM wall)::INTEGER
    AND extract(hour FROM wall)*60+extract(minute FROM wall)>= (w->>'startMinute')::INTEGER
    AND extract(hour FROM wall)*60+extract(minute FROM wall)< (w->>'endMinute')::INTEGER)) END
$fn$;
CREATE FUNCTION public.stuvin_board_eligibility(board_id TEXT,offering_id TEXT,instructor_id TEXT,location_id TEXT,start_utc TIMESTAMP,end_utc TIMESTAMP,actor_kind TEXT) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org TEXT:=NULLIF(current_setting('app.current_organization_id',true),'');board public.appointment_boards%ROWTYPE;config public.appointment_board_configurations%ROWTYPE;i JSONB;l JSONB;s JSONB;staff TEXT;
BEGIN
 PERFORM public.stuvin_appointment_actor(actor_kind);
 SELECT * INTO board FROM public.appointment_boards WHERE "organizationId"=org AND id=board_id AND "deletedAt" IS NULL FOR SHARE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT * INTO config FROM public.appointment_board_configurations WHERE "organizationId"=org AND "boardId"=board_id FOR SHARE;
 IF NOT FOUND OR (actor_kind='PORTAL' AND NOT config."isPublic") THEN RETURN NULL;END IF;
 -- All three assignments must belong to this same board; independent cross-board EXISTS are insufficient.
 SELECT windows INTO i FROM public.appointment_board_instructors WHERE "organizationId"=org AND "boardId"=board_id AND "instructorId"=instructor_id;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT windows INTO l FROM public.appointment_board_locations WHERE "organizationId"=org AND "boardId"=board_id AND "locationId"=location_id;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT x->'windows' INTO s FROM jsonb_array_elements(config.services) x WHERE x->>'id'=offering_id;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.appointment_board_services WHERE "organizationId"=org AND "boardId"=board_id AND "offeringId"=offering_id) THEN RETURN NULL;END IF;
 SELECT "staffProfileId" INTO staff FROM public.instructor_profiles WHERE "organizationId"=org AND id=instructor_id AND status='ACTIVE' AND "deletedAt" IS NULL FOR SHARE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 IF staff IS NOT NULL THEN
  PERFORM id FROM public.staff_profiles WHERE "organizationId"=org AND id=staff AND status='ACTIVE' AND "deletedAt" IS NULL FOR SHARE;
  IF NOT FOUND THEN RETURN NULL;END IF;
 END IF;
 PERFORM id FROM public.locations WHERE "organizationId"=org AND id=location_id AND status='ACTIVE' AND "deletedAt" IS NULL FOR SHARE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 PERFORM id FROM public.offerings WHERE "organizationId"=org AND id=offering_id AND type='SERVICE' AND status='ACTIVE' AND "deletedAt" IS NULL FOR SHARE;
 IF NOT FOUND OR NOT public.stuvin_board_windows_cover(i,config.timezone,start_utc,end_utc)
  OR NOT public.stuvin_board_windows_cover(l,config.timezone,start_utc,end_utc) OR NOT public.stuvin_board_windows_cover(s,config.timezone,start_utc,end_utc) THEN RETURN NULL;END IF;
 RETURN jsonb_build_object('boardId',board.id,'boardVersion',board.version,'configurationVersion',config.version);
END $fn$;

ALTER TABLE public.appointment_catalog_quotes ADD COLUMN "boardId" TEXT,ADD COLUMN "boardVersion" INTEGER,ADD COLUMN "boardConfigurationVersion" INTEGER,
 ADD CONSTRAINT appointment_quote_board_tenant_fk FOREIGN KEY("organizationId","boardId") REFERENCES public.appointment_boards("organizationId",id) ON DELETE RESTRICT,
 ADD CONSTRAINT appointment_quote_board_metadata CHECK(("boardId" IS NULL AND "boardVersion" IS NULL AND "boardConfigurationVersion" IS NULL)
  OR ("boardId" IS NOT NULL AND "boardVersion" IS NOT NULL AND "boardConfigurationVersion" IS NOT NULL AND "boardVersion">0 AND "boardConfigurationVersion">0));
CREATE FUNCTION public.stuvin_board_quote_binding_guard() RETURNS TRIGGER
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
  IF EXISTS(SELECT 1 FROM public.appointment_board_services s JOIN public.appointment_boards b ON b."organizationId"=s."organizationId" AND b.id=s."boardId"
   WHERE s."organizationId"=NEW."organizationId" AND s."offeringId"=NEW."offeringId" AND b."deletedAt" IS NULL) THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_BOARD_SELECTION_REQUIRED';END IF;
  -- Unassigned legacy catalog services remain an explicit transition path until reviewed; no synthetic board is created.
  RETURN NEW;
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
CREATE TRIGGER appointment_board_quote_binding BEFORE INSERT OR UPDATE ON public.appointment_catalog_quotes FOR EACH ROW EXECUTE FUNCTION public.stuvin_board_quote_binding_guard();
REVOKE ALL ON FUNCTION public.stuvin_board_windows_cover(JSONB,TEXT,TIMESTAMP,TIMESTAMP),public.stuvin_board_eligibility(TEXT,TEXT,TEXT,TEXT,TIMESTAMP,TIMESTAMP,TEXT),public.stuvin_board_quote_binding_guard() FROM PUBLIC,stuvin_app,stuvin_platform_admin;
GRANT EXECUTE ON FUNCTION public.stuvin_board_windows_cover(JSONB,TEXT,TIMESTAMP,TIMESTAMP),public.stuvin_board_eligibility(TEXT,TEXT,TEXT,TEXT,TIMESTAMP,TIMESTAMP,TEXT) TO stuvin_app;
COMMIT;
