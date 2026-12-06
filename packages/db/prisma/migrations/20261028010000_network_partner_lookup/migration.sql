BEGIN;
SET LOCAL lock_timeout='5s';

-- A point lookup selector bounds each view query without changing tenant identity.
-- View-owner row locks use the existing nonsuper platform role; authorization
-- remains the invoking app actor through stuvin_network_context.
CREATE VIEW public.stuvin_network_partner_lookup_rows WITH (security_barrier=true) AS
 SELECT o.id FROM public.organizations o
 WHERE o.id=NULLIF(current_setting('app.network_partner_id',true),'')
  AND o."deletedAt" IS NULL AND public.stuvin_network_context('org.settings.read')
 FOR SHARE;
REVOKE ALL ON public.stuvin_network_partner_lookup_rows FROM PUBLIC,stuvin_app,stuvin_platform_admin;
ALTER VIEW public.stuvin_network_partner_lookup_rows OWNER TO stuvin_platform_admin;
GRANT SELECT ON public.stuvin_network_partner_lookup_rows TO stuvin_app;

CREATE FUNCTION public.stuvin_network_partner_lookup(partner_id TEXT) RETURNS TEXT
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE previous_target TEXT:=current_setting('app.network_partner_id',true); resolved TEXT;
BEGIN
 PERFORM public.stuvin_network_context('org.settings.read');
 PERFORM set_config('app.network_partner_id',COALESCE(partner_id,''),true);
 SELECT p.id INTO resolved FROM public.stuvin_network_partner_lookup_rows p WHERE p.id=partner_id;
 PERFORM set_config('app.network_partner_id',COALESCE(previous_target,''),true);
 RETURN resolved;
EXCEPTION WHEN OTHERS THEN
 -- PostgreSQL rolls back this block's local selector on errors, retaining the caller context.
 RAISE;
END;
$fn$;
REVOKE ALL ON FUNCTION public.stuvin_network_partner_lookup(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.stuvin_network_partner_lookup(TEXT) TO stuvin_app;

CREATE OR REPLACE FUNCTION public.stuvin_guard_network_agreement() RETURNS trigger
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
 IF NEW.status IN ('INVITED','ACCEPTED') AND public.stuvin_network_partner_lookup(NEW."partnerOrganizationId") IS NULL THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_AGREEMENT_PARTIES_INVALID'; END IF;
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
COMMIT;
