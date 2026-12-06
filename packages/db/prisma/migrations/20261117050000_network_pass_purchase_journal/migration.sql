-- STUVIN C3 issuer purchase journal. Real app-role commands; payment and activation follow separate verified protocols.
-- Exact function/source scopes qualified on owned PostgreSQL before allocation. No historical migration is edited.
-- STUVIN C3 unallocated SOURCE candidate. NOT executed/native-accepted.
BEGIN;

-- Source unit: 00-currencies-official-v1.sql
-- STUVIN official SIX ISO 4217 numeric minor units, registry version1. No provider certification.
-- source XML SHA256 33139b438657d1cee116ba737807ea71d19d6de4b90f799a09c56f0cc6a1b0ff; canonical mapping SHA256 3f6a5542d5137fde3e43ea89fe9931507cf36f580b08006987367989180cd11b
CREATE TABLE public.network_purchase_currency_scales (version INTEGER NOT NULL, code VARCHAR(3) NOT NULL, scale INTEGER NOT NULL CHECK(scale BETWEEN 0 AND 4), PRIMARY KEY(version,code), UNIQUE(version,code,scale), CHECK(version>0 AND code~'^[A-Z]{3}$'));
INSERT INTO public.network_purchase_currency_scales(version,code,scale) VALUES
(1,'AED',2),
(1,'AFN',2),
(1,'ALL',2),
(1,'AMD',2),
(1,'AOA',2),
(1,'ARS',2),
(1,'AUD',2),
(1,'AWG',2),
(1,'AZN',2),
(1,'BAM',2),
(1,'BBD',2),
(1,'BDT',2),
(1,'BHD',3),
(1,'BIF',0),
(1,'BMD',2),
(1,'BND',2),
(1,'BOB',2),
(1,'BOV',2),
(1,'BRL',2),
(1,'BSD',2),
(1,'BTN',2),
(1,'BWP',2),
(1,'BYN',2),
(1,'BZD',2),
(1,'CAD',2),
(1,'CDF',2),
(1,'CHE',2),
(1,'CHF',2),
(1,'CHW',2),
(1,'CLF',4),
(1,'CLP',0),
(1,'CNY',2),
(1,'COP',2),
(1,'COU',2),
(1,'CRC',2),
(1,'CUP',2),
(1,'CVE',2),
(1,'CZK',2),
(1,'DJF',0),
(1,'DKK',2),
(1,'DOP',2),
(1,'DZD',2),
(1,'EGP',2),
(1,'ERN',2),
(1,'ETB',2),
(1,'EUR',2),
(1,'FJD',2),
(1,'FKP',2),
(1,'GBP',2),
(1,'GEL',2),
(1,'GHS',2),
(1,'GIP',2),
(1,'GMD',2),
(1,'GNF',0),
(1,'GTQ',2),
(1,'GYD',2),
(1,'HKD',2),
(1,'HNL',2),
(1,'HTG',2),
(1,'HUF',2),
(1,'IDR',2),
(1,'ILS',2),
(1,'INR',2),
(1,'IQD',3),
(1,'IRR',2),
(1,'ISK',0),
(1,'JMD',2),
(1,'JOD',3),
(1,'JPY',0),
(1,'KES',2),
(1,'KGS',2),
(1,'KHR',2),
(1,'KMF',0),
(1,'KPW',2),
(1,'KRW',0),
(1,'KWD',3),
(1,'KYD',2),
(1,'KZT',2),
(1,'LAK',2),
(1,'LBP',2),
(1,'LKR',2),
(1,'LRD',2),
(1,'LSL',2),
(1,'LYD',3),
(1,'MAD',2),
(1,'MDL',2),
(1,'MGA',2),
(1,'MKD',2),
(1,'MMK',2),
(1,'MNT',2),
(1,'MOP',2),
(1,'MRU',2),
(1,'MUR',2),
(1,'MVR',2),
(1,'MWK',2),
(1,'MXN',2),
(1,'MXV',2),
(1,'MYR',2),
(1,'MZN',2),
(1,'NAD',2),
(1,'NGN',2),
(1,'NIO',2),
(1,'NOK',2),
(1,'NPR',2),
(1,'NZD',2),
(1,'OMR',3),
(1,'PAB',2),
(1,'PEN',2),
(1,'PGK',2),
(1,'PHP',2),
(1,'PKR',2),
(1,'PLN',2),
(1,'PYG',0),
(1,'QAR',2),
(1,'RON',2),
(1,'RSD',2),
(1,'RUB',2),
(1,'RWF',0),
(1,'SAR',2),
(1,'SBD',2),
(1,'SCR',2),
(1,'SDG',2),
(1,'SEK',2),
(1,'SGD',2),
(1,'SHP',2),
(1,'SLE',2),
(1,'SOS',2),
(1,'SRD',2),
(1,'SSP',2),
(1,'STN',2),
(1,'SVC',2),
(1,'SYP',2),
(1,'SZL',2),
(1,'THB',2),
(1,'TJS',2),
(1,'TMT',2),
(1,'TND',3),
(1,'TOP',2),
(1,'TRY',2),
(1,'TTD',2),
(1,'TWD',2),
(1,'TZS',2),
(1,'UAH',2),
(1,'UGX',0),
(1,'USD',2),
(1,'USN',2),
(1,'UYI',0),
(1,'UYU',2),
(1,'UYW',4),
(1,'UZS',2),
(1,'VED',2),
(1,'VES',2),
(1,'VND',0),
(1,'VUV',0),
(1,'WST',2),
(1,'XAD',2),
(1,'XAF',0),
(1,'XCD',2),
(1,'XCG',2),
(1,'XOF',0),
(1,'XPF',0),
(1,'YER',2),
(1,'ZAR',2),
(1,'ZMW',2),
(1,'ZWG',2);
REVOKE ALL ON public.network_purchase_currency_scales FROM PUBLIC,stuvin_app,stuvin_platform_admin;
GRANT SELECT ON public.network_purchase_currency_scales TO stuvin_app;
GRANT SELECT ON public.network_purchase_currency_scales TO stuvin_platform_admin;

-- Source unit: 01-tables.sql
-- STUVIN C3 source proposal. Unallocated; NOT executed and NOT a historical migration edit.
-- Apply only after review/native rehearsal by main, together with 02-authority.sql and 03-commands.sql.
-- Business writes remain SECURITY INVOKER stuvin_app under issuer RLS.
SET LOCAL lock_timeout='5s';
DO $guard$ BEGIN IF getdatabaseencoding()<>'UTF8' THEN RAISE EXCEPTION 'STUVIN C3 requires UTF8 database encoding';END IF;END $guard$;
CREATE UNIQUE INDEX network_purchase_invoice_buyer_key ON public.invoices(id,"organizationId","customerProfileId");
CREATE UNIQUE INDEX network_purchase_checkout_party_key ON public.online_checkout_sessions(id,"organizationId","userId","customerProfileId","invoiceId");
CREATE UNIQUE INDEX network_purchase_link_binding_key ON public.network_pass_c2_links(id,"issuerOrganizationId","passId","sourceOrganizationId",version,"configId","configVersion","scopeHash","tokenDigest");
CREATE UNIQUE INDEX network_purchase_audit_tenant_key ON public.audit_logs_business(id,"organizationId");
CREATE UNIQUE INDEX network_purchase_outbox_tenant_key ON public.outbox_events(id,"organizationId");

CREATE TABLE public.network_purchase_policies (
 id TEXT PRIMARY KEY,
 "issuerOrganizationId" TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
 "passId" TEXT NOT NULL, "passVersion" INTEGER NOT NULL CHECK("passVersion">0),
 version INTEGER NOT NULL CHECK(version>0),
 "actorId" TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 "sessionId" TEXT NOT NULL, "commandKey" UUID NOT NULL, "createdTransactionId" TEXT NOT NULL,
 "expectedVersion" INTEGER NOT NULL CHECK("expectedVersion">=0 AND version="expectedVersion"+1),
 "registryVersion" INTEGER NOT NULL DEFAULT 1 CHECK("registryVersion"=1),
 currency VARCHAR(3) NOT NULL, "currencyScale" INTEGER NOT NULL,
 configuration JSONB NOT NULL CHECK(jsonb_typeof(configuration)='object'),
 "policyHash" VARCHAR(64) NOT NULL CHECK("policyHash"~'^[a-f0-9]{64}$'),
 "intentHash" VARCHAR(64) NOT NULL CHECK("intentHash"~'^[a-f0-9]{64}$'),
 "auditId" TEXT NOT NULL UNIQUE, "outboxId" TEXT NOT NULL UNIQUE,
 "recordedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT network_purchase_policy_audit_binding_key UNIQUE("auditId","issuerOrganizationId"),
 CONSTRAINT network_purchase_policy_outbox_binding_key UNIQUE("outboxId","issuerOrganizationId"),
 UNIQUE("issuerOrganizationId","commandKey"),
 UNIQUE("passId","issuerOrganizationId",version),
 UNIQUE(id,"issuerOrganizationId","passId",version,"policyHash"),
 FOREIGN KEY("passId","issuerOrganizationId") REFERENCES public.network_membership_passes(id,"issuerOrganizationId") ON DELETE RESTRICT,
 FOREIGN KEY("registryVersion",currency,"currencyScale") REFERENCES public.network_purchase_currency_scales(version,code,scale) ON DELETE RESTRICT,
 FOREIGN KEY("auditId","issuerOrganizationId") REFERENCES public.audit_logs_business(id,"organizationId") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY("outboxId","issuerOrganizationId") REFERENCES public.outbox_events(id,"organizationId") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE public.network_purchase_quotes (
 id TEXT PRIMARY KEY,
 "issuerOrganizationId" TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
 "actorId" TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 "sessionId" TEXT NOT NULL,
 "buyerCustomerProfileId" TEXT NOT NULL, "beneficiaryCustomerProfileId" TEXT NOT NULL,
 "passId" TEXT NOT NULL, "passVersion" INTEGER NOT NULL CHECK("passVersion">0),
 "sourceOrganizationId" TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
 "tokenDigest" VARCHAR(64) NOT NULL CHECK("tokenDigest"~'^[a-f0-9]{64}$'),
 "linkId" TEXT NOT NULL, "linkVersion" INTEGER NOT NULL CHECK("linkVersion">0),
 "configId" TEXT NOT NULL, "configVersion" INTEGER NOT NULL CHECK("configVersion">0),
 "scopeHash" VARCHAR(64) NOT NULL CHECK("scopeHash"~'^[a-f0-9]{64}$'),
 "policyId" TEXT NOT NULL, "policyVersion" INTEGER NOT NULL CHECK("policyVersion">0),
 "policyHash" VARCHAR(64) NOT NULL CHECK("policyHash"~'^[a-f0-9]{64}$'),
 snapshot JSONB NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
 "quoteHash" VARCHAR(64) NOT NULL CHECK("quoteHash"~'^[a-f0-9]{64}$'),
 "issuedAt" TIMESTAMP(3) NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL,
 CHECK("expiresAt">"issuedAt" AND "expiresAt"<="issuedAt"+interval '24 hours'),
 UNIQUE(id,"issuerOrganizationId","actorId"),
 UNIQUE(id,"issuerOrganizationId","actorId","quoteHash","buyerCustomerProfileId","beneficiaryCustomerProfileId"),
 FOREIGN KEY("buyerCustomerProfileId","issuerOrganizationId") REFERENCES public.customer_profiles(id,"organizationId") ON DELETE RESTRICT,
 FOREIGN KEY("beneficiaryCustomerProfileId","issuerOrganizationId") REFERENCES public.customer_profiles(id,"organizationId") ON DELETE RESTRICT,
 FOREIGN KEY("passId","issuerOrganizationId") REFERENCES public.network_membership_passes(id,"issuerOrganizationId") ON DELETE RESTRICT,
 FOREIGN KEY("policyId","issuerOrganizationId","passId","policyVersion","policyHash") REFERENCES public.network_purchase_policies(id,"issuerOrganizationId","passId",version,"policyHash") ON DELETE RESTRICT,
 FOREIGN KEY("linkId","issuerOrganizationId","passId","sourceOrganizationId","linkVersion","configId","configVersion","scopeHash","tokenDigest")
  REFERENCES public.network_pass_c2_links(id,"issuerOrganizationId","passId","sourceOrganizationId",version,"configId","configVersion","scopeHash","tokenDigest") ON DELETE RESTRICT,
 FOREIGN KEY("configId","sourceOrganizationId","configVersion","scopeHash") REFERENCES public.network_pass_c2_configs(id,"serviceOrganizationId",version,"scopeHash") ON DELETE RESTRICT
);
CREATE TABLE public.network_purchase_commands (
 id TEXT PRIMARY KEY,
 "issuerOrganizationId" TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
 "actorId" TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 "sessionId" TEXT NOT NULL, "commandKey" UUID NOT NULL, "createdTransactionId" TEXT NOT NULL,
 intent JSONB NOT NULL CHECK(jsonb_typeof(intent)='object'),
 "intentHash" VARCHAR(64) NOT NULL CHECK("intentHash"~'^[a-f0-9]{64}$'),
 "quoteId" TEXT NOT NULL UNIQUE, "quoteHash" VARCHAR(64) NOT NULL CHECK("quoteHash"~'^[a-f0-9]{64}$'),
 "buyerCustomerProfileId" TEXT NOT NULL, "beneficiaryCustomerProfileId" TEXT NOT NULL,
 "invoiceId" TEXT NOT NULL UNIQUE, "checkoutSessionId" TEXT NOT NULL UNIQUE,
 "auditId" TEXT NOT NULL UNIQUE, "outboxId" TEXT NOT NULL UNIQUE,
 result JSONB NOT NULL CHECK(jsonb_typeof(result)='object'),
 "recordedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT network_purchase_command_quote_binding_key UNIQUE("quoteId","issuerOrganizationId","actorId","quoteHash","buyerCustomerProfileId","beneficiaryCustomerProfileId"),
 CONSTRAINT network_purchase_command_invoice_binding_key UNIQUE("invoiceId","issuerOrganizationId","buyerCustomerProfileId"),
 CONSTRAINT network_purchase_command_checkout_binding_key UNIQUE("checkoutSessionId","issuerOrganizationId","actorId","buyerCustomerProfileId","invoiceId"),
 CONSTRAINT network_purchase_command_audit_binding_key UNIQUE("auditId","issuerOrganizationId"),
 CONSTRAINT network_purchase_command_outbox_binding_key UNIQUE("outboxId","issuerOrganizationId"),
 UNIQUE("issuerOrganizationId","actorId","commandKey"), UNIQUE(id,"issuerOrganizationId"),
 FOREIGN KEY("quoteId","issuerOrganizationId","actorId","quoteHash","buyerCustomerProfileId","beneficiaryCustomerProfileId") REFERENCES public.network_purchase_quotes(id,"issuerOrganizationId","actorId","quoteHash","buyerCustomerProfileId","beneficiaryCustomerProfileId") ON DELETE RESTRICT,
 FOREIGN KEY("buyerCustomerProfileId","issuerOrganizationId") REFERENCES public.customer_profiles(id,"organizationId") ON DELETE RESTRICT,
 FOREIGN KEY("beneficiaryCustomerProfileId","issuerOrganizationId") REFERENCES public.customer_profiles(id,"organizationId") ON DELETE RESTRICT,
 FOREIGN KEY("invoiceId","issuerOrganizationId","buyerCustomerProfileId") REFERENCES public.invoices(id,"organizationId","customerProfileId") ON DELETE RESTRICT,
 FOREIGN KEY("checkoutSessionId","issuerOrganizationId","actorId","buyerCustomerProfileId","invoiceId") REFERENCES public.online_checkout_sessions(id,"organizationId","userId","customerProfileId","invoiceId") ON DELETE RESTRICT,
 FOREIGN KEY("auditId","issuerOrganizationId") REFERENCES public.audit_logs_business(id,"organizationId") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY("outboxId","issuerOrganizationId") REFERENCES public.outbox_events(id,"organizationId") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX network_purchase_quote_actor_history ON public.network_purchase_quotes("issuerOrganizationId","actorId","issuedAt",id);
CREATE INDEX network_purchase_command_actor_history ON public.network_purchase_commands("issuerOrganizationId","actorId","recordedAt",id);

-- Session IDs are immutable recording text, not lifetime-blocking foreign keys into ephemeral sessions.
-- No holder, entitlement, payment, provider intent, payout or redemption table is touched.

-- Source unit: 02-authority.sql
-- STUVIN C3 buyer authority. SECURITY INVOKER; no customer receives staff settings permission.
CREATE FUNCTION public.stuvin_network_purchase_actor() RETURNS BOOLEAN
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org TEXT:=NULLIF(current_setting('app.current_organization_id',true),''); actor TEXT:=NULLIF(current_setting('app.current_user_id',true),''); session TEXT:=NULLIF(current_setting('app.current_session_id',true),'');
BEGIN
 IF current_user<>'stuvin_app' OR org IS NULL OR actor IS NULL OR session IS NULL
  OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper AND NOT rolbypassrls)
  OR current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PURCHASE_CONTEXT_REQUIRED'; END IF;
 -- Match credential-revocation order; never wait behind opposite-order staff writers.
 PERFORM id FROM public.users WHERE id=actor AND "disabledAt" IS NULL FOR SHARE NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PURCHASE_SESSION_UNAVAILABLE'; END IF;
 PERFORM id FROM public.sessions WHERE id=session AND "userId"=actor FOR SHARE NOWAIT;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.sessions WHERE id=session AND "userId"=actor AND "expiresAt">clock_timestamp()) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PURCHASE_SESSION_UNAVAILABLE'; END IF;
 -- Do not hold an org SHARE lock before a same-key command wait. Admission locks metadata later.
 IF NOT EXISTS(SELECT 1 FROM public.organizations WHERE id=org AND "deletedAt" IS NULL) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PURCHASE_ISSUER_UNAVAILABLE'; END IF;
 RETURN true;
END $fn$;
CREATE FUNCTION public.stuvin_network_purchase_parties(buyer_id TEXT, beneficiary_id TEXT, admission BOOLEAN) RETURNS BOOLEAN
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org TEXT:=current_setting('app.current_organization_id',true); actor TEXT:=current_setting('app.current_user_id',true);
BEGIN
 PERFORM public.stuvin_network_purchase_actor();
 PERFORM id FROM public.customer_portal_accesses WHERE "organizationId"=org AND "userId"=actor AND "customerProfileId"=buyer_id FOR SHARE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM public.customer_portal_accesses WHERE "organizationId"=org AND "userId"=actor AND "customerProfileId"=buyer_id AND status::TEXT='ACTIVE' AND "deletedAt" IS NULL) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PURCHASE_BUYER_UNAVAILABLE'; END IF;
 PERFORM id FROM public.customer_profiles WHERE "organizationId"=org AND id IN (buyer_id,CASE WHEN admission THEN beneficiary_id ELSE buyer_id END) ORDER BY id FOR SHARE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM public.customer_profiles WHERE "organizationId"=org AND id=buyer_id AND status::TEXT='ACTIVE' AND "archivedAt" IS NULL AND "deletedAt" IS NULL) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PURCHASE_BUYER_UNAVAILABLE'; END IF;
 IF NOT admission THEN RETURN true; END IF;
 PERFORM id FROM public.feature_flags WHERE "organizationId"=org AND key='feature_customer_portal_enabled' FOR SHARE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM public.feature_flags WHERE "organizationId"=org AND key='feature_customer_portal_enabled' AND enabled) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PURCHASE_PORTAL_UNAVAILABLE'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.customer_profiles WHERE "organizationId"=org AND id=beneficiary_id AND status::TEXT='ACTIVE' AND "archivedAt" IS NULL AND "deletedAt" IS NULL) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PURCHASE_BENEFICIARY_UNAVAILABLE'; END IF;
 IF buyer_id<>beneficiary_id THEN
  PERFORM id FROM public.customer_relationships WHERE "organizationId"=org AND "customerId"=buyer_id AND "relatedCustomerId"=beneficiary_id ORDER BY id FOR SHARE NOWAIT;
  IF NOT EXISTS(SELECT 1 FROM public.customer_relationships WHERE "organizationId"=org AND "customerId"=buyer_id AND "relatedCustomerId"=beneficiary_id
    AND "relationshipType"::TEXT IN ('PARENT','GUARDIAN') AND "isFinancialContact" AND status::TEXT='ACTIVE' AND "deletedAt" IS NULL
    AND "effectiveDate"<=clock_timestamp() AND ("endDate" IS NULL OR "endDate">clock_timestamp())) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PURCHASE_BENEFICIARY_UNAUTHORIZED'; END IF;
 END IF;
 RETURN true;
END $fn$;
-- The view predicate is shared by every owner-reader projection. It is not a staff authority.
CREATE FUNCTION public.stuvin_network_purchase_reader() RETURNS BOOLEAN
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF COALESCE(current_setting('app.network_purchase_digest',true),'')!~'^[a-f0-9]{64}$' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PURCHASE_LINK_UNAVAILABLE'; END IF;
 RETURN public.stuvin_network_purchase_parties(NULLIF(current_setting('app.network_purchase_buyer',true),''),NULLIF(current_setting('app.network_purchase_beneficiary',true),''),true);
END $fn$;
-- Exact-capability metadata only. Catalog names, customer rows, raw tokens and encrypted delivery never escape this projection.
CREATE VIEW public.stuvin_network_purchase_source_rows WITH (security_barrier=true) AS
 SELECT l.id AS "linkId",l.version AS "linkVersion",l."passId",l."issuerOrganizationId",l."sourceOrganizationId",l."configId",l."configVersion",l."scopeHash",
 cfg."catalogEvidenceHash",cfg.binding,p.version AS "passVersion",p.name,p.price,p.currency,p."validDays",p.credits,
 EXISTS(SELECT 1 FROM public.stuvin_network_c2_live_links live WHERE live.id=l.id) AS live
 FROM public.network_pass_c2_links l JOIN public.network_pass_c2_configs cfg ON cfg.id=l."configId" AND cfg."serviceOrganizationId"=l."sourceOrganizationId"
 JOIN public.network_membership_passes p ON p.id=l."passId" AND p."issuerOrganizationId"=l."issuerOrganizationId"
 WHERE l."tokenDigest"=NULLIF(current_setting('app.network_purchase_digest',true),'')
 AND l."issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_purchase_reader();
CREATE VIEW public.stuvin_network_purchase_organization_rows WITH (security_barrier=true) AS
 SELECT o.id,(o."deletedAt" IS NULL) ready
 FROM public.organizations o JOIN public.network_pass_c2_links l ON o.id IN (l."issuerOrganizationId",l."sourceOrganizationId")
 WHERE l."tokenDigest"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l."issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'')
 AND public.stuvin_network_purchase_reader() ORDER BY o.id FOR UPDATE OF o NOWAIT;
CREATE VIEW public.stuvin_network_purchase_subscription_rows WITH (security_barrier=true) AS
 SELECT s."organizationId",(s.status::TEXT NOT IN ('SUSPENDED','CANCELLED','TRIAL_EXPIRED','ARCHIVED')) ready
 FROM public.platform_subscriptions s JOIN public.network_pass_c2_links l ON s."organizationId" IN (l."issuerOrganizationId",l."sourceOrganizationId")
 WHERE l."tokenDigest"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l."issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'')
 AND public.stuvin_network_purchase_reader() ORDER BY s."organizationId" FOR SHARE OF s NOWAIT;
CREATE VIEW public.stuvin_network_purchase_agreement_rows WITH (security_barrier=true) AS
 SELECT a.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_configs cfg ON cfg.id=l."configId" JOIN public.network_pass_agreements a ON a.id=cfg."agreementId"
 WHERE l."tokenDigest"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l."issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'')
 AND public.stuvin_network_purchase_reader() ORDER BY a.id;
CREATE VIEW public.stuvin_network_purchase_class_rows WITH (security_barrier=true) AS
 SELECT x.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_targets t ON t."configId"=l."configId"
 JOIN public.class_schedules x ON x.id=t."classScheduleId" AND x."organizationId"=t."serviceOrganizationId"
 WHERE l."tokenDigest"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l."issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'')
 AND public.stuvin_network_purchase_reader() ORDER BY x.id FOR SHARE OF x NOWAIT;
CREATE VIEW public.stuvin_network_purchase_profile_rows WITH (security_barrier=true) AS
 SELECT x.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_targets t ON t."configId"=l."configId"
 JOIN public.appointment_service_profiles x ON x.id=t."serviceProfileId" AND x."organizationId"=t."serviceOrganizationId"
 WHERE l."tokenDigest"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l."issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'')
 AND public.stuvin_network_purchase_reader() ORDER BY x.id FOR SHARE OF x NOWAIT;
CREATE VIEW public.stuvin_network_purchase_offering_rows WITH (security_barrier=true) AS
 SELECT x.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_targets t ON t."configId"=l."configId"
 JOIN public.offerings x ON x.id=t."offeringId" AND x."organizationId"=t."serviceOrganizationId"
 WHERE l."tokenDigest"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l."issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'')
 AND public.stuvin_network_purchase_reader() ORDER BY x.id FOR SHARE OF x NOWAIT;
CREATE VIEW public.stuvin_network_purchase_room_rows WITH (security_barrier=true) AS
 SELECT x.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_targets t ON t."configId"=l."configId" JOIN public.class_schedules cs ON cs.id=t."classScheduleId" AND cs."organizationId"=t."serviceOrganizationId"
 JOIN public.rooms x ON x.id=cs."roomId" AND x."organizationId"=t."serviceOrganizationId"
 WHERE l."tokenDigest"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l."issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'')
 AND public.stuvin_network_purchase_reader() ORDER BY x.id FOR SHARE OF x NOWAIT;
CREATE VIEW public.stuvin_network_purchase_location_rows WITH (security_barrier=true) AS
 SELECT x.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_targets t ON t."configId"=l."configId" JOIN public.network_pass_c2_target_locations tl ON tl."configId"=t."configId" AND tl.ordinal=t.ordinal
 JOIN public.locations x ON x.id=tl."locationId" AND x."organizationId"=t."serviceOrganizationId"
 WHERE l."tokenDigest"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l."issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'')
 AND public.stuvin_network_purchase_reader() ORDER BY x.id FOR SHARE OF x NOWAIT;
CREATE VIEW public.stuvin_network_purchase_availability_rows WITH (security_barrier=true) AS
 SELECT x.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_targets t ON t."configId"=l."configId" JOIN public.network_pass_c2_target_locations tl ON tl."configId"=t."configId" AND tl.ordinal=t.ordinal
 JOIN public.offering_location_availabilities x ON x."offeringId"=t."offeringId" AND x."organizationId"=t."serviceOrganizationId" AND x."locationId"=tl."locationId"
 WHERE l."tokenDigest"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l."issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'')
 AND public.stuvin_network_purchase_reader() ORDER BY x.id FOR SHARE OF x NOWAIT;
DO $block$
DECLARE v TEXT;
BEGIN
 FOREACH v IN ARRAY ARRAY['source','organization','subscription','agreement','class','profile','offering','room','location','availability'] LOOP
  EXECUTE format('ALTER VIEW public.%I OWNER TO stuvin_platform_admin','stuvin_network_purchase_'||v||'_rows');
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,stuvin_app','stuvin_network_purchase_'||v||'_rows');
  EXECUTE format('GRANT SELECT ON public.%I TO stuvin_app','stuvin_network_purchase_'||v||'_rows');
 END LOOP;
END $block$;
CREATE FUNCTION public.stuvin_network_purchase_fence(token_digest TEXT,buyer_id TEXT,beneficiary_id TEXT) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE row JSONB; pass_id TEXT; ready BOOLEAN; n INTEGER;
BEGIN
 PERFORM public.stuvin_network_purchase_parties(buyer_id,beneficiary_id,true);
 IF token_digest IS NULL OR token_digest!~'^[a-f0-9]{64}$' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_INPUT_INVALID'; END IF;
 PERFORM set_config('app.network_purchase_digest',token_digest,true),set_config('app.network_purchase_buyer',buyer_id,true),set_config('app.network_purchase_beneficiary',beneficiary_id,true);
 SELECT to_jsonb(r) INTO row FROM public.stuvin_network_purchase_source_rows r;
 pass_id:=row->>'passId';
 IF pass_id IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PURCHASE_LINK_UNAVAILABLE'; END IF;
 -- C1/C2 write triggers enforce this exact mutex, including direct app SQL inserts.
 IF NOT pg_try_advisory_xact_lock(hashtextextended('network-pass:'||pass_id,0)) THEN RAISE EXCEPTION USING ERRCODE='55P03',MESSAGE='NETWORK_PURCHASE_CONTEXT_BUSY'; END IF;
 SELECT count(*),bool_and(r.ready) INTO n,ready FROM public.stuvin_network_purchase_organization_rows r;
 IF n<>(CASE WHEN row->>'sourceOrganizationId'=row->>'issuerOrganizationId' THEN 1 ELSE 2 END) OR ready IS NOT TRUE THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PURCHASE_STUDIO_UNAVAILABLE'; END IF;
 SELECT bool_and(r.ready) INTO ready FROM public.stuvin_network_purchase_subscription_rows r;
 IF ready IS FALSE THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PURCHASE_STUDIO_UNAVAILABLE'; END IF;
 PERFORM id FROM public.stuvin_network_purchase_agreement_rows;
 PERFORM id FROM public.stuvin_network_purchase_class_rows;
 PERFORM id FROM public.stuvin_network_purchase_profile_rows;
 PERFORM id FROM public.stuvin_network_purchase_offering_rows;
 PERFORM id FROM public.stuvin_network_purchase_room_rows;
 PERFORM id FROM public.stuvin_network_purchase_location_rows;
 PERFORM id FROM public.stuvin_network_purchase_availability_rows;
 SELECT to_jsonb(r) INTO row FROM public.stuvin_network_purchase_source_rows r;
 IF row IS NULL OR row->>'live' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PURCHASE_LINK_UNAVAILABLE'; END IF;
 PERFORM public.stuvin_network_purchase_parties(buyer_id,beneficiary_id,true);
 RETURN row;
END $fn$;

-- Source unit: 03-policy.sql
-- STUVIN C3 explicit issuer policy; not tax-law or provider certification.
CREATE FUNCTION public.stuvin_network_purchase_keys(value JSONB,keys TEXT[]) RETURNS BOOLEAN
LANGUAGE SQL IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT CASE WHEN jsonb_typeof(value) IS DISTINCT FROM 'object' THEN false ELSE
 (SELECT count(*) FROM jsonb_object_keys(value))=cardinality(keys) AND value ?& keys END;
$fn$;
CREATE FUNCTION public.stuvin_network_purchase_int(value JSONB,minimum INTEGER,maximum INTEGER) RETURNS BOOLEAN
LANGUAGE SQL IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT CASE WHEN jsonb_typeof(value) IS DISTINCT FROM 'number' OR value::TEXT!~'^[0-9]{1,10}$' THEN false ELSE (value::TEXT)::BIGINT BETWEEN minimum AND maximum END;
$fn$;
CREATE FUNCTION public.stuvin_network_purchase_amount(value JSONB,scale INTEGER) RETURNS BOOLEAN
LANGUAGE SQL IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT CASE WHEN jsonb_typeof(value) IS DISTINCT FROM 'string' OR value#>>'{}'!~'^(0|[1-9][0-9]{0,14})\.[0-9]{4}$' THEN false ELSE trunc((value#>>'{}')::NUMERIC,scale)=(value#>>'{}')::NUMERIC END;
$fn$;
CREATE FUNCTION public.stuvin_network_purchase_text(value JSONB,maximum INTEGER,multiline BOOLEAN DEFAULT false) RETURNS BOOLEAN
LANGUAGE SQL IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT CASE WHEN jsonb_typeof(value) IS DISTINCT FROM 'string' THEN false ELSE
 COALESCE(btrim(value#>>'{}',U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'),'')<>'' AND (SELECT COALESCE(sum(CASE WHEN octet_length(ch)=4 THEN 2 ELSE 1 END),0) FROM regexp_split_to_table(value#>>'{}','') ch)<=maximum
 AND CASE WHEN multiline THEN translate(value#>>'{}',E'\t\n','')!~'[[:cntrl:]]'
 ELSE value#>>'{}'=btrim(value#>>'{}',U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF') AND value#>>'{}'!~'[[:cntrl:]]' END END;
$fn$;
CREATE FUNCTION public.stuvin_network_purchase_configuration(p public.network_membership_passes,value JSONB) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE price JSONB:=value->'price'; tax JSONB:=price->'tax'; b JSONB:=value->'benefits'; validity JSONB:=b->'validity'; duration JSONB:=validity->'duration'; deadline JSONB:=validity->'activationDeadline'; terms JSONB:=value->'terms';
 scale_n INTEGER; component JSONB; components JSONB:='[]'::JSONB; field TEXT; tax_sum NUMERIC:=0; net NUMERIC; total NUMERIC; base NUMERIC; rate INTEGER; expected NUMERIC; body TEXT; seen TEXT[]:=ARRAY[]::TEXT[];
BEGIN
 IF NOT public.stuvin_network_purchase_keys(value,ARRAY['schemaVersion','passVersion','price','benefits','terms']) OR octet_length(value::TEXT)>131072 OR value->'schemaVersion'<>'1'::JSONB OR value->'passVersion'<>to_jsonb(p.version)
  OR NOT public.stuvin_network_purchase_keys(price,ARRAY['currency','scale','listedAmount','netAmount','taxAmount','totalAmount','tax']) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_INVALID'; END IF;
 IF NOT public.stuvin_network_purchase_int(price->'scale',0,4) OR price->>'currency' IS DISTINCT FROM p.currency THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_INVALID'; END IF;
 scale_n:=(price->>'scale')::INTEGER;
 IF NOT EXISTS(SELECT 1 FROM public.network_purchase_currency_scales WHERE version=1 AND code=p.currency AND network_purchase_currency_scales.scale=(price->>'scale')::INTEGER) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_CURRENCY_UNSUPPORTED'; END IF;
 FOREACH field IN ARRAY ARRAY['listedAmount','netAmount','taxAmount','totalAmount'] LOOP
  IF NOT public.stuvin_network_purchase_amount(price->field,scale_n) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_INVALID'; END IF;
 END LOOP;
 IF (price->>'listedAmount')::NUMERIC<>p.price OR NOT public.stuvin_network_purchase_keys(tax,ARRAY['policyId','policyVersion','mode','jurisdiction','reason','rounding','components'])
  OR jsonb_typeof(tax->'policyId') IS DISTINCT FROM 'string' OR COALESCE(tax->>'policyId','')!~'^[A-Za-z0-9_-]{1,200}$' OR NOT public.stuvin_network_purchase_int(tax->'policyVersion',1,2147483647)
  OR COALESCE(tax->>'mode','') NOT IN ('EXCLUSIVE','INCLUSIVE','NO_TAX','EXEMPT') OR tax->>'rounding' IS DISTINCT FROM 'HALF_UP'
  OR jsonb_typeof(tax->'components') IS DISTINCT FROM 'array' OR jsonb_array_length(tax->'components')>16
  OR NOT public.stuvin_network_purchase_text(tax->'jurisdiction',100) OR NOT public.stuvin_network_purchase_text(tax->'reason',1000) OR COALESCE(btrim(tax->>'jurisdiction'),'')='' OR char_length(tax->>'jurisdiction')>100 OR tax->>'jurisdiction'~'[[:cntrl:]]'
  OR COALESCE(btrim(tax->>'reason'),'')='' OR char_length(tax->>'reason')>1000 OR tax->>'reason'~'[[:cntrl:]]' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_INVALID'; END IF;
 net:=(price->>'netAmount')::NUMERIC; total:=(price->>'totalAmount')::NUMERIC;
 FOR component IN SELECT v FROM jsonb_array_elements(tax->'components') v ORDER BY v->>'id' COLLATE "C" LOOP
  IF NOT public.stuvin_network_purchase_keys(component,ARRAY['id','baseAmount','rateBasisPoints','amount','basis']) OR COALESCE(component->>'id','')!~'^[A-Za-z0-9_-]{1,200}$' OR jsonb_typeof(component->'id') IS DISTINCT FROM 'string' OR component->>'id'=ANY(seen)
   OR NOT public.stuvin_network_purchase_amount(component->'baseAmount',scale_n) OR NOT public.stuvin_network_purchase_amount(component->'amount',scale_n) OR NOT public.stuvin_network_purchase_int(component->'rateBasisPoints',0,1000000) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_INVALID'; END IF;
  seen:=array_append(seen,component->>'id'); base:=(component->>'baseAmount')::NUMERIC;rate:=(component->>'rateBasisPoints')::INTEGER;
  IF component->'basis'->>'kind'='NET_AMOUNT' THEN
   IF NOT public.stuvin_network_purchase_keys(component->'basis',ARRAY['kind']) OR base<>net THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_INVALID'; END IF;
  ELSIF component->'basis'->>'kind'='POLICY_BASE' THEN
   -- This explicit stored base/rule is the configured fixed-pass policy, not a client quote or an inferred tax regime.
   IF NOT public.stuvin_network_purchase_keys(component->'basis',ARRAY['kind','rule']) OR NOT public.stuvin_network_purchase_text(component->'basis'->'rule',1000) OR COALESCE(btrim(component->'basis'->>'rule'),'')='' OR char_length(component->'basis'->>'rule')>1000 OR component->'basis'->>'rule'~'[[:cntrl:]]' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_INVALID'; END IF;
  ELSE RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_INVALID'; END IF;
  expected:=round(base*rate/10000,scale_n);
  IF expected<>(component->>'amount')::NUMERIC THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_INVALID'; END IF;
  tax_sum:=tax_sum+expected;components:=components||jsonb_build_array(component);
 END LOOP;
 IF tax_sum<>(price->>'taxAmount')::NUMERIC OR net+tax_sum<>total OR
  (tax->>'mode' IN ('NO_TAX','EXEMPT') AND (tax_sum<>0 OR jsonb_array_length(components)<>0 OR (price->>'listedAmount')::NUMERIC<>net)) OR
  (tax->>'mode' IN ('INCLUSIVE','EXCLUSIVE') AND (jsonb_array_length(components)=0 OR (price->>'listedAmount')::NUMERIC<>(CASE WHEN tax->>'mode'='INCLUSIVE' THEN total ELSE net END))) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_INVALID'; END IF;
 IF NOT public.stuvin_network_purchase_keys(b,ARRAY['credits','validity']) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_INVALID'; END IF;
 IF b->'credits'->>'kind'='LIMITED' THEN
  IF NOT public.stuvin_network_purchase_keys(b->'credits',ARRAY['kind','count']) OR NOT public.stuvin_network_purchase_int(b->'credits'->'count',1,1000000) OR (b->'credits'->>'count')::INTEGER IS DISTINCT FROM p.credits THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_INVALID'; END IF;
 ELSIF NOT public.stuvin_network_purchase_keys(b->'credits',ARRAY['kind']) OR b->'credits'->>'kind' IS DISTINCT FROM 'UNLIMITED' OR p.credits IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_INVALID'; END IF;
 IF NOT public.stuvin_network_purchase_keys(validity,ARRAY['startEvent','activationDeadline','duration']) OR COALESCE(validity->>'startEvent','') NOT IN ('PURCHASE_RECORDED','PAYMENT_VERIFIED','FIRST_USE') THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_INVALID'; END IF;
 IF deadline IS DISTINCT FROM 'null'::JSONB THEN
  IF validity->>'startEvent'<>'FIRST_USE' OR NOT public.stuvin_network_purchase_keys(deadline,ARRAY['days','anchor']) OR NOT public.stuvin_network_purchase_int(deadline->'days',1,3660) OR COALESCE(deadline->>'anchor','') NOT IN ('PURCHASE_RECORDED','PAYMENT_VERIFIED') THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_INVALID'; END IF;
 END IF;
 IF duration->>'kind'='ELAPSED_HOURS' THEN
  IF NOT public.stuvin_network_purchase_keys(duration,ARRAY['kind','hours']) OR NOT public.stuvin_network_purchase_int(duration->'hours',1,87840) OR (duration->>'hours')::INTEGER<>p."validDays"*24 THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_INVALID'; END IF;
 ELSE
  IF NOT public.stuvin_network_purchase_keys(duration,ARRAY['kind','days','timezone','endRule','gap','fold']) OR duration->>'kind' IS DISTINCT FROM 'CALENDAR_DAYS' OR NOT public.stuvin_network_purchase_int(duration->'days',1,3660) OR (duration->>'days')::INTEGER<>p."validDays"
   OR COALESCE(duration->>'endRule','') NOT IN ('SAME_LOCAL_TIME','END_OF_LOCAL_DAY') OR COALESCE(duration->>'gap','') NOT IN ('SHIFT_FORWARD','REJECT') OR COALESCE(duration->>'fold','') NOT IN ('EARLIER','LATER')
   OR (duration->>'timezone'<>'UTC' AND COALESCE(duration->>'timezone','')!~'^[A-Za-z_]+/[A-Za-z_+-]+(/[A-Za-z_+-]+)?$') OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=duration->>'timezone') THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_INVALID'; END IF;
 END IF;
 body:=terms->>'body';
 IF NOT public.stuvin_network_purchase_keys(terms,ARRAY['id','version','body']) OR jsonb_typeof(terms->'id') IS DISTINCT FROM 'string' OR COALESCE(terms->>'id','')!~'^[A-Za-z0-9_-]{1,200}$' OR NOT public.stuvin_network_purchase_int(terms->'version',1,2147483647)
  OR NOT public.stuvin_network_purchase_text(terms->'body',20000,true) OR COALESCE(btrim(body),'')='' OR (SELECT COALESCE(sum(CASE WHEN octet_length(ch)=4 THEN 2 ELSE 1 END),0) FROM regexp_split_to_table(body,'') ch)>20000 OR translate(body,E'\t\n','')~'[[:cntrl:]]' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_INVALID'; END IF;
 RETURN jsonb_set(value,'{price,tax,components}',components);
END $fn$;
CREATE FUNCTION public.stuvin_network_purchase_policy(pass_id TEXT,policy_id TEXT,command_key UUID,expected_version INTEGER,configuration JSONB) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org TEXT:=current_setting('app.current_organization_id',true);actor TEXT:=current_setting('app.current_user_id',true); p public.network_membership_passes; old public.network_purchase_policies; normalized JSONB; ih TEXT; ph TEXT; latest INTEGER; stamp TIMESTAMP(3):=clock_timestamp() AT TIME ZONE 'UTC';
BEGIN
 PERFORM public.stuvin_network_context('org.settings.write');PERFORM public.stuvin_network_purchase_actor();
 IF policy_id IS NULL OR expected_version IS NULL OR policy_id!~'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR command_key IS NULL OR command_key::TEXT!~'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR expected_version<0 OR expected_version>=2147483647 THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_INPUT_INVALID'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('network-purchase-policy:'||org||':'||command_key::TEXT,0));
 SELECT * INTO old FROM public.network_purchase_policies WHERE "issuerOrganizationId"=org AND "commandKey"=command_key;
 IF old.id IS NOT NULL THEN
  IF old."actorId"<>actor OR old."passId"<>pass_id OR old."expectedVersion" IS DISTINCT FROM expected_version THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_COMMAND_CONFLICT'; END IF;
  -- Replay validates the original policy facts, not a new pass state/version.
  p.id:=old."passId";p.version:=old."passVersion";p.price:=(old.configuration->'price'->>'listedAmount')::NUMERIC;p.currency:=old.currency;
  p."validDays":=CASE WHEN old.configuration->'benefits'->'validity'->'duration'->>'kind'='ELAPSED_HOURS' THEN (old.configuration->'benefits'->'validity'->'duration'->>'hours')::INTEGER/24 ELSE (old.configuration->'benefits'->'validity'->'duration'->>'days')::INTEGER END;
  p.credits:=CASE WHEN old.configuration->'benefits'->'credits'->>'kind'='LIMITED' THEN (old.configuration->'benefits'->'credits'->>'count')::INTEGER ELSE NULL END;
  normalized:=public.stuvin_network_purchase_configuration(p,configuration);
  IF normalized IS DISTINCT FROM old.configuration THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_COMMAND_CONFLICT'; END IF;
  PERFORM public.stuvin_network_context('org.settings.write');PERFORM public.stuvin_network_purchase_actor();
  RETURN jsonb_build_object('policyId',old.id,'version',old.version,'policyHash',old."policyHash",'replayed',true);
 END IF;
 IF NOT pg_try_advisory_xact_lock(hashtextextended('network-pass:'||pass_id,0)) THEN RAISE EXCEPTION USING ERRCODE='55P03',MESSAGE='NETWORK_PURCHASE_CONTEXT_BUSY'; END IF;
 SELECT * INTO p FROM public.network_membership_passes WHERE id=pass_id AND "issuerOrganizationId"=org AND "issuerState"='RECORDED';
 IF p.id IS NULL OR p.status<>'ACTIVE' OR p."deletedAt" IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_PASS_UNAVAILABLE'; END IF;
 normalized:=public.stuvin_network_purchase_configuration(p,configuration);
 ih:=public.stuvin_network_hash(jsonb_build_object('passId',pass_id,'expectedVersion',expected_version,'configuration',normalized));
 SELECT COALESCE(max(version),0) INTO latest FROM public.network_purchase_policies WHERE "passId"=pass_id AND "issuerOrganizationId"=org;
 IF latest<>expected_version THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_CHANGED'; END IF;
 ph:=public.stuvin_network_hash(jsonb_build_object('registryVersion',1,'configuration',normalized));
 INSERT INTO public.network_purchase_policies(id,"issuerOrganizationId","passId","passVersion",version,"actorId","sessionId","commandKey","expectedVersion","registryVersion",currency,"currencyScale",configuration,"policyHash","intentHash","auditId","outboxId","recordedAt")
 VALUES(policy_id,org,pass_id,p.version,latest+1,actor,current_setting('app.current_session_id',true),command_key,latest,1,p.currency,(normalized->'price'->>'scale')::INTEGER,normalized,ph,ih,policy_id||'_audit',policy_id||'_outbox',stamp);
 INSERT INTO public.audit_logs_business(id,entity,"entityId",action,"actorId","organizationId",metadata) VALUES(policy_id||'_audit','NetworkPurchasePolicy',policy_id,'network.purchase_policy_configured',actor,org,jsonb_build_object('policyHash',ph));
 INSERT INTO public.outbox_events(id,"organizationId","eventType","aggregateType","aggregateId",payload,"idempotencyKey","updatedAt") VALUES(policy_id||'_outbox',org,'network.purchase_policy_configured','NETWORK_PURCHASE_POLICY',policy_id,jsonb_build_object('policyId',policy_id,'policyHash',ph),'network-purchase-policy:'||policy_id,stamp);
 PERFORM public.stuvin_network_context('org.settings.write');PERFORM public.stuvin_network_purchase_actor();
 RETURN jsonb_build_object('policyId',policy_id,'version',latest+1,'policyHash',ph,'replayed',false);
END $fn$;

-- Source unit: 04-purchase.sql
-- STUVIN C3 source proposal: real app-role business writes. No Payment/holder/entitlement writes.
CREATE VIEW public.stuvin_network_purchase_policy_rows WITH (security_barrier=true) AS
 SELECT policy.id,policy.version,policy."policyHash",policy.configuration,policy."registryVersion",policy.currency,policy."currencyScale"
 FROM public.network_purchase_policies policy JOIN public.network_pass_c2_links l ON l."passId"=policy."passId" AND l."issuerOrganizationId"=policy."issuerOrganizationId"
 WHERE l."tokenDigest"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND policy."issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_purchase_reader();
ALTER VIEW public.stuvin_network_purchase_policy_rows OWNER TO stuvin_platform_admin;
REVOKE ALL ON public.stuvin_network_purchase_policy_rows FROM PUBLIC,stuvin_app;
GRANT SELECT ON public.stuvin_network_purchase_policy_rows TO stuvin_app;
CREATE FUNCTION public.stuvin_network_purchase_stamp(value TIMESTAMP) RETURNS TEXT
LANGUAGE SQL IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $fn$ SELECT to_char(value,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'); $fn$;
CREATE FUNCTION public.stuvin_network_purchase_snapshot(quote_id TEXT,source JSONB,policy JSONB,buyer_id TEXT,beneficiary_id TEXT,issued TIMESTAMP,expires TIMESTAMP) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE c JSONB:=policy->'configuration';price JSONB:=c->'price'; components JSONB:='[]'::JSONB;component JSONB;p public.network_membership_passes;
BEGIN
 -- The only pass facts supplied are the exact authorized owner-reader row under the shared pass fence.
 p.id:=source->>'passId';p.version:=(source->>'passVersion')::INTEGER;p.price:=(source->>'price')::NUMERIC;p.currency:=source->>'currency';p."validDays":=(source->>'validDays')::INTEGER;p.credits:=(source->>'credits')::INTEGER;
 IF public.stuvin_network_purchase_configuration(p,c) IS DISTINCT FROM c OR public.stuvin_network_hash(jsonb_build_object('registryVersion',1,'configuration',c)) IS DISTINCT FROM policy->>'policyHash' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_CHANGED'; END IF;
 FOR component IN SELECT value FROM jsonb_array_elements(price->'tax'->'components') LOOP
  IF component->'basis'->>'kind'='POLICY_BASE' THEN component:=jsonb_set(component,'{basis,policyHash}',to_jsonb(policy->>'policyHash'),true); END IF;
  components:=components||jsonb_build_array(component);
 END LOOP;
 price:=jsonb_set(price,'{tax,components}',components);
 RETURN jsonb_build_object('schemaVersion',1,'quoteId',quote_id,
  'pass',jsonb_build_object('id',p.id,'version',p.version,'issuerOrganizationId',source->>'issuerOrganizationId','name',source->>'name','price',c->'price'->>'listedAmount','currency',p.currency,'validDays',p."validDays",'credits',p.credits),
  'source',jsonb_build_object('organizationId',source->>'sourceOrganizationId','linkId',source->>'linkId','linkVersion',(source->>'linkVersion')::INTEGER,'configId',source->>'configId','configVersion',(source->>'configVersion')::INTEGER,'scopeHash',source->>'scopeHash','catalogEvidenceHash',source->>'catalogEvidenceHash','binding',source->'binding'),
  'commercialPolicy',jsonb_build_object('id',policy->>'id','version',(policy->>'version')::INTEGER,'hash',policy->>'policyHash'),
  'buyer',jsonb_build_object('actorId',current_setting('app.current_user_id',true),'organizationId',current_setting('app.current_organization_id',true),'customerProfileId',buyer_id,'beneficiaryCustomerProfileId',beneficiary_id),
  'terms',(c->'terms')||jsonb_build_object('hash',public.stuvin_network_hash(c->'terms')),'price',price,'benefits',c->'benefits',
  'issuedAt',public.stuvin_network_purchase_stamp(issued),'expiresAt',public.stuvin_network_purchase_stamp(expires));
END $fn$;
CREATE FUNCTION public.stuvin_network_purchase_quote(quote_id TEXT,token_digest TEXT,buyer_id TEXT,beneficiary_id TEXT) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org TEXT:=current_setting('app.current_organization_id',true);actor TEXT:=current_setting('app.current_user_id',true);source JSONB;policy JSONB;snapshot JSONB;issued TIMESTAMP(3);expires TIMESTAMP(3);qh TEXT;
BEGIN
 PERFORM public.stuvin_network_purchase_actor();
 IF quote_id IS NULL OR quote_id!~'^[A-Za-z0-9_-]{1,200}$' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_INPUT_INVALID'; END IF;
 source:=public.stuvin_network_purchase_fence(token_digest,buyer_id,beneficiary_id);
 SELECT to_jsonb(p) INTO policy FROM public.stuvin_network_purchase_policy_rows p ORDER BY p.version DESC LIMIT 1;
 IF policy IS NULL THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_REQUIRED'; END IF;
 issued:=clock_timestamp() AT TIME ZONE 'UTC';expires:=issued+interval '5 minutes';
 snapshot:=public.stuvin_network_purchase_snapshot(quote_id,source,policy,buyer_id,beneficiary_id,issued,expires);qh:=public.stuvin_network_hash(snapshot);
 INSERT INTO public.network_purchase_quotes(id,"issuerOrganizationId","actorId","sessionId","buyerCustomerProfileId","beneficiaryCustomerProfileId","passId","passVersion","sourceOrganizationId","tokenDigest","linkId","linkVersion","configId","configVersion","scopeHash","policyId","policyVersion","policyHash",snapshot,"quoteHash","issuedAt","expiresAt")
 VALUES(quote_id,org,actor,current_setting('app.current_session_id',true),buyer_id,beneficiary_id,source->>'passId',(source->>'passVersion')::INTEGER,source->>'sourceOrganizationId',token_digest,source->>'linkId',(source->>'linkVersion')::INTEGER,source->>'configId',(source->>'configVersion')::INTEGER,source->>'scopeHash',policy->>'id',(policy->>'version')::INTEGER,policy->>'policyHash',snapshot,qh,issued,expires);
 PERFORM public.stuvin_network_purchase_parties(buyer_id,beneficiary_id,true);
 RETURN jsonb_build_object('snapshot',snapshot,'quoteHash',qh);
END $fn$;
CREATE FUNCTION public.stuvin_network_purchase_execute(command_id TEXT,command_key UUID,intent JSONB) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE org TEXT:=current_setting('app.current_organization_id',true);actor TEXT:=current_setting('app.current_user_id',true);old public.network_purchase_commands;q public.network_purchase_quotes;source JSONB;policy JSONB;receipt JSONB;ih TEXT;stamp TIMESTAMP(3);invoice_id TEXT;checkout_id TEXT;payment_code TEXT;total NUMERIC;currency TEXT;
BEGIN
 PERFORM public.stuvin_network_purchase_actor();
 IF command_key IS NULL OR command_key::TEXT!~'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  OR NOT public.stuvin_network_purchase_keys(stuvin_network_purchase_execute.intent,ARRAY['schemaVersion','operation','quoteId','expectedQuoteHash','acceptedTermsHash']) OR stuvin_network_purchase_execute.intent->'schemaVersion'<>'1'::JSONB OR stuvin_network_purchase_execute.intent->>'operation' IS DISTINCT FROM 'PURCHASE'
  OR jsonb_typeof(stuvin_network_purchase_execute.intent->'quoteId') IS DISTINCT FROM 'string' OR COALESCE(stuvin_network_purchase_execute.intent->>'quoteId','')!~'^[A-Za-z0-9_-]{1,200}$'
  OR jsonb_typeof(stuvin_network_purchase_execute.intent->'expectedQuoteHash') IS DISTINCT FROM 'string' OR COALESCE(stuvin_network_purchase_execute.intent->>'expectedQuoteHash','')!~'^[a-f0-9]{64}$'
  OR jsonb_typeof(stuvin_network_purchase_execute.intent->'acceptedTermsHash') IS DISTINCT FROM 'string' OR COALESCE(stuvin_network_purchase_execute.intent->>'acceptedTermsHash','')!~'^[a-f0-9]{64}$' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_INPUT_INVALID'; END IF;
 ih:=public.stuvin_network_hash(stuvin_network_purchase_execute.intent);
 PERFORM pg_advisory_xact_lock(hashtextextended('network-purchase-command:'||jsonb_build_array(org,actor,command_key)::TEXT,0));
 PERFORM public.stuvin_network_purchase_actor();
 SELECT * INTO old FROM public.network_purchase_commands WHERE "issuerOrganizationId"=org AND "actorId"=actor AND "commandKey"=command_key;
 IF old.id IS NOT NULL THEN
  IF old."intentHash"<>ih OR old.intent IS DISTINCT FROM stuvin_network_purchase_execute.intent THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_COMMAND_CONFLICT'; END IF;
  PERFORM public.stuvin_network_purchase_parties(old."buyerCustomerProfileId",old."beneficiaryCustomerProfileId",false);
  RETURN jsonb_build_object('receipt',old.result,'replayed',true,'intent',old.intent);
 END IF;
 IF command_id IS NULL OR command_id!~'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_INPUT_INVALID'; END IF;
 IF NOT pg_try_advisory_xact_lock(hashtextextended('network-purchase-quote:'||(stuvin_network_purchase_execute.intent->>'quoteId'),0)) THEN RAISE EXCEPTION USING ERRCODE='55P03',MESSAGE='NETWORK_PURCHASE_CONTEXT_BUSY'; END IF;
 IF EXISTS(SELECT 1 FROM public.network_purchase_commands WHERE "issuerOrganizationId"=org AND "actorId"=actor AND "quoteId"=stuvin_network_purchase_execute.intent->>'quoteId') THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_QUOTE_ALREADY_PURCHASED'; END IF;
 SELECT * INTO q FROM public.network_purchase_quotes WHERE id=stuvin_network_purchase_execute.intent->>'quoteId' AND "issuerOrganizationId"=org AND "actorId"=actor;
 IF q.id IS NULL OR q."quoteHash" IS DISTINCT FROM stuvin_network_purchase_execute.intent->>'expectedQuoteHash' OR public.stuvin_network_hash(q.snapshot) IS DISTINCT FROM q."quoteHash" OR q.snapshot->'terms'->>'hash' IS DISTINCT FROM stuvin_network_purchase_execute.intent->>'acceptedTermsHash' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_QUOTE_CHANGED'; END IF;
 source:=public.stuvin_network_purchase_fence(q."tokenDigest",q."buyerCustomerProfileId",q."beneficiaryCustomerProfileId");
 SELECT to_jsonb(p) INTO policy FROM public.stuvin_network_purchase_policy_rows p ORDER BY p.version DESC LIMIT 1;
 IF policy IS NULL OR policy->>'id' IS DISTINCT FROM q."policyId" OR policy->>'policyHash' IS DISTINCT FROM q."policyHash"
  OR public.stuvin_network_purchase_snapshot(q.id,source,policy,q."buyerCustomerProfileId",q."beneficiaryCustomerProfileId",q."issuedAt",q."expiresAt") IS DISTINCT FROM q.snapshot THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_QUOTE_CHANGED'; END IF;
 stamp:=clock_timestamp() AT TIME ZONE 'UTC';
 IF stamp<q."issuedAt" OR stamp>=q."expiresAt" THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_QUOTE_EXPIRED'; END IF;
 invoice_id:=command_id||'_invoice';checkout_id:=command_id||'_checkout';total:=(q.snapshot->'price'->>'totalAmount')::NUMERIC;currency:=q.snapshot->'price'->>'currency';
 SELECT 'STV'||string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ',(get_byte(sha256(convert_to(jsonb_build_array(command_id,org,actor,command_key)::TEXT,'UTF8')),n)%32)+1,1),'' ORDER BY n) INTO payment_code FROM generate_series(0,9) n;
 -- Root service supplies a cryptographically random command UUID. This is a reference, never payment/auth proof.
 INSERT INTO public.invoices(id,"organizationId","customerProfileId","sourceType","sourceId","sourceKey",amount,currency,description,"pricingSourceType","pricingSourceId",status,"paymentCode","updatedAt")
 VALUES(invoice_id,org,q."buyerCustomerProfileId",'PACKAGE',command_id,'network-purchase:'||public.stuvin_network_hash(jsonb_build_array(org,actor,command_key)),total,currency,'STUVIN network pass purchase','NETWORK_PASS_C3',q."passId",'PENDING',payment_code,stamp);
 INSERT INTO public.online_checkout_sessions(id,"organizationId","userId","customerProfileId","sessionType",status,"invoiceId","itemSnapshot","totalAmount",currency,"idempotencyKey","payloadHash","updatedAt")
 VALUES(checkout_id,org,actor,q."buyerCustomerProfileId",'MEMBERSHIP_OR_PACK','PENDING',invoice_id,jsonb_build_object('kind','STUVIN_NETWORK_PASS_PURCHASE_V1','purchaseCommandId',command_id,'quoteHash',q."quoteHash",'snapshot',q.snapshot),total,currency,'network-purchase:'||public.stuvin_network_hash(jsonb_build_array(org,actor,command_key)),ih,stamp);
 receipt:=jsonb_build_object('schemaVersion',1,'commandId',command_id,'commandKey',command_key::TEXT,'actorId',actor,'issuerOrganizationId',org,'quoteHash',q."quoteHash",'snapshot',q.snapshot,
  'invoice',jsonb_build_object('id',invoice_id,'organizationId',org,'customerProfileId',q."buyerCustomerProfileId",'amount',q.snapshot->'price'->>'totalAmount','currency',currency,'status','PENDING'),
  'checkoutSessionId',checkout_id,'status',CASE WHEN total=0 THEN 'AWAITING_ACTIVATION' ELSE 'PENDING_PAYMENT' END,'recordedAt',public.stuvin_network_purchase_stamp(stamp),'paymentVerified',false,'holderActivated',false);
 INSERT INTO public.network_purchase_commands(id,"issuerOrganizationId","actorId","sessionId","commandKey","intent","intentHash","quoteId","quoteHash","buyerCustomerProfileId","beneficiaryCustomerProfileId","invoiceId","checkoutSessionId","auditId","outboxId",result,"recordedAt")
 VALUES(command_id,org,actor,current_setting('app.current_session_id',true),command_key,stuvin_network_purchase_execute.intent,ih,q.id,q."quoteHash",q."buyerCustomerProfileId",q."beneficiaryCustomerProfileId",invoice_id,checkout_id,command_id||'_audit',command_id||'_outbox',receipt,stamp);
 INSERT INTO public.audit_logs_business(id,entity,"entityId",action,"actorId","organizationId",metadata) VALUES(command_id||'_audit','NetworkPurchase',command_id,'network.purchase_recorded',actor,org,jsonb_build_object('quoteId',q.id,'quoteHash',q."quoteHash",'invoiceId',invoice_id));
 INSERT INTO public.outbox_events(id,"organizationId","eventType","aggregateType","aggregateId",payload,"idempotencyKey","updatedAt") VALUES(command_id||'_outbox',org,'network.purchase_recorded','NETWORK_PURCHASE',command_id,jsonb_build_object('commandId',command_id,'invoiceId',invoice_id,'checkoutSessionId',checkout_id,'status',receipt->>'status'),'network-purchase:'||command_id,stamp);
 PERFORM public.stuvin_network_purchase_parties(q."buyerCustomerProfileId",q."beneficiaryCustomerProfileId",true);
 IF (clock_timestamp() AT TIME ZONE 'UTC')>=q."expiresAt" THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_QUOTE_EXPIRED'; END IF;
 RETURN jsonb_build_object('receipt',receipt,'replayed',false,'intent',stuvin_network_purchase_execute.intent);
END $fn$;
CREATE FUNCTION public.stuvin_network_purchase_recovery(command_key UUID) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE c public.network_purchase_commands;org TEXT:=current_setting('app.current_organization_id',true);actor TEXT:=current_setting('app.current_user_id',true);
BEGIN
 PERFORM public.stuvin_network_purchase_actor();
 IF command_key IS NULL OR command_key::TEXT!~'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_INPUT_INVALID'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('network-purchase-command:'||jsonb_build_array(org,actor,command_key)::TEXT,0));
 SELECT * INTO c FROM public.network_purchase_commands WHERE "issuerOrganizationId"=org AND "actorId"=actor AND "commandKey"=command_key;
 IF c.id IS NULL THEN PERFORM public.stuvin_network_purchase_actor();RETURN jsonb_build_object('state','UNKNOWN','commandKey',command_key::TEXT);END IF;
 PERFORM public.stuvin_network_purchase_parties(c."buyerCustomerProfileId",c."beneficiaryCustomerProfileId",false);
 RETURN jsonb_build_object('state','RECORDED','receipt',c.result);
END $fn$;

-- Source unit: 05-guards.sql
-- STUVIN C3 immutable rows, tenant enforcement and deferred atomic evidence.
CREATE FUNCTION public.stuvin_network_purchase_immutable() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_IMMUTABLE'; END $fn$;
CREATE TRIGGER network_purchase_currency_immutable BEFORE INSERT OR UPDATE OR DELETE ON public.network_purchase_currency_scales FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_immutable();
CREATE TRIGGER network_purchase_policy_immutable BEFORE UPDATE OR DELETE ON public.network_purchase_policies FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_immutable();
CREATE TRIGGER network_purchase_quote_immutable BEFORE UPDATE OR DELETE ON public.network_purchase_quotes FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_immutable();
CREATE TRIGGER network_purchase_command_immutable BEFORE UPDATE OR DELETE ON public.network_purchase_commands FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_immutable();
CREATE FUNCTION public.stuvin_network_purchase_guard_policy() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE p public.network_membership_passes;latest INTEGER;
BEGIN
 NEW."createdTransactionId":=pg_current_xact_id()::TEXT;
 PERFORM public.stuvin_network_context('org.settings.write');PERFORM public.stuvin_network_purchase_actor();
 IF NEW."issuerOrganizationId" IS DISTINCT FROM current_setting('app.current_organization_id',true) OR NEW."actorId" IS DISTINCT FROM current_setting('app.current_user_id',true) OR NEW."sessionId" IS DISTINCT FROM current_setting('app.current_session_id',true)
  OR NEW.id!~'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR NEW."commandKey"::TEXT!~'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PURCHASE_CONTEXT_REQUIRED'; END IF;
 IF NOT pg_try_advisory_xact_lock(hashtextextended('network-pass:'||NEW."passId",0)) THEN RAISE EXCEPTION USING ERRCODE='55P03',MESSAGE='NETWORK_PURCHASE_CONTEXT_BUSY';END IF;
 PERFORM id FROM public.organizations WHERE id=NEW."issuerOrganizationId" AND "deletedAt" IS NULL FOR UPDATE NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PURCHASE_ISSUER_UNAVAILABLE';END IF;
 PERFORM public.stuvin_network_context('org.settings.write');
 SELECT * INTO p FROM public.network_membership_passes WHERE id=NEW."passId" AND "issuerOrganizationId"=NEW."issuerOrganizationId" AND "issuerState"='RECORDED';
 IF p.id IS NULL OR p.status<>'ACTIVE' OR p."deletedAt" IS NOT NULL OR p.version<>NEW."passVersion" OR NEW.configuration IS DISTINCT FROM public.stuvin_network_purchase_configuration(p,NEW.configuration)
  OR NEW.currency<>p.currency OR NEW."currencyScale"<>(NEW.configuration->'price'->>'scale')::INTEGER OR NEW."registryVersion"<>1
  OR NEW."policyHash" IS DISTINCT FROM public.stuvin_network_hash(jsonb_build_object('registryVersion',1,'configuration',NEW.configuration))
  OR NEW."intentHash" IS DISTINCT FROM public.stuvin_network_hash(jsonb_build_object('passId',NEW."passId",'expectedVersion',NEW."expectedVersion",'configuration',NEW.configuration)) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_INVALID';END IF;
 SELECT COALESCE(max(version),0) INTO latest FROM public.network_purchase_policies WHERE "issuerOrganizationId"=NEW."issuerOrganizationId" AND "passId"=NEW."passId";
 IF latest<>NEW."expectedVersion" OR NEW.version::BIGINT<>latest::BIGINT+1 THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_POLICY_CHANGED';END IF;
 RETURN NEW;
END $fn$;
CREATE TRIGGER network_purchase_policy_guard BEFORE INSERT ON public.network_purchase_policies FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_guard_policy();
CREATE FUNCTION public.stuvin_network_purchase_guard_quote() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE source JSONB;policy JSONB;expected JSONB;
BEGIN
 IF NEW."issuerOrganizationId" IS DISTINCT FROM current_setting('app.current_organization_id',true) OR NEW."actorId" IS DISTINCT FROM current_setting('app.current_user_id',true) OR NEW."sessionId" IS DISTINCT FROM current_setting('app.current_session_id',true) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PURCHASE_CONTEXT_REQUIRED';END IF;
 source:=public.stuvin_network_purchase_fence(NEW."tokenDigest",NEW."buyerCustomerProfileId",NEW."beneficiaryCustomerProfileId");
 SELECT to_jsonb(p) INTO policy FROM public.stuvin_network_purchase_policy_rows p ORDER BY p.version DESC LIMIT 1;
 IF policy IS NULL OR NEW."policyId" IS DISTINCT FROM policy->>'id' OR NEW."policyVersion" IS DISTINCT FROM (policy->>'version')::INTEGER OR NEW."policyHash" IS DISTINCT FROM policy->>'policyHash'
  OR NEW."passId" IS DISTINCT FROM source->>'passId' OR NEW."passVersion" IS DISTINCT FROM (source->>'passVersion')::INTEGER OR NEW."linkId" IS DISTINCT FROM source->>'linkId'
  OR NEW."sourceOrganizationId" IS DISTINCT FROM source->>'sourceOrganizationId' OR NEW."linkVersion" IS DISTINCT FROM (source->>'linkVersion')::INTEGER OR NEW."configId" IS DISTINCT FROM source->>'configId' OR NEW."configVersion" IS DISTINCT FROM (source->>'configVersion')::INTEGER OR NEW."scopeHash" IS DISTINCT FROM source->>'scopeHash'
  OR NEW."issuedAt"<(statement_timestamp() AT TIME ZONE 'UTC')::TIMESTAMP(3) OR NEW."issuedAt">(clock_timestamp() AT TIME ZONE 'UTC')::TIMESTAMP(3) OR NEW."expiresAt"<>NEW."issuedAt"+interval '5 minutes' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_QUOTE_CHANGED';END IF;
 expected:=public.stuvin_network_purchase_snapshot(NEW.id,source,policy,NEW."buyerCustomerProfileId",NEW."beneficiaryCustomerProfileId",NEW."issuedAt",NEW."expiresAt");
 IF NEW.snapshot IS DISTINCT FROM expected OR NEW."quoteHash" IS DISTINCT FROM public.stuvin_network_hash(expected) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_QUOTE_CHANGED';END IF;
 RETURN NEW;
END $fn$;
CREATE TRIGGER network_purchase_quote_guard BEFORE INSERT ON public.network_purchase_quotes FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_guard_quote();
CREATE FUNCTION public.stuvin_network_purchase_guard_command() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE q public.network_purchase_quotes;i public.invoices;s public.online_checkout_sessions;source JSONB;policy JSONB;expected JSONB;total NUMERIC;currency TEXT;
BEGIN
 NEW."createdTransactionId":=pg_current_xact_id()::TEXT;
 PERFORM public.stuvin_network_purchase_actor();
 IF NEW."issuerOrganizationId" IS DISTINCT FROM current_setting('app.current_organization_id',true) OR NEW."actorId" IS DISTINCT FROM current_setting('app.current_user_id',true) OR NEW."sessionId" IS DISTINCT FROM current_setting('app.current_session_id',true)
  OR NEW.id!~'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR NEW."commandKey"::TEXT!~'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PURCHASE_CONTEXT_REQUIRED';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('network-purchase-command:'||jsonb_build_array(NEW."issuerOrganizationId",NEW."actorId",NEW."commandKey")::TEXT,0));
 IF NOT pg_try_advisory_xact_lock(hashtextextended('network-purchase-quote:'||NEW."quoteId",0)) THEN RAISE EXCEPTION USING ERRCODE='55P03',MESSAGE='NETWORK_PURCHASE_CONTEXT_BUSY';END IF;
 SELECT * INTO q FROM public.network_purchase_quotes WHERE id=NEW."quoteId" AND "issuerOrganizationId"=NEW."issuerOrganizationId" AND "actorId"=NEW."actorId";
 IF q.id IS NULL OR q."quoteHash" IS DISTINCT FROM NEW."quoteHash" OR q."buyerCustomerProfileId" IS DISTINCT FROM NEW."buyerCustomerProfileId" OR q."beneficiaryCustomerProfileId" IS DISTINCT FROM NEW."beneficiaryCustomerProfileId"
  OR NEW.intent IS DISTINCT FROM jsonb_build_object('schemaVersion',1,'operation','PURCHASE','quoteId',q.id,'expectedQuoteHash',q."quoteHash",'acceptedTermsHash',q.snapshot->'terms'->>'hash')
  OR NEW."intentHash" IS DISTINCT FROM public.stuvin_network_hash(NEW.intent) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_COMMAND_CONFLICT';END IF;
 source:=public.stuvin_network_purchase_fence(q."tokenDigest",q."buyerCustomerProfileId",q."beneficiaryCustomerProfileId");
 SELECT to_jsonb(p) INTO policy FROM public.stuvin_network_purchase_policy_rows p ORDER BY p.version DESC LIMIT 1;
 IF policy IS NULL OR public.stuvin_network_purchase_snapshot(q.id,source,policy,q."buyerCustomerProfileId",q."beneficiaryCustomerProfileId",q."issuedAt",q."expiresAt") IS DISTINCT FROM q.snapshot
  OR public.stuvin_network_hash(q.snapshot) IS DISTINCT FROM q."quoteHash" OR NEW."recordedAt"<q."issuedAt" OR NEW."recordedAt">=(q."expiresAt") OR NEW."recordedAt">(clock_timestamp() AT TIME ZONE 'UTC')::TIMESTAMP(3) OR (clock_timestamp() AT TIME ZONE 'UTC')>=q."expiresAt" THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_QUOTE_CHANGED';END IF;
 total:=(q.snapshot->'price'->>'totalAmount')::NUMERIC;currency:=q.snapshot->'price'->>'currency';
 SELECT * INTO i FROM public.invoices WHERE id=NEW."invoiceId" AND "organizationId"=NEW."issuerOrganizationId";
 SELECT * INTO s FROM public.online_checkout_sessions WHERE id=NEW."checkoutSessionId" AND "organizationId"=NEW."issuerOrganizationId";
 IF i.id IS NULL OR s.id IS NULL OR i."customerProfileId" IS DISTINCT FROM q."buyerCustomerProfileId" OR i.amount<>total OR i.currency<>currency OR i.status::TEXT<>'PENDING' OR i."sourceType"::TEXT<>'PACKAGE' OR i."sourceId"<>NEW.id OR i."pricingSourceType"<>'NETWORK_PASS_C3' OR i."pricingSourceId"<>q."passId" OR i."sourceKey"<>'network-purchase:'||public.stuvin_network_hash(jsonb_build_array(NEW."issuerOrganizationId",NEW."actorId",NEW."commandKey"))
  OR s."userId"<>NEW."actorId" OR s."customerProfileId"<>q."buyerCustomerProfileId" OR s."invoiceId" IS DISTINCT FROM i.id OR s."sessionType"::TEXT<>'MEMBERSHIP_OR_PACK' OR s.status::TEXT<>'PENDING' OR s."totalAmount"<>total OR s.currency<>currency OR s."entitlementId" IS NOT NULL OR s."holdExpiresAt" IS NOT NULL
  OR s."payloadHash" IS DISTINCT FROM NEW."intentHash" OR s."idempotencyKey" IS DISTINCT FROM i."sourceKey"
  OR s."itemSnapshot" IS DISTINCT FROM jsonb_build_object('kind','STUVIN_NETWORK_PASS_PURCHASE_V1','purchaseCommandId',NEW.id,'quoteHash',q."quoteHash",'snapshot',q.snapshot) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_DOCUMENT_MISMATCH';END IF;
 expected:=jsonb_build_object('schemaVersion',1,'commandId',NEW.id,'commandKey',NEW."commandKey"::TEXT,'actorId',NEW."actorId",'issuerOrganizationId',NEW."issuerOrganizationId",'quoteHash',q."quoteHash",'snapshot',q.snapshot,
  'invoice',jsonb_build_object('id',i.id,'organizationId',i."organizationId",'customerProfileId',i."customerProfileId",'amount',q.snapshot->'price'->>'totalAmount','currency',currency,'status','PENDING'),
  'checkoutSessionId',s.id,'status',CASE WHEN total=0 THEN 'AWAITING_ACTIVATION' ELSE 'PENDING_PAYMENT' END,'recordedAt',public.stuvin_network_purchase_stamp(NEW."recordedAt"),'paymentVerified',false,'holderActivated',false);
 IF NEW.result IS DISTINCT FROM expected THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_RESULT_INVALID';END IF;
 RETURN NEW;
END $fn$;
CREATE TRIGGER network_purchase_command_guard BEFORE INSERT ON public.network_purchase_commands FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_guard_command();
CREATE FUNCTION public.stuvin_network_purchase_evidence() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE audit_ok BOOLEAN;outbox_ok BOOLEAN;
BEGIN
 IF TG_TABLE_NAME='network_purchase_policies' THEN
  SELECT EXISTS(SELECT 1 FROM public.audit_logs_business a WHERE a.id=NEW."auditId" AND a."organizationId"=NEW."issuerOrganizationId" AND a."actorId"=NEW."actorId" AND a.entity='NetworkPurchasePolicy' AND a."entityId"=NEW.id AND a.action='network.purchase_policy_configured' AND a.metadata=jsonb_build_object('policyHash',NEW."policyHash")) INTO audit_ok;
  SELECT EXISTS(SELECT 1 FROM public.outbox_events e WHERE e.id=NEW."outboxId" AND e."organizationId"=NEW."issuerOrganizationId" AND e."eventType"='network.purchase_policy_configured' AND e."aggregateType"='NETWORK_PURCHASE_POLICY' AND e."aggregateId"=NEW.id AND e."idempotencyKey"='network-purchase-policy:'||NEW.id AND public.stuvin_network_purchase_outbox_initial(e) AND e.payload=jsonb_build_object('policyId',NEW.id,'policyHash',NEW."policyHash")) INTO outbox_ok;
  PERFORM public.stuvin_network_context('org.settings.write');PERFORM public.stuvin_network_purchase_actor();
 ELSE
  SELECT EXISTS(SELECT 1 FROM public.audit_logs_business a WHERE a.id=NEW."auditId" AND a."organizationId"=NEW."issuerOrganizationId" AND a."actorId"=NEW."actorId" AND a.entity='NetworkPurchase' AND a."entityId"=NEW.id AND a.action='network.purchase_recorded' AND a.metadata=jsonb_build_object('quoteId',NEW."quoteId",'quoteHash',NEW."quoteHash",'invoiceId',NEW."invoiceId")) INTO audit_ok;
  SELECT EXISTS(SELECT 1 FROM public.outbox_events e WHERE e.id=NEW."outboxId" AND e."organizationId"=NEW."issuerOrganizationId" AND e."eventType"='network.purchase_recorded' AND e."aggregateType"='NETWORK_PURCHASE' AND e."aggregateId"=NEW.id AND e."idempotencyKey"='network-purchase:'||NEW.id AND public.stuvin_network_purchase_outbox_initial(e) AND e.payload=jsonb_build_object('commandId',NEW.id,'invoiceId',NEW."invoiceId",'checkoutSessionId',NEW."checkoutSessionId",'status',NEW.result->>'status')) INTO outbox_ok;
  IF EXISTS(SELECT 1 FROM public.payments WHERE "organizationId"=NEW."issuerOrganizationId" AND "invoiceId"=NEW."invoiceId")
   OR EXISTS(SELECT 1 FROM public.payment_transactions WHERE "organizationId"=NEW."issuerOrganizationId" AND "invoiceId"=NEW."invoiceId")
   OR EXISTS(SELECT 1 FROM public.entitlements WHERE "organizationId"=NEW."issuerOrganizationId" AND "invoiceId"=NEW."invoiceId") THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_PAYMENT_NOT_PERMITTED';END IF;
  PERFORM public.stuvin_network_purchase_documents(NEW);
  PERFORM public.stuvin_network_purchase_parties(NEW."buyerCustomerProfileId",NEW."beneficiaryCustomerProfileId",true);
  IF (clock_timestamp() AT TIME ZONE 'UTC')>=(NEW.result->'snapshot'->>'expiresAt')::TIMESTAMP THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_QUOTE_EXPIRED';END IF;
 END IF;
 IF audit_ok IS NOT TRUE OR outbox_ok IS NOT TRUE THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_EVIDENCE_REQUIRED';END IF;
 RETURN NULL;
END $fn$;
CREATE CONSTRAINT TRIGGER network_purchase_policy_evidence AFTER INSERT ON public.network_purchase_policies DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_evidence();
CREATE CONSTRAINT TRIGGER network_purchase_command_evidence AFTER INSERT ON public.network_purchase_commands DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_evidence();
CREATE FUNCTION public.stuvin_network_purchase_document_evidence() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF TG_TABLE_NAME='invoices' THEN
  IF NEW."pricingSourceType"='NETWORK_PASS_C3' AND NOT EXISTS(SELECT 1 FROM public.network_purchase_commands c WHERE c."invoiceId"=NEW.id AND c."issuerOrganizationId"=NEW."organizationId") THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_COMMAND_REQUIRED';END IF;
 ELSIF NEW."itemSnapshot"->>'kind'='STUVIN_NETWORK_PASS_PURCHASE_V1' AND NOT EXISTS(SELECT 1 FROM public.network_purchase_commands c WHERE c."checkoutSessionId"=NEW.id AND c."issuerOrganizationId"=NEW."organizationId") THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_COMMAND_REQUIRED';END IF;
 RETURN NULL;
END $fn$;
CREATE CONSTRAINT TRIGGER network_purchase_invoice_evidence AFTER INSERT ON public.invoices DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_document_evidence();
CREATE CONSTRAINT TRIGGER network_purchase_checkout_evidence AFTER INSERT ON public.online_checkout_sessions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_document_evidence();
CREATE FUNCTION public.stuvin_network_purchase_documents(c public.network_purchase_commands) RETURNS BOOLEAN
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE i public.invoices;s public.online_checkout_sessions;snap JSONB:=c.result->'snapshot';total NUMERIC:=(c.result->'snapshot'->'price'->>'totalAmount')::NUMERIC;currency TEXT:=c.result->'snapshot'->'price'->>'currency';sk TEXT;
BEGIN
 sk:='network-purchase:'||public.stuvin_network_hash(jsonb_build_array(c."issuerOrganizationId",c."actorId",c."commandKey"));
 SELECT * INTO i FROM public.invoices WHERE id=c."invoiceId" AND "organizationId"=c."issuerOrganizationId";
 SELECT * INTO s FROM public.online_checkout_sessions WHERE id=c."checkoutSessionId" AND "organizationId"=c."issuerOrganizationId";
 IF i.id IS NULL OR s.id IS NULL OR i."customerProfileId" IS DISTINCT FROM c."buyerCustomerProfileId" OR i.amount IS DISTINCT FROM total OR i.currency IS DISTINCT FROM currency OR i.status::TEXT<>'PENDING'
  OR i."sourceType"::TEXT<>'PACKAGE' OR i."sourceId"<>c.id OR i."sourceKey"<>sk OR i."pricingSourceType"<>'NETWORK_PASS_C3' OR i."pricingSourceId"<>snap->'pass'->>'id' OR i."paymentCode"!~'^STV[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}$' OR i."paidAt" IS NOT NULL
  OR s."userId"<>c."actorId" OR s."customerProfileId"<>c."buyerCustomerProfileId" OR s."invoiceId" IS DISTINCT FROM i.id OR s."sessionType"::TEXT<>'MEMBERSHIP_OR_PACK' OR s.status::TEXT<>'PENDING' OR s."totalAmount" IS DISTINCT FROM total OR s.currency IS DISTINCT FROM currency
  OR s."entitlementId" IS NOT NULL OR s."holdExpiresAt" IS NOT NULL OR s."completedAt" IS NOT NULL OR s."cancelledAt" IS NOT NULL OR s."idempotencyKey" IS DISTINCT FROM sk OR s."payloadHash" IS DISTINCT FROM c."intentHash"
  OR s."itemSnapshot" IS DISTINCT FROM jsonb_build_object('kind','STUVIN_NETWORK_PASS_PURCHASE_V1','purchaseCommandId',c.id,'quoteHash',c."quoteHash",'snapshot',snap) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_DOCUMENT_MISMATCH';END IF;
 RETURN true;
END $fn$;
CREATE FUNCTION public.stuvin_network_purchase_outbox_initial(e public.outbox_events) RETURNS BOOLEAN
LANGUAGE SQL IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT (e).status::TEXT='PENDING' AND (e)."processedAt" IS NULL AND (e).attempts=0 AND (e)."attemptCount"=0 AND (e)."nextAttemptAt" IS NULL AND (e)."lockedAt" IS NULL AND (e)."lockedBy" IS NULL AND (e)."lastError" IS NULL;
$fn$;
CREATE VIEW public.stuvin_network_purchase_outbox_origins WITH (security_barrier=true) AS
 SELECT p.id,p."issuerOrganizationId",p."createdTransactionId" FROM public.network_purchase_policies p
 WHERE p."outboxId"=NULLIF(current_setting('app.network_purchase_origin_outbox',true),'') AND pg_trigger_depth()>0 AND current_user IN ('stuvin_app','stuvin_platform_admin')
 UNION ALL
 SELECT c.id,c."issuerOrganizationId",c."createdTransactionId" FROM public.network_purchase_commands c
 WHERE c."outboxId"=NULLIF(current_setting('app.network_purchase_origin_outbox',true),'') AND pg_trigger_depth()>0 AND current_user IN ('stuvin_app','stuvin_platform_admin');
ALTER VIEW public.stuvin_network_purchase_outbox_origins OWNER TO stuvin_platform_admin;
REVOKE ALL ON public.stuvin_network_purchase_outbox_origins FROM PUBLIC,stuvin_app;
GRANT SELECT ON public.stuvin_network_purchase_outbox_origins TO stuvin_app,stuvin_platform_admin;
CREATE VIEW public.stuvin_network_purchase_attachment_invoice WITH (security_barrier=true) AS
 SELECT i.id,(i."pricingSourceType"='NETWORK_PASS_C3') AS "isC3" FROM public.invoices i
 WHERE i.id=NULLIF(current_setting('app.network_purchase_attachment_invoice',true),'')
 AND pg_trigger_depth()>0 AND current_user IN ('stuvin_app','stuvin_platform_admin');
ALTER VIEW public.stuvin_network_purchase_attachment_invoice OWNER TO stuvin_platform_admin;
REVOKE ALL ON public.stuvin_network_purchase_attachment_invoice FROM PUBLIC,stuvin_app;
GRANT SELECT ON public.stuvin_network_purchase_attachment_invoice TO stuvin_app,stuvin_platform_admin;
CREATE FUNCTION public.stuvin_network_purchase_attachment_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE invoice_id TEXT;protected BOOLEAN;
BEGIN
 -- This is a closed C3-only stage gate, not buyer authorization for unrelated bank/worker activity.
 IF current_user NOT IN ('stuvin_app','stuvin_platform_admin') THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' AND OLD."invoiceId" IS NOT NULL THEN
  PERFORM set_config('app.network_purchase_attachment_invoice',OLD."invoiceId",true);
  SELECT "isC3" INTO protected FROM public.stuvin_network_purchase_attachment_invoice;
  -- Preserve existing ON DELETE SET NULL for a non-C3 parent already deleted in this transaction.
  -- A C3 parent cannot reach this path: its core DELETE guard and purchase FK prohibit deletion.
  IF protected IS TRUE OR (NOT FOUND AND NEW."invoiceId" IS NOT NULL) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_ATTACHMENT_NOT_PERMITTED';END IF;
 END IF;
 invoice_id:=NEW."invoiceId";
 IF invoice_id IS NOT NULL THEN
  PERFORM set_config('app.network_purchase_attachment_invoice',invoice_id,true);
  SELECT "isC3" INTO protected FROM public.stuvin_network_purchase_attachment_invoice;
  IF NOT FOUND OR protected IS TRUE THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_ATTACHMENT_NOT_PERMITTED';END IF;
 END IF;
 RETURN NEW;
END $fn$;
CREATE TRIGGER network_purchase_payment_attachment BEFORE INSERT OR UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_attachment_guard();
CREATE TRIGGER network_purchase_transaction_attachment BEFORE INSERT OR UPDATE ON public.payment_transactions FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_attachment_guard();
CREATE TRIGGER network_purchase_entitlement_attachment BEFORE INSERT OR UPDATE ON public.entitlements FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_attachment_guard();
-- Recheck after the ordinary RI phase as defense in depth. Native ordering/MVCC acceptance remains required.
CREATE TRIGGER zzzz_network_purchase_payment_attachment_after AFTER INSERT OR UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_attachment_guard();
CREATE TRIGGER zzzz_network_purchase_transaction_attachment_after AFTER INSERT OR UPDATE ON public.payment_transactions FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_attachment_guard();
CREATE TRIGGER zzzz_network_purchase_entitlement_attachment_after AFTER INSERT OR UPDATE ON public.entitlements FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_attachment_guard();
CREATE FUNCTION public.stuvin_network_purchase_core_immutable() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE reserved BOOLEAN;birth TEXT;old_value JSONB:=to_jsonb(OLD);new_value JSONB:=CASE WHEN TG_OP='DELETE' THEN NULL ELSE to_jsonb(NEW) END;
BEGIN
 IF TG_TABLE_NAME='invoices' THEN reserved:=OLD."pricingSourceType"='NETWORK_PASS_C3' OR (TG_OP<>'DELETE' AND NEW."pricingSourceType"='NETWORK_PASS_C3');
 ELSIF TG_TABLE_NAME='online_checkout_sessions' THEN reserved:=OLD."itemSnapshot"->>'kind'='STUVIN_NETWORK_PASS_PURCHASE_V1' OR (TG_OP<>'DELETE' AND NEW."itemSnapshot"->>'kind'='STUVIN_NETWORK_PASS_PURCHASE_V1');
 ELSIF TG_TABLE_NAME='audit_logs_business' THEN reserved:=OLD.entity IN ('NetworkPurchase','NetworkPurchasePolicy') OR (TG_OP<>'DELETE' AND NEW.entity IN ('NetworkPurchase','NetworkPurchasePolicy'));
 ELSE reserved:=OLD."eventType" IN ('network.purchase_recorded','network.purchase_policy_configured') OR OLD."aggregateType" IN ('NETWORK_PURCHASE','NETWORK_PURCHASE_POLICY') OR (TG_OP<>'DELETE' AND (NEW."eventType" IN ('network.purchase_recorded','network.purchase_policy_configured') OR NEW."aggregateType" IN ('NETWORK_PURCHASE','NETWORK_PURCHASE_POLICY')));
 END IF;
 IF reserved THEN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_IMMUTABLE';END IF;
  IF TG_TABLE_NAME='outbox_events' THEN
   IF (new_value-ARRAY['status','processedAt','attempts','attemptCount','nextAttemptAt','lockedAt','lockedBy','lastError','updatedAt']) IS NOT DISTINCT FROM (old_value-ARRAY['status','processedAt','attempts','attemptCount','nextAttemptAt','lockedAt','lockedBy','lastError','updatedAt']) AND new_value IS DISTINCT FROM old_value THEN
    PERFORM set_config('app.network_purchase_origin_outbox',OLD.id,true);
    SELECT "createdTransactionId" INTO birth FROM public.stuvin_network_purchase_outbox_origins WHERE "issuerOrganizationId"=OLD."organizationId";
    IF birth IS NULL OR birth=pg_current_xact_id()::TEXT THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_OUTBOX_INITIAL_REQUIRED';END IF;
   END IF;
   old_value:=old_value-ARRAY['status','processedAt','attempts','attemptCount','nextAttemptAt','lockedAt','lockedBy','lastError','updatedAt'];new_value:=new_value-ARRAY['status','processedAt','attempts','attemptCount','nextAttemptAt','lockedAt','lockedBy','lastError','updatedAt'];
  ELSIF TG_TABLE_NAME IN ('invoices','online_checkout_sessions') THEN
   -- C3 is pending-only. C4/C5 must replace the status gate through an actually verified protocol before enabling collection/activation.
   old_value:=old_value-'updatedAt';new_value:=new_value-'updatedAt';
  END IF;
  IF old_value IS DISTINCT FROM new_value THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_IMMUTABLE';END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;RETURN NEW;
END $fn$;
CREATE TRIGGER network_purchase_invoice_core BEFORE UPDATE OR DELETE ON public.invoices FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_core_immutable();
CREATE TRIGGER network_purchase_checkout_core BEFORE UPDATE OR DELETE ON public.online_checkout_sessions FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_core_immutable();
CREATE TRIGGER network_purchase_audit_core BEFORE UPDATE OR DELETE ON public.audit_logs_business FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_core_immutable();
CREATE TRIGGER network_purchase_outbox_core BEFORE UPDATE OR DELETE ON public.outbox_events FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_core_immutable();
CREATE FUNCTION public.stuvin_network_purchase_outbox_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF (NEW."eventType" IN ('network.purchase_recorded','network.purchase_policy_configured') OR NEW."aggregateType" IN ('NETWORK_PURCHASE','NETWORK_PURCHASE_POLICY')) AND public.stuvin_network_purchase_outbox_initial(NEW) IS NOT TRUE THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_OUTBOX_INITIAL_REQUIRED';END IF;
 RETURN NEW;
END $fn$;
CREATE TRIGGER network_purchase_outbox_initial BEFORE INSERT ON public.outbox_events FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_outbox_insert();
CREATE FUNCTION public.stuvin_network_purchase_reserved_evidence() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE valid BOOLEAN:=true;
BEGIN
 IF TG_TABLE_NAME='audit_logs_business' THEN
  IF NEW.entity='NetworkPurchase' THEN SELECT EXISTS(SELECT 1 FROM public.network_purchase_commands c WHERE c.id=NEW."entityId" AND c."issuerOrganizationId"=NEW."organizationId" AND c."auditId"=NEW.id AND c."actorId"=NEW."actorId") INTO valid;
  ELSIF NEW.entity='NetworkPurchasePolicy' THEN SELECT EXISTS(SELECT 1 FROM public.network_purchase_policies p WHERE p.id=NEW."entityId" AND p."issuerOrganizationId"=NEW."organizationId" AND p."auditId"=NEW.id AND p."actorId"=NEW."actorId") INTO valid;END IF;
 ELSE
  IF NEW."eventType"='network.purchase_recorded' OR NEW."aggregateType"='NETWORK_PURCHASE' THEN
   SELECT EXISTS(SELECT 1 FROM public.network_purchase_commands c WHERE c.id=NEW."aggregateId" AND c."issuerOrganizationId"=NEW."organizationId" AND c."outboxId"=NEW.id AND NEW."eventType"='network.purchase_recorded' AND NEW."aggregateType"='NETWORK_PURCHASE') INTO valid;
  ELSIF NEW."eventType"='network.purchase_policy_configured' OR NEW."aggregateType"='NETWORK_PURCHASE_POLICY' THEN
   SELECT EXISTS(SELECT 1 FROM public.network_purchase_policies p WHERE p.id=NEW."aggregateId" AND p."issuerOrganizationId"=NEW."organizationId" AND p."outboxId"=NEW.id AND NEW."eventType"='network.purchase_policy_configured' AND NEW."aggregateType"='NETWORK_PURCHASE_POLICY') INTO valid;END IF;
 END IF;
 IF valid IS NOT TRUE THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_PURCHASE_EVIDENCE_REQUIRED';END IF;
 RETURN NULL;
END $fn$;
CREATE CONSTRAINT TRIGGER network_purchase_audit_reserved AFTER INSERT ON public.audit_logs_business DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_reserved_evidence();
CREATE CONSTRAINT TRIGGER network_purchase_outbox_reserved AFTER INSERT ON public.outbox_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_reserved_evidence();
ALTER TABLE public.network_purchase_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_purchase_policies FORCE ROW LEVEL SECURITY;
ALTER TABLE public.network_purchase_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_purchase_quotes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.network_purchase_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_purchase_commands FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.network_purchase_policies,public.network_purchase_quotes,public.network_purchase_commands FROM PUBLIC,stuvin_app,stuvin_platform_admin;
GRANT SELECT,INSERT ON public.network_purchase_policies,public.network_purchase_quotes,public.network_purchase_commands TO stuvin_app;
GRANT SELECT (id,"issuerOrganizationId","passId",version,"policyHash",configuration,"registryVersion",currency,"currencyScale","outboxId","createdTransactionId") ON public.network_purchase_policies TO stuvin_platform_admin;
GRANT SELECT (id,"issuerOrganizationId","outboxId","createdTransactionId") ON public.network_purchase_commands TO stuvin_platform_admin;
CREATE POLICY network_purchase_policy_read ON public.network_purchase_policies FOR SELECT TO stuvin_app USING("issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_context('org.settings.read'));
CREATE POLICY network_purchase_policy_insert ON public.network_purchase_policies FOR INSERT TO stuvin_app WITH CHECK("issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND "actorId"=NULLIF(current_setting('app.current_user_id',true),'') AND "sessionId"=NULLIF(current_setting('app.current_session_id',true),'') AND public.stuvin_network_context('org.settings.write'));
CREATE POLICY network_purchase_quote_read ON public.network_purchase_quotes FOR SELECT TO stuvin_app USING("issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND "actorId"=NULLIF(current_setting('app.current_user_id',true),'') AND public.stuvin_network_purchase_parties("buyerCustomerProfileId","beneficiaryCustomerProfileId",false));
CREATE POLICY network_purchase_quote_insert ON public.network_purchase_quotes FOR INSERT TO stuvin_app WITH CHECK("issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND "actorId"=NULLIF(current_setting('app.current_user_id',true),'') AND "sessionId"=NULLIF(current_setting('app.current_session_id',true),'') AND public.stuvin_network_purchase_parties("buyerCustomerProfileId","beneficiaryCustomerProfileId",true));
CREATE POLICY network_purchase_command_read ON public.network_purchase_commands FOR SELECT TO stuvin_app USING("issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND "actorId"=NULLIF(current_setting('app.current_user_id',true),'') AND public.stuvin_network_purchase_parties("buyerCustomerProfileId","beneficiaryCustomerProfileId",false));
CREATE POLICY network_purchase_command_insert ON public.network_purchase_commands FOR INSERT TO stuvin_app WITH CHECK("issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND "actorId"=NULLIF(current_setting('app.current_user_id',true),'') AND "sessionId"=NULLIF(current_setting('app.current_session_id',true),'') AND public.stuvin_network_purchase_parties("buyerCustomerProfileId","beneficiaryCustomerProfileId",true));
DO $block$
DECLARE fn RECORD;
BEGIN
 FOR fn IN SELECT p.oid::regprocedure signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'stuvin_network_purchase_%' LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,stuvin_app,stuvin_platform_admin',fn.signature);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO stuvin_app',fn.signature);
 END LOOP;
END $block$;
GRANT EXECUTE ON FUNCTION public.stuvin_network_purchase_core_immutable(),public.stuvin_network_purchase_attachment_guard(),public.stuvin_network_purchase_outbox_initial(public.outbox_events),public.stuvin_network_purchase_outbox_insert(),public.stuvin_network_purchase_immutable() TO stuvin_platform_admin;
-- No platform INSERT/UPDATE/DELETE is granted on any business table. Owner-reader views use preexisting source-row locking rights only.

-- STUVIN PostgreSQL row-lock privilege only; platform had no profile UPDATE permission before C3.
-- FOR SHARE requires UPDATE on at least one column. A statement guard rejects every platform UPDATE,
-- including zero-row/id=id writes; read locks do not fire UPDATE triggers. Actual app catalog writers remain unchanged.
CREATE FUNCTION public.stuvin_network_purchase_profile_lock_only() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF current_user='stuvin_platform_admin' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='NETWORK_PURCHASE_PROFILE_LOCK_ONLY';END IF;
 RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION public.stuvin_network_purchase_profile_lock_only() FROM PUBLIC,stuvin_app,stuvin_platform_admin;
CREATE TRIGGER network_purchase_profile_lock_only BEFORE UPDATE ON public.appointment_service_profiles FOR EACH STATEMENT EXECUTE FUNCTION public.stuvin_network_purchase_profile_lock_only();
GRANT UPDATE(id) ON public.appointment_service_profiles TO stuvin_platform_admin;


-- STUVIN C3: immutable issuer purchase journal, exact ACLs and typed financial evidence.
-- STUVIN C3 additive installer tail v2. SOURCE ONLY / UNEXECUTED. Run after generic grants in BOTH installer copies.
-- Trusted installation-owner fingerprints are drift checks, not attestation against an owner changing object+comment.
DO $stuvin_c3_apply$
 DECLARE e JSONB:=$expected${"classification":"SOURCE expectations only; not parsed/executed PostgreSQL","candidateSha256":"da27e5cdc3fa7d52b1a5d0e775c3057d643aa0243f4ea2bb0d4fe6ae3223ef8d","sourcePins":{"candidate-v4.sql":"da27e5cdc3fa7d52b1a5d0e775c3057d643aa0243f4ea2bb0d4fe6ae3223ef8d"},"functions":[{"name":"stuvin_network_purchase_actor","signature":"public.stuvin_network_purchase_actor()","returns":"boolean","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"e41e430bdbbf30eb6cbd0d090a62cdb490cf7cc73911dbaa490f9914164839bb","platform":false},{"name":"stuvin_network_purchase_parties","signature":"public.stuvin_network_purchase_parties(text,text,boolean)","returns":"boolean","language":"plpgsql","volatility":"v","strict":false,"argNames":["buyer_id","beneficiary_id","admission"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"7e9073178b35bdbeee78c29afa020079420fccb2164ef934518fe21ded191f72","platform":false},{"name":"stuvin_network_purchase_reader","signature":"public.stuvin_network_purchase_reader()","returns":"boolean","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"2934c98b1a6f718db4d5dee8209a71d88fe124b09160f2526c322fa7ce049da8","platform":false},{"name":"stuvin_network_purchase_fence","signature":"public.stuvin_network_purchase_fence(text,text,text)","returns":"jsonb","language":"plpgsql","volatility":"v","strict":false,"argNames":["token_digest","buyer_id","beneficiary_id"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"85b904013cafa1c326e113e7714d510da00ea5ac682c36136d8375af34db7665","platform":false},{"name":"stuvin_network_purchase_keys","signature":"public.stuvin_network_purchase_keys(jsonb,text[])","returns":"boolean","language":"sql","volatility":"i","strict":false,"argNames":["value","keys"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"3e7fa329f7121413de1094ea6774843b28e3699de81885fa19ad988762f81b67","platform":false},{"name":"stuvin_network_purchase_int","signature":"public.stuvin_network_purchase_int(jsonb,integer,integer)","returns":"boolean","language":"sql","volatility":"i","strict":false,"argNames":["value","minimum","maximum"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"e3877506d71c0b54186d5a839a6d6ffd45dd1eca46908a8e4c2e04043b20efac","platform":false},{"name":"stuvin_network_purchase_amount","signature":"public.stuvin_network_purchase_amount(jsonb,integer)","returns":"boolean","language":"sql","volatility":"i","strict":false,"argNames":["value","scale"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"9bf45d42edb267dab3094aae4f6c8bd33ba318b56f5ec2224e6fddc74b574a35","platform":false},{"name":"stuvin_network_purchase_text","signature":"public.stuvin_network_purchase_text(jsonb,integer,boolean)","returns":"boolean","language":"sql","volatility":"i","strict":false,"argNames":["value","maximum","multiline"],"defaults":1,"defaultExpression":"false","app":true,"bodySha256":"748ebaefa081b577b25e6ac77d56a124be2a3d6969b5fde5916cb37ec0a12956","platform":false},{"name":"stuvin_network_purchase_configuration","signature":"public.stuvin_network_purchase_configuration(public.network_membership_passes,jsonb)","returns":"jsonb","language":"plpgsql","volatility":"v","strict":false,"argNames":["p","value"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"a4fd3655f0a1a582ba9f92b7bc22f7de70f7cdd3b7dad2965003b25d99c86aaf","platform":false},{"name":"stuvin_network_purchase_policy","signature":"public.stuvin_network_purchase_policy(text,text,uuid,integer,jsonb)","returns":"jsonb","language":"plpgsql","volatility":"v","strict":false,"argNames":["pass_id","policy_id","command_key","expected_version","configuration"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"d96ae1139e11547316630d40a2bb1241205601f60307f98889387b89b2d0d800","platform":false},{"name":"stuvin_network_purchase_stamp","signature":"public.stuvin_network_purchase_stamp(timestamp)","returns":"text","language":"sql","volatility":"i","strict":true,"argNames":["value"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"1ca1e36e04d6d1129e337049adf02afe59fdde4e5f1e556f2edcd62cd703ab50","platform":false},{"name":"stuvin_network_purchase_snapshot","signature":"public.stuvin_network_purchase_snapshot(text,jsonb,jsonb,text,text,timestamp,timestamp)","returns":"jsonb","language":"plpgsql","volatility":"v","strict":false,"argNames":["quote_id","source","policy","buyer_id","beneficiary_id","issued","expires"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"1cf137bab923a3d280e7ffd1470c63a625340b19d989f0d45cbe5a2b73c9a075","platform":false},{"name":"stuvin_network_purchase_quote","signature":"public.stuvin_network_purchase_quote(text,text,text,text)","returns":"jsonb","language":"plpgsql","volatility":"v","strict":false,"argNames":["quote_id","token_digest","buyer_id","beneficiary_id"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"af5d12642f2bf512ddcb05f9c961c758d1dfd24b36a79f88d48043440e997045","platform":false},{"name":"stuvin_network_purchase_execute","signature":"public.stuvin_network_purchase_execute(text,uuid,jsonb)","returns":"jsonb","language":"plpgsql","volatility":"v","strict":false,"argNames":["command_id","command_key","intent"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"a271a6e9dee7c168319c074285866677fac0f81eeeb1007685ca266b6252d60e","platform":false},{"name":"stuvin_network_purchase_recovery","signature":"public.stuvin_network_purchase_recovery(uuid)","returns":"jsonb","language":"plpgsql","volatility":"v","strict":false,"argNames":["command_key"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"9fa5ff3e9ecd5d3d6cc3221919a52c42fff2959df58f681e33fccd436f8b9876","platform":false},{"name":"stuvin_network_purchase_immutable","signature":"public.stuvin_network_purchase_immutable()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"cbafb140497b45df917f158e1ecaa18c8a40a56ea6f3962ea696c88879a67c75","platform":true},{"name":"stuvin_network_purchase_guard_policy","signature":"public.stuvin_network_purchase_guard_policy()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"6d596ef884e6498f5c627e3ca33351de0c7388de74e1963b90b41404c3de7392","platform":false},{"name":"stuvin_network_purchase_guard_quote","signature":"public.stuvin_network_purchase_guard_quote()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"f709577cb82241e1e4c36c42a1f68e2f9b7e7ed669abebe0c2973b26dec747a7","platform":false},{"name":"stuvin_network_purchase_guard_command","signature":"public.stuvin_network_purchase_guard_command()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"91e60de5ed4ae53e7eb80ebf9a16f832e1c1483318a98a9981f281199484d2b9","platform":false},{"name":"stuvin_network_purchase_evidence","signature":"public.stuvin_network_purchase_evidence()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"8aef40bb5076ce39ff108a2fa44b585c820fdadc3debc62b385acfd9660aa156","platform":false},{"name":"stuvin_network_purchase_document_evidence","signature":"public.stuvin_network_purchase_document_evidence()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"e0c9242c6e82d97805f401354d04e2c26a42af369065bf3db40e394de22ff882","platform":false},{"name":"stuvin_network_purchase_documents","signature":"public.stuvin_network_purchase_documents(public.network_purchase_commands)","returns":"boolean","language":"plpgsql","volatility":"v","strict":false,"argNames":["c"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"b852efb02731da0122e6f184fa469dea5bac5a86b86cb8edba58a1557aaa9327","platform":false},{"name":"stuvin_network_purchase_outbox_initial","signature":"public.stuvin_network_purchase_outbox_initial(public.outbox_events)","returns":"boolean","language":"sql","volatility":"i","strict":false,"argNames":["e"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"2dfb5c9e60cf2e6f976a4c30dc69d9c42b369142281906961a31edb761e8a326","platform":true},{"name":"stuvin_network_purchase_attachment_guard","signature":"public.stuvin_network_purchase_attachment_guard()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"7b9d6480a9627e030a7f1b4dc1916b9cf937e5d9ce6dae2131c6d9902aeb80aa","platform":true},{"name":"stuvin_network_purchase_core_immutable","signature":"public.stuvin_network_purchase_core_immutable()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"bedc84efd1fbe3127a60179e51f1a78b8d9a271731b3cb611c38f3512882d637","platform":true},{"name":"stuvin_network_purchase_outbox_insert","signature":"public.stuvin_network_purchase_outbox_insert()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"709933b7668270467e4cadea91ab0b67bc21a325aeec3f15a85fab682e075e3b","platform":true},{"name":"stuvin_network_purchase_reserved_evidence","signature":"public.stuvin_network_purchase_reserved_evidence()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"a525e102a16bd0b425a755406548f33e690829e4183045730cd048c0e41bdb6e","platform":false},{"name":"stuvin_network_purchase_profile_lock_only","signature":"public.stuvin_network_purchase_profile_lock_only()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":false,"bodySha256":"50fa12b9394c61283d40b8fd411b28f7faa6ac97b4943de40a3d7d7cd744ab9f","platform":false}],"views":[{"name":"stuvin_network_purchase_source_rows","select":"SELECT l.id AS \"linkId\",l.version AS \"linkVersion\",l.\"passId\",l.\"issuerOrganizationId\",l.\"sourceOrganizationId\",l.\"configId\",l.\"configVersion\",l.\"scopeHash\",\n cfg.\"catalogEvidenceHash\",cfg.binding,p.version AS \"passVersion\",p.name,p.price,p.currency,p.\"validDays\",p.credits,\n EXISTS(SELECT 1 FROM public.stuvin_network_c2_live_links live WHERE live.id=l.id) AS live\n FROM public.network_pass_c2_links l JOIN public.network_pass_c2_configs cfg ON cfg.id=l.\"configId\" AND cfg.\"serviceOrganizationId\"=l.\"sourceOrganizationId\"\n JOIN public.network_membership_passes p ON p.id=l.\"passId\" AND p.\"issuerOrganizationId\"=l.\"issuerOrganizationId\"\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'')\n AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_purchase_reader()","create":"CREATE OR REPLACE VIEW public.stuvin_network_purchase_source_rows WITH (security_barrier=true) AS\n SELECT l.id AS \"linkId\",l.version AS \"linkVersion\",l.\"passId\",l.\"issuerOrganizationId\",l.\"sourceOrganizationId\",l.\"configId\",l.\"configVersion\",l.\"scopeHash\",\n cfg.\"catalogEvidenceHash\",cfg.binding,p.version AS \"passVersion\",p.name,p.price,p.currency,p.\"validDays\",p.credits,\n EXISTS(SELECT 1 FROM public.stuvin_network_c2_live_links live WHERE live.id=l.id) AS live\n FROM public.network_pass_c2_links l JOIN public.network_pass_c2_configs cfg ON cfg.id=l.\"configId\" AND cfg.\"serviceOrganizationId\"=l.\"sourceOrganizationId\"\n JOIN public.network_membership_passes p ON p.id=l.\"passId\" AND p.\"issuerOrganizationId\"=l.\"issuerOrganizationId\"\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'')\n AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_purchase_reader();","sourceSha256":"b6009ff922394034ee0db1ee092b067e730cc767448e9db41e48fb75a901c66c","projection":[["linkId","text"],["linkVersion","integer"],["passId","text"],["issuerOrganizationId","text"],["sourceOrganizationId","text"],["configId","text"],["configVersion","integer"],["scopeHash","character varying(64)"],["catalogEvidenceHash","character varying(64)"],["binding","jsonb"],["passVersion","integer"],["name","text"],["price","numeric(19,4)"],["currency","character varying(3)"],["validDays","integer"],["credits","integer"],["live","boolean"]]},{"name":"stuvin_network_purchase_organization_rows","select":"SELECT o.id,(o.\"deletedAt\" IS NULL) ready\n FROM public.organizations o JOIN public.network_pass_c2_links l ON o.id IN (l.\"issuerOrganizationId\",l.\"sourceOrganizationId\")\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'')\n AND public.stuvin_network_purchase_reader() ORDER BY o.id FOR UPDATE OF o NOWAIT","create":"CREATE OR REPLACE VIEW public.stuvin_network_purchase_organization_rows WITH (security_barrier=true) AS\n SELECT o.id,(o.\"deletedAt\" IS NULL) ready\n FROM public.organizations o JOIN public.network_pass_c2_links l ON o.id IN (l.\"issuerOrganizationId\",l.\"sourceOrganizationId\")\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'')\n AND public.stuvin_network_purchase_reader() ORDER BY o.id FOR UPDATE OF o NOWAIT;","sourceSha256":"e61174ca6f9639c86718854265451a930d6a4c4f58278d05f65c9a36efa62261","projection":[["id","text"],["ready","boolean"]]},{"name":"stuvin_network_purchase_subscription_rows","select":"SELECT s.\"organizationId\",(s.status::TEXT NOT IN ('SUSPENDED','CANCELLED','TRIAL_EXPIRED','ARCHIVED')) ready\n FROM public.platform_subscriptions s JOIN public.network_pass_c2_links l ON s.\"organizationId\" IN (l.\"issuerOrganizationId\",l.\"sourceOrganizationId\")\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'')\n AND public.stuvin_network_purchase_reader() ORDER BY s.\"organizationId\" FOR SHARE OF s NOWAIT","create":"CREATE OR REPLACE VIEW public.stuvin_network_purchase_subscription_rows WITH (security_barrier=true) AS\n SELECT s.\"organizationId\",(s.status::TEXT NOT IN ('SUSPENDED','CANCELLED','TRIAL_EXPIRED','ARCHIVED')) ready\n FROM public.platform_subscriptions s JOIN public.network_pass_c2_links l ON s.\"organizationId\" IN (l.\"issuerOrganizationId\",l.\"sourceOrganizationId\")\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'')\n AND public.stuvin_network_purchase_reader() ORDER BY s.\"organizationId\" FOR SHARE OF s NOWAIT;","sourceSha256":"7662eb05aa038d66b9451060c8e6c389db282e1558145a8f483eabddf32f83b4","projection":[["organizationId","text"],["ready","boolean"]]},{"name":"stuvin_network_purchase_agreement_rows","select":"SELECT a.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_configs cfg ON cfg.id=l.\"configId\" JOIN public.network_pass_agreements a ON a.id=cfg.\"agreementId\"\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'')\n AND public.stuvin_network_purchase_reader() ORDER BY a.id","create":"CREATE OR REPLACE VIEW public.stuvin_network_purchase_agreement_rows WITH (security_barrier=true) AS\n SELECT a.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_configs cfg ON cfg.id=l.\"configId\" JOIN public.network_pass_agreements a ON a.id=cfg.\"agreementId\"\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'')\n AND public.stuvin_network_purchase_reader() ORDER BY a.id;","sourceSha256":"365fb008a78679bca7ea50d39f7ebd7a04374d3bd984f6fd0ec37694112dcb0c","projection":[["id","text"]]},{"name":"stuvin_network_purchase_class_rows","select":"SELECT x.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_targets t ON t.\"configId\"=l.\"configId\"\n JOIN public.class_schedules x ON x.id=t.\"classScheduleId\" AND x.\"organizationId\"=t.\"serviceOrganizationId\"\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'')\n AND public.stuvin_network_purchase_reader() ORDER BY x.id FOR SHARE OF x NOWAIT","create":"CREATE OR REPLACE VIEW public.stuvin_network_purchase_class_rows WITH (security_barrier=true) AS\n SELECT x.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_targets t ON t.\"configId\"=l.\"configId\"\n JOIN public.class_schedules x ON x.id=t.\"classScheduleId\" AND x.\"organizationId\"=t.\"serviceOrganizationId\"\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'')\n AND public.stuvin_network_purchase_reader() ORDER BY x.id FOR SHARE OF x NOWAIT;","sourceSha256":"409d2f2e2a4b5fe9aa35a0d1ca3d4efde8e588a4b8cc53fc0ffa2da59d377b2d","projection":[["id","text"]]},{"name":"stuvin_network_purchase_profile_rows","select":"SELECT x.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_targets t ON t.\"configId\"=l.\"configId\"\n JOIN public.appointment_service_profiles x ON x.id=t.\"serviceProfileId\" AND x.\"organizationId\"=t.\"serviceOrganizationId\"\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'')\n AND public.stuvin_network_purchase_reader() ORDER BY x.id FOR SHARE OF x NOWAIT","create":"CREATE OR REPLACE VIEW public.stuvin_network_purchase_profile_rows WITH (security_barrier=true) AS\n SELECT x.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_targets t ON t.\"configId\"=l.\"configId\"\n JOIN public.appointment_service_profiles x ON x.id=t.\"serviceProfileId\" AND x.\"organizationId\"=t.\"serviceOrganizationId\"\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'')\n AND public.stuvin_network_purchase_reader() ORDER BY x.id FOR SHARE OF x NOWAIT;","sourceSha256":"939693ff3de12a3d74b31599237082a5a73927772e31e5c417610a8d542bafcd","projection":[["id","text"]]},{"name":"stuvin_network_purchase_offering_rows","select":"SELECT x.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_targets t ON t.\"configId\"=l.\"configId\"\n JOIN public.offerings x ON x.id=t.\"offeringId\" AND x.\"organizationId\"=t.\"serviceOrganizationId\"\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'')\n AND public.stuvin_network_purchase_reader() ORDER BY x.id FOR SHARE OF x NOWAIT","create":"CREATE OR REPLACE VIEW public.stuvin_network_purchase_offering_rows WITH (security_barrier=true) AS\n SELECT x.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_targets t ON t.\"configId\"=l.\"configId\"\n JOIN public.offerings x ON x.id=t.\"offeringId\" AND x.\"organizationId\"=t.\"serviceOrganizationId\"\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'')\n AND public.stuvin_network_purchase_reader() ORDER BY x.id FOR SHARE OF x NOWAIT;","sourceSha256":"b7a34323f2671827bc7927b1d3572fae9da25ac3d7f2c5d6c27779785f63fffc","projection":[["id","text"]]},{"name":"stuvin_network_purchase_room_rows","select":"SELECT x.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_targets t ON t.\"configId\"=l.\"configId\" JOIN public.class_schedules cs ON cs.id=t.\"classScheduleId\" AND cs.\"organizationId\"=t.\"serviceOrganizationId\"\n JOIN public.rooms x ON x.id=cs.\"roomId\" AND x.\"organizationId\"=t.\"serviceOrganizationId\"\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'')\n AND public.stuvin_network_purchase_reader() ORDER BY x.id FOR SHARE OF x NOWAIT","create":"CREATE OR REPLACE VIEW public.stuvin_network_purchase_room_rows WITH (security_barrier=true) AS\n SELECT x.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_targets t ON t.\"configId\"=l.\"configId\" JOIN public.class_schedules cs ON cs.id=t.\"classScheduleId\" AND cs.\"organizationId\"=t.\"serviceOrganizationId\"\n JOIN public.rooms x ON x.id=cs.\"roomId\" AND x.\"organizationId\"=t.\"serviceOrganizationId\"\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'')\n AND public.stuvin_network_purchase_reader() ORDER BY x.id FOR SHARE OF x NOWAIT;","sourceSha256":"cdcecd42371a97968d66a6d90617363ea25b017b39d625c06451c343bdf2fcfb","projection":[["id","text"]]},{"name":"stuvin_network_purchase_location_rows","select":"SELECT x.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_targets t ON t.\"configId\"=l.\"configId\" JOIN public.network_pass_c2_target_locations tl ON tl.\"configId\"=t.\"configId\" AND tl.ordinal=t.ordinal\n JOIN public.locations x ON x.id=tl.\"locationId\" AND x.\"organizationId\"=t.\"serviceOrganizationId\"\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'')\n AND public.stuvin_network_purchase_reader() ORDER BY x.id FOR SHARE OF x NOWAIT","create":"CREATE OR REPLACE VIEW public.stuvin_network_purchase_location_rows WITH (security_barrier=true) AS\n SELECT x.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_targets t ON t.\"configId\"=l.\"configId\" JOIN public.network_pass_c2_target_locations tl ON tl.\"configId\"=t.\"configId\" AND tl.ordinal=t.ordinal\n JOIN public.locations x ON x.id=tl.\"locationId\" AND x.\"organizationId\"=t.\"serviceOrganizationId\"\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'')\n AND public.stuvin_network_purchase_reader() ORDER BY x.id FOR SHARE OF x NOWAIT;","sourceSha256":"563191120d5e6c610b5b445721380df7e176d00d7383e7aad231510004c8cecc","projection":[["id","text"]]},{"name":"stuvin_network_purchase_availability_rows","select":"SELECT x.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_targets t ON t.\"configId\"=l.\"configId\" JOIN public.network_pass_c2_target_locations tl ON tl.\"configId\"=t.\"configId\" AND tl.ordinal=t.ordinal\n JOIN public.offering_location_availabilities x ON x.\"offeringId\"=t.\"offeringId\" AND x.\"organizationId\"=t.\"serviceOrganizationId\" AND x.\"locationId\"=tl.\"locationId\"\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'')\n AND public.stuvin_network_purchase_reader() ORDER BY x.id FOR SHARE OF x NOWAIT","create":"CREATE OR REPLACE VIEW public.stuvin_network_purchase_availability_rows WITH (security_barrier=true) AS\n SELECT x.id FROM public.network_pass_c2_links l JOIN public.network_pass_c2_targets t ON t.\"configId\"=l.\"configId\" JOIN public.network_pass_c2_target_locations tl ON tl.\"configId\"=t.\"configId\" AND tl.ordinal=t.ordinal\n JOIN public.offering_location_availabilities x ON x.\"offeringId\"=t.\"offeringId\" AND x.\"organizationId\"=t.\"serviceOrganizationId\" AND x.\"locationId\"=tl.\"locationId\"\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND l.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'')\n AND public.stuvin_network_purchase_reader() ORDER BY x.id FOR SHARE OF x NOWAIT;","sourceSha256":"b93592c1f63c216fd8433d2d0c741e8ce4829eb8056fb5a6a2fd8ada6ab68aaf","projection":[["id","text"]]},{"name":"stuvin_network_purchase_policy_rows","select":"SELECT policy.id,policy.version,policy.\"policyHash\",policy.configuration,policy.\"registryVersion\",policy.currency,policy.\"currencyScale\"\n FROM public.network_purchase_policies policy JOIN public.network_pass_c2_links l ON l.\"passId\"=policy.\"passId\" AND l.\"issuerOrganizationId\"=policy.\"issuerOrganizationId\"\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND policy.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_purchase_reader()","create":"CREATE OR REPLACE VIEW public.stuvin_network_purchase_policy_rows WITH (security_barrier=true) AS\n SELECT policy.id,policy.version,policy.\"policyHash\",policy.configuration,policy.\"registryVersion\",policy.currency,policy.\"currencyScale\"\n FROM public.network_purchase_policies policy JOIN public.network_pass_c2_links l ON l.\"passId\"=policy.\"passId\" AND l.\"issuerOrganizationId\"=policy.\"issuerOrganizationId\"\n WHERE l.\"tokenDigest\"=NULLIF(current_setting('app.network_purchase_digest',true),'') AND policy.\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_purchase_reader();","sourceSha256":"1910c99eb457c8730b5af1381bf3af6def79240b053b7233477c514b747ff06d","projection":[["id","text"],["version","integer"],["policyHash","character varying(64)"],["configuration","jsonb"],["registryVersion","integer"],["currency","character varying(3)"],["currencyScale","integer"]]},{"name":"stuvin_network_purchase_outbox_origins","select":"SELECT p.id,p.\"issuerOrganizationId\",p.\"createdTransactionId\" FROM public.network_purchase_policies p\n WHERE p.\"outboxId\"=NULLIF(current_setting('app.network_purchase_origin_outbox',true),'') AND pg_trigger_depth()>0 AND current_user IN ('stuvin_app','stuvin_platform_admin')\n UNION ALL\n SELECT c.id,c.\"issuerOrganizationId\",c.\"createdTransactionId\" FROM public.network_purchase_commands c\n WHERE c.\"outboxId\"=NULLIF(current_setting('app.network_purchase_origin_outbox',true),'') AND pg_trigger_depth()>0 AND current_user IN ('stuvin_app','stuvin_platform_admin')","create":"CREATE OR REPLACE VIEW public.stuvin_network_purchase_outbox_origins WITH (security_barrier=true) AS\n SELECT p.id,p.\"issuerOrganizationId\",p.\"createdTransactionId\" FROM public.network_purchase_policies p\n WHERE p.\"outboxId\"=NULLIF(current_setting('app.network_purchase_origin_outbox',true),'') AND pg_trigger_depth()>0 AND current_user IN ('stuvin_app','stuvin_platform_admin')\n UNION ALL\n SELECT c.id,c.\"issuerOrganizationId\",c.\"createdTransactionId\" FROM public.network_purchase_commands c\n WHERE c.\"outboxId\"=NULLIF(current_setting('app.network_purchase_origin_outbox',true),'') AND pg_trigger_depth()>0 AND current_user IN ('stuvin_app','stuvin_platform_admin');","sourceSha256":"3d7bf3516bf60b58e4f8c0ade2ba56a1676e894f5ddcf2b53802102fcc526862","projection":[["id","text"],["issuerOrganizationId","text"],["createdTransactionId","text"]]},{"name":"stuvin_network_purchase_attachment_invoice","select":"SELECT i.id,(i.\"pricingSourceType\"='NETWORK_PASS_C3') AS \"isC3\" FROM public.invoices i\n WHERE i.id=NULLIF(current_setting('app.network_purchase_attachment_invoice',true),'')\n AND pg_trigger_depth()>0 AND current_user IN ('stuvin_app','stuvin_platform_admin')","create":"CREATE OR REPLACE VIEW public.stuvin_network_purchase_attachment_invoice WITH (security_barrier=true) AS\n SELECT i.id,(i.\"pricingSourceType\"='NETWORK_PASS_C3') AS \"isC3\" FROM public.invoices i\n WHERE i.id=NULLIF(current_setting('app.network_purchase_attachment_invoice',true),'')\n AND pg_trigger_depth()>0 AND current_user IN ('stuvin_app','stuvin_platform_admin');","sourceSha256":"c1dac3e11ecc0ffca3cb55351403364d9d700ce8f4cac8bb17e60bdb59746e78","projection":[["id","text"],["isC3","boolean"]]}],"policies":[{"name":"network_purchase_policy_read","table":"network_purchase_policies","command":"r","create":"CREATE POLICY network_purchase_policy_read ON public.network_purchase_policies FOR SELECT TO stuvin_app USING(\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_context('org.settings.read'));","sourceSha256":"91965fd879c6b7b59abe28ddc417c25cde585a62dea8771fb9244a2482abc713"},{"name":"network_purchase_policy_insert","table":"network_purchase_policies","command":"a","create":"CREATE POLICY network_purchase_policy_insert ON public.network_purchase_policies FOR INSERT TO stuvin_app WITH CHECK(\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'') AND \"actorId\"=NULLIF(current_setting('app.current_user_id',true),'') AND \"sessionId\"=NULLIF(current_setting('app.current_session_id',true),'') AND public.stuvin_network_context('org.settings.write'));","sourceSha256":"094ecc930a6fbc3ab87ef4a43a846286a0f10a01ac739b16c5679826e1d2c7e2"},{"name":"network_purchase_quote_read","table":"network_purchase_quotes","command":"r","create":"CREATE POLICY network_purchase_quote_read ON public.network_purchase_quotes FOR SELECT TO stuvin_app USING(\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'') AND \"actorId\"=NULLIF(current_setting('app.current_user_id',true),'') AND public.stuvin_network_purchase_parties(\"buyerCustomerProfileId\",\"beneficiaryCustomerProfileId\",false));","sourceSha256":"c57aeb19b4ab79a876db3338bfa8c456591fcd71305a2661b6c0329977b48c13"},{"name":"network_purchase_quote_insert","table":"network_purchase_quotes","command":"a","create":"CREATE POLICY network_purchase_quote_insert ON public.network_purchase_quotes FOR INSERT TO stuvin_app WITH CHECK(\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'') AND \"actorId\"=NULLIF(current_setting('app.current_user_id',true),'') AND \"sessionId\"=NULLIF(current_setting('app.current_session_id',true),'') AND public.stuvin_network_purchase_parties(\"buyerCustomerProfileId\",\"beneficiaryCustomerProfileId\",true));","sourceSha256":"60216531b102f84a2b1bcb9c628e2b2f6bc365de59d44f068c8db634a228d853"},{"name":"network_purchase_command_read","table":"network_purchase_commands","command":"r","create":"CREATE POLICY network_purchase_command_read ON public.network_purchase_commands FOR SELECT TO stuvin_app USING(\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'') AND \"actorId\"=NULLIF(current_setting('app.current_user_id',true),'') AND public.stuvin_network_purchase_parties(\"buyerCustomerProfileId\",\"beneficiaryCustomerProfileId\",false));","sourceSha256":"a054ca370f0fe3d9ff3f65420a5d0ba1fd21839a32432eb4790ed3c99c410e97"},{"name":"network_purchase_command_insert","table":"network_purchase_commands","command":"a","create":"CREATE POLICY network_purchase_command_insert ON public.network_purchase_commands FOR INSERT TO stuvin_app WITH CHECK(\"issuerOrganizationId\"=NULLIF(current_setting('app.current_organization_id',true),'') AND \"actorId\"=NULLIF(current_setting('app.current_user_id',true),'') AND \"sessionId\"=NULLIF(current_setting('app.current_session_id',true),'') AND public.stuvin_network_purchase_parties(\"buyerCustomerProfileId\",\"beneficiaryCustomerProfileId\",true));","sourceSha256":"b725c429364a658e5b72869aee461084d1332f32c74e4b09fd2082bb75cc5e61"}],"triggers":[{"name":"network_purchase_currency_immutable","table":"network_purchase_currency_scales","function":"public.stuvin_network_purchase_immutable()","type":31,"deferrable":false,"constraint":false,"create":"CREATE TRIGGER network_purchase_currency_immutable BEFORE INSERT OR UPDATE OR DELETE ON public.network_purchase_currency_scales FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_immutable();"},{"name":"network_purchase_policy_immutable","table":"network_purchase_policies","function":"public.stuvin_network_purchase_immutable()","type":27,"deferrable":false,"constraint":false,"create":"CREATE TRIGGER network_purchase_policy_immutable BEFORE UPDATE OR DELETE ON public.network_purchase_policies FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_immutable();"},{"name":"network_purchase_quote_immutable","table":"network_purchase_quotes","function":"public.stuvin_network_purchase_immutable()","type":27,"deferrable":false,"constraint":false,"create":"CREATE TRIGGER network_purchase_quote_immutable BEFORE UPDATE OR DELETE ON public.network_purchase_quotes FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_immutable();"},{"name":"network_purchase_command_immutable","table":"network_purchase_commands","function":"public.stuvin_network_purchase_immutable()","type":27,"deferrable":false,"constraint":false,"create":"CREATE TRIGGER network_purchase_command_immutable BEFORE UPDATE OR DELETE ON public.network_purchase_commands FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_immutable();"},{"name":"network_purchase_policy_guard","table":"network_purchase_policies","function":"public.stuvin_network_purchase_guard_policy()","type":7,"deferrable":false,"constraint":false,"create":"CREATE TRIGGER network_purchase_policy_guard BEFORE INSERT ON public.network_purchase_policies FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_guard_policy();"},{"name":"network_purchase_quote_guard","table":"network_purchase_quotes","function":"public.stuvin_network_purchase_guard_quote()","type":7,"deferrable":false,"constraint":false,"create":"CREATE TRIGGER network_purchase_quote_guard BEFORE INSERT ON public.network_purchase_quotes FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_guard_quote();"},{"name":"network_purchase_command_guard","table":"network_purchase_commands","function":"public.stuvin_network_purchase_guard_command()","type":7,"deferrable":false,"constraint":false,"create":"CREATE TRIGGER network_purchase_command_guard BEFORE INSERT ON public.network_purchase_commands FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_guard_command();"},{"name":"network_purchase_policy_evidence","table":"network_purchase_policies","function":"public.stuvin_network_purchase_evidence()","type":5,"deferrable":true,"constraint":true,"create":"CREATE CONSTRAINT TRIGGER network_purchase_policy_evidence AFTER INSERT ON public.network_purchase_policies DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_evidence();"},{"name":"network_purchase_command_evidence","table":"network_purchase_commands","function":"public.stuvin_network_purchase_evidence()","type":5,"deferrable":true,"constraint":true,"create":"CREATE CONSTRAINT TRIGGER network_purchase_command_evidence AFTER INSERT ON public.network_purchase_commands DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_evidence();"},{"name":"network_purchase_invoice_evidence","table":"invoices","function":"public.stuvin_network_purchase_document_evidence()","type":5,"deferrable":true,"constraint":true,"create":"CREATE CONSTRAINT TRIGGER network_purchase_invoice_evidence AFTER INSERT ON public.invoices DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_document_evidence();"},{"name":"network_purchase_checkout_evidence","table":"online_checkout_sessions","function":"public.stuvin_network_purchase_document_evidence()","type":5,"deferrable":true,"constraint":true,"create":"CREATE CONSTRAINT TRIGGER network_purchase_checkout_evidence AFTER INSERT ON public.online_checkout_sessions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_document_evidence();"},{"name":"network_purchase_payment_attachment","table":"payments","function":"public.stuvin_network_purchase_attachment_guard()","type":23,"deferrable":false,"constraint":false,"create":"CREATE TRIGGER network_purchase_payment_attachment BEFORE INSERT OR UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_attachment_guard();"},{"name":"network_purchase_transaction_attachment","table":"payment_transactions","function":"public.stuvin_network_purchase_attachment_guard()","type":23,"deferrable":false,"constraint":false,"create":"CREATE TRIGGER network_purchase_transaction_attachment BEFORE INSERT OR UPDATE ON public.payment_transactions FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_attachment_guard();"},{"name":"network_purchase_entitlement_attachment","table":"entitlements","function":"public.stuvin_network_purchase_attachment_guard()","type":23,"deferrable":false,"constraint":false,"create":"CREATE TRIGGER network_purchase_entitlement_attachment BEFORE INSERT OR UPDATE ON public.entitlements FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_attachment_guard();"},{"name":"zzzz_network_purchase_payment_attachment_after","table":"payments","function":"public.stuvin_network_purchase_attachment_guard()","type":21,"deferrable":false,"constraint":false,"create":"CREATE TRIGGER zzzz_network_purchase_payment_attachment_after AFTER INSERT OR UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_attachment_guard();"},{"name":"zzzz_network_purchase_transaction_attachment_after","table":"payment_transactions","function":"public.stuvin_network_purchase_attachment_guard()","type":21,"deferrable":false,"constraint":false,"create":"CREATE TRIGGER zzzz_network_purchase_transaction_attachment_after AFTER INSERT OR UPDATE ON public.payment_transactions FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_attachment_guard();"},{"name":"zzzz_network_purchase_entitlement_attachment_after","table":"entitlements","function":"public.stuvin_network_purchase_attachment_guard()","type":21,"deferrable":false,"constraint":false,"create":"CREATE TRIGGER zzzz_network_purchase_entitlement_attachment_after AFTER INSERT OR UPDATE ON public.entitlements FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_attachment_guard();"},{"name":"network_purchase_invoice_core","table":"invoices","function":"public.stuvin_network_purchase_core_immutable()","type":27,"deferrable":false,"constraint":false,"create":"CREATE TRIGGER network_purchase_invoice_core BEFORE UPDATE OR DELETE ON public.invoices FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_core_immutable();"},{"name":"network_purchase_checkout_core","table":"online_checkout_sessions","function":"public.stuvin_network_purchase_core_immutable()","type":27,"deferrable":false,"constraint":false,"create":"CREATE TRIGGER network_purchase_checkout_core BEFORE UPDATE OR DELETE ON public.online_checkout_sessions FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_core_immutable();"},{"name":"network_purchase_audit_core","table":"audit_logs_business","function":"public.stuvin_network_purchase_core_immutable()","type":27,"deferrable":false,"constraint":false,"create":"CREATE TRIGGER network_purchase_audit_core BEFORE UPDATE OR DELETE ON public.audit_logs_business FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_core_immutable();"},{"name":"network_purchase_outbox_core","table":"outbox_events","function":"public.stuvin_network_purchase_core_immutable()","type":27,"deferrable":false,"constraint":false,"create":"CREATE TRIGGER network_purchase_outbox_core BEFORE UPDATE OR DELETE ON public.outbox_events FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_core_immutable();"},{"name":"network_purchase_outbox_initial","table":"outbox_events","function":"public.stuvin_network_purchase_outbox_insert()","type":7,"deferrable":false,"constraint":false,"create":"CREATE TRIGGER network_purchase_outbox_initial BEFORE INSERT ON public.outbox_events FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_outbox_insert();"},{"name":"network_purchase_audit_reserved","table":"audit_logs_business","function":"public.stuvin_network_purchase_reserved_evidence()","type":5,"deferrable":true,"constraint":true,"create":"CREATE CONSTRAINT TRIGGER network_purchase_audit_reserved AFTER INSERT ON public.audit_logs_business DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_reserved_evidence();"},{"name":"network_purchase_outbox_reserved","table":"outbox_events","function":"public.stuvin_network_purchase_reserved_evidence()","type":5,"deferrable":true,"constraint":true,"create":"CREATE CONSTRAINT TRIGGER network_purchase_outbox_reserved AFTER INSERT ON public.outbox_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_network_purchase_reserved_evidence();"},{"name":"network_purchase_profile_lock_only","table":"appointment_service_profiles","function":"public.stuvin_network_purchase_profile_lock_only()","type":18,"deferrable":false,"constraint":false,"create":"CREATE TRIGGER network_purchase_profile_lock_only BEFORE UPDATE ON public.appointment_service_profiles FOR EACH STATEMENT EXECUTE FUNCTION public.stuvin_network_purchase_profile_lock_only();"}],"tables":[{"name":"network_purchase_currency_scales","columns":[{"name":"version","type":"integer","notNull":true,"default":null},{"name":"code","type":"character varying(3)","notNull":true,"default":null},{"name":"scale","type":"integer","notNull":true,"default":null}],"foreignKeys":[],"unique":[{"kind":"p","columns":["version","code"]},{"kind":"u","columns":["version","code","scale"]}],"checkCount":2},{"name":"network_purchase_policies","columns":[{"name":"id","type":"text","notNull":true,"default":null},{"name":"issuerOrganizationId","type":"text","notNull":true,"default":null},{"name":"passId","type":"text","notNull":true,"default":null},{"name":"passVersion","type":"integer","notNull":true,"default":null},{"name":"version","type":"integer","notNull":true,"default":null},{"name":"actorId","type":"text","notNull":true,"default":null},{"name":"sessionId","type":"text","notNull":true,"default":null},{"name":"commandKey","type":"uuid","notNull":true,"default":null},{"name":"createdTransactionId","type":"text","notNull":true,"default":null},{"name":"expectedVersion","type":"integer","notNull":true,"default":null},{"name":"registryVersion","type":"integer","notNull":true,"default":"1"},{"name":"currency","type":"character varying(3)","notNull":true,"default":null},{"name":"currencyScale","type":"integer","notNull":true,"default":null},{"name":"configuration","type":"jsonb","notNull":true,"default":null},{"name":"policyHash","type":"character varying(64)","notNull":true,"default":null},{"name":"intentHash","type":"character varying(64)","notNull":true,"default":null},{"name":"auditId","type":"text","notNull":true,"default":null},{"name":"outboxId","type":"text","notNull":true,"default":null},{"name":"recordedAt","type":"timestamp(3) without time zone","notNull":true,"default":null}],"foreignKeys":[{"columns":["issuerOrganizationId"],"target":"organizations","targetColumns":["id"],"deferred":false},{"columns":["actorId"],"target":"users","targetColumns":["id"],"deferred":false},{"columns":["passId","issuerOrganizationId"],"target":"network_membership_passes","targetColumns":["id","issuerOrganizationId"],"deferred":false},{"columns":["registryVersion","currency","currencyScale"],"target":"network_purchase_currency_scales","targetColumns":["version","code","scale"],"deferred":false},{"columns":["auditId","issuerOrganizationId"],"target":"audit_logs_business","targetColumns":["id","organizationId"],"deferred":true},{"columns":["outboxId","issuerOrganizationId"],"target":"outbox_events","targetColumns":["id","organizationId"],"deferred":true}],"unique":[{"kind":"p","columns":["id"]},{"kind":"u","columns":["auditId"]},{"kind":"u","columns":["outboxId"]},{"kind":"u","columns":["auditId","issuerOrganizationId"]},{"kind":"u","columns":["outboxId","issuerOrganizationId"]},{"kind":"u","columns":["issuerOrganizationId","commandKey"]},{"kind":"u","columns":["passId","issuerOrganizationId","version"]},{"kind":"u","columns":["id","issuerOrganizationId","passId","version","policyHash"]}],"checkCount":7},{"name":"network_purchase_quotes","columns":[{"name":"id","type":"text","notNull":true,"default":null},{"name":"issuerOrganizationId","type":"text","notNull":true,"default":null},{"name":"actorId","type":"text","notNull":true,"default":null},{"name":"sessionId","type":"text","notNull":true,"default":null},{"name":"buyerCustomerProfileId","type":"text","notNull":true,"default":null},{"name":"beneficiaryCustomerProfileId","type":"text","notNull":true,"default":null},{"name":"passId","type":"text","notNull":true,"default":null},{"name":"passVersion","type":"integer","notNull":true,"default":null},{"name":"sourceOrganizationId","type":"text","notNull":true,"default":null},{"name":"tokenDigest","type":"character varying(64)","notNull":true,"default":null},{"name":"linkId","type":"text","notNull":true,"default":null},{"name":"linkVersion","type":"integer","notNull":true,"default":null},{"name":"configId","type":"text","notNull":true,"default":null},{"name":"configVersion","type":"integer","notNull":true,"default":null},{"name":"scopeHash","type":"character varying(64)","notNull":true,"default":null},{"name":"policyId","type":"text","notNull":true,"default":null},{"name":"policyVersion","type":"integer","notNull":true,"default":null},{"name":"policyHash","type":"character varying(64)","notNull":true,"default":null},{"name":"snapshot","type":"jsonb","notNull":true,"default":null},{"name":"quoteHash","type":"character varying(64)","notNull":true,"default":null},{"name":"issuedAt","type":"timestamp(3) without time zone","notNull":true,"default":null},{"name":"expiresAt","type":"timestamp(3) without time zone","notNull":true,"default":null}],"foreignKeys":[{"columns":["issuerOrganizationId"],"target":"organizations","targetColumns":["id"],"deferred":false},{"columns":["actorId"],"target":"users","targetColumns":["id"],"deferred":false},{"columns":["sourceOrganizationId"],"target":"organizations","targetColumns":["id"],"deferred":false},{"columns":["buyerCustomerProfileId","issuerOrganizationId"],"target":"customer_profiles","targetColumns":["id","organizationId"],"deferred":false},{"columns":["beneficiaryCustomerProfileId","issuerOrganizationId"],"target":"customer_profiles","targetColumns":["id","organizationId"],"deferred":false},{"columns":["passId","issuerOrganizationId"],"target":"network_membership_passes","targetColumns":["id","issuerOrganizationId"],"deferred":false},{"columns":["policyId","issuerOrganizationId","passId","policyVersion","policyHash"],"target":"network_purchase_policies","targetColumns":["id","issuerOrganizationId","passId","version","policyHash"],"deferred":false},{"columns":["linkId","issuerOrganizationId","passId","sourceOrganizationId","linkVersion","configId","configVersion","scopeHash","tokenDigest"],"target":"network_pass_c2_links","targetColumns":["id","issuerOrganizationId","passId","sourceOrganizationId","version","configId","configVersion","scopeHash","tokenDigest"],"deferred":false},{"columns":["configId","sourceOrganizationId","configVersion","scopeHash"],"target":"network_pass_c2_configs","targetColumns":["id","serviceOrganizationId","version","scopeHash"],"deferred":false}],"unique":[{"kind":"p","columns":["id"]},{"kind":"u","columns":["id","issuerOrganizationId","actorId"]},{"kind":"u","columns":["id","issuerOrganizationId","actorId","quoteHash","buyerCustomerProfileId","beneficiaryCustomerProfileId"]}],"checkCount":10},{"name":"network_purchase_commands","columns":[{"name":"id","type":"text","notNull":true,"default":null},{"name":"issuerOrganizationId","type":"text","notNull":true,"default":null},{"name":"actorId","type":"text","notNull":true,"default":null},{"name":"sessionId","type":"text","notNull":true,"default":null},{"name":"commandKey","type":"uuid","notNull":true,"default":null},{"name":"createdTransactionId","type":"text","notNull":true,"default":null},{"name":"intent","type":"jsonb","notNull":true,"default":null},{"name":"intentHash","type":"character varying(64)","notNull":true,"default":null},{"name":"quoteId","type":"text","notNull":true,"default":null},{"name":"quoteHash","type":"character varying(64)","notNull":true,"default":null},{"name":"buyerCustomerProfileId","type":"text","notNull":true,"default":null},{"name":"beneficiaryCustomerProfileId","type":"text","notNull":true,"default":null},{"name":"invoiceId","type":"text","notNull":true,"default":null},{"name":"checkoutSessionId","type":"text","notNull":true,"default":null},{"name":"auditId","type":"text","notNull":true,"default":null},{"name":"outboxId","type":"text","notNull":true,"default":null},{"name":"result","type":"jsonb","notNull":true,"default":null},{"name":"recordedAt","type":"timestamp(3) without time zone","notNull":true,"default":null}],"foreignKeys":[{"columns":["issuerOrganizationId"],"target":"organizations","targetColumns":["id"],"deferred":false},{"columns":["actorId"],"target":"users","targetColumns":["id"],"deferred":false},{"columns":["quoteId","issuerOrganizationId","actorId","quoteHash","buyerCustomerProfileId","beneficiaryCustomerProfileId"],"target":"network_purchase_quotes","targetColumns":["id","issuerOrganizationId","actorId","quoteHash","buyerCustomerProfileId","beneficiaryCustomerProfileId"],"deferred":false},{"columns":["buyerCustomerProfileId","issuerOrganizationId"],"target":"customer_profiles","targetColumns":["id","organizationId"],"deferred":false},{"columns":["beneficiaryCustomerProfileId","issuerOrganizationId"],"target":"customer_profiles","targetColumns":["id","organizationId"],"deferred":false},{"columns":["invoiceId","issuerOrganizationId","buyerCustomerProfileId"],"target":"invoices","targetColumns":["id","organizationId","customerProfileId"],"deferred":false},{"columns":["checkoutSessionId","issuerOrganizationId","actorId","buyerCustomerProfileId","invoiceId"],"target":"online_checkout_sessions","targetColumns":["id","organizationId","userId","customerProfileId","invoiceId"],"deferred":false},{"columns":["auditId","issuerOrganizationId"],"target":"audit_logs_business","targetColumns":["id","organizationId"],"deferred":true},{"columns":["outboxId","issuerOrganizationId"],"target":"outbox_events","targetColumns":["id","organizationId"],"deferred":true}],"unique":[{"kind":"p","columns":["id"]},{"kind":"u","columns":["quoteId"]},{"kind":"u","columns":["invoiceId"]},{"kind":"u","columns":["checkoutSessionId"]},{"kind":"u","columns":["auditId"]},{"kind":"u","columns":["outboxId"]},{"kind":"u","columns":["quoteId","issuerOrganizationId","actorId","quoteHash","buyerCustomerProfileId","beneficiaryCustomerProfileId"]},{"kind":"u","columns":["invoiceId","issuerOrganizationId","buyerCustomerProfileId"]},{"kind":"u","columns":["checkoutSessionId","issuerOrganizationId","actorId","buyerCustomerProfileId","invoiceId"]},{"kind":"u","columns":["auditId","issuerOrganizationId"]},{"kind":"u","columns":["outboxId","issuerOrganizationId"]},{"kind":"u","columns":["issuerOrganizationId","actorId","commandKey"]},{"kind":"u","columns":["id","issuerOrganizationId"]}],"checkCount":4}],"indexes":[{"name":"network_purchase_invoice_buyer_key","table":"invoices","unique":true,"columns":["id","organizationId","customerProfileId"]},{"name":"network_purchase_checkout_party_key","table":"online_checkout_sessions","unique":true,"columns":["id","organizationId","userId","customerProfileId","invoiceId"]},{"name":"network_purchase_link_binding_key","table":"network_pass_c2_links","unique":true,"columns":["id","issuerOrganizationId","passId","sourceOrganizationId","version","configId","configVersion","scopeHash","tokenDigest"]},{"name":"network_purchase_audit_tenant_key","table":"audit_logs_business","unique":true,"columns":["id","organizationId"]},{"name":"network_purchase_outbox_tenant_key","table":"outbox_events","unique":true,"columns":["id","organizationId"]},{"name":"network_purchase_quote_actor_history","table":"network_purchase_quotes","unique":false,"columns":["issuerOrganizationId","actorId","issuedAt","id"]},{"name":"network_purchase_command_actor_history","table":"network_purchase_commands","unique":false,"columns":["issuerOrganizationId","actorId","recordedAt","id"]}],"platformColumnGrants":{"network_purchase_policies":["id","issuerOrganizationId","passId","version","policyHash","configuration","registryVersion","currency","currencyScale","outboxId","createdTransactionId"],"network_purchase_commands":["id","issuerOrganizationId","outboxId","createdTransactionId"]},"currencyCanonicalSha256":"3f6a5542d5137fde3e43ea89fe9931507cf36f580b08006987367989180cd11b"}$expected$::JSONB; x JSONB; y JSONB; obj OID; oid_n OID; n INTEGER; tab TEXT; cols TEXT; role_name TEXT; rr RECORD; fingerprint TEXT; old_path TEXT:=current_setting('search_path'); seen INTEGER:=0;
BEGIN
 PERFORM set_config('search_path','pg_catalog',true);
 SELECT count(*) INTO n FROM jsonb_array_elements(e->'tables') t WHERE to_regclass('public.'||(t->>'name')) IS NOT NULL;
 IF n=0 AND NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname='public' AND starts_with(p.proname,'stuvin_network_purchase_')) AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='public' AND starts_with(c.relname,'stuvin_network_purchase_')) THEN PERFORM set_config('search_path',old_path,true);RETURN;END IF;
 IF n<>4 THEN RAISE EXCEPTION 'STUVIN_C3_PARTIAL_INSTALL';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='stuvin_app' AND NOT rolsuper AND NOT rolbypassrls) OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='stuvin_platform_admin' AND NOT rolsuper AND rolbypassrls) THEN RAISE EXCEPTION 'STUVIN_C3_ROLE_MODEL';END IF;
 -- Exact body pins bind every function, including trigger fences and fixed UTC timestamp INSERTs.
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname='public' AND starts_with(p.proname,'stuvin_network_purchase_'))<>jsonb_array_length(e->'functions') THEN RAISE EXCEPTION 'STUVIN_C3_FUNCTION_SET';END IF;
 FOR x IN SELECT value FROM jsonb_array_elements(e->'functions') LOOP
  obj:=to_regprocedure(x->>'signature');
  IF obj IS NULL OR NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang WHERE p.oid=obj AND p.prokind='f' AND NOT p.prosecdef AND NOT p.proleakproof AND NOT p.proretset AND p.proparallel='u' AND p.proowner NOT IN ('stuvin_app'::regrole,'stuvin_platform_admin'::regrole) AND p.proconfig=ARRAY['search_path=pg_catalog']::TEXT[] AND l.lanname=x->>'language' AND p.provolatile=(x->>'volatility')::"char" AND p.proisstrict=(x->>'strict')::BOOLEAN AND p.prorettype=to_regtype(x->>'returns') AND p.pronargdefaults=(x->>'defaults')::INTEGER AND pg_get_expr(p.proargdefaults,0) IS NOT DISTINCT FROM x->>'defaultExpression' AND to_jsonb(COALESCE(p.proargnames,ARRAY[]::TEXT[]))=x->'argNames' AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=x->>'bodySha256') THEN RAISE EXCEPTION 'STUVIN_C3_FUNCTION_DRIFT: %',x->>'signature';END IF;
 END LOOP;
 IF current_setting('transaction_read_only')='on' THEN RAISE EXCEPTION 'STUVIN_C3_INSTALLER_REQUIRES_READ_WRITE';END IF;
 FOR x IN SELECT value FROM jsonb_array_elements(e->'tables') LOOP
  tab:=x->>'name';obj:=to_regclass('public.'||tab);
  IF (SELECT relowner IN ('stuvin_app'::regrole,'stuvin_platform_admin'::regrole) FROM pg_class WHERE oid=obj) THEN RAISE EXCEPTION 'STUVIN_C3_TABLE_OWNER';END IF;
  SELECT string_agg(quote_ident(attname),',' ORDER BY attnum) INTO cols FROM pg_attribute WHERE attrelid=obj AND attnum>0 AND NOT attisdropped;
  FOR rr IN SELECT DISTINCT g FROM (SELECT 0::OID g UNION SELECT 'stuvin_app'::regrole::OID UNION SELECT 'stuvin_platform_admin'::regrole::OID UNION SELECT a.grantee FROM pg_class c CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a WHERE c.oid=obj UNION SELECT a.grantee FROM pg_attribute c CROSS JOIN LATERAL aclexplode(c.attacl) a WHERE c.attrelid=obj AND c.attnum>0 AND NOT c.attisdropped) grants WHERE g<>(SELECT relowner FROM pg_class WHERE oid=obj) LOOP
   role_name:=CASE WHEN rr.g=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(rr.g)) END;
   EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM %s CASCADE',tab,role_name);
   EXECUTE format('REVOKE SELECT (%s),INSERT (%s),UPDATE (%s),REFERENCES (%s) ON TABLE public.%I FROM %s CASCADE',cols,cols,cols,cols,tab,role_name);
  END LOOP;
  FOR rr IN SELECT polname FROM pg_policy WHERE polrelid=obj LOOP EXECUTE format('DROP POLICY %I ON public.%I',rr.polname,tab);END LOOP;
  IF tab='network_purchase_currency_scales' THEN
   EXECUTE format('ALTER TABLE public.%I NO FORCE ROW LEVEL SECURITY',tab);EXECUTE format('ALTER TABLE public.%I DISABLE ROW LEVEL SECURITY',tab);EXECUTE format('GRANT SELECT ON public.%I TO stuvin_app,stuvin_platform_admin',tab);
  ELSE
   EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tab);EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',tab);EXECUTE format('GRANT SELECT,INSERT ON public.%I TO stuvin_app',tab);
   IF e->'platformColumnGrants' ? tab THEN SELECT string_agg(quote_ident(value),',') INTO cols FROM jsonb_array_elements_text(e->'platformColumnGrants'->tab);EXECUTE format('GRANT SELECT (%s) ON public.%I TO stuvin_platform_admin',cols,tab);END IF;
  END IF;
 END LOOP;
 FOR x IN SELECT value FROM jsonb_array_elements(e->'policies') LOOP
  EXECUTE x->>'create';
  SELECT encode(sha256(convert_to(jsonb_build_array(polcmd,polpermissive,polroles,pg_get_expr(polqual,polrelid),pg_get_expr(polwithcheck,polrelid))::TEXT,'UTF8')),'hex') INTO fingerprint FROM pg_policy WHERE polrelid=to_regclass('public.'||(x->>'table')) AND polname=x->>'name';
  EXECUTE format('COMMENT ON POLICY %I ON public.%I IS %L',x->>'name',x->>'table','STUVIN_C3_V2:'||(x->>'sourceSha256')||':'||fingerprint);
 END LOOP;
 FOR x IN SELECT value FROM jsonb_array_elements(e->'views') LOOP
  EXECUTE x->>'create';tab:=x->>'name';obj:=to_regclass('public.'||tab);
  EXECUTE format('ALTER VIEW public.%I OWNER TO stuvin_platform_admin',tab);
  -- Restore every reloption, including security_invoker=false, rather than preserving an unsafe override.
  FOR rr IN SELECT split_part(v,'=',1) name FROM pg_class c CROSS JOIN LATERAL unnest(c.reloptions) v WHERE c.oid=obj LOOP EXECUTE format('ALTER VIEW public.%I RESET (%I)',tab,rr.name);END LOOP;
  EXECUTE format('ALTER VIEW public.%I SET (security_barrier=true)',tab);
  SELECT string_agg(quote_ident(attname),',' ORDER BY attnum) INTO cols FROM pg_attribute WHERE attrelid=obj AND attnum>0 AND NOT attisdropped;
  FOR rr IN SELECT DISTINCT g FROM (SELECT 0::OID g UNION SELECT 'stuvin_app'::regrole::OID UNION SELECT 'stuvin_platform_admin'::regrole::OID UNION SELECT a.grantee FROM pg_class c CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a WHERE c.oid=obj UNION SELECT a.grantee FROM pg_attribute c CROSS JOIN LATERAL aclexplode(c.attacl) a WHERE c.attrelid=obj AND c.attnum>0 AND NOT c.attisdropped) grants WHERE g<>(SELECT relowner FROM pg_class WHERE oid=obj) LOOP
   role_name:=CASE WHEN rr.g=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(rr.g)) END;
   EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM %s CASCADE',tab,role_name);
   EXECUTE format('REVOKE SELECT (%s),INSERT (%s),UPDATE (%s),REFERENCES (%s) ON TABLE public.%I FROM %s CASCADE',cols,cols,cols,cols,tab,role_name);
  END LOOP;
  EXECUTE format('GRANT SELECT ON public.%I TO stuvin_app',tab);
  fingerprint:=encode(sha256(convert_to(pg_get_viewdef(obj,false),'UTF8')),'hex');
  EXECUTE format('COMMENT ON VIEW public.%I IS %L',tab,'STUVIN_C3_V2:'||(x->>'sourceSha256')||':'||fingerprint);
 END LOOP;
 FOR x IN SELECT value FROM jsonb_array_elements(e->'functions') LOOP
  obj:=to_regprocedure(x->>'signature');
  FOR rr IN SELECT DISTINCT a.grantee g FROM pg_proc p CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=obj AND a.grantee<>p.proowner UNION SELECT 0::OID UNION SELECT 'stuvin_app'::regrole::OID UNION SELECT 'stuvin_platform_admin'::regrole::OID LOOP
   role_name:=CASE WHEN rr.g=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(rr.g)) END;EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s CASCADE',obj::regprocedure,role_name);
  END LOOP;
  IF (x->>'app')::BOOLEAN THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO stuvin_app',obj::regprocedure);END IF;
  IF (x->>'platform')::BOOLEAN THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO stuvin_platform_admin',obj::regprocedure);END IF;
 END LOOP;
 -- Narrow profile lock prerequisite: only id UPDATE is needed for FOR SHARE; the statement trigger rejects every platform UPDATE.
 REVOKE UPDATE ON public.appointment_service_profiles FROM stuvin_platform_admin CASCADE;
 SELECT string_agg(quote_ident(attname),',' ORDER BY attnum) INTO cols FROM pg_attribute WHERE attrelid='public.appointment_service_profiles'::regclass AND attnum>0 AND NOT attisdropped;
 EXECUTE format('REVOKE UPDATE (%s) ON public.appointment_service_profiles FROM stuvin_platform_admin CASCADE',cols);
 GRANT UPDATE(id) ON public.appointment_service_profiles TO stuvin_platform_admin;
 -- Restore only named C3 triggers; preserve unrelated finance triggers.
 FOR x IN SELECT value FROM jsonb_array_elements(e->'triggers') LOOP EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I',x->>'name',x->>'table');EXECUTE x->>'create';END LOOP;
 PERFORM set_config('search_path',old_path,true);
EXCEPTION WHEN OTHERS THEN PERFORM set_config('search_path',old_path,true);RAISE;
END $stuvin_c3_apply$;

-- STUVIN C3 read-only verifier tail v2. SOURCE ONLY / UNEXECUTED.
-- Catalog/registry SELECT + session-local search_path only; supports SET TRANSACTION READ ONLY.
-- Installer COMMENT fingerprints trust the installation owner; they cannot attest against an owner editing object+comment.
DO $stuvin_c3_verify$
 DECLARE e JSONB:=$expected${"classification":"SOURCE expectations only; not parsed/executed PostgreSQL","candidateSha256":"da27e5cdc3fa7d52b1a5d0e775c3057d643aa0243f4ea2bb0d4fe6ae3223ef8d","sourcePins":{"candidate-v4.sql":"da27e5cdc3fa7d52b1a5d0e775c3057d643aa0243f4ea2bb0d4fe6ae3223ef8d"},"functions":[{"name":"stuvin_network_purchase_actor","signature":"public.stuvin_network_purchase_actor()","returns":"boolean","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"e41e430bdbbf30eb6cbd0d090a62cdb490cf7cc73911dbaa490f9914164839bb","platform":false},{"name":"stuvin_network_purchase_parties","signature":"public.stuvin_network_purchase_parties(text,text,boolean)","returns":"boolean","language":"plpgsql","volatility":"v","strict":false,"argNames":["buyer_id","beneficiary_id","admission"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"7e9073178b35bdbeee78c29afa020079420fccb2164ef934518fe21ded191f72","platform":false},{"name":"stuvin_network_purchase_reader","signature":"public.stuvin_network_purchase_reader()","returns":"boolean","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"2934c98b1a6f718db4d5dee8209a71d88fe124b09160f2526c322fa7ce049da8","platform":false},{"name":"stuvin_network_purchase_fence","signature":"public.stuvin_network_purchase_fence(text,text,text)","returns":"jsonb","language":"plpgsql","volatility":"v","strict":false,"argNames":["token_digest","buyer_id","beneficiary_id"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"85b904013cafa1c326e113e7714d510da00ea5ac682c36136d8375af34db7665","platform":false},{"name":"stuvin_network_purchase_keys","signature":"public.stuvin_network_purchase_keys(jsonb,text[])","returns":"boolean","language":"sql","volatility":"i","strict":false,"argNames":["value","keys"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"3e7fa329f7121413de1094ea6774843b28e3699de81885fa19ad988762f81b67","platform":false},{"name":"stuvin_network_purchase_int","signature":"public.stuvin_network_purchase_int(jsonb,integer,integer)","returns":"boolean","language":"sql","volatility":"i","strict":false,"argNames":["value","minimum","maximum"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"e3877506d71c0b54186d5a839a6d6ffd45dd1eca46908a8e4c2e04043b20efac","platform":false},{"name":"stuvin_network_purchase_amount","signature":"public.stuvin_network_purchase_amount(jsonb,integer)","returns":"boolean","language":"sql","volatility":"i","strict":false,"argNames":["value","scale"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"9bf45d42edb267dab3094aae4f6c8bd33ba318b56f5ec2224e6fddc74b574a35","platform":false},{"name":"stuvin_network_purchase_text","signature":"public.stuvin_network_purchase_text(jsonb,integer,boolean)","returns":"boolean","language":"sql","volatility":"i","strict":false,"argNames":["value","maximum","multiline"],"defaults":1,"defaultExpression":"false","app":true,"bodySha256":"748ebaefa081b577b25e6ac77d56a124be2a3d6969b5fde5916cb37ec0a12956","platform":false},{"name":"stuvin_network_purchase_configuration","signature":"public.stuvin_network_purchase_configuration(public.network_membership_passes,jsonb)","returns":"jsonb","language":"plpgsql","volatility":"v","strict":false,"argNames":["p","value"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"a4fd3655f0a1a582ba9f92b7bc22f7de70f7cdd3b7dad2965003b25d99c86aaf","platform":false},{"name":"stuvin_network_purchase_policy","signature":"public.stuvin_network_purchase_policy(text,text,uuid,integer,jsonb)","returns":"jsonb","language":"plpgsql","volatility":"v","strict":false,"argNames":["pass_id","policy_id","command_key","expected_version","configuration"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"d96ae1139e11547316630d40a2bb1241205601f60307f98889387b89b2d0d800","platform":false},{"name":"stuvin_network_purchase_stamp","signature":"public.stuvin_network_purchase_stamp(timestamp)","returns":"text","language":"sql","volatility":"i","strict":true,"argNames":["value"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"1ca1e36e04d6d1129e337049adf02afe59fdde4e5f1e556f2edcd62cd703ab50","platform":false},{"name":"stuvin_network_purchase_snapshot","signature":"public.stuvin_network_purchase_snapshot(text,jsonb,jsonb,text,text,timestamp,timestamp)","returns":"jsonb","language":"plpgsql","volatility":"v","strict":false,"argNames":["quote_id","source","policy","buyer_id","beneficiary_id","issued","expires"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"1cf137bab923a3d280e7ffd1470c63a625340b19d989f0d45cbe5a2b73c9a075","platform":false},{"name":"stuvin_network_purchase_quote","signature":"public.stuvin_network_purchase_quote(text,text,text,text)","returns":"jsonb","language":"plpgsql","volatility":"v","strict":false,"argNames":["quote_id","token_digest","buyer_id","beneficiary_id"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"af5d12642f2bf512ddcb05f9c961c758d1dfd24b36a79f88d48043440e997045","platform":false},{"name":"stuvin_network_purchase_execute","signature":"public.stuvin_network_purchase_execute(text,uuid,jsonb)","returns":"jsonb","language":"plpgsql","volatility":"v","strict":false,"argNames":["command_id","command_key","intent"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"a271a6e9dee7c168319c074285866677fac0f81eeeb1007685ca266b6252d60e","platform":false},{"name":"stuvin_network_purchase_recovery","signature":"public.stuvin_network_purchase_recovery(uuid)","returns":"jsonb","language":"plpgsql","volatility":"v","strict":false,"argNames":["command_key"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"9fa5ff3e9ecd5d3d6cc3221919a52c42fff2959df58f681e33fccd436f8b9876","platform":false},{"name":"stuvin_network_purchase_immutable","signature":"public.stuvin_network_purchase_immutable()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"cbafb140497b45df917f158e1ecaa18c8a40a56ea6f3962ea696c88879a67c75","platform":true},{"name":"stuvin_network_purchase_guard_policy","signature":"public.stuvin_network_purchase_guard_policy()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"6d596ef884e6498f5c627e3ca33351de0c7388de74e1963b90b41404c3de7392","platform":false},{"name":"stuvin_network_purchase_guard_quote","signature":"public.stuvin_network_purchase_guard_quote()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"f709577cb82241e1e4c36c42a1f68e2f9b7e7ed669abebe0c2973b26dec747a7","platform":false},{"name":"stuvin_network_purchase_guard_command","signature":"public.stuvin_network_purchase_guard_command()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"91e60de5ed4ae53e7eb80ebf9a16f832e1c1483318a98a9981f281199484d2b9","platform":false},{"name":"stuvin_network_purchase_evidence","signature":"public.stuvin_network_purchase_evidence()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"8aef40bb5076ce39ff108a2fa44b585c820fdadc3debc62b385acfd9660aa156","platform":false},{"name":"stuvin_network_purchase_document_evidence","signature":"public.stuvin_network_purchase_document_evidence()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"e0c9242c6e82d97805f401354d04e2c26a42af369065bf3db40e394de22ff882","platform":false},{"name":"stuvin_network_purchase_documents","signature":"public.stuvin_network_purchase_documents(public.network_purchase_commands)","returns":"boolean","language":"plpgsql","volatility":"v","strict":false,"argNames":["c"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"b852efb02731da0122e6f184fa469dea5bac5a86b86cb8edba58a1557aaa9327","platform":false},{"name":"stuvin_network_purchase_outbox_initial","signature":"public.stuvin_network_purchase_outbox_initial(public.outbox_events)","returns":"boolean","language":"sql","volatility":"i","strict":false,"argNames":["e"],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"2dfb5c9e60cf2e6f976a4c30dc69d9c42b369142281906961a31edb761e8a326","platform":true},{"name":"stuvin_network_purchase_attachment_guard","signature":"public.stuvin_network_purchase_attachment_guard()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"7b9d6480a9627e030a7f1b4dc1916b9cf937e5d9ce6dae2131c6d9902aeb80aa","platform":true},{"name":"stuvin_network_purchase_core_immutable","signature":"public.stuvin_network_purchase_core_immutable()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"bedc84efd1fbe3127a60179e51f1a78b8d9a271731b3cb611c38f3512882d637","platform":true},{"name":"stuvin_network_purchase_outbox_insert","signature":"public.stuvin_network_purchase_outbox_insert()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"709933b7668270467e4cadea91ab0b67bc21a325aeec3f15a85fab682e075e3b","platform":true},{"name":"stuvin_network_purchase_reserved_evidence","signature":"public.stuvin_network_purchase_reserved_evidence()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":true,"bodySha256":"a525e102a16bd0b425a755406548f33e690829e4183045730cd048c0e41bdb6e","platform":false},{"name":"stuvin_network_purchase_profile_lock_only","signature":"public.stuvin_network_purchase_profile_lock_only()","returns":"trigger","language":"plpgsql","volatility":"v","strict":false,"argNames":[],"defaults":0,"defaultExpression":null,"app":false,"bodySha256":"50fa12b9394c61283d40b8fd411b28f7faa6ac97b4943de40a3d7d7cd744ab9f","platform":false}],"views":[{"name":"stuvin_network_purchase_source_rows","sourceSha256":"b6009ff922394034ee0db1ee092b067e730cc767448e9db41e48fb75a901c66c","projection":[["linkId","text"],["linkVersion","integer"],["passId","text"],["issuerOrganizationId","text"],["sourceOrganizationId","text"],["configId","text"],["configVersion","integer"],["scopeHash","character varying(64)"],["catalogEvidenceHash","character varying(64)"],["binding","jsonb"],["passVersion","integer"],["name","text"],["price","numeric(19,4)"],["currency","character varying(3)"],["validDays","integer"],["credits","integer"],["live","boolean"]]},{"name":"stuvin_network_purchase_organization_rows","sourceSha256":"e61174ca6f9639c86718854265451a930d6a4c4f58278d05f65c9a36efa62261","projection":[["id","text"],["ready","boolean"]]},{"name":"stuvin_network_purchase_subscription_rows","sourceSha256":"7662eb05aa038d66b9451060c8e6c389db282e1558145a8f483eabddf32f83b4","projection":[["organizationId","text"],["ready","boolean"]]},{"name":"stuvin_network_purchase_agreement_rows","sourceSha256":"365fb008a78679bca7ea50d39f7ebd7a04374d3bd984f6fd0ec37694112dcb0c","projection":[["id","text"]]},{"name":"stuvin_network_purchase_class_rows","sourceSha256":"409d2f2e2a4b5fe9aa35a0d1ca3d4efde8e588a4b8cc53fc0ffa2da59d377b2d","projection":[["id","text"]]},{"name":"stuvin_network_purchase_profile_rows","sourceSha256":"939693ff3de12a3d74b31599237082a5a73927772e31e5c417610a8d542bafcd","projection":[["id","text"]]},{"name":"stuvin_network_purchase_offering_rows","sourceSha256":"b7a34323f2671827bc7927b1d3572fae9da25ac3d7f2c5d6c27779785f63fffc","projection":[["id","text"]]},{"name":"stuvin_network_purchase_room_rows","sourceSha256":"cdcecd42371a97968d66a6d90617363ea25b017b39d625c06451c343bdf2fcfb","projection":[["id","text"]]},{"name":"stuvin_network_purchase_location_rows","sourceSha256":"563191120d5e6c610b5b445721380df7e176d00d7383e7aad231510004c8cecc","projection":[["id","text"]]},{"name":"stuvin_network_purchase_availability_rows","sourceSha256":"b93592c1f63c216fd8433d2d0c741e8ce4829eb8056fb5a6a2fd8ada6ab68aaf","projection":[["id","text"]]},{"name":"stuvin_network_purchase_policy_rows","sourceSha256":"1910c99eb457c8730b5af1381bf3af6def79240b053b7233477c514b747ff06d","projection":[["id","text"],["version","integer"],["policyHash","character varying(64)"],["configuration","jsonb"],["registryVersion","integer"],["currency","character varying(3)"],["currencyScale","integer"]]},{"name":"stuvin_network_purchase_outbox_origins","sourceSha256":"3d7bf3516bf60b58e4f8c0ade2ba56a1676e894f5ddcf2b53802102fcc526862","projection":[["id","text"],["issuerOrganizationId","text"],["createdTransactionId","text"]]},{"name":"stuvin_network_purchase_attachment_invoice","sourceSha256":"c1dac3e11ecc0ffca3cb55351403364d9d700ce8f4cac8bb17e60bdb59746e78","projection":[["id","text"],["isC3","boolean"]]}],"policies":[{"name":"network_purchase_policy_read","table":"network_purchase_policies","command":"r","sourceSha256":"91965fd879c6b7b59abe28ddc417c25cde585a62dea8771fb9244a2482abc713"},{"name":"network_purchase_policy_insert","table":"network_purchase_policies","command":"a","sourceSha256":"094ecc930a6fbc3ab87ef4a43a846286a0f10a01ac739b16c5679826e1d2c7e2"},{"name":"network_purchase_quote_read","table":"network_purchase_quotes","command":"r","sourceSha256":"c57aeb19b4ab79a876db3338bfa8c456591fcd71305a2661b6c0329977b48c13"},{"name":"network_purchase_quote_insert","table":"network_purchase_quotes","command":"a","sourceSha256":"60216531b102f84a2b1bcb9c628e2b2f6bc365de59d44f068c8db634a228d853"},{"name":"network_purchase_command_read","table":"network_purchase_commands","command":"r","sourceSha256":"a054ca370f0fe3d9ff3f65420a5d0ba1fd21839a32432eb4790ed3c99c410e97"},{"name":"network_purchase_command_insert","table":"network_purchase_commands","command":"a","sourceSha256":"b725c429364a658e5b72869aee461084d1332f32c74e4b09fd2082bb75cc5e61"}],"triggers":[{"name":"network_purchase_currency_immutable","table":"network_purchase_currency_scales","function":"public.stuvin_network_purchase_immutable()","type":31,"deferrable":false,"constraint":false},{"name":"network_purchase_policy_immutable","table":"network_purchase_policies","function":"public.stuvin_network_purchase_immutable()","type":27,"deferrable":false,"constraint":false},{"name":"network_purchase_quote_immutable","table":"network_purchase_quotes","function":"public.stuvin_network_purchase_immutable()","type":27,"deferrable":false,"constraint":false},{"name":"network_purchase_command_immutable","table":"network_purchase_commands","function":"public.stuvin_network_purchase_immutable()","type":27,"deferrable":false,"constraint":false},{"name":"network_purchase_policy_guard","table":"network_purchase_policies","function":"public.stuvin_network_purchase_guard_policy()","type":7,"deferrable":false,"constraint":false},{"name":"network_purchase_quote_guard","table":"network_purchase_quotes","function":"public.stuvin_network_purchase_guard_quote()","type":7,"deferrable":false,"constraint":false},{"name":"network_purchase_command_guard","table":"network_purchase_commands","function":"public.stuvin_network_purchase_guard_command()","type":7,"deferrable":false,"constraint":false},{"name":"network_purchase_policy_evidence","table":"network_purchase_policies","function":"public.stuvin_network_purchase_evidence()","type":5,"deferrable":true,"constraint":true},{"name":"network_purchase_command_evidence","table":"network_purchase_commands","function":"public.stuvin_network_purchase_evidence()","type":5,"deferrable":true,"constraint":true},{"name":"network_purchase_invoice_evidence","table":"invoices","function":"public.stuvin_network_purchase_document_evidence()","type":5,"deferrable":true,"constraint":true},{"name":"network_purchase_checkout_evidence","table":"online_checkout_sessions","function":"public.stuvin_network_purchase_document_evidence()","type":5,"deferrable":true,"constraint":true},{"name":"network_purchase_payment_attachment","table":"payments","function":"public.stuvin_network_purchase_attachment_guard()","type":23,"deferrable":false,"constraint":false},{"name":"network_purchase_transaction_attachment","table":"payment_transactions","function":"public.stuvin_network_purchase_attachment_guard()","type":23,"deferrable":false,"constraint":false},{"name":"network_purchase_entitlement_attachment","table":"entitlements","function":"public.stuvin_network_purchase_attachment_guard()","type":23,"deferrable":false,"constraint":false},{"name":"zzzz_network_purchase_payment_attachment_after","table":"payments","function":"public.stuvin_network_purchase_attachment_guard()","type":21,"deferrable":false,"constraint":false},{"name":"zzzz_network_purchase_transaction_attachment_after","table":"payment_transactions","function":"public.stuvin_network_purchase_attachment_guard()","type":21,"deferrable":false,"constraint":false},{"name":"zzzz_network_purchase_entitlement_attachment_after","table":"entitlements","function":"public.stuvin_network_purchase_attachment_guard()","type":21,"deferrable":false,"constraint":false},{"name":"network_purchase_invoice_core","table":"invoices","function":"public.stuvin_network_purchase_core_immutable()","type":27,"deferrable":false,"constraint":false},{"name":"network_purchase_checkout_core","table":"online_checkout_sessions","function":"public.stuvin_network_purchase_core_immutable()","type":27,"deferrable":false,"constraint":false},{"name":"network_purchase_audit_core","table":"audit_logs_business","function":"public.stuvin_network_purchase_core_immutable()","type":27,"deferrable":false,"constraint":false},{"name":"network_purchase_outbox_core","table":"outbox_events","function":"public.stuvin_network_purchase_core_immutable()","type":27,"deferrable":false,"constraint":false},{"name":"network_purchase_outbox_initial","table":"outbox_events","function":"public.stuvin_network_purchase_outbox_insert()","type":7,"deferrable":false,"constraint":false},{"name":"network_purchase_audit_reserved","table":"audit_logs_business","function":"public.stuvin_network_purchase_reserved_evidence()","type":5,"deferrable":true,"constraint":true},{"name":"network_purchase_outbox_reserved","table":"outbox_events","function":"public.stuvin_network_purchase_reserved_evidence()","type":5,"deferrable":true,"constraint":true},{"name":"network_purchase_profile_lock_only","table":"appointment_service_profiles","function":"public.stuvin_network_purchase_profile_lock_only()","type":18,"deferrable":false,"constraint":false}],"tables":[{"name":"network_purchase_currency_scales","columns":[{"name":"version","type":"integer","notNull":true,"default":null},{"name":"code","type":"character varying(3)","notNull":true,"default":null},{"name":"scale","type":"integer","notNull":true,"default":null}],"foreignKeys":[],"unique":[{"kind":"p","columns":["version","code"]},{"kind":"u","columns":["version","code","scale"]}],"checkCount":2},{"name":"network_purchase_policies","columns":[{"name":"id","type":"text","notNull":true,"default":null},{"name":"issuerOrganizationId","type":"text","notNull":true,"default":null},{"name":"passId","type":"text","notNull":true,"default":null},{"name":"passVersion","type":"integer","notNull":true,"default":null},{"name":"version","type":"integer","notNull":true,"default":null},{"name":"actorId","type":"text","notNull":true,"default":null},{"name":"sessionId","type":"text","notNull":true,"default":null},{"name":"commandKey","type":"uuid","notNull":true,"default":null},{"name":"createdTransactionId","type":"text","notNull":true,"default":null},{"name":"expectedVersion","type":"integer","notNull":true,"default":null},{"name":"registryVersion","type":"integer","notNull":true,"default":"1"},{"name":"currency","type":"character varying(3)","notNull":true,"default":null},{"name":"currencyScale","type":"integer","notNull":true,"default":null},{"name":"configuration","type":"jsonb","notNull":true,"default":null},{"name":"policyHash","type":"character varying(64)","notNull":true,"default":null},{"name":"intentHash","type":"character varying(64)","notNull":true,"default":null},{"name":"auditId","type":"text","notNull":true,"default":null},{"name":"outboxId","type":"text","notNull":true,"default":null},{"name":"recordedAt","type":"timestamp(3) without time zone","notNull":true,"default":null}],"foreignKeys":[{"columns":["issuerOrganizationId"],"target":"organizations","targetColumns":["id"],"deferred":false},{"columns":["actorId"],"target":"users","targetColumns":["id"],"deferred":false},{"columns":["passId","issuerOrganizationId"],"target":"network_membership_passes","targetColumns":["id","issuerOrganizationId"],"deferred":false},{"columns":["registryVersion","currency","currencyScale"],"target":"network_purchase_currency_scales","targetColumns":["version","code","scale"],"deferred":false},{"columns":["auditId","issuerOrganizationId"],"target":"audit_logs_business","targetColumns":["id","organizationId"],"deferred":true},{"columns":["outboxId","issuerOrganizationId"],"target":"outbox_events","targetColumns":["id","organizationId"],"deferred":true}],"unique":[{"kind":"p","columns":["id"]},{"kind":"u","columns":["auditId"]},{"kind":"u","columns":["outboxId"]},{"kind":"u","columns":["auditId","issuerOrganizationId"]},{"kind":"u","columns":["outboxId","issuerOrganizationId"]},{"kind":"u","columns":["issuerOrganizationId","commandKey"]},{"kind":"u","columns":["passId","issuerOrganizationId","version"]},{"kind":"u","columns":["id","issuerOrganizationId","passId","version","policyHash"]}],"checkCount":7},{"name":"network_purchase_quotes","columns":[{"name":"id","type":"text","notNull":true,"default":null},{"name":"issuerOrganizationId","type":"text","notNull":true,"default":null},{"name":"actorId","type":"text","notNull":true,"default":null},{"name":"sessionId","type":"text","notNull":true,"default":null},{"name":"buyerCustomerProfileId","type":"text","notNull":true,"default":null},{"name":"beneficiaryCustomerProfileId","type":"text","notNull":true,"default":null},{"name":"passId","type":"text","notNull":true,"default":null},{"name":"passVersion","type":"integer","notNull":true,"default":null},{"name":"sourceOrganizationId","type":"text","notNull":true,"default":null},{"name":"tokenDigest","type":"character varying(64)","notNull":true,"default":null},{"name":"linkId","type":"text","notNull":true,"default":null},{"name":"linkVersion","type":"integer","notNull":true,"default":null},{"name":"configId","type":"text","notNull":true,"default":null},{"name":"configVersion","type":"integer","notNull":true,"default":null},{"name":"scopeHash","type":"character varying(64)","notNull":true,"default":null},{"name":"policyId","type":"text","notNull":true,"default":null},{"name":"policyVersion","type":"integer","notNull":true,"default":null},{"name":"policyHash","type":"character varying(64)","notNull":true,"default":null},{"name":"snapshot","type":"jsonb","notNull":true,"default":null},{"name":"quoteHash","type":"character varying(64)","notNull":true,"default":null},{"name":"issuedAt","type":"timestamp(3) without time zone","notNull":true,"default":null},{"name":"expiresAt","type":"timestamp(3) without time zone","notNull":true,"default":null}],"foreignKeys":[{"columns":["issuerOrganizationId"],"target":"organizations","targetColumns":["id"],"deferred":false},{"columns":["actorId"],"target":"users","targetColumns":["id"],"deferred":false},{"columns":["sourceOrganizationId"],"target":"organizations","targetColumns":["id"],"deferred":false},{"columns":["buyerCustomerProfileId","issuerOrganizationId"],"target":"customer_profiles","targetColumns":["id","organizationId"],"deferred":false},{"columns":["beneficiaryCustomerProfileId","issuerOrganizationId"],"target":"customer_profiles","targetColumns":["id","organizationId"],"deferred":false},{"columns":["passId","issuerOrganizationId"],"target":"network_membership_passes","targetColumns":["id","issuerOrganizationId"],"deferred":false},{"columns":["policyId","issuerOrganizationId","passId","policyVersion","policyHash"],"target":"network_purchase_policies","targetColumns":["id","issuerOrganizationId","passId","version","policyHash"],"deferred":false},{"columns":["linkId","issuerOrganizationId","passId","sourceOrganizationId","linkVersion","configId","configVersion","scopeHash","tokenDigest"],"target":"network_pass_c2_links","targetColumns":["id","issuerOrganizationId","passId","sourceOrganizationId","version","configId","configVersion","scopeHash","tokenDigest"],"deferred":false},{"columns":["configId","sourceOrganizationId","configVersion","scopeHash"],"target":"network_pass_c2_configs","targetColumns":["id","serviceOrganizationId","version","scopeHash"],"deferred":false}],"unique":[{"kind":"p","columns":["id"]},{"kind":"u","columns":["id","issuerOrganizationId","actorId"]},{"kind":"u","columns":["id","issuerOrganizationId","actorId","quoteHash","buyerCustomerProfileId","beneficiaryCustomerProfileId"]}],"checkCount":10},{"name":"network_purchase_commands","columns":[{"name":"id","type":"text","notNull":true,"default":null},{"name":"issuerOrganizationId","type":"text","notNull":true,"default":null},{"name":"actorId","type":"text","notNull":true,"default":null},{"name":"sessionId","type":"text","notNull":true,"default":null},{"name":"commandKey","type":"uuid","notNull":true,"default":null},{"name":"createdTransactionId","type":"text","notNull":true,"default":null},{"name":"intent","type":"jsonb","notNull":true,"default":null},{"name":"intentHash","type":"character varying(64)","notNull":true,"default":null},{"name":"quoteId","type":"text","notNull":true,"default":null},{"name":"quoteHash","type":"character varying(64)","notNull":true,"default":null},{"name":"buyerCustomerProfileId","type":"text","notNull":true,"default":null},{"name":"beneficiaryCustomerProfileId","type":"text","notNull":true,"default":null},{"name":"invoiceId","type":"text","notNull":true,"default":null},{"name":"checkoutSessionId","type":"text","notNull":true,"default":null},{"name":"auditId","type":"text","notNull":true,"default":null},{"name":"outboxId","type":"text","notNull":true,"default":null},{"name":"result","type":"jsonb","notNull":true,"default":null},{"name":"recordedAt","type":"timestamp(3) without time zone","notNull":true,"default":null}],"foreignKeys":[{"columns":["issuerOrganizationId"],"target":"organizations","targetColumns":["id"],"deferred":false},{"columns":["actorId"],"target":"users","targetColumns":["id"],"deferred":false},{"columns":["quoteId","issuerOrganizationId","actorId","quoteHash","buyerCustomerProfileId","beneficiaryCustomerProfileId"],"target":"network_purchase_quotes","targetColumns":["id","issuerOrganizationId","actorId","quoteHash","buyerCustomerProfileId","beneficiaryCustomerProfileId"],"deferred":false},{"columns":["buyerCustomerProfileId","issuerOrganizationId"],"target":"customer_profiles","targetColumns":["id","organizationId"],"deferred":false},{"columns":["beneficiaryCustomerProfileId","issuerOrganizationId"],"target":"customer_profiles","targetColumns":["id","organizationId"],"deferred":false},{"columns":["invoiceId","issuerOrganizationId","buyerCustomerProfileId"],"target":"invoices","targetColumns":["id","organizationId","customerProfileId"],"deferred":false},{"columns":["checkoutSessionId","issuerOrganizationId","actorId","buyerCustomerProfileId","invoiceId"],"target":"online_checkout_sessions","targetColumns":["id","organizationId","userId","customerProfileId","invoiceId"],"deferred":false},{"columns":["auditId","issuerOrganizationId"],"target":"audit_logs_business","targetColumns":["id","organizationId"],"deferred":true},{"columns":["outboxId","issuerOrganizationId"],"target":"outbox_events","targetColumns":["id","organizationId"],"deferred":true}],"unique":[{"kind":"p","columns":["id"]},{"kind":"u","columns":["quoteId"]},{"kind":"u","columns":["invoiceId"]},{"kind":"u","columns":["checkoutSessionId"]},{"kind":"u","columns":["auditId"]},{"kind":"u","columns":["outboxId"]},{"kind":"u","columns":["quoteId","issuerOrganizationId","actorId","quoteHash","buyerCustomerProfileId","beneficiaryCustomerProfileId"]},{"kind":"u","columns":["invoiceId","issuerOrganizationId","buyerCustomerProfileId"]},{"kind":"u","columns":["checkoutSessionId","issuerOrganizationId","actorId","buyerCustomerProfileId","invoiceId"]},{"kind":"u","columns":["auditId","issuerOrganizationId"]},{"kind":"u","columns":["outboxId","issuerOrganizationId"]},{"kind":"u","columns":["issuerOrganizationId","actorId","commandKey"]},{"kind":"u","columns":["id","issuerOrganizationId"]}],"checkCount":4}],"indexes":[{"name":"network_purchase_invoice_buyer_key","table":"invoices","unique":true,"columns":["id","organizationId","customerProfileId"]},{"name":"network_purchase_checkout_party_key","table":"online_checkout_sessions","unique":true,"columns":["id","organizationId","userId","customerProfileId","invoiceId"]},{"name":"network_purchase_link_binding_key","table":"network_pass_c2_links","unique":true,"columns":["id","issuerOrganizationId","passId","sourceOrganizationId","version","configId","configVersion","scopeHash","tokenDigest"]},{"name":"network_purchase_audit_tenant_key","table":"audit_logs_business","unique":true,"columns":["id","organizationId"]},{"name":"network_purchase_outbox_tenant_key","table":"outbox_events","unique":true,"columns":["id","organizationId"]},{"name":"network_purchase_quote_actor_history","table":"network_purchase_quotes","unique":false,"columns":["issuerOrganizationId","actorId","issuedAt","id"]},{"name":"network_purchase_command_actor_history","table":"network_purchase_commands","unique":false,"columns":["issuerOrganizationId","actorId","recordedAt","id"]}],"platformColumnGrants":{"network_purchase_policies":["id","issuerOrganizationId","passId","version","policyHash","configuration","registryVersion","currency","currencyScale","outboxId","createdTransactionId"],"network_purchase_commands":["id","issuerOrganizationId","outboxId","createdTransactionId"]},"currencyCanonicalSha256":"3f6a5542d5137fde3e43ea89fe9931507cf36f580b08006987367989180cd11b"}$expected$::JSONB; x JSONB; y JSONB; obj OID; oid_n OID; n INTEGER; tab TEXT; cols TEXT; role_name TEXT; rr RECORD; fingerprint TEXT; old_path TEXT:=current_setting('search_path'); seen INTEGER:=0;
BEGIN
 PERFORM set_config('search_path','pg_catalog',true);
 SELECT count(*) INTO n FROM jsonb_array_elements(e->'tables') t WHERE to_regclass('public.'||(t->>'name')) IS NOT NULL;
 IF n=0 AND NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname='public' AND starts_with(p.proname,'stuvin_network_purchase_')) AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='public' AND starts_with(c.relname,'stuvin_network_purchase_')) THEN PERFORM set_config('search_path',old_path,true);RETURN;END IF;
 IF n<>4 THEN RAISE EXCEPTION 'STUVIN_C3_PARTIAL_INSTALL';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='stuvin_app' AND NOT rolsuper AND NOT rolbypassrls) OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='stuvin_platform_admin' AND NOT rolsuper AND rolbypassrls) THEN RAISE EXCEPTION 'STUVIN_C3_ROLE_MODEL';END IF;
 -- Exact body pins bind every function, including trigger fences and fixed UTC timestamp INSERTs.
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname='public' AND starts_with(p.proname,'stuvin_network_purchase_'))<>jsonb_array_length(e->'functions') THEN RAISE EXCEPTION 'STUVIN_C3_FUNCTION_SET';END IF;
 FOR x IN SELECT value FROM jsonb_array_elements(e->'functions') LOOP
  obj:=to_regprocedure(x->>'signature');
  IF obj IS NULL OR NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang WHERE p.oid=obj AND p.prokind='f' AND NOT p.prosecdef AND NOT p.proleakproof AND NOT p.proretset AND p.proparallel='u' AND p.proowner NOT IN ('stuvin_app'::regrole,'stuvin_platform_admin'::regrole) AND p.proconfig=ARRAY['search_path=pg_catalog']::TEXT[] AND l.lanname=x->>'language' AND p.provolatile=(x->>'volatility')::"char" AND p.proisstrict=(x->>'strict')::BOOLEAN AND p.prorettype=to_regtype(x->>'returns') AND p.pronargdefaults=(x->>'defaults')::INTEGER AND pg_get_expr(p.proargdefaults,0) IS NOT DISTINCT FROM x->>'defaultExpression' AND to_jsonb(COALESCE(p.proargnames,ARRAY[]::TEXT[]))=x->'argNames' AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=x->>'bodySha256') THEN RAISE EXCEPTION 'STUVIN_C3_FUNCTION_DRIFT: %',x->>'signature';END IF;
 END LOOP;
 -- Assertion-only catalog/registry reads. No CREATE/ALTER/DROP/COMMENT/DML, even temporary.
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='public' AND starts_with(c.relname,'network_purchase_') AND c.relkind IN ('r','p','f'))<>4 THEN RAISE EXCEPTION 'STUVIN_C3_TABLE_SET';END IF;
 FOR x IN SELECT value FROM jsonb_array_elements(e->'tables') LOOP
  tab:=x->>'name';obj:=to_regclass('public.'||tab);
  IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=obj AND relkind='r' AND relowner NOT IN ('stuvin_app'::regrole,'stuvin_platform_admin'::regrole) AND relrowsecurity=(tab<>'network_purchase_currency_scales') AND relforcerowsecurity=(tab<>'network_purchase_currency_scales')) THEN RAISE EXCEPTION 'STUVIN_C3_TABLE_RLS_OWNER: %',tab;END IF;
  IF (SELECT jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),'notNull',a.attnotnull,'default',pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attnum) FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid=obj AND a.attnum>0 AND NOT a.attisdropped) IS DISTINCT FROM x->'columns'
   OR EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=obj AND attnum>0 AND NOT attisdropped AND (attidentity<>'' OR attgenerated<>'')) THEN RAISE EXCEPTION 'STUVIN_C3_COLUMN_TYPE_NULL_DEFAULT: %',tab;END IF;
  IF (SELECT count(*) FROM pg_constraint WHERE conrelid=obj AND contype='c' AND convalidated AND NOT connoinherit)<>(x->>'checkCount')::INTEGER OR EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=obj AND NOT convalidated) THEN RAISE EXCEPTION 'STUVIN_C3_CHECK_SET_VALIDATION: %',tab;END IF;
  -- Exact typed FK tuples, parties, hashes, action and deferred evidence bindings.
  IF (SELECT count(*) FROM pg_constraint WHERE conrelid=obj AND contype='f')<>jsonb_array_length(x->'foreignKeys') THEN RAISE EXCEPTION 'STUVIN_C3_FK_SET: %',tab;END IF;
  FOR y IN SELECT value FROM jsonb_array_elements(x->'foreignKeys') LOOP
   IF NOT EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=obj AND c.contype='f' AND c.confrelid=to_regclass('public.'||(y->>'target')) AND c.confupdtype='a' AND c.confdeltype='r' AND c.confmatchtype='s' AND c.convalidated AND c.condeferrable=(y->>'deferred')::BOOLEAN AND c.condeferred=(y->>'deferred')::BOOLEAN AND (SELECT jsonb_agg(a.attname ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.num)=y->'columns' AND (SELECT jsonb_agg(a.attname ORDER BY k.ord) FROM unnest(c.confkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.num)=y->'targetColumns') THEN RAISE EXCEPTION 'STUVIN_C3_TYPED_FK: % %',tab,y;END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_constraint WHERE conrelid=obj AND contype IN ('p','u'))<>jsonb_array_length(x->'unique') THEN RAISE EXCEPTION 'STUVIN_C3_UNIQUE_SET: %',tab;END IF;
  FOR y IN SELECT value FROM jsonb_array_elements(x->'unique') LOOP
   IF NOT EXISTS(SELECT 1 FROM pg_constraint c JOIN pg_index i ON i.indexrelid=c.conindid WHERE c.conrelid=obj AND c.contype=(y->>'kind')::"char" AND NOT c.condeferrable AND NOT c.condeferred AND c.convalidated AND i.indisunique AND i.indisvalid AND i.indisready AND i.indimmediate AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indnkeyatts=i.indnatts AND (SELECT jsonb_agg(a.attname ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.num)=y->'columns') THEN RAISE EXCEPTION 'STUVIN_C3_TYPED_UNIQUE: % %',tab,y;END IF;
  END LOOP;
  -- Raw ACLs catch PUBLIC, unknown grantees, column grants and grant options; effective checks also catch role inheritance.
  IF EXISTS(SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a WHERE c.oid=obj AND a.grantee<>c.relowner AND (a.is_grantable OR NOT ((a.grantee='stuvin_app'::regrole AND a.privilege_type IN ('SELECT','INSERT') AND (tab<>'network_purchase_currency_scales' OR a.privilege_type='SELECT')) OR (a.grantee='stuvin_platform_admin'::regrole AND tab='network_purchase_currency_scales' AND a.privilege_type='SELECT')))) THEN RAISE EXCEPTION 'STUVIN_C3_TABLE_ACL: %',tab;END IF;
  IF EXISTS(SELECT 1 FROM pg_attribute c JOIN pg_class t ON t.oid=c.attrelid CROSS JOIN LATERAL aclexplode(c.attacl) a WHERE c.attrelid=obj AND c.attnum>0 AND NOT c.attisdropped AND a.grantee<>t.relowner AND (a.is_grantable OR NOT (a.grantee='stuvin_platform_admin'::regrole AND a.privilege_type='SELECT' AND COALESCE((e->'platformColumnGrants'->tab) ? c.attname::TEXT,false)))) THEN RAISE EXCEPTION 'STUVIN_C3_COLUMN_ACL: %',tab;END IF;
  FOREACH role_name IN ARRAY ARRAY['stuvin_app','stuvin_platform_admin'] LOOP
   FOR rr IN SELECT privilege FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) privilege LOOP
    IF has_table_privilege(role_name,obj,rr.privilege) IS DISTINCT FROM (CASE WHEN role_name='stuvin_app' THEN rr.privilege='SELECT' OR (rr.privilege='INSERT' AND tab<>'network_purchase_currency_scales') ELSE rr.privilege='SELECT' AND tab='network_purchase_currency_scales' END) THEN RAISE EXCEPTION 'STUVIN_C3_EFFECTIVE_TABLE_ACL: % % %',tab,role_name,rr.privilege;END IF;
   END LOOP;
   FOR rr IN SELECT attname,privilege FROM pg_attribute CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) privilege WHERE attrelid=obj AND attnum>0 AND NOT attisdropped LOOP
    IF has_column_privilege(role_name,obj,rr.attname,rr.privilege) IS DISTINCT FROM (CASE WHEN role_name='stuvin_app' THEN rr.privilege='SELECT' OR (rr.privilege='INSERT' AND tab<>'network_purchase_currency_scales') ELSE rr.privilege='SELECT' AND (tab='network_purchase_currency_scales' OR COALESCE((e->'platformColumnGrants'->tab) ? rr.attname::TEXT,false)) END) THEN RAISE EXCEPTION 'STUVIN_C3_EFFECTIVE_COLUMN_ACL: % % % %',tab,role_name,rr.attname,rr.privilege;END IF;
   END LOOP;
  END LOOP;
  IF (SELECT count(*) FROM pg_policy WHERE polrelid=obj)<>(CASE WHEN tab='network_purchase_currency_scales' THEN 0 ELSE 2 END) THEN RAISE EXCEPTION 'STUVIN_C3_POLICY_SET: %',tab;END IF;
 END LOOP;
 FOR x IN SELECT value FROM jsonb_array_elements(e->'policies') LOOP
  SELECT p.oid,encode(sha256(convert_to(jsonb_build_array(polcmd,polpermissive,polroles,pg_get_expr(polqual,polrelid),pg_get_expr(polwithcheck,polrelid))::TEXT,'UTF8')),'hex') hash INTO rr FROM pg_policy p WHERE p.polrelid=to_regclass('public.'||(x->>'table')) AND p.polname=x->>'name' AND p.polcmd=(x->>'command')::"char" AND p.polpermissive AND p.polroles=ARRAY['stuvin_app'::regrole::OID] AND (CASE WHEN x->>'command'='r' THEN p.polqual IS NOT NULL AND p.polwithcheck IS NULL ELSE p.polqual IS NULL AND p.polwithcheck IS NOT NULL END);
  IF NOT FOUND OR obj_description(rr.oid,'pg_policy') IS DISTINCT FROM 'STUVIN_C3_V2:'||(x->>'sourceSha256')||':'||rr.hash THEN RAISE EXCEPTION 'STUVIN_C3_POLICY_EXPRESSION_FINGERPRINT: %',x->>'name';END IF;
 END LOOP;
 FOR x IN SELECT value FROM jsonb_array_elements(e->'functions') LOOP
  obj:=to_regprocedure(x->>'signature');
  IF has_function_privilege('stuvin_app',obj,'EXECUTE') IS DISTINCT FROM (x->>'app')::BOOLEAN OR has_function_privilege('stuvin_platform_admin',obj,'EXECUTE') IS DISTINCT FROM (x->>'platform')::BOOLEAN OR EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=obj AND a.grantee<>p.proowner AND (a.is_grantable OR a.privilege_type<>'EXECUTE' OR NOT ((a.grantee='stuvin_app'::regrole AND (x->>'app')::BOOLEAN) OR (a.grantee='stuvin_platform_admin'::regrole AND (x->>'platform')::BOOLEAN)))) THEN RAISE EXCEPTION 'STUVIN_C3_FUNCTION_ACL: %',x->>'signature';END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='public' AND starts_with(c.relname,'stuvin_network_purchase_') AND c.relkind IN ('v','m'))<>jsonb_array_length(e->'views') THEN RAISE EXCEPTION 'STUVIN_C3_VIEW_SET';END IF;
 FOR x IN SELECT value FROM jsonb_array_elements(e->'views') LOOP
  tab:=x->>'name';obj:=to_regclass('public.'||tab);
  IF obj IS NULL OR NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.oid=obj AND c.relkind='v' AND c.relowner='stuvin_platform_admin'::regrole AND c.reloptions=ARRAY['security_barrier=true']::TEXT[]) THEN RAISE EXCEPTION 'STUVIN_C3_VIEW_OWNER_BARRIER: %',tab;END IF;
  fingerprint:=encode(sha256(convert_to(pg_get_viewdef(obj,false),'UTF8')),'hex');
  IF obj_description(obj,'pg_class') IS DISTINCT FROM 'STUVIN_C3_V2:'||(x->>'sourceSha256')||':'||fingerprint THEN RAISE EXCEPTION 'STUVIN_C3_VIEW_DEFINITION_FINGERPRINT: %',tab;END IF;
  IF (SELECT jsonb_agg(jsonb_build_array(attname,format_type(atttypid,atttypmod)) ORDER BY attnum) FROM pg_attribute WHERE attrelid=obj AND attnum>0 AND NOT attisdropped) IS DISTINCT FROM x->'projection' THEN RAISE EXCEPTION 'STUVIN_C3_VIEW_PROJECTION: %',tab;END IF;
  IF NOT has_table_privilege('stuvin_app',obj,'SELECT') OR EXISTS(SELECT 1 FROM unnest(ARRAY['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p WHERE has_table_privilege('stuvin_app',obj,p)) OR EXISTS(SELECT 1 FROM unnest(ARRAY['INSERT','UPDATE','REFERENCES']) p WHERE has_any_column_privilege('stuvin_app',obj,p)) THEN RAISE EXCEPTION 'STUVIN_C3_VIEW_EFFECTIVE_ACL: %',tab;END IF;
  IF EXISTS(SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a WHERE c.oid=obj AND a.grantee<>c.relowner AND (a.is_grantable OR a.grantee<>'stuvin_app'::regrole OR a.privilege_type<>'SELECT')) OR EXISTS(SELECT 1 FROM pg_attribute c JOIN pg_class t ON t.oid=c.attrelid CROSS JOIN LATERAL aclexplode(c.attacl) a WHERE c.attrelid=obj AND c.attnum>0 AND NOT c.attisdropped AND a.grantee<>t.relowner) THEN RAISE EXCEPTION 'STUVIN_C3_VIEW_RAW_ACL: %',tab;END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname='public' AND starts_with(p.proname,'stuvin_network_purchase_') AND NOT t.tgisinternal)<>jsonb_array_length(e->'triggers') THEN RAISE EXCEPTION 'STUVIN_C3_TRIGGER_SET';END IF;
 -- New C3 tables have no legacy custom triggers. Every noninternal trigger must be source-approved.
 IF (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=ANY(ARRAY['network_purchase_currency_scales','network_purchase_policies','network_purchase_quotes','network_purchase_commands']) AND NOT t.tgisinternal)
 <> (SELECT count(*) FROM jsonb_array_elements(e->'triggers') AS expected_trigger(value) WHERE expected_trigger.value->>'table'=ANY(ARRAY['network_purchase_currency_scales','network_purchase_policies','network_purchase_quotes','network_purchase_commands'])) THEN RAISE EXCEPTION 'STUVIN_C3_NEW_TABLE_TRIGGER_SET';END IF;
 FOR x IN SELECT value FROM jsonb_array_elements(e->'triggers') LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_trigger t WHERE t.tgrelid=to_regclass('public.'||(x->>'table')) AND t.tgname=x->>'name' AND t.tgfoid=to_regprocedure(x->>'function') AND t.tgtype=(x->>'type')::SMALLINT AND NOT t.tgisinternal AND t.tgenabled='O' AND t.tgdeferrable=(x->>'deferrable')::BOOLEAN AND t.tginitdeferred=(x->>'deferrable')::BOOLEAN AND (t.tgconstraint<>0)=(x->>'constraint')::BOOLEAN AND t.tgnargs=0 AND octet_length(t.tgargs)=0 AND t.tgqual IS NULL AND t.tgattr::TEXT='' AND t.tgnewtable IS NULL AND t.tgoldtable IS NULL AND t.tgparentid=0 AND t.tgconstrrelid=0 AND t.tgconstrindid=0) THEN RAISE EXCEPTION 'STUVIN_C3_TRIGGER_IDENTITY_TIMING: %',x->>'name';END IF;
 END LOOP;
 FOR x IN SELECT value FROM jsonb_array_elements(e->'indexes') LOOP
  obj:=to_regclass('public.'||(x->>'name'));
  IF NOT EXISTS(SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_am am ON am.oid=c.relam WHERE i.indexrelid=obj AND i.indrelid=to_regclass('public.'||(x->>'table')) AND i.indisunique=(x->>'unique')::BOOLEAN AND i.indisvalid AND i.indisready AND i.indislive AND i.indimmediate AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indnkeyatts=i.indnatts AND am.amname='btree' AND (SELECT jsonb_agg(a.attname ORDER BY k.ord) FROM unnest(i.indkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.num)=x->'columns') THEN RAISE EXCEPTION 'STUVIN_C3_INDEX_TYPED_KEY: %',x->>'name';END IF;
 END LOOP;
 -- The exact official version1 mapping remains stable across ICU/provider updates; no default precision.
 IF (SELECT count(*) FROM public.network_purchase_currency_scales)<>165 OR EXISTS(SELECT 1 FROM public.network_purchase_currency_scales WHERE version<>1) OR (SELECT encode(sha256(convert_to('{'||string_agg('"'||code||'":'||scale::TEXT,',' ORDER BY code COLLATE "C")||'}','UTF8')),'hex') FROM public.network_purchase_currency_scales WHERE version=1) IS DISTINCT FROM e->>'currencyCanonicalSha256' THEN RAISE EXCEPTION 'STUVIN_C3_OFFICIAL_CURRENCY_REGISTRY';END IF;
 -- Actual owner-reader lock prerequisites. The new profile grant is column-level id only, with the exact statement guard above.
 FOREACH tab IN ARRAY ARRAY['organizations','platform_subscriptions','class_schedules','offerings','rooms','locations','offering_location_availabilities'] LOOP
  IF NOT has_table_privilege('stuvin_platform_admin','public.'||tab,'SELECT') OR NOT has_any_column_privilege('stuvin_platform_admin','public.'||tab,'UPDATE') THEN RAISE EXCEPTION 'STUVIN_C3_EXISTING_READER_LOCK_ACL: %',tab;END IF;
 END LOOP;
 IF NOT has_table_privilege('stuvin_platform_admin','public.appointment_service_profiles','SELECT') OR has_table_privilege('stuvin_platform_admin','public.appointment_service_profiles','UPDATE') OR EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.appointment_service_profiles'::regclass AND attnum>0 AND NOT attisdropped AND has_column_privilege('stuvin_platform_admin',attrelid,attname,'UPDATE') IS DISTINCT FROM (attname='id')) THEN RAISE EXCEPTION 'STUVIN_C3_PROFILE_LOCK_COLUMN_ACL';END IF;
 PERFORM set_config('search_path',old_path,true);
EXCEPTION WHEN OTHERS THEN PERFORM set_config('search_path',old_path,true);RAISE;
END $stuvin_c3_verify$;

COMMIT;
