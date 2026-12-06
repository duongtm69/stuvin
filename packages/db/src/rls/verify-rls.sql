-- STUVIN bootstrap/restore verification: reject incomplete tenant isolation and widened evidence privileges.
-- Run as the schema owner after apply-rls.sql in the same transaction.
DO $$
DECLARE evidence_table TEXT; a RECORD; missing_tenant_tables TEXT;
BEGIN
 IF EXISTS(SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261026020000_bank_receipt_reviews' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)
   AND to_regclass('public.bank_receipt_reviews') IS NULL THEN
   RAISE EXCEPTION 'Applied bank receipt review schema is missing';
 END IF;
 IF EXISTS(SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261026010000_bank_receipt_journal' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)
   AND to_regclass('public.bank_receipts') IS NULL THEN
   RAISE EXCEPTION 'Applied bank receipt evidence schema is missing';
 END IF;
 IF EXISTS(SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261025020000_member_refund_returns' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)
   AND to_regclass('public.refund_returns') IS NULL THEN
   RAISE EXCEPTION 'Applied refund return evidence schema is missing';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='stuvin_app')
   OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='stuvin_platform_admin' AND NOT rolsuper AND rolbypassrls) THEN
   RAISE EXCEPTION 'Required runtime roles are missing or unsafe';
 END IF;
 IF has_table_privilege('stuvin_app','public._prisma_migrations','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   OR has_any_column_privilege('stuvin_app','public._prisma_migrations','SELECT,INSERT,UPDATE,REFERENCES')
   OR NOT has_table_privilege('stuvin_platform_admin','public._prisma_migrations','SELECT')
   OR has_table_privilege('stuvin_platform_admin','public._prisma_migrations','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   OR has_any_column_privilege('stuvin_platform_admin','public._prisma_migrations','INSERT,UPDATE,REFERENCES') THEN
   RAISE EXCEPTION 'Runtime migration metadata privileges are unsafe';
 END IF;
 IF EXISTS(SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261020040000_enrollment_billing_agreements' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)
   AND to_regclass('public.enrollment_billing_agreements') IS NULL THEN
   RAISE EXCEPTION 'Applied enrollment agreement schema is missing';
 END IF;
 IF EXISTS(SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261020070000_tuition_configuration_revisions' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)
   AND to_regclass('public.tuition_configuration_revisions') IS NULL THEN
   RAISE EXCEPTION 'Applied tuition configuration schema is missing';
 END IF;
 IF EXISTS(SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261022010000_class_checkout_reviews' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)
   AND (to_regclass('public.class_checkout_review_cases') IS NULL OR to_regclass('public.class_checkout_review_commands') IS NULL) THEN
   RAISE EXCEPTION 'Applied class checkout review schema is missing';
 END IF;
 SELECT string_agg(c.relname,',' ORDER BY c.relname) INTO missing_tenant_tables FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relkind='r' AND EXISTS(SELECT 1 FROM pg_attribute p WHERE p.attrelid=c.oid AND p.attname='organizationId' AND NOT p.attisdropped)
   AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity);
 IF missing_tenant_tables IS NOT NULL THEN
   RAISE EXCEPTION 'Tenant RLS coverage is incomplete after bootstrap: %',missing_tenant_tables;
 END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='stuvin_app' AND (rolsuper OR rolbypassrls))
   OR pg_has_role('stuvin_app','stuvin_platform_admin','MEMBER') OR pg_has_role('stuvin_app','stuvin','MEMBER') THEN
   RAISE EXCEPTION 'Application role can bypass tenant authority';
 END IF;
 FOR a IN SELECT * FROM (VALUES
  ('20261020040000_enrollment_billing_agreements','enrollment_billing_agreements','enrollment_billing_validate'),
  ('20261020040000_enrollment_billing_agreements','invoices','enrollment_billing_invoice_immutable'),
  ('20261020040000_enrollment_billing_agreements','enrollments','enrollment_billing_enrollment_immutable'),
  ('20261020060000_enrollment_billing_invoice_lines','invoice_lines','enrollment_billing_guard_invoice_lines'),
  ('20261020060000_enrollment_billing_invoice_lines','enrollment_billing_agreements','enrollment_billing_validate_invoice_lines'),
  ('20261020070000_tuition_configuration_revisions','tuition_configuration_revisions','tuition_config_revision_immutable'),
  ('20261020070000_tuition_configuration_revisions','tuition_configuration_revisions','tuition_config_revision_current'),
  ('20261020070000_tuition_configuration_revisions','tuition_ledgers','tuition_config_version_monotonic'),
  ('20261020070000_tuition_configuration_revisions','tuition_ledger_installments','tuition_config_installment_fence'),
  ('20261020070000_tuition_configuration_revisions','tuition_ledger_discounts','tuition_config_discount_fence'),
  ('20261020070000_tuition_configuration_revisions','tuition_ledgers','tuition_config_header_consistent'),
  ('20261020070000_tuition_configuration_revisions','tuition_ledger_installments','tuition_config_installments_consistent'),
  ('20261020070000_tuition_configuration_revisions','tuition_ledger_discounts','tuition_config_discounts_consistent'),
  ('20261020070000_tuition_configuration_revisions','tuition_configuration_revisions','tuition_config_revision_consistent'),
  ('20261022010000_class_checkout_reviews','class_checkout_review_cases','class_review_case_binding'),
  ('20261022010000_class_checkout_reviews','class_checkout_review_cases','class_review_case_evidence'),
  ('20261022010000_class_checkout_reviews','class_checkout_review_commands','class_review_command_immutable'),
  ('20261022010000_class_checkout_reviews','class_checkout_review_commands','class_review_command_consistent'),
  ('20261025020000_member_refund_returns','refund_returns','stuvin_refund_return_immutable'),
  ('20261026010000_bank_receipt_journal','bank_receipts','stuvin_bank_receipt_immutable'),
  ('20261026010000_bank_receipt_journal','payment_transactions','stuvin_bank_receipt_raw_immutable'),
  ('20261026020000_bank_receipt_reviews','bank_receipt_reviews','stuvin_bank_receipt_review_immutable'),
  ('20261026030000_payment_plan_commands','payment_plan_commands','stuvin_payment_plan_command_immutable'),
  ('20261026040000_bank_receipt_applications','bank_receipt_applications','stuvin_bank_receipt_application_immutable'),
  ('20261026040000_bank_receipt_applications','payments','stuvin_bank_application_payment_binding'),
  ('20261026040000_bank_receipt_applications','payments','stuvin_bank_application_payment_journal'),
  ('20261026050000_bank_application_snapshot_guard','bank_receipt_applications','stuvin_bank_application_isolation'),
  ('20261027010000_bank_application_cancellations','bank_application_cancellations','stuvin_bank_application_cancellation_immutable'),
  ('20261027010000_bank_application_cancellations','bank_receipt_applications','stuvin_bank_application_command_state')
 ) AS expected(migration,table_name,trigger_name) LOOP
  IF EXISTS(SELECT 1 FROM public._prisma_migrations WHERE migration_name=a.migration AND finished_at IS NOT NULL AND rolled_back_at IS NULL)
    AND NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=to_regclass(format('public.%I',a.table_name))
      AND tgname=a.trigger_name AND NOT tgisinternal AND tgenabled='O') THEN
   RAISE EXCEPTION 'Immutable evidence trigger missing or disabled: %.%',a.table_name,a.trigger_name;
  END IF;
 END LOOP;
 IF to_regclass('public.refund_returns') IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='public.refund_returns'::regclass
    AND (SELECT oid FROM pg_roles WHERE rolname='stuvin_app')=ANY(polroles) AND polcmd='*'
    AND pg_get_expr(polqual,polrelid) IS NOT NULL AND pg_get_expr(polwithcheck,polrelid) IS NOT NULL) THEN
   RAISE EXCEPTION 'Refund return tenant policy is missing';
  END IF;
  FOREACH evidence_table IN ARRAY ARRAY['stuvin_app','stuvin_platform_admin'] LOOP
   IF NOT has_table_privilege(evidence_table,'public.refund_returns','SELECT')
     OR NOT has_table_privilege(evidence_table,'public.refund_returns','INSERT')
     OR has_table_privilege(evidence_table,'public.refund_returns','UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     OR has_any_column_privilege(evidence_table,'public.refund_returns','UPDATE,REFERENCES') THEN
    RAISE EXCEPTION 'Refund return evidence privileges widened for %',evidence_table;
   END IF;
  END LOOP;
 END IF;
 IF EXISTS(SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261026040000_bank_receipt_applications' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)
   AND to_regclass('public.bank_receipt_applications') IS NULL THEN RAISE EXCEPTION 'Applied bank receipt application schema is missing'; END IF;
 IF to_regclass('public.bank_receipt_applications') IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='public.bank_receipt_applications'::regclass
    AND (SELECT oid FROM pg_roles WHERE rolname='stuvin_app')=ANY(polroles) AND polcmd='*'
    AND pg_get_expr(polqual,polrelid) LIKE '%app.current_organization_id%'
    AND pg_get_expr(polwithcheck,polrelid) LIKE '%app.current_organization_id%') THEN RAISE EXCEPTION 'Bank receipt application tenant policy missing'; END IF;
  IF NOT has_table_privilege('stuvin_app','public.bank_receipt_applications','SELECT')
    OR NOT has_table_privilege('stuvin_app','public.bank_receipt_applications','INSERT')
    OR has_table_privilege('stuvin_app','public.bank_receipt_applications','UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_any_column_privilege('stuvin_app','public.bank_receipt_applications','UPDATE,REFERENCES')
    OR NOT has_table_privilege('stuvin_platform_admin','public.bank_receipt_applications','SELECT')
    OR has_table_privilege('stuvin_platform_admin','public.bank_receipt_applications','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_any_column_privilege('stuvin_platform_admin','public.bank_receipt_applications','INSERT,UPDATE,REFERENCES') THEN
      RAISE EXCEPTION 'Bank receipt application privileges widened'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='stuvin_guard_bank_receipt_application' AND NOT p.prosecdef AND p.proconfig=ARRAY['search_path=pg_catalog']) THEN
      RAISE EXCEPTION 'Bank receipt application trigger security changed'; END IF;
 END IF;
 IF to_regclass('public.bank_receipt_applications') IS NOT NULL THEN
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
    AND p.proname IN ('stuvin_guard_bank_application_payment','stuvin_require_bank_payment_application')
    AND NOT p.prosecdef AND p.proconfig=ARRAY['search_path=pg_catalog'])<>2 THEN RAISE EXCEPTION 'Bank application payment guard security changed'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.payments'::regclass AND tgname='stuvin_bank_application_payment_journal'
    AND tgdeferrable AND tginitdeferred AND tgenabled='O' AND NOT tgisinternal) THEN RAISE EXCEPTION 'Bank application payment journal must be deferred until commit'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261026050000_bank_application_snapshot_guard' AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN
  IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
    AND p.proname='stuvin_require_bank_application_read_committed' AND NOT p.prosecdef AND p.proconfig=ARRAY['search_path=pg_catalog']) THEN
      RAISE EXCEPTION 'Bank application snapshot guard security changed'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261027010000_bank_application_cancellations' AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN
  IF to_regclass('public.bank_application_cancellations') IS NULL THEN RAISE EXCEPTION 'Applied bank command cancellation schema is missing'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
    AND p.proname='stuvin_guard_bank_application_command_state' AND NOT p.prosecdef AND p.proconfig=ARRAY['search_path=pg_catalog']) THEN
      RAISE EXCEPTION 'Bank command cancellation trigger security changed'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='public.bank_application_cancellations'::regclass
    AND (SELECT oid FROM pg_roles WHERE rolname='stuvin_app')=ANY(polroles) AND polcmd='*'
    AND pg_get_expr(polqual,polrelid) LIKE '%app.current_organization_id%'
    AND pg_get_expr(polwithcheck,polrelid) LIKE '%app.current_organization_id%') THEN RAISE EXCEPTION 'Bank command cancellation tenant policy missing'; END IF;
  IF NOT has_table_privilege('stuvin_app','public.bank_application_cancellations','SELECT')
    OR NOT has_table_privilege('stuvin_app','public.bank_application_cancellations','INSERT')
    OR has_table_privilege('stuvin_app','public.bank_application_cancellations','UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_any_column_privilege('stuvin_app','public.bank_application_cancellations','UPDATE,REFERENCES')
    OR NOT has_table_privilege('stuvin_platform_admin','public.bank_application_cancellations','SELECT')
    OR has_table_privilege('stuvin_platform_admin','public.bank_application_cancellations','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_any_column_privilege('stuvin_platform_admin','public.bank_application_cancellations','INSERT,UPDATE,REFERENCES') THEN
      RAISE EXCEPTION 'Bank command cancellation privileges widened'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261026030000_payment_plan_commands' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)
   AND to_regclass('public.payment_plan_commands') IS NULL THEN RAISE EXCEPTION 'Applied payment plan command schema is missing'; END IF;
 IF to_regclass('public.payment_plan_commands') IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='public.payment_plan_commands'::regclass
    AND (SELECT oid FROM pg_roles WHERE rolname='stuvin_app')=ANY(polroles) AND polcmd='*'
    AND pg_get_expr(polqual,polrelid) LIKE '%app.current_organization_id%'
    AND pg_get_expr(polwithcheck,polrelid) LIKE '%app.current_organization_id%') THEN RAISE EXCEPTION 'Payment plan command tenant policy missing'; END IF;
  IF NOT has_table_privilege('stuvin_app','public.payment_plan_commands','SELECT')
    OR NOT has_table_privilege('stuvin_app','public.payment_plan_commands','INSERT')
    OR has_table_privilege('stuvin_app','public.payment_plan_commands','UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_any_column_privilege('stuvin_app','public.payment_plan_commands','UPDATE,REFERENCES')
    OR NOT has_table_privilege('stuvin_platform_admin','public.payment_plan_commands','SELECT')
    OR has_table_privilege('stuvin_platform_admin','public.payment_plan_commands','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_any_column_privilege('stuvin_platform_admin','public.payment_plan_commands','INSERT,UPDATE,REFERENCES') THEN
      RAISE EXCEPTION 'Payment plan command privileges widened'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='stuvin_guard_payment_plan_command' AND NOT p.prosecdef AND p.proconfig=ARRAY['search_path=pg_catalog']) THEN
      RAISE EXCEPTION 'Payment plan command trigger security changed'; END IF;
 END IF;
 IF to_regclass('public.bank_receipt_reviews') IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='public.bank_receipt_reviews'::regclass
    AND (SELECT oid FROM pg_roles WHERE rolname='stuvin_app')=ANY(polroles) AND polcmd='*'
    AND pg_get_expr(polqual,polrelid) IS NOT NULL AND pg_get_expr(polwithcheck,polrelid) IS NOT NULL) THEN
   RAISE EXCEPTION 'Bank receipt review tenant policy is missing';
  END IF;
  FOREACH evidence_table IN ARRAY ARRAY['stuvin_app','stuvin_platform_admin'] LOOP
   IF NOT has_table_privilege(evidence_table,'public.bank_receipt_reviews','SELECT')
     OR NOT has_table_privilege(evidence_table,'public.bank_receipt_reviews','INSERT')
     OR has_table_privilege(evidence_table,'public.bank_receipt_reviews','UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     OR has_any_column_privilege(evidence_table,'public.bank_receipt_reviews','UPDATE,REFERENCES') THEN
    RAISE EXCEPTION 'Bank receipt review evidence privileges widened for %',evidence_table;
   END IF;
  END LOOP;
 END IF;
 IF to_regclass('public.bank_receipts') IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='public.bank_receipts'::regclass
    AND (SELECT oid FROM pg_roles WHERE rolname='stuvin_app')=ANY(polroles) AND polcmd='*'
    AND pg_get_expr(polqual,polrelid) IS NOT NULL AND pg_get_expr(polwithcheck,polrelid) IS NOT NULL) THEN
   RAISE EXCEPTION 'Bank receipt tenant policy is missing';
  END IF;
  FOREACH evidence_table IN ARRAY ARRAY['stuvin_app','stuvin_platform_admin'] LOOP
   IF NOT has_table_privilege(evidence_table,'public.bank_receipts','SELECT')
     OR NOT has_table_privilege(evidence_table,'public.bank_receipts','INSERT')
     OR has_table_privilege(evidence_table,'public.bank_receipts','UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     OR has_any_column_privilege(evidence_table,'public.bank_receipts','UPDATE,REFERENCES') THEN
    RAISE EXCEPTION 'Bank receipt evidence privileges widened for %',evidence_table;
   END IF;
  END LOOP;
 END IF;
 FOREACH evidence_table IN ARRAY ARRAY['enrollment_billing_agreements','tuition_configuration_revisions','class_checkout_review_commands'] LOOP
  IF to_regclass(format('public.%I',evidence_table)) IS NULL THEN CONTINUE; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid=to_regclass(format('public.%I',evidence_table))
    AND (SELECT oid FROM pg_roles WHERE rolname='stuvin_app')=ANY(polroles) AND polcmd='*'
    AND pg_get_expr(polqual,polrelid) IS NOT NULL AND pg_get_expr(polwithcheck,polrelid) IS NOT NULL) THEN
   RAISE EXCEPTION 'Immutable evidence tenant policy is missing for %',evidence_table;
  END IF;
  IF NOT has_table_privilege('stuvin_app','public.'||evidence_table,'SELECT')
   OR NOT has_table_privilege('stuvin_app','public.'||evidence_table,'INSERT')
   OR has_table_privilege('stuvin_app','public.'||evidence_table,'UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   OR has_any_column_privilege('stuvin_app','public.'||evidence_table,'UPDATE,REFERENCES')
   OR NOT has_table_privilege('stuvin_platform_admin','public.'||evidence_table,'SELECT')
   OR NOT has_table_privilege('stuvin_platform_admin','public.'||evidence_table,'INSERT')
   OR NOT has_table_privilege('stuvin_platform_admin','public.'||evidence_table,'DELETE')
   OR has_table_privilege('stuvin_platform_admin','public.'||evidence_table,'UPDATE,TRUNCATE,REFERENCES,TRIGGER')
   OR has_any_column_privilege('stuvin_platform_admin','public.'||evidence_table,'UPDATE,REFERENCES') THEN
    RAISE EXCEPTION 'Immutable evidence privileges widened for %',evidence_table;
  END IF;
 END LOOP;
 IF to_regclass('public.class_checkout_review_cases') IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='public.class_checkout_review_cases'::regclass
    AND (SELECT oid FROM pg_roles WHERE rolname='stuvin_app')=ANY(polroles) AND polcmd='*'
    AND pg_get_expr(polqual,polrelid) IS NOT NULL AND pg_get_expr(polwithcheck,polrelid) IS NOT NULL) THEN
    RAISE EXCEPTION 'Class review case tenant policy is missing';
  END IF;
  IF NOT has_table_privilege('stuvin_app','public.class_checkout_review_cases','SELECT')
   OR NOT has_table_privilege('stuvin_app','public.class_checkout_review_cases','INSERT')
   OR NOT has_table_privilege('stuvin_app','public.class_checkout_review_cases','UPDATE')
   OR has_table_privilege('stuvin_app','public.class_checkout_review_cases','DELETE,TRUNCATE,REFERENCES,TRIGGER')
   OR has_any_column_privilege('stuvin_app','public.class_checkout_review_cases','REFERENCES')
   OR NOT has_table_privilege('stuvin_platform_admin','public.class_checkout_review_cases','SELECT')
   OR NOT has_table_privilege('stuvin_platform_admin','public.class_checkout_review_cases','INSERT')
   OR NOT has_table_privilege('stuvin_platform_admin','public.class_checkout_review_cases','UPDATE')
   OR NOT has_table_privilege('stuvin_platform_admin','public.class_checkout_review_cases','DELETE')
   OR has_table_privilege('stuvin_platform_admin','public.class_checkout_review_cases','TRUNCATE,REFERENCES,TRIGGER')
   OR has_any_column_privilege('stuvin_platform_admin','public.class_checkout_review_cases','REFERENCES') THEN
    RAISE EXCEPTION 'Class review case privileges widened or missing';
  END IF;
  FOR a IN SELECT * FROM (VALUES ('class_checkout_review_cases','class_review_case_evidence'),('class_checkout_review_commands','class_review_command_consistent')) AS expected(table_name,trigger_name) LOOP
    IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=to_regclass(format('public.%I',a.table_name)) AND tgname=a.trigger_name AND tgdeferrable AND tginitdeferred AND tgenabled='O') THEN
      RAISE EXCEPTION 'Class review evidence constraint must remain deferred: %',a.trigger_name;
    END IF;
  END LOOP;
 END IF;
 IF to_regclass('public.platform_studio_referrals') IS NOT NULL THEN
 IF has_table_privilege('stuvin_app','public.platform_studio_referrals','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  OR has_any_column_privilege('stuvin_app','public.platform_studio_referrals','SELECT,INSERT,UPDATE,REFERENCES') THEN
  RAISE EXCEPTION 'Platform referral privileges leaked to the business application role';
 END IF;
 END IF;
 IF to_regclass('public.email_dispatch_provider_receipts') IS NOT NULL THEN
 IF has_table_privilege('stuvin_app','public.email_dispatch_provider_receipts','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  OR has_any_column_privilege('stuvin_app','public.email_dispatch_provider_receipts','INSERT,REFERENCES') THEN
  RAISE EXCEPTION 'Receipt table privileges widened';
 END IF;
 FOR a IN SELECT attname,attnum FROM pg_attribute WHERE attrelid='public.email_dispatch_provider_receipts'::regclass AND attnum>0 AND NOT attisdropped LOOP
  IF has_column_privilege('stuvin_app','public.email_dispatch_provider_receipts',a.attnum,'UPDATE')
   IS DISTINCT FROM (a.attname IN ('status','errorCode','processedAt','updatedAt')) THEN RAISE EXCEPTION 'Receipt column privilege widened: %',a.attname; END IF;
 END LOOP;
 END IF;
 IF to_regclass('public.email_dispatch_verifications') IS NOT NULL THEN
 IF has_table_privilege('stuvin_app','public.email_dispatch_verifications','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
  RAISE EXCEPTION 'Verification table privileges widened';
 END IF;
 FOR a IN SELECT attname,attnum FROM pg_attribute WHERE attrelid='public.email_dispatch_verifications'::regclass AND attnum>0 AND NOT attisdropped LOOP
  IF has_column_privilege('stuvin_app','public.email_dispatch_verifications',a.attnum,'INSERT')
    IS DISTINCT FROM (a.attname IN ('id','dispatchId','scopeKey','actorId','snapshotHash'))
   OR has_column_privilege('stuvin_app','public.email_dispatch_verifications',a.attnum,'UPDATE')
    IS DISTINCT FROM (a.attname IN ('appliedAt','appliedBy','previousState','resultState')) THEN RAISE EXCEPTION 'Verification column privilege widened: %',a.attname; END IF;
 END LOOP;
 END IF;
END $$;

-- C1 two-party governance is not covered by organizationId-only bootstrap checks.
DO $$
DECLARE item TEXT; expected RECORD; fn RECORD; role_oid OID;
BEGIN
 IF EXISTS(SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261027020000_network_pass_agreements' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)
  AND (to_regclass('public.network_pass_agreements') IS NULL OR to_regclass('public.network_pass_commands') IS NULL) THEN
  RAISE EXCEPTION 'Applied network governance schema is missing'; END IF;
 IF to_regclass('public.network_pass_commands') IS NULL THEN RETURN; END IF;
 SELECT oid INTO role_oid FROM pg_roles WHERE rolname='stuvin_app';
 FOREACH item IN ARRAY ARRAY['network_membership_networks','network_membership_passes','network_pass_agreements','network_pass_commands','customer_network_pass_holders'] LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass(format('public.%I',item)) AND relrowsecurity AND relforcerowsecurity) THEN
   RAISE EXCEPTION 'Network participant RLS is missing for %',item; END IF;
  IF NOT has_table_privilege('stuvin_app','public.'||item,'SELECT') OR NOT has_table_privilege('stuvin_platform_admin','public.'||item,'SELECT')
   OR has_table_privilege('stuvin_platform_admin','public.'||item,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   OR has_any_column_privilege('stuvin_platform_admin','public.'||item,'INSERT,UPDATE,REFERENCES') THEN
   RAISE EXCEPTION 'Network platform privileges widened for %',item; END IF;
  IF item='customer_network_pass_holders' THEN
   IF has_table_privilege('stuvin_app','public.'||item,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_any_column_privilege('stuvin_app','public.'||item,'INSERT,UPDATE,REFERENCES') THEN
    RAISE EXCEPTION 'C1 holder writes must remain disabled'; END IF;
  ELSE
   IF NOT has_table_privilege('stuvin_app','public.'||item,'INSERT') OR has_table_privilege('stuvin_app','public.'||item,'DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_any_column_privilege('stuvin_app','public.'||item,'REFERENCES') THEN RAISE EXCEPTION 'Network writer privileges invalid for %',item; END IF;
   IF item='network_pass_agreements' THEN
    IF NOT has_table_privilege('stuvin_app','public.'||item,'UPDATE') THEN RAISE EXCEPTION 'Agreement projection UPDATE privilege missing'; END IF;
   ELSIF has_table_privilege('stuvin_app','public.'||item,'UPDATE') OR has_any_column_privilege('stuvin_app','public.'||item,'UPDATE') THEN
    RAISE EXCEPTION 'Immutable network privileges widened for %',item; END IF;
  END IF;
 END LOOP;
 FOR expected IN SELECT * FROM (VALUES
  ('network_membership_networks','network_owner_read','r'),('network_membership_networks','network_owner_insert','a'),
  ('network_membership_passes','network_pass_read','r'),('network_membership_passes','network_pass_insert','a'),
  ('network_pass_agreements','network_agreement_read','r'),('network_pass_agreements','network_agreement_insert','a'),('network_pass_agreements','network_agreement_update','w'),
  ('network_pass_commands','network_command_read','r'),('network_pass_commands','network_command_insert','a'),
  ('customer_network_pass_holders','network_holder_customer_owner_read','r')
 ) AS rules(table_name,policy_name,command) LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid=to_regclass(format('public.%I',expected.table_name)) AND polname=expected.policy_name
   AND polcmd::TEXT=expected.command AND polroles=ARRAY[role_oid] AND polpermissive) THEN
   RAISE EXCEPTION 'Network participant policy missing or invalid: %',expected.policy_name; END IF;
 END LOOP;
 FOR expected IN SELECT * FROM (VALUES ('network_membership_networks',2),('network_membership_passes',2),('network_pass_agreements',3),('network_pass_commands',2),('customer_network_pass_holders',1)) AS rules(table_name,policy_count) LOOP
  IF (SELECT count(*) FROM pg_policy WHERE polrelid=to_regclass(format('public.%I',expected.table_name)))<>expected.policy_count THEN
   RAISE EXCEPTION 'Unexpected permissive network policy for %',expected.table_name; END IF;
 END LOOP;
 FOR expected IN SELECT * FROM (VALUES
  ('network_membership_networks','stuvin_network_root_immutable',false),('network_membership_passes','stuvin_network_pass_immutable',false),
  ('network_membership_passes','stuvin_network_pass_journal',true),('network_pass_agreements','stuvin_network_agreement_transition',false),
  ('network_pass_agreements','stuvin_network_agreement_journal',true),('network_pass_commands','stuvin_network_command_immutable',false),
  ('network_pass_commands','stuvin_network_command_evidence',true)
 ) AS rules(table_name,trigger_name,deferred) LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=to_regclass(format('public.%I',expected.table_name)) AND tgname=expected.trigger_name
   AND NOT tgisinternal AND tgenabled='O' AND tgdeferrable=expected.deferred AND tginitdeferred=expected.deferred) THEN
   RAISE EXCEPTION 'Network authority trigger missing or invalid: %',expected.trigger_name; END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
  AND p.proname IN ('stuvin_network_permission_match','stuvin_network_context','stuvin_network_hash','stuvin_network_terms','stuvin_guard_network_pass','stuvin_guard_network_root','stuvin_guard_network_agreement','stuvin_guard_network_command','stuvin_network_projection_evidence','stuvin_network_command_evidence'))<>10 THEN
  RAISE EXCEPTION 'Network governance authority function inventory is incomplete'; END IF;
 FOR fn IN SELECT p.proname,p.prosecdef,p.proconfig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
  AND p.proname IN ('stuvin_network_permission_match','stuvin_network_context','stuvin_network_hash','stuvin_network_terms','stuvin_guard_network_pass','stuvin_guard_network_root','stuvin_guard_network_agreement','stuvin_guard_network_command','stuvin_network_projection_evidence','stuvin_network_command_evidence') LOOP
  IF fn.prosecdef OR NOT COALESCE(fn.proconfig,ARRAY[]::TEXT[]) @> ARRAY['search_path=pg_catalog'] THEN RAISE EXCEPTION 'Network function authority widened: %',fn.proname; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_constraint WHERE conname IN ('network_owner_organization_fk','network_member_organization_fk') AND NOT convalidated) THEN
  RAISE EXCEPTION 'Network legacy organization FK review remains open; preserve orphan evidence'; END IF;
END $$;

-- The partner lookup must not become a cross-studio Organization writer.
DO $$ DECLARE lookup REGCLASS:=to_regclass('public.stuvin_network_partner_lookup_rows'); BEGIN
 IF to_regclass('public.network_pass_commands') IS NULL THEN RETURN; END IF;
 IF lookup IS NULL THEN RAISE EXCEPTION 'Network partner lookup missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner WHERE c.oid=lookup AND c.relkind='v'
  AND r.rolname='stuvin_platform_admin' AND NOT r.rolsuper AND r.rolbypassrls
  AND 'security_barrier=true'=ANY(c.reloptions) AND NOT('security_invoker=true'=ANY(c.reloptions))) THEN
  RAISE EXCEPTION 'Network partner lookup owner/security configuration invalid'; END IF;
 IF (SELECT count(*) FROM pg_attribute WHERE attrelid=lookup AND attnum>0 AND NOT attisdropped)<>1
  OR NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=lookup AND attnum>0 AND NOT attisdropped AND attname='id' AND atttypid='text'::regtype) THEN
  RAISE EXCEPTION 'Network partner lookup exposes more than identity'; END IF;
 IF NOT has_table_privilege('stuvin_app',lookup,'SELECT')
  OR has_table_privilege('stuvin_app',lookup,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  OR has_any_column_privilege('stuvin_app',lookup,'INSERT,UPDATE,REFERENCES') THEN
  RAISE EXCEPTION 'Network partner lookup app writer widened'; END IF;
 IF pg_get_viewdef(lookup,true) NOT ILIKE '%FOR SHARE%' OR pg_get_viewdef(lookup,true) NOT LIKE '%stuvin_network_context%' OR pg_get_viewdef(lookup,true) NOT LIKE '%app.network_partner_id%' THEN
  RAISE EXCEPTION 'Network partner lookup authorization/lock missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.stuvin_network_partner_lookup(text)')
  AND NOT p.prosecdef AND p.provolatile='v' AND p.proconfig=ARRAY['search_path=pg_catalog']
  AND has_function_privilege('stuvin_app',p.oid,'EXECUTE')) THEN
  RAISE EXCEPTION 'Network partner lookup invoker authority missing'; END IF;
END $$;

-- STUVIN Appointments catalog verifier fragment — catalog, lifecycle and explicit authority selectors.
-- Run after the complete installer in the same transaction. No repair or data mutation.
DO $appointment_catalog_verify$
DECLARE name TEXT; relation REGCLASS; present INTEGER; policy RECORD; column_name TEXT;
BEGIN
 SELECT count(*) INTO present FROM unnest(ARRAY['appointment_catalog_revisions','appointment_catalog_categories','appointment_service_profiles','appointment_catalog_addons','appointment_service_addons','appointment_price_levels','appointment_instructor_levels','appointment_service_level_rates','appointment_instructor_service_rates','appointment_catalog_quotes']) t(name) WHERE to_regclass('public.'||t.name) IS NOT NULL;
 IF present=0 THEN
  IF EXISTS(SELECT 1 FROM public._prisma_migrations WHERE migration_name IN ('20261102010000_appointment_catalog_quotes','20261102020000_appointment_subscription_authority','20261102030000_appointment_authority_null_guards') AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN RAISE EXCEPTION 'Applied appointment catalog migration has no schema'; END IF;
  IF EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.appointments'::regclass AND attname='catalogQuoteId' AND attnum>0 AND NOT attisdropped) THEN RAISE EXCEPTION 'Appointment catalog schema missing while binding column exists'; END IF;
  RETURN; END IF;
 IF present<>10 THEN RAISE EXCEPTION 'Appointment catalog schema is incomplete'; END IF;
 FOREACH name IN ARRAY ARRAY['appointment_catalog_revisions','appointment_catalog_categories','appointment_service_profiles','appointment_catalog_addons','appointment_service_addons','appointment_price_levels','appointment_instructor_levels','appointment_service_level_rates','appointment_instructor_service_rates','appointment_catalog_quotes'] LOOP
  relation:=to_regclass('public.'||name);
  IF NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.oid=relation AND c.relrowsecurity AND c.relforcerowsecurity) THEN RAISE EXCEPTION 'Appointment catalog RLS missing: %',name; END IF;
  IF (SELECT count(*) FROM pg_policy WHERE polrelid=relation)<>1 THEN RAISE EXCEPTION 'Appointment catalog policy count invalid: %',name; END IF;
  SELECT * INTO policy FROM pg_policies WHERE schemaname='public' AND tablename=name AND policyname='tenant_catalog';
  IF NOT FOUND OR policy.roles<>ARRAY['stuvin_app']::NAME[] OR policy.cmd<>'ALL' OR policy.permissive<>'PERMISSIVE'
   OR regexp_replace(policy.qual,'[[:space:]()]','','g') IS DISTINCT FROM '"organizationId"=NULLIFcurrent_setting''app.current_organization_id''::text,true,''''::text'
   OR regexp_replace(policy.with_check,'[[:space:]()]','','g') IS DISTINCT FROM '"organizationId"=NULLIFcurrent_setting''app.current_organization_id''::text,true,''''::text' THEN RAISE EXCEPTION 'Appointment catalog policy boundary invalid: %',name; END IF;
  IF NOT has_table_privilege('stuvin_app',relation,'SELECT') OR NOT has_table_privilege('stuvin_app',relation,'INSERT')
   OR has_table_privilege('stuvin_app',relation,'DELETE,TRUNCATE,REFERENCES,TRIGGER')
   OR NOT has_table_privilege('stuvin_platform_admin',relation,'SELECT')
   OR has_table_privilege('stuvin_platform_admin',relation,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   OR has_any_column_privilege('stuvin_platform_admin',relation,'INSERT,REFERENCES')
   OR (has_any_column_privilege('stuvin_platform_admin',relation,'UPDATE') AND NOT (
    -- STUVIN C3 permits only the guarded id column needed by an owner-reader FOR SHARE.
    -- The C3 verifier below pins the exact function body and complete trigger/ACL contract.
    name='appointment_service_profiles' AND to_regclass('public.network_purchase_commands') IS NOT NULL
    AND EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=relation AND tgname='network_purchase_profile_lock_only'
     AND NOT tgisinternal AND tgenabled='O' AND tgtype=18 AND tgqual IS NULL AND tgnargs=0
     AND tgfoid=to_regprocedure('public.stuvin_network_purchase_profile_lock_only()'))
    AND NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=relation AND attnum>0 AND NOT attisdropped
     AND has_column_privilege('stuvin_platform_admin',relation,attname,'UPDATE') IS DISTINCT FROM (attname='id'))
   )) THEN RAISE EXCEPTION 'Appointment catalog table ACL widened: %',name; END IF;
  IF EXISTS(SELECT 1 FROM pg_class c,LATERAL aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) acl WHERE c.oid=relation AND acl.grantee=0)
   OR EXISTS(SELECT 1 FROM pg_attribute a,LATERAL aclexplode(a.attacl) acl WHERE a.attrelid=relation AND a.attnum>0 AND NOT a.attisdropped AND acl.grantee=0) THEN RAISE EXCEPTION 'Appointment catalog PUBLIC ACL widened: %',name; END IF;
  IF name='appointment_catalog_quotes' THEN
   IF has_table_privilege('stuvin_app',relation,'UPDATE') THEN RAISE EXCEPTION 'Appointment quote history UPDATE widened'; END IF;
   FOR column_name IN SELECT attname FROM pg_attribute WHERE attrelid=relation AND attnum>0 AND NOT attisdropped LOOP
    IF has_column_privilege('stuvin_app',relation,column_name,'UPDATE') IS DISTINCT FROM (column_name IN ('boundAppointmentId','revokedAt','revokedBySessionId')) THEN RAISE EXCEPTION 'Appointment quote column UPDATE widened: %',column_name; END IF;
   END LOOP;
  ELSIF NOT has_table_privilege('stuvin_app',relation,'UPDATE') THEN RAISE EXCEPTION 'Appointment catalog writer grant missing: %',name; END IF;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE t.tgrelid='public.appointment_catalog_revisions'::regclass AND t.tgname='appointment_catalog_revision_protocol' AND t.tgenabled='O' AND t.tgfoid='public.stuvin_appointment_revision_guard()'::regprocedure AND t.tgtype=31 AND NOT t.tgdeferrable) THEN RAISE EXCEPTION 'Appointment protocol trigger missing or altered: appointment_catalog_revision_protocol'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE t.tgrelid='public.appointment_catalog_categories'::regclass AND t.tgname='appointment_catalog_categories_mutation' AND t.tgenabled='O' AND t.tgfoid='public.stuvin_appointment_catalog_mutation()'::regprocedure AND t.tgtype=31 AND NOT t.tgdeferrable) THEN RAISE EXCEPTION 'Appointment protocol trigger missing or altered: appointment_catalog_categories_mutation'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE t.tgrelid='public.appointment_service_profiles'::regclass AND t.tgname='appointment_service_profiles_mutation' AND t.tgenabled='O' AND t.tgfoid='public.stuvin_appointment_catalog_mutation()'::regprocedure AND t.tgtype=31 AND NOT t.tgdeferrable) THEN RAISE EXCEPTION 'Appointment protocol trigger missing or altered: appointment_service_profiles_mutation'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE t.tgrelid='public.appointment_catalog_addons'::regclass AND t.tgname='appointment_catalog_addons_mutation' AND t.tgenabled='O' AND t.tgfoid='public.stuvin_appointment_catalog_mutation()'::regprocedure AND t.tgtype=31 AND NOT t.tgdeferrable) THEN RAISE EXCEPTION 'Appointment protocol trigger missing or altered: appointment_catalog_addons_mutation'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE t.tgrelid='public.appointment_service_addons'::regclass AND t.tgname='appointment_service_addons_mutation' AND t.tgenabled='O' AND t.tgfoid='public.stuvin_appointment_catalog_mutation()'::regprocedure AND t.tgtype=31 AND NOT t.tgdeferrable) THEN RAISE EXCEPTION 'Appointment protocol trigger missing or altered: appointment_service_addons_mutation'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE t.tgrelid='public.appointment_price_levels'::regclass AND t.tgname='appointment_price_levels_mutation' AND t.tgenabled='O' AND t.tgfoid='public.stuvin_appointment_catalog_mutation()'::regprocedure AND t.tgtype=31 AND NOT t.tgdeferrable) THEN RAISE EXCEPTION 'Appointment protocol trigger missing or altered: appointment_price_levels_mutation'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE t.tgrelid='public.appointment_instructor_levels'::regclass AND t.tgname='appointment_instructor_levels_mutation' AND t.tgenabled='O' AND t.tgfoid='public.stuvin_appointment_catalog_mutation()'::regprocedure AND t.tgtype=31 AND NOT t.tgdeferrable) THEN RAISE EXCEPTION 'Appointment protocol trigger missing or altered: appointment_instructor_levels_mutation'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE t.tgrelid='public.appointment_service_level_rates'::regclass AND t.tgname='appointment_service_level_rates_mutation' AND t.tgenabled='O' AND t.tgfoid='public.stuvin_appointment_catalog_mutation()'::regprocedure AND t.tgtype=31 AND NOT t.tgdeferrable) THEN RAISE EXCEPTION 'Appointment protocol trigger missing or altered: appointment_service_level_rates_mutation'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE t.tgrelid='public.appointment_instructor_service_rates'::regclass AND t.tgname='appointment_instructor_service_rates_mutation' AND t.tgenabled='O' AND t.tgfoid='public.stuvin_appointment_catalog_mutation()'::regprocedure AND t.tgtype=31 AND NOT t.tgdeferrable) THEN RAISE EXCEPTION 'Appointment protocol trigger missing or altered: appointment_instructor_service_rates_mutation'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE t.tgrelid='public.appointment_catalog_quotes'::regclass AND t.tgname='appointment_catalog_quote_protocol' AND t.tgenabled='O' AND t.tgfoid='public.stuvin_appointment_quote_guard()'::regprocedure AND t.tgtype=31 AND NOT t.tgdeferrable) THEN RAISE EXCEPTION 'Appointment protocol trigger missing or altered: appointment_catalog_quote_protocol'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE t.tgrelid='public.appointments'::regclass AND t.tgname='appointment_bound_commercial_protocol' AND t.tgenabled='O' AND t.tgfoid='public.stuvin_appointment_bound_commercial_guard()'::regprocedure AND t.tgtype=31 AND NOT t.tgdeferrable) THEN RAISE EXCEPTION 'Appointment protocol trigger missing or altered: appointment_bound_commercial_protocol'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE t.tgrelid='public.appointments'::regclass AND t.tgname='appointment_bound_quote_evidence' AND t.tgenabled='O' AND t.tgfoid='public.stuvin_appointment_bound_quote_evidence()'::regprocedure AND t.tgtype=21 AND t.tgdeferrable AND t.tginitdeferred) THEN RAISE EXCEPTION 'Appointment protocol trigger missing or altered: appointment_bound_quote_evidence'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.stuvin_appointment_money_scale(TEXT)') AND NOT p.prosecdef AND p.provolatile='i' AND p.prorettype='integer'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog'] AND p.prosrc=$appointment_source$ SELECT CASE WHEN currency IN ('BIF','CLP','DJF','GNF','JPY','KMF','KRW','MGA','PYG','RWF','UGX','VND','VUV','XAF','XOF','XPF') THEN 0 WHEN currency IN ('BHD','JOD','KWD','OMR','TND') THEN 3 ELSE 2 END $appointment_source$ AND has_function_privilege('stuvin_app',p.oid,'EXECUTE')=true AND NOT has_function_privilege('stuvin_platform_admin',p.oid,'EXECUTE') AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')) THEN RAISE EXCEPTION 'Appointment function authority/source invalid: stuvin_appointment_money_scale'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.stuvin_appointment_quote_hash(JSONB)') AND NOT p.prosecdef AND p.provolatile='i' AND p.prorettype='text'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog'] AND p.prosrc=$appointment_source$ SELECT encode(sha256(convert_to(value::TEXT,'UTF8')),'hex') $appointment_source$ AND has_function_privilege('stuvin_app',p.oid,'EXECUTE')=true AND NOT has_function_privilege('stuvin_platform_admin',p.oid,'EXECUTE') AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')) THEN RAISE EXCEPTION 'Appointment function authority/source invalid: stuvin_appointment_quote_hash'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.stuvin_appointment_permission_match(TEXT,TEXT)') AND NOT p.prosecdef AND p.provolatile='i' AND p.prorettype='boolean'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog'] AND p.prosrc=$appointment_source$
 SELECT granted IN ('*','org.admin') OR granted=required OR (
  split_part(granted,'.',1)=split_part(required,'.',1)
  AND (split_part(granted,'.',2)=split_part(required,'.',2) OR split_part(granted,'.',2)='*'
   OR (split_part(granted,'.',2)='manage' AND split_part(required,'.',2) IN ('read','write','delete','create','update','view')))
  AND (split_part(granted,'.',3)='' OR split_part(required,'.',3)='' OR split_part(granted,'.',3) IN ('*','workspace',split_part(required,'.',3)))
 );
$appointment_source$ AND has_function_privilege('stuvin_app',p.oid,'EXECUTE')=true AND NOT has_function_privilege('stuvin_platform_admin',p.oid,'EXECUTE') AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')) THEN RAISE EXCEPTION 'Appointment function authority/source invalid: stuvin_appointment_permission_match'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.stuvin_appointment_staff_context(TEXT)') AND NOT p.prosecdef AND p.provolatile='v' AND p.prorettype='boolean'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog'] AND p.prosrc=$appointment_source$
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
$appointment_source$ AND has_function_privilege('stuvin_app',p.oid,'EXECUTE')=true AND NOT has_function_privilege('stuvin_platform_admin',p.oid,'EXECUTE') AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')) THEN RAISE EXCEPTION 'Appointment function authority/source invalid: stuvin_appointment_staff_context'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.stuvin_appointment_history_actor(TEXT)') AND NOT p.prosecdef AND p.provolatile='v' AND p.prorettype='boolean'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog'] AND p.prosrc=$appointment_source$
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
END $appointment_source$ AND has_function_privilege('stuvin_app',p.oid,'EXECUTE')=true AND NOT has_function_privilege('stuvin_platform_admin',p.oid,'EXECUTE') AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')) THEN RAISE EXCEPTION 'Appointment function authority/source invalid: stuvin_appointment_history_actor'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.stuvin_appointment_actor(TEXT)') AND NOT p.prosecdef AND p.provolatile='v' AND p.prorettype='boolean'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog'] AND p.prosrc=$appointment_source$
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
END $appointment_source$ AND has_function_privilege('stuvin_app',p.oid,'EXECUTE')=true AND NOT has_function_privilege('stuvin_platform_admin',p.oid,'EXECUTE') AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')) THEN RAISE EXCEPTION 'Appointment function authority/source invalid: stuvin_appointment_actor'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.stuvin_appointment_revision_guard()') AND NOT p.prosecdef AND p.provolatile='v' AND p.prorettype='trigger'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog'] AND p.prosrc=$appointment_source$
BEGIN
 IF pg_trigger_depth()<2 OR TG_OP='DELETE' OR NEW."organizationId" IS DISTINCT FROM NULLIF(current_setting('app.current_organization_id',true),'') THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_CATALOG_REVISION_PROTOCOL_REQUIRED'; END IF;
 IF TG_OP='UPDATE' AND (NEW."organizationId"<>OLD."organizationId" OR NEW.version<>OLD.version+1) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_CATALOG_REVISION_INVALID'; END IF;
 NEW."updatedAt":=clock_timestamp() AT TIME ZONE 'UTC'; RETURN NEW;
END $appointment_source$ AND has_function_privilege('stuvin_app',p.oid,'EXECUTE')=false AND NOT has_function_privilege('stuvin_platform_admin',p.oid,'EXECUTE') AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')) THEN RAISE EXCEPTION 'Appointment function authority/source invalid: stuvin_appointment_revision_guard'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.stuvin_appointment_catalog_mutation()') AND NOT p.prosecdef AND p.provolatile='v' AND p.prorettype='trigger'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog'] AND p.prosrc=$appointment_source$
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
END $appointment_source$ AND has_function_privilege('stuvin_app',p.oid,'EXECUTE')=false AND NOT has_function_privilege('stuvin_platform_admin',p.oid,'EXECUTE') AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')) THEN RAISE EXCEPTION 'Appointment function authority/source invalid: stuvin_appointment_catalog_mutation'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.stuvin_appointment_quote_terms(TEXT,TEXT,TEXT,TEXT,JSONB,JSONB,TIMESTAMP,TEXT)') AND NOT p.prosecdef AND p.provolatile='v' AND p.prorettype='jsonb'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog'] AND p.prosrc=$appointment_source$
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
END $appointment_source$ AND has_function_privilege('stuvin_app',p.oid,'EXECUTE')=true AND NOT has_function_privilege('stuvin_platform_admin',p.oid,'EXECUTE') AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')) THEN RAISE EXCEPTION 'Appointment function authority/source invalid: stuvin_appointment_quote_terms'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.stuvin_appointment_quote_guard()') AND NOT p.prosecdef AND p.provolatile='v' AND p.prorettype='trigger'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog'] AND p.prosrc=$appointment_source$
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
END $appointment_source$ AND has_function_privilege('stuvin_app',p.oid,'EXECUTE')=false AND NOT has_function_privilege('stuvin_platform_admin',p.oid,'EXECUTE') AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')) THEN RAISE EXCEPTION 'Appointment function authority/source invalid: stuvin_appointment_quote_guard'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.stuvin_appointment_bound_commercial_guard()') AND NOT p.prosecdef AND p.provolatile='v' AND p.prorettype='trigger'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog'] AND p.prosrc=$appointment_source$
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
END $appointment_source$ AND has_function_privilege('stuvin_app',p.oid,'EXECUTE')=false AND NOT has_function_privilege('stuvin_platform_admin',p.oid,'EXECUTE') AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')) THEN RAISE EXCEPTION 'Appointment function authority/source invalid: stuvin_appointment_bound_commercial_guard'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.stuvin_appointment_bound_quote_evidence()') AND NOT p.prosecdef AND p.provolatile='v' AND p.prorettype='trigger'::regtype AND p.proconfig=ARRAY['search_path=pg_catalog'] AND p.prosrc=$appointment_source$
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
END $appointment_source$ AND has_function_privilege('stuvin_app',p.oid,'EXECUTE')=false AND NOT has_function_privilege('stuvin_platform_admin',p.oid,'EXECUTE') AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')) THEN RAISE EXCEPTION 'Appointment function authority/source invalid: stuvin_appointment_bound_quote_evidence'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_catalog_revisions'::regclass AND conname='appointment_catalog_revisions_organization_fk' AND contype='f' AND convalidated AND confrelid='public.organizations'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_revisions'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.organizations'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_revisions_organization_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_catalog_categories'::regclass AND conname='appointment_catalog_categories_organization_fk' AND contype='f' AND convalidated AND confrelid='public.organizations'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_categories'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.organizations'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_categories_organization_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_service_profiles'::regclass AND conname='appointment_service_profiles_organization_fk' AND contype='f' AND convalidated AND confrelid='public.organizations'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_profiles'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.organizations'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_service_profiles_organization_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_catalog_addons'::regclass AND conname='appointment_catalog_addons_organization_fk' AND contype='f' AND convalidated AND confrelid='public.organizations'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_addons'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.organizations'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_addons_organization_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_service_addons'::regclass AND conname='appointment_service_addons_organization_fk' AND contype='f' AND convalidated AND confrelid='public.organizations'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_addons'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.organizations'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_service_addons_organization_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_price_levels'::regclass AND conname='appointment_price_levels_organization_fk' AND contype='f' AND convalidated AND confrelid='public.organizations'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_price_levels'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.organizations'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_price_levels_organization_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_instructor_levels'::regclass AND conname='appointment_instructor_levels_organization_fk' AND contype='f' AND convalidated AND confrelid='public.organizations'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_instructor_levels'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.organizations'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_instructor_levels_organization_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_service_level_rates'::regclass AND conname='appointment_service_level_rates_organization_fk' AND contype='f' AND convalidated AND confrelid='public.organizations'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_level_rates'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.organizations'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_service_level_rates_organization_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_instructor_service_rates'::regclass AND conname='appointment_instructor_service_rates_organization_fk' AND contype='f' AND convalidated AND confrelid='public.organizations'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_instructor_service_rates'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.organizations'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_instructor_service_rates_organization_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_catalog_quotes'::regclass AND conname='appointment_catalog_quotes_organization_fk' AND contype='f' AND convalidated AND confrelid='public.organizations'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_quotes'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.organizations'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_quotes_organization_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_service_profiles'::regclass AND conname='appointment_catalog_binding_0_fk' AND contype='f' AND convalidated AND confrelid='public.offerings'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_profiles'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_profiles'::regclass AND attname='offeringId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.offerings'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.offerings'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_binding_0_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_service_profiles'::regclass AND conname='appointment_catalog_binding_1_fk' AND contype='f' AND convalidated AND confrelid='public.appointment_catalog_categories'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_profiles'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_profiles'::regclass AND attname='categoryId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_categories'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_categories'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_binding_1_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_service_addons'::regclass AND conname='appointment_catalog_binding_2_fk' AND contype='f' AND convalidated AND confrelid='public.appointment_service_profiles'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_addons'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_addons'::regclass AND attname='serviceId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_profiles'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_profiles'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_binding_2_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_service_addons'::regclass AND conname='appointment_catalog_binding_3_fk' AND contype='f' AND convalidated AND confrelid='public.appointment_catalog_addons'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_addons'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_addons'::regclass AND attname='addonId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_addons'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_addons'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_binding_3_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_instructor_levels'::regclass AND conname='appointment_catalog_binding_4_fk' AND contype='f' AND convalidated AND confrelid='public.instructor_profiles'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_instructor_levels'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_instructor_levels'::regclass AND attname='instructorId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.instructor_profiles'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.instructor_profiles'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_binding_4_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_instructor_levels'::regclass AND conname='appointment_catalog_binding_5_fk' AND contype='f' AND convalidated AND confrelid='public.appointment_price_levels'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_instructor_levels'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_instructor_levels'::regclass AND attname='levelId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_price_levels'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_price_levels'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_binding_5_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_service_level_rates'::regclass AND conname='appointment_catalog_binding_6_fk' AND contype='f' AND convalidated AND confrelid='public.appointment_service_profiles'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_level_rates'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_level_rates'::regclass AND attname='serviceId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_profiles'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_profiles'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_binding_6_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_service_level_rates'::regclass AND conname='appointment_catalog_binding_7_fk' AND contype='f' AND convalidated AND confrelid='public.appointment_price_levels'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_level_rates'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_level_rates'::regclass AND attname='levelId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_price_levels'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_price_levels'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_binding_7_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_instructor_service_rates'::regclass AND conname='appointment_catalog_binding_8_fk' AND contype='f' AND convalidated AND confrelid='public.appointment_service_profiles'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_instructor_service_rates'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_instructor_service_rates'::regclass AND attname='serviceId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_profiles'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_profiles'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_binding_8_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_instructor_service_rates'::regclass AND conname='appointment_catalog_binding_9_fk' AND contype='f' AND convalidated AND confrelid='public.instructor_profiles'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_instructor_service_rates'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_instructor_service_rates'::regclass AND attname='instructorId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.instructor_profiles'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.instructor_profiles'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_binding_9_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_catalog_quotes'::regclass AND conname='appointment_catalog_binding_10_fk' AND contype='f' AND convalidated AND confrelid='public.appointment_service_profiles'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_quotes'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_quotes'::regclass AND attname='serviceId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_profiles'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_service_profiles'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_binding_10_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_catalog_quotes'::regclass AND conname='appointment_catalog_binding_11_fk' AND contype='f' AND convalidated AND confrelid='public.offerings'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_quotes'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_quotes'::regclass AND attname='offeringId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.offerings'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.offerings'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_binding_11_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_catalog_quotes'::regclass AND conname='appointment_catalog_binding_12_fk' AND contype='f' AND convalidated AND confrelid='public.instructor_profiles'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_quotes'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_quotes'::regclass AND attname='instructorId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.instructor_profiles'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.instructor_profiles'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_binding_12_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_catalog_quotes'::regclass AND conname='appointment_catalog_binding_13_fk' AND contype='f' AND convalidated AND confrelid='public.locations'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_quotes'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_quotes'::regclass AND attname='locationId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.locations'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.locations'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_binding_13_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_catalog_quotes'::regclass AND conname='appointment_catalog_binding_14_fk' AND contype='f' AND convalidated AND confrelid='public.rooms'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_quotes'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_quotes'::regclass AND attname='roomId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.rooms'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.rooms'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_binding_14_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointments'::regclass AND conname='appointment_catalog_quote_fk' AND contype='f' AND convalidated AND confrelid='public.appointment_catalog_quotes'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointments'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointments'::regclass AND attname='catalogQuoteId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_quotes'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_quotes'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND NOT condeferrable AND NOT condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_quote_fk'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointment_catalog_quotes'::regclass AND conname='appointment_catalog_bound_appointment_fk' AND contype='f' AND convalidated AND confrelid='public.appointments'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_quotes'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointment_catalog_quotes'::regclass AND attname='boundAppointmentId' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointments'::regclass AND attname='organizationId' AND attnum>0 AND NOT attisdropped),(SELECT attnum FROM pg_attribute WHERE attrelid='public.appointments'::regclass AND attname='id' AND attnum>0 AND NOT attisdropped)]::SMALLINT[] AND confdeltype='r' AND confupdtype='a' AND confmatchtype='s' AND condeferrable AND condeferred) THEN RAISE EXCEPTION 'Appointment tenant binding missing or altered: appointment_catalog_bound_appointment_fk'; END IF;
END $appointment_catalog_verify$;

DO $tuition_return144_verify$
DECLARE item text; actor text; fn text; guard record;
BEGIN
 IF EXISTS(SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261117020000_tuition_refund_return_compensation' AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN
  FOREACH item IN ARRAY ARRAY['tuition_refund_return_resolutions','tuition_refund_return_compensations'] LOOP
   IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('public.'||item) AND relrowsecurity AND relforcerowsecurity)
     OR (SELECT count(*) FROM pg_policy WHERE polrelid=to_regclass('public.'||item))<>1
     OR NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid=to_regclass('public.'||item) AND polcmd='*'
       AND polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='stuvin_app')]
       AND pg_get_expr(polqual,polrelid) LIKE '%organizationId%app.current_organization_id%'
       AND pg_get_expr(polwithcheck,polrelid) LIKE '%organizationId%app.current_organization_id%') THEN
     RAISE EXCEPTION 'STUVIN144 tenant policy missing or altered: %',item;
   END IF;
   FOREACH actor IN ARRAY ARRAY['stuvin_app','stuvin_platform_admin'] LOOP
    IF NOT has_table_privilege(actor,'public.'||item,'SELECT') OR NOT has_table_privilege(actor,'public.'||item,'INSERT')
      OR has_table_privilege(actor,'public.'||item,'DELETE,TRUNCATE,REFERENCES,TRIGGER')
      OR has_any_column_privilege(actor,'public.'||item,'REFERENCES')
      OR (item='tuition_refund_return_compensations' AND (has_table_privilege(actor,'public.'||item,'UPDATE') OR has_any_column_privilege(actor,'public.'||item,'UPDATE')))
      OR (item='tuition_refund_return_resolutions' AND NOT has_table_privilege(actor,'public.'||item,'UPDATE')) THEN
      RAISE EXCEPTION 'STUVIN144 evidence authority invalid: % %',actor,item;
    END IF;
   END LOOP;
  END LOOP;
  IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('public.tuition_refund_return_compensation_facts') AND relkind='v' AND reloptions @> ARRAY['security_invoker=true']) THEN
    RAISE EXCEPTION 'STUVIN144 compensation view must preserve invoker RLS';
  END IF;
  FOREACH fn IN ARRAY ARRAY['stuvin_guard_tuition_refund_return_budget()','stuvin_after_tuition_refund_return()',
   'stuvin_guard_tuition_return_compensation()','stuvin_guard_tuition_return_ledger()','stuvin_check_tuition_return_ledger_link()',
   'stuvin_tuition_return_invoice_fence()','stuvin_guard_tuition_return_pending_command()',
   'stuvin_guard_tuition_return_resolution()','stuvin_audit_tuition_return_resolution()',
   'stuvin_tuition_return_journal_proof(text,text)','stuvin_guard_tuition_return_journal_evidence()',
   'stuvin_process_tuition_refund_return(text,text)','stuvin_lock_tuition_return_context(text,text)',
   'stuvin_tuition_reversal_identity_proof(public.tuition_ledger_entries)','stuvin_tuition_reversal_proof(public.tuition_ledger_entries)'] LOOP
   IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.'||fn) AND NOT prosecdef AND provolatile='v' AND proconfig=ARRAY['search_path=pg_catalog']) THEN
    RAISE EXCEPTION 'STUVIN144 function authority missing or altered: %',fn;
   END IF;
  END LOOP;
  FOR guard IN SELECT * FROM (VALUES
   ('payments','stuvin_a_return_journal_guard'),('invoices','stuvin_a_return_journal_guard'),('refunds','stuvin_a_return_journal_guard'),
   ('refund_returns','stuvin_a_tuition_return_invoice_fence'),('refund_returns','stuvin_tuition_refund_return_enqueue'),
   ('tuition_refund_return_compensations','stuvin_tuition_return_compensation_guard'),
   ('tuition_refund_return_resolutions','stuvin_tuition_return_resolution_guard'),
   ('tuition_refund_return_resolutions','stuvin_tuition_return_resolution_audit'),
   ('tuition_ledger_entries','stuvin_a_return_ledger_guard'),('tuition_ledger_entries','stuvin_tuition_return_ledger_link'),
   ('payment_allocations','stuvin_a_tuition_return_pending_command'),('refunds','stuvin_a_tuition_return_pending_command')
  ) AS required(table_name,trigger_name) LOOP
   IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=to_regclass('public.'||guard.table_name) AND tgname=guard.trigger_name AND tgenabled='O' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'STUVIN144 evidence guard missing or disabled: %.%',guard.table_name,guard.trigger_name;
   END IF;
  END LOOP;
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.tuition_ledger_entries'::regclass AND tgname='stuvin_tuition_return_ledger_link' AND tgdeferrable AND tginitdeferred) THEN
   RAISE EXCEPTION 'STUVIN144 compensation link must be checked at commit';
  END IF;
 END IF;
END;
$tuition_return144_verify$;

-- STUVIN Teacher CREATE journal-local qualification after installer grants.
DO $verify$ DECLARE relation REGCLASS:=to_regclass('public.teacher_create_commands'); BEGIN
 IF relation IS NULL THEN
  IF EXISTS(SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261117030000_teacher_create_commands' AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN RAISE EXCEPTION 'Applied Teacher CREATE command schema is missing'; END IF;
  RETURN;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=relation AND relrowsecurity AND relforcerowsecurity) THEN RAISE EXCEPTION 'Teacher CREATE FORCE RLS missing'; END IF;
 IF (SELECT count(*) FROM pg_policy WHERE polrelid=relation)<>2 OR NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid=relation AND polname='teacher_create_command_read' AND polcmd='r' AND polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='stuvin_app')]) OR NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid=relation AND polname='teacher_create_command_insert' AND polcmd='a' AND polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='stuvin_app')]) THEN RAISE EXCEPTION 'Teacher CREATE command policies changed'; END IF;
 IF NOT has_table_privilege('stuvin_app',relation,'SELECT') OR NOT has_table_privilege('stuvin_app',relation,'INSERT') OR has_table_privilege('stuvin_app',relation,'UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege('stuvin_app',relation,'UPDATE,REFERENCES') THEN RAISE EXCEPTION 'Teacher CREATE command app privileges changed'; END IF;
 IF has_table_privilege('stuvin_platform_admin',relation,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege('stuvin_platform_admin',relation,'INSERT,UPDATE,REFERENCES') THEN RAISE EXCEPTION 'Teacher CREATE platform writer widened'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=relation AND tgname='stuvin_teacher_create_command_immutable' AND NOT tgisinternal AND tgenabled='O') THEN RAISE EXCEPTION 'Teacher CREATE journal guard missing'; END IF;
 IF (SELECT count(*) FROM pg_constraint WHERE conrelid=relation AND contype='f' AND convalidated)<>5 THEN RAISE EXCEPTION 'Teacher CREATE validated bindings missing'; END IF;
 IF (SELECT count(*) FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.stuvin_teacher_create_actor()'),to_regprocedure('public.stuvin_guard_teacher_create_command()')) AND NOT p.prosecdef AND p.proconfig=ARRAY['search_path=pg_catalog'])<>2 THEN RAISE EXCEPTION 'Teacher CREATE SQL authority changed'; END IF;
END $verify$;

-- STUVIN C2: exact grants, typed immutable evidence and narrow public projection.
-- STUVIN C2 verifier proposal. UNEXECUTED; raises rather than silently accepting missing C2.
DO $verify_c2$
DECLARE tab TEXT; obj OID; fn RECORD; trigger_count INTEGER; policy_count INTEGER; v RECORD;
BEGIN
 IF to_regclass('public.network_pass_c2_commands') IS NULL THEN
  IF EXISTS(SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261117040000_network_pass_eligibility_links' AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN RAISE EXCEPTION 'Applied C2 schema is missing'; END IF;
  RETURN;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='stuvin_app' AND NOT rolsuper AND NOT rolbypassrls)
  OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='stuvin_platform_admin' AND NOT rolsuper AND rolbypassrls) THEN RAISE EXCEPTION 'NETWORK_PASS_C2_ROLE_MODEL_INVALID'; END IF;
 FOREACH tab IN ARRAY ARRAY['network_pass_c2_commands','network_pass_c2_configs','network_pass_c2_targets','network_pass_c2_target_locations','network_pass_c2_config_revocations','network_pass_c2_links','network_pass_c2_link_revocations'] LOOP
  obj:=to_regclass('public.'||tab);
  IF obj IS NULL OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=obj AND relrowsecurity AND relforcerowsecurity) THEN RAISE EXCEPTION 'NETWORK_PASS_C2_FORCE_RLS_MISSING: %',tab; END IF;
  SELECT count(*) INTO policy_count FROM pg_policy WHERE polrelid=obj;
  IF policy_count<>2 OR EXISTS(SELECT 1 FROM pg_policy WHERE polrelid=obj AND (polcmd NOT IN ('r','a') OR NOT polpermissive OR polroles<>ARRAY[(SELECT oid FROM pg_roles WHERE rolname='stuvin_app')]::OID[])) THEN RAISE EXCEPTION 'NETWORK_PASS_C2_POLICY_SHAPE_INVALID: %',tab; END IF;
  IF NOT has_table_privilege('stuvin_app',obj,'SELECT') OR NOT has_table_privilege('stuvin_app',obj,'INSERT')
   OR has_table_privilege('stuvin_app',obj,'UPDATE') OR has_any_column_privilege('stuvin_app',obj,'UPDATE') OR has_table_privilege('stuvin_app',obj,'DELETE') OR has_table_privilege('stuvin_app',obj,'TRUNCATE')
   OR NOT has_table_privilege('stuvin_platform_admin',obj,'SELECT') OR has_table_privilege('stuvin_platform_admin',obj,'INSERT') OR has_any_column_privilege('stuvin_platform_admin',obj,'INSERT') OR has_table_privilege('stuvin_platform_admin',obj,'UPDATE') OR has_any_column_privilege('stuvin_platform_admin',obj,'UPDATE') OR has_table_privilege('stuvin_platform_admin',obj,'DELETE') OR has_table_privilege('stuvin_platform_admin',obj,'TRUNCATE') THEN RAISE EXCEPTION 'NETWORK_PASS_C2_TABLE_ACL_INVALID: %',tab; END IF;
  IF EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=obj AND contype='f' AND NOT convalidated) THEN RAISE EXCEPTION 'NETWORK_PASS_C2_UNVALIDATED_FK: %',tab; END IF;
  SELECT count(*) INTO trigger_count FROM pg_trigger WHERE tgrelid=obj AND NOT tgisinternal AND tgenabled='O';
  IF trigger_count<>(CASE WHEN tab IN ('network_pass_c2_targets','network_pass_c2_target_locations') THEN 1 ELSE 2 END) OR EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=obj AND NOT tgisinternal AND tgenabled<>'O') THEN RAISE EXCEPTION 'NETWORK_PASS_C2_TRIGGER_GUARD_MISSING: %',tab; END IF;
  IF tab NOT IN ('network_pass_c2_targets','network_pass_c2_target_locations') AND NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=obj AND NOT tgisinternal AND tgdeferrable AND tginitdeferred AND tgenabled='O') THEN RAISE EXCEPTION 'NETWORK_PASS_C2_DEFERRED_EVIDENCE_MISSING: %',tab; END IF;
 END LOOP;
 FOR fn IN SELECT p.*,p.oid::regprocedure signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND (p.proname LIKE 'stuvin_network_c2_%' OR p.proname LIKE 'stuvin_guard_network_c2_%') LOOP
  IF fn.prosecdef OR fn.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']::TEXT[] OR NOT has_function_privilege('stuvin_app',fn.oid,'EXECUTE')
   OR EXISTS(SELECT 1 FROM aclexplode(COALESCE(fn.proacl,acldefault('f',fn.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') THEN RAISE EXCEPTION 'NETWORK_PASS_C2_FUNCTION_SECURITY_INVALID: %',fn.signature; END IF;
  IF fn.proname NOT IN ('stuvin_network_c2_class_facts','stuvin_network_c2_service_facts') AND has_function_privilege('stuvin_platform_admin',fn.oid,'EXECUTE') THEN RAISE EXCEPTION 'NETWORK_PASS_C2_PLATFORM_FUNCTION_EXECUTE: %',fn.signature; END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('stuvin_network_c2_read','stuvin_network_c2_preview','stuvin_network_c2_command','stuvin_network_c2_recover','stuvin_network_c2_resolve_digest','stuvin_network_c2_link_delivery'))<>6 THEN RAISE EXCEPTION 'NETWORK_PASS_C2_API_FUNCTION_MISSING_OR_OVERLOADED'; END IF;
 FOR v IN SELECT c.oid,c.relname,c.reloptions,r.rolname owner FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('stuvin_network_c2_live_links','stuvin_network_c2_public_rows','stuvin_network_c2_delivery_rows','stuvin_network_c2_issuer_org_rows','stuvin_network_c2_issuer_subscription_rows') LOOP
  IF v.owner<>'stuvin_platform_admin' OR NOT ('security_barrier=true'=ANY(v.reloptions)) OR has_table_privilege('stuvin_app',v.oid,'INSERT') OR has_table_privilege('stuvin_app',v.oid,'UPDATE') OR has_table_privilege('stuvin_app',v.oid,'DELETE') THEN RAISE EXCEPTION 'NETWORK_PASS_C2_VIEW_BOUNDARY_INVALID: %',v.relname; END IF;
  IF v.relname='stuvin_network_c2_live_links' AND has_table_privilege('stuvin_app',v.oid,'SELECT') THEN RAISE EXCEPTION 'NETWORK_PASS_C2_INTERNAL_VIEW_EXPOSED'; END IF;
  IF v.relname<>'stuvin_network_c2_live_links' AND NOT has_table_privilege('stuvin_app',v.oid,'SELECT') THEN RAISE EXCEPTION 'NETWORK_PASS_C2_NARROW_VIEW_GRANT_MISSING'; END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('stuvin_network_c2_live_links','stuvin_network_c2_public_rows','stuvin_network_c2_delivery_rows','stuvin_network_c2_issuer_org_rows','stuvin_network_c2_issuer_subscription_rows') AND c.relkind='v')<>5 THEN RAISE EXCEPTION 'NETWORK_PASS_C2_READ_VIEW_MISSING'; END IF;
 IF (SELECT array_agg(attname::TEXT ORDER BY attnum) FROM pg_attribute WHERE attrelid='public.stuvin_network_c2_public_rows'::regclass AND attnum>0 AND NOT attisdropped)<>ARRAY['projection']::TEXT[] THEN RAISE EXCEPTION 'NETWORK_PASS_C2_PUBLIC_PROJECTION_WIDENED'; END IF;
 IF (SELECT array_agg(attname::TEXT ORDER BY attnum) FROM pg_attribute WHERE attrelid='public.stuvin_network_c2_delivery_rows'::regclass AND attnum>0 AND NOT attisdropped)<>ARRAY['organizationId','actorId','commandId','linkId','encryptedToken']::TEXT[] THEN RAISE EXCEPTION 'NETWORK_PASS_C2_DELIVERY_PROJECTION_WIDENED'; END IF;
 IF NOT has_table_privilege('stuvin_platform_admin','public.organizations','SELECT') OR NOT has_table_privilege('stuvin_platform_admin','public.organizations','UPDATE') OR NOT has_table_privilege('stuvin_platform_admin','public.platform_subscriptions','SELECT') OR NOT has_table_privilege('stuvin_platform_admin','public.platform_subscriptions','UPDATE') THEN RAISE EXCEPTION 'NETWORK_PASS_C2_EXISTING_METADATA_READER_LOCK_ACL_MISSING'; END IF;
 FOREACH tab IN ARRAY ARRAY['stuvin_network_c2_issuer_org_rows','stuvin_network_c2_issuer_subscription_rows'] LOOP
  IF (SELECT array_agg(attname::TEXT ORDER BY attnum) FROM pg_attribute WHERE attrelid=to_regclass('public.'||tab) AND attnum>0 AND NOT attisdropped)<>ARRAY['id','ready']::TEXT[] THEN RAISE EXCEPTION 'NETWORK_PASS_C2_ISSUER_READ_PROJECTION_WIDENED'; END IF;
 END LOOP;
END $verify_c2$;

-- STUVIN C3: immutable issuer purchase journal, exact ACLs and typed financial evidence.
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
