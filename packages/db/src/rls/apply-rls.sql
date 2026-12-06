-- ==============================================================================
-- STUVIN POSTGRESQL ROW LEVEL SECURITY (RLS) POLICIES — GATE R1.1
-- Strict Tenant Isolation — Zero GUC Privilege Elevation
-- Runtime Role: stuvin_app (NOBYPASSRLS, Tenant-Only)
-- Platform Role: stuvin_platform_admin (BYPASSRLS, Dedicated Admin Path)
-- Migration Role: stuvin (DDL Owner, SUPERUSER)
-- ==============================================================================

-- 1. Ensure stuvin_app exists with least privilege (NOBYPASSRLS)
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'stuvin_app') THEN
    CREATE ROLE stuvin_app WITH LOGIN PASSWORD 'stuvin_app_local_pwd' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  ELSE
    ALTER ROLE stuvin_app WITH NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END $$;

-- 2. Ensure stuvin_platform_admin exists as dedicated unprivileged platform admin role (BYPASSRLS, NOSUPERUSER)
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'stuvin_platform_admin') THEN
    CREATE ROLE stuvin_platform_admin WITH LOGIN PASSWORD 'stuvin_platform_admin_local_pwd' NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
  ELSE
    ALTER ROLE stuvin_platform_admin WITH NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
  END IF;
END $$;

-- 3. Grant schema permissions to both runtime roles
GRANT USAGE ON SCHEMA public TO stuvin_app, stuvin_platform_admin;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO stuvin_app, stuvin_platform_admin;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO stuvin_app, stuvin_platform_admin;


-- 2026-10-15 customer intake and LMS tables are created after the original
-- table inventory above. Keep this installer idempotent for restored databases.
DO $$
DECLARE tenant_table text;
BEGIN
  FOREACH tenant_table IN ARRAY ARRAY[
    'intake_forms',
    'intake_form_submissions',
    'customer_lesson_progress',
    'customer_documents',
    'member_provider_operations',
    'member_provider_invoice_settlements',
    'member_provider_webhook_events',
    'refund_returns',
    'member_plan_changes',
    'network_studio_members',
    'notification_provider_attempts',
    'class_checkout_review_cases',
    'class_checkout_review_commands',
    'payment_plan_commands',
    'bank_receipt_applications',
    'bank_application_cancellations'
  ] LOOP
    IF to_regclass(format('public.%I', tenant_table)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tenant_table);
      EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tenant_table);
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'tenant_isolation_' || tenant_table, tenant_table);
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO stuvin_app USING ("organizationId" = NULLIF(current_setting(''app.current_organization_id'', true), '''')) WITH CHECK ("organizationId" = NULLIF(current_setting(''app.current_organization_id'', true), ''''))',
        'tenant_isolation_' || tenant_table,
        tenant_table
      );
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO stuvin_app, stuvin_platform_admin', tenant_table);
    END IF;
  END LOOP;
END $$;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO stuvin_app, stuvin_platform_admin;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO stuvin_app, stuvin_platform_admin;

-- Revoke role elevation paths: stuvin_app cannot SET ROLE to stuvin or stuvin_platform_admin
REVOKE ALL PRIVILEGES ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO PUBLIC;

-- 4. Organizations Root Table Policy (Uses id instead of organizationId)
ALTER TABLE public."organizations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."organizations" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_organizations ON public."organizations";
DROP POLICY IF EXISTS tenant_modify_organizations ON public."organizations";
DROP POLICY IF EXISTS tenant_update_organizations ON public."organizations";
DROP POLICY IF EXISTS tenant_delete_organizations ON public."organizations";
DROP POLICY IF EXISTS tenant_insert_organizations ON public."organizations";
DROP POLICY IF EXISTS tenant_read_organizations ON public."organizations";

CREATE POLICY tenant_update_organizations ON public."organizations"
  FOR UPDATE TO stuvin_app
  USING ("id" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("id" = NULLIF(current_setting('app.current_organization_id', true), ''));

CREATE POLICY tenant_delete_organizations ON public."organizations"
  FOR DELETE TO stuvin_app
  USING ("id" = NULLIF(current_setting('app.current_organization_id', true), ''));

CREATE POLICY tenant_insert_organizations ON public."organizations"
  FOR INSERT TO stuvin_app
  WITH CHECK (true);

CREATE POLICY tenant_read_organizations ON public."organizations"
  FOR SELECT TO stuvin_app
  USING (true);

-- 5. Core Tenant Tables — Pure Tenant Isolation (NO GUC bypass switches)

-- Table: app_activations
ALTER TABLE public."app_activations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."app_activations" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_app_activations ON public."app_activations";
CREATE POLICY tenant_isolation_app_activations ON public."app_activations"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: appointment_resources
ALTER TABLE public."appointment_resources" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."appointment_resources" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_appointment_resources ON public."appointment_resources";
CREATE POLICY tenant_isolation_appointment_resources ON public."appointment_resources"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: appointments
ALTER TABLE public."appointments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."appointments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_appointments ON public."appointments";
CREATE POLICY tenant_isolation_appointments ON public."appointments"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: attendance_records
ALTER TABLE public."attendance_records" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."attendance_records" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_attendance_records ON public."attendance_records";
CREATE POLICY tenant_isolation_attendance_records ON public."attendance_records"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: audit_logs_business
ALTER TABLE public."audit_logs_business" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."audit_logs_business" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_audit_logs_business ON public."audit_logs_business";
CREATE POLICY tenant_isolation_audit_logs_business ON public."audit_logs_business"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: automation_enrollments
ALTER TABLE public."automation_enrollments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."automation_enrollments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_automation_enrollments ON public."automation_enrollments";
CREATE POLICY tenant_isolation_automation_enrollments ON public."automation_enrollments"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: automation_execution_attempts
ALTER TABLE public."automation_execution_attempts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."automation_execution_attempts" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_automation_execution_attempts ON public."automation_execution_attempts";
CREATE POLICY tenant_isolation_automation_execution_attempts ON public."automation_execution_attempts"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: automation_journey_versions
ALTER TABLE public."automation_journey_versions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."automation_journey_versions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_automation_journey_versions ON public."automation_journey_versions";
CREATE POLICY tenant_isolation_automation_journey_versions ON public."automation_journey_versions"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: automation_journeys
ALTER TABLE public."automation_journeys" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."automation_journeys" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_automation_journeys ON public."automation_journeys";
CREATE POLICY tenant_isolation_automation_journeys ON public."automation_journeys"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: automation_step_executions
ALTER TABLE public."automation_step_executions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."automation_step_executions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_automation_step_executions ON public."automation_step_executions";
CREATE POLICY tenant_isolation_automation_step_executions ON public."automation_step_executions"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: campaign_delivery_attempts
ALTER TABLE public."campaign_delivery_attempts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."campaign_delivery_attempts" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_campaign_delivery_attempts ON public."campaign_delivery_attempts";
CREATE POLICY tenant_isolation_campaign_delivery_attempts ON public."campaign_delivery_attempts"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: campaign_recipients
ALTER TABLE public."campaign_recipients" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."campaign_recipients" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_campaign_recipients ON public."campaign_recipients";
CREATE POLICY tenant_isolation_campaign_recipients ON public."campaign_recipients"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: class_reviews
ALTER TABLE public."class_reviews" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."class_reviews" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_class_reviews ON public."class_reviews";
CREATE POLICY tenant_isolation_class_reviews ON public."class_reviews"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: class_schedules
ALTER TABLE public."class_schedules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."class_schedules" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_class_schedules ON public."class_schedules";
CREATE POLICY tenant_isolation_class_schedules ON public."class_schedules"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: class_sessions
ALTER TABLE public."class_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."class_sessions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_class_sessions ON public."class_sessions";
CREATE POLICY tenant_isolation_class_sessions ON public."class_sessions"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: community_access_grants
ALTER TABLE public."community_access_grants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."community_access_grants" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_community_access_grants ON public."community_access_grants";
CREATE POLICY tenant_isolation_community_access_grants ON public."community_access_grants"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: community_access_tier_rules
ALTER TABLE public."community_access_tier_rules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."community_access_tier_rules" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_community_access_tier_rules ON public."community_access_tier_rules";
CREATE POLICY tenant_isolation_community_access_tier_rules ON public."community_access_tier_rules"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: community_access_tiers
ALTER TABLE public."community_access_tiers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."community_access_tiers" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_community_access_tiers ON public."community_access_tiers";
CREATE POLICY tenant_isolation_community_access_tiers ON public."community_access_tiers"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: community_comments
ALTER TABLE public."community_comments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."community_comments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_community_comments ON public."community_comments";
CREATE POLICY tenant_isolation_community_comments ON public."community_comments"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: community_moderation_events
ALTER TABLE public."community_moderation_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."community_moderation_events" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_community_moderation_events ON public."community_moderation_events";
CREATE POLICY tenant_isolation_community_moderation_events ON public."community_moderation_events"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: community_post_audiences
ALTER TABLE public."community_post_audiences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."community_post_audiences" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_community_post_audiences ON public."community_post_audiences";
CREATE POLICY tenant_isolation_community_post_audiences ON public."community_post_audiences"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: community_post_media_attachments
ALTER TABLE public."community_post_media_attachments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."community_post_media_attachments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_community_post_media_attachments ON public."community_post_media_attachments";
CREATE POLICY tenant_isolation_community_post_media_attachments ON public."community_post_media_attachments"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: community_post_revisions
ALTER TABLE public."community_post_revisions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."community_post_revisions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_community_post_revisions ON public."community_post_revisions";
CREATE POLICY tenant_isolation_community_post_revisions ON public."community_post_revisions"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: community_posts
ALTER TABLE public."community_posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."community_posts" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_community_posts ON public."community_posts";
CREATE POLICY tenant_isolation_community_posts ON public."community_posts"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: community_rate_limit_hits
ALTER TABLE public."community_rate_limit_hits" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."community_rate_limit_hits" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_community_rate_limit_hits ON public."community_rate_limit_hits";
CREATE POLICY tenant_isolation_community_rate_limit_hits ON public."community_rate_limit_hits"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: community_reactions
ALTER TABLE public."community_reactions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."community_reactions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_community_reactions ON public."community_reactions";
CREATE POLICY tenant_isolation_community_reactions ON public."community_reactions"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: credit_ledger_entries
ALTER TABLE public."credit_ledger_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."credit_ledger_entries" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_credit_ledger_entries ON public."credit_ledger_entries";
CREATE POLICY tenant_isolation_credit_ledger_entries ON public."credit_ledger_entries"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: custom_domains
ALTER TABLE public."custom_domains" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."custom_domains" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_custom_domains ON public."custom_domains";
CREATE POLICY tenant_isolation_custom_domains ON public."custom_domains"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: customer_communication_preferences
ALTER TABLE public."customer_communication_preferences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."customer_communication_preferences" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_customer_communication_preferences ON public."customer_communication_preferences";
CREATE POLICY tenant_isolation_customer_communication_preferences ON public."customer_communication_preferences"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: customer_custom_field_definitions
ALTER TABLE public."customer_custom_field_definitions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."customer_custom_field_definitions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_customer_custom_field_definitions ON public."customer_custom_field_definitions";
CREATE POLICY tenant_isolation_customer_custom_field_definitions ON public."customer_custom_field_definitions"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: customer_custom_field_values
ALTER TABLE public."customer_custom_field_values" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."customer_custom_field_values" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_customer_custom_field_values ON public."customer_custom_field_values";
CREATE POLICY tenant_isolation_customer_custom_field_values ON public."customer_custom_field_values"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: customer_health_scores
ALTER TABLE public."customer_health_scores" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."customer_health_scores" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_customer_health_scores ON public."customer_health_scores";
CREATE POLICY tenant_isolation_customer_health_scores ON public."customer_health_scores"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: customer_notes
ALTER TABLE public."customer_notes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."customer_notes" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_customer_notes ON public."customer_notes";
CREATE POLICY tenant_isolation_customer_notes ON public."customer_notes"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: customer_portal_accesses
ALTER TABLE public."customer_portal_accesses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."customer_portal_accesses" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_customer_portal_accesses ON public."customer_portal_accesses";
CREATE POLICY tenant_isolation_customer_portal_accesses ON public."customer_portal_accesses"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: customer_profiles
ALTER TABLE public."customer_profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."customer_profiles" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_customer_profiles ON public."customer_profiles";
CREATE POLICY tenant_isolation_customer_profiles ON public."customer_profiles"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: customer_retention_insights
ALTER TABLE public."customer_retention_insights" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."customer_retention_insights" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_customer_retention_insights ON public."customer_retention_insights";
CREATE POLICY tenant_isolation_customer_retention_insights ON public."customer_retention_insights"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: customer_relationships
ALTER TABLE public."customer_relationships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."customer_relationships" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_customer_relationships ON public."customer_relationships";
CREATE POLICY tenant_isolation_customer_relationships ON public."customer_relationships"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: customer_tag_assignments
ALTER TABLE public."customer_tag_assignments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."customer_tag_assignments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_customer_tag_assignments ON public."customer_tag_assignments";
CREATE POLICY tenant_isolation_customer_tag_assignments ON public."customer_tag_assignments"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: customer_tag_definitions
ALTER TABLE public."customer_tag_definitions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."customer_tag_definitions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_customer_tag_definitions ON public."customer_tag_definitions";
CREATE POLICY tenant_isolation_customer_tag_definitions ON public."customer_tag_definitions"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: customer_timeline_events
ALTER TABLE public."customer_timeline_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."customer_timeline_events" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_customer_timeline_events ON public."customer_timeline_events";
CREATE POLICY tenant_isolation_customer_timeline_events ON public."customer_timeline_events"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: daily_metric_snapshots
ALTER TABLE public."daily_metric_snapshots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."daily_metric_snapshots" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_daily_metric_snapshots ON public."daily_metric_snapshots";
CREATE POLICY tenant_isolation_daily_metric_snapshots ON public."daily_metric_snapshots"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: discounts
ALTER TABLE public."discounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."discounts" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_discounts ON public."discounts";
CREATE POLICY tenant_isolation_discounts ON public."discounts"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: email_delivery_logs
ALTER TABLE public."email_delivery_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."email_delivery_logs" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_email_delivery_logs ON public."email_delivery_logs";
CREATE POLICY tenant_isolation_email_delivery_logs ON public."email_delivery_logs"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: enrollments
ALTER TABLE public."enrollments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."enrollments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_enrollments ON public."enrollments";
CREATE POLICY tenant_isolation_enrollments ON public."enrollments"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: entitlements
ALTER TABLE public."entitlements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."entitlements" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_entitlements ON public."entitlements";
CREATE POLICY tenant_isolation_entitlements ON public."entitlements"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: feature_flags
ALTER TABLE public."feature_flags" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."feature_flags" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_feature_flags ON public."feature_flags";
CREATE POLICY tenant_isolation_feature_flags ON public."feature_flags"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: feedbacks
ALTER TABLE public."feedbacks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."feedbacks" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_feedbacks ON public."feedbacks";
CREATE POLICY tenant_isolation_feedbacks ON public."feedbacks"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: gift_card_ledger_entries
ALTER TABLE public."gift_card_ledger_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."gift_card_ledger_entries" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_gift_card_ledger_entries ON public."gift_card_ledger_entries";
CREATE POLICY tenant_isolation_gift_card_ledger_entries ON public."gift_card_ledger_entries"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: gift_cards
ALTER TABLE public."gift_cards" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."gift_cards" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_gift_cards ON public."gift_cards";
CREATE POLICY tenant_isolation_gift_cards ON public."gift_cards"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: inbox_conversation_events
ALTER TABLE public."inbox_conversation_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."inbox_conversation_events" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_inbox_conversation_events ON public."inbox_conversation_events";
CREATE POLICY tenant_isolation_inbox_conversation_events ON public."inbox_conversation_events"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: inbox_conversations
ALTER TABLE public."inbox_conversations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."inbox_conversations" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_inbox_conversations ON public."inbox_conversations";
CREATE POLICY tenant_isolation_inbox_conversations ON public."inbox_conversations"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: inbox_delivery_attempts
ALTER TABLE public."inbox_delivery_attempts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."inbox_delivery_attempts" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_inbox_delivery_attempts ON public."inbox_delivery_attempts";
CREATE POLICY tenant_isolation_inbox_delivery_attempts ON public."inbox_delivery_attempts"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: inbox_message_deliveries
ALTER TABLE public."inbox_message_deliveries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."inbox_message_deliveries" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_inbox_message_deliveries ON public."inbox_message_deliveries";
CREATE POLICY tenant_isolation_inbox_message_deliveries ON public."inbox_message_deliveries"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: inbox_messages
ALTER TABLE public."inbox_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."inbox_messages" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_inbox_messages ON public."inbox_messages";
CREATE POLICY tenant_isolation_inbox_messages ON public."inbox_messages"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: inbox_participants
ALTER TABLE public."inbox_participants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."inbox_participants" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_inbox_participants ON public."inbox_participants";
CREATE POLICY tenant_isolation_inbox_participants ON public."inbox_participants"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: inbox_rate_limit_hits
ALTER TABLE public."inbox_rate_limit_hits" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."inbox_rate_limit_hits" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_inbox_rate_limit_hits ON public."inbox_rate_limit_hits";
CREATE POLICY tenant_isolation_inbox_rate_limit_hits ON public."inbox_rate_limit_hits"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: inbox_read_cursors
ALTER TABLE public."inbox_read_cursors" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."inbox_read_cursors" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_inbox_read_cursors ON public."inbox_read_cursors";
CREATE POLICY tenant_isolation_inbox_read_cursors ON public."inbox_read_cursors"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: instructor_profiles
ALTER TABLE public."instructor_profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."instructor_profiles" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_instructor_profiles ON public."instructor_profiles";
CREATE POLICY tenant_isolation_instructor_profiles ON public."instructor_profiles"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: inventory_items
ALTER TABLE public."inventory_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."inventory_items" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_inventory_items ON public."inventory_items";
CREATE POLICY tenant_isolation_inventory_items ON public."inventory_items"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: inventory_ledger_entries
ALTER TABLE public."inventory_ledger_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."inventory_ledger_entries" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_inventory_ledger_entries ON public."inventory_ledger_entries";
CREATE POLICY tenant_isolation_inventory_ledger_entries ON public."inventory_ledger_entries"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: invitations
ALTER TABLE public."invitations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."invitations" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_invitations ON public."invitations";
CREATE POLICY tenant_isolation_invitations ON public."invitations"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: invoices
ALTER TABLE public."invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."invoices" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_invoices ON public."invoices";
CREATE POLICY tenant_isolation_invoices ON public."invoices"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: lead_activities
ALTER TABLE public."lead_activities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."lead_activities" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_lead_activities ON public."lead_activities";
CREATE POLICY tenant_isolation_lead_activities ON public."lead_activities"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: lead_pipeline_stages
ALTER TABLE public."lead_pipeline_stages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."lead_pipeline_stages" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_lead_pipeline_stages ON public."lead_pipeline_stages";
CREATE POLICY tenant_isolation_lead_pipeline_stages ON public."lead_pipeline_stages"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: lead_pipelines
ALTER TABLE public."lead_pipelines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."lead_pipelines" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_lead_pipelines ON public."lead_pipelines";
CREATE POLICY tenant_isolation_lead_pipelines ON public."lead_pipelines"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: leads
ALTER TABLE public."leads" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."leads" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_leads ON public."leads";
CREATE POLICY tenant_isolation_leads ON public."leads"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: locations
ALTER TABLE public."locations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."locations" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_locations ON public."locations";
CREATE POLICY tenant_isolation_locations ON public."locations"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: loyalty_accounts
ALTER TABLE public."loyalty_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."loyalty_accounts" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_loyalty_accounts ON public."loyalty_accounts";
CREATE POLICY tenant_isolation_loyalty_accounts ON public."loyalty_accounts"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: loyalty_programs
ALTER TABLE public."loyalty_programs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."loyalty_programs" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_loyalty_programs ON public."loyalty_programs";
CREATE POLICY tenant_isolation_loyalty_programs ON public."loyalty_programs"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: loyalty_tiers
ALTER TABLE public."loyalty_tiers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."loyalty_tiers" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_loyalty_tiers ON public."loyalty_tiers";
CREATE POLICY tenant_isolation_loyalty_tiers ON public."loyalty_tiers"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: loyalty_transactions
ALTER TABLE public."loyalty_transactions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."loyalty_transactions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_loyalty_transactions ON public."loyalty_transactions";
CREATE POLICY tenant_isolation_loyalty_transactions ON public."loyalty_transactions"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: marketing_automation_rules
ALTER TABLE public."marketing_automation_rules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."marketing_automation_rules" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_marketing_automation_rules ON public."marketing_automation_rules";
CREATE POLICY tenant_isolation_marketing_automation_rules ON public."marketing_automation_rules"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: marketing_campaigns
ALTER TABLE public."marketing_campaigns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."marketing_campaigns" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_marketing_campaigns ON public."marketing_campaigns";
CREATE POLICY tenant_isolation_marketing_campaigns ON public."marketing_campaigns"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: marketing_consent_records
ALTER TABLE public."marketing_consent_records" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."marketing_consent_records" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_marketing_consent_records ON public."marketing_consent_records";
CREATE POLICY tenant_isolation_marketing_consent_records ON public."marketing_consent_records"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: marketing_segments
ALTER TABLE public."marketing_segments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."marketing_segments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_marketing_segments ON public."marketing_segments";
CREATE POLICY tenant_isolation_marketing_segments ON public."marketing_segments"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: marketing_suppressions
ALTER TABLE public."marketing_suppressions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."marketing_suppressions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_marketing_suppressions ON public."marketing_suppressions";
CREATE POLICY tenant_isolation_marketing_suppressions ON public."marketing_suppressions"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: marketing_templates
ALTER TABLE public."marketing_templates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."marketing_templates" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_marketing_templates ON public."marketing_templates";
CREATE POLICY tenant_isolation_marketing_templates ON public."marketing_templates"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: media_assets
ALTER TABLE public."media_assets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."media_assets" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_media_assets ON public."media_assets";
CREATE POLICY tenant_isolation_media_assets ON public."media_assets"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: media_collection_audiences
ALTER TABLE public."media_collection_audiences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."media_collection_audiences" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_media_collection_audiences ON public."media_collection_audiences";
CREATE POLICY tenant_isolation_media_collection_audiences ON public."media_collection_audiences"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: media_collection_items
ALTER TABLE public."media_collection_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."media_collection_items" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_media_collection_items ON public."media_collection_items";
CREATE POLICY tenant_isolation_media_collection_items ON public."media_collection_items"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: media_collections
ALTER TABLE public."media_collections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."media_collections" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_media_collections ON public."media_collections";
CREATE POLICY tenant_isolation_media_collections ON public."media_collections"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: media_processing_events
ALTER TABLE public."media_processing_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."media_processing_events" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_media_processing_events ON public."media_processing_events";
CREATE POLICY tenant_isolation_media_processing_events ON public."media_processing_events"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: media_upload_sessions
ALTER TABLE public."media_upload_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."media_upload_sessions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_media_upload_sessions ON public."media_upload_sessions";
CREATE POLICY tenant_isolation_media_upload_sessions ON public."media_upload_sessions"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: membership_freezes
ALTER TABLE public."membership_freezes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."membership_freezes" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_membership_freezes ON public."membership_freezes";
CREATE POLICY tenant_isolation_membership_freezes ON public."membership_freezes"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: memberships
ALTER TABLE public."memberships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."memberships" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_memberships ON public."memberships";
CREATE POLICY tenant_isolation_memberships ON public."memberships"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: mobile_push_subscriptions
ALTER TABLE public."mobile_push_subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."mobile_push_subscriptions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_mobile_push_subscriptions ON public."mobile_push_subscriptions";
CREATE POLICY tenant_isolation_mobile_push_subscriptions ON public."mobile_push_subscriptions"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: notification_deliveries
ALTER TABLE public."notification_deliveries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."notification_deliveries" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_notification_deliveries ON public."notification_deliveries";
CREATE POLICY tenant_isolation_notification_deliveries ON public."notification_deliveries"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: notification_templates
ALTER TABLE public."notification_templates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."notification_templates" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_notification_templates ON public."notification_templates";
CREATE POLICY tenant_isolation_notification_templates ON public."notification_templates"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: notifications
ALTER TABLE public."notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."notifications" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_notifications ON public."notifications";
CREATE POLICY tenant_isolation_notifications ON public."notifications"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: offering_location_availabilities
ALTER TABLE public."offering_location_availabilities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."offering_location_availabilities" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_offering_location_availabilities ON public."offering_location_availabilities";
CREATE POLICY tenant_isolation_offering_location_availabilities ON public."offering_location_availabilities"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: offering_prices
ALTER TABLE public."offering_prices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."offering_prices" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_offering_prices ON public."offering_prices";
CREATE POLICY tenant_isolation_offering_prices ON public."offering_prices"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: offerings
ALTER TABLE public."offerings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."offerings" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_offerings ON public."offerings";
CREATE POLICY tenant_isolation_offerings ON public."offerings"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: online_checkout_sessions
ALTER TABLE public."online_checkout_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."online_checkout_sessions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_online_checkout_sessions ON public."online_checkout_sessions";
CREATE POLICY tenant_isolation_online_checkout_sessions ON public."online_checkout_sessions"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: org_messaging_configs
ALTER TABLE public."org_messaging_configs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."org_messaging_configs" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_org_messaging_configs ON public."org_messaging_configs";
CREATE POLICY tenant_isolation_org_messaging_configs ON public."org_messaging_configs"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: outbox_events
ALTER TABLE public."outbox_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."outbox_events" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_outbox_events ON public."outbox_events";
CREATE POLICY tenant_isolation_outbox_events ON public."outbox_events"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: pay_rates
ALTER TABLE public."pay_rates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."pay_rates" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_pay_rates ON public."pay_rates";
CREATE POLICY tenant_isolation_pay_rates ON public."pay_rates"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: payment_allocations
ALTER TABLE public."payment_allocations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payment_allocations" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_payment_allocations ON public."payment_allocations";
CREATE POLICY tenant_isolation_payment_allocations ON public."payment_allocations"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: payment_plan_installments
ALTER TABLE public."payment_plan_installments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payment_plan_installments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_payment_plan_installments ON public."payment_plan_installments";
CREATE POLICY tenant_isolation_payment_plan_installments ON public."payment_plan_installments"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: payment_plans
ALTER TABLE public."payment_plans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payment_plans" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_payment_plans ON public."payment_plans";
CREATE POLICY tenant_isolation_payment_plans ON public."payment_plans"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: payment_provider_accounts
ALTER TABLE public."payment_provider_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payment_provider_accounts" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_payment_provider_accounts ON public."payment_provider_accounts";
CREATE POLICY tenant_isolation_payment_provider_accounts ON public."payment_provider_accounts"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: payment_transactions
ALTER TABLE public."payment_transactions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payment_transactions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_payment_transactions ON public."payment_transactions";
CREATE POLICY tenant_isolation_payment_transactions ON public."payment_transactions"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: payments
ALTER TABLE public."payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_payments ON public."payments";
CREATE POLICY tenant_isolation_payments ON public."payments"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: payroll_components
ALTER TABLE public."payroll_components" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payroll_components" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_payroll_components ON public."payroll_components";
CREATE POLICY tenant_isolation_payroll_components ON public."payroll_components"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: payroll_periods
ALTER TABLE public."payroll_periods" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payroll_periods" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_payroll_periods ON public."payroll_periods";
CREATE POLICY tenant_isolation_payroll_periods ON public."payroll_periods"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: payroll_records
ALTER TABLE public."payroll_records" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payroll_records" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_payroll_records ON public."payroll_records";
CREATE POLICY tenant_isolation_payroll_records ON public."payroll_records"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: platform_approval_requests
ALTER TABLE public."platform_approval_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."platform_approval_requests" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_platform_approval_requests ON public."platform_approval_requests";
CREATE POLICY tenant_isolation_platform_approval_requests ON public."platform_approval_requests"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: platform_dunning_cases
ALTER TABLE public."platform_dunning_cases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."platform_dunning_cases" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_platform_dunning_cases ON public."platform_dunning_cases";
CREATE POLICY tenant_isolation_platform_dunning_cases ON public."platform_dunning_cases"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: platform_invoices
ALTER TABLE public."platform_invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."platform_invoices" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_platform_invoices ON public."platform_invoices";
CREATE POLICY tenant_isolation_platform_invoices ON public."platform_invoices"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: platform_payment_events
ALTER TABLE public."platform_payment_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."platform_payment_events" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_platform_payment_events ON public."platform_payment_events";
CREATE POLICY tenant_isolation_platform_payment_events ON public."platform_payment_events"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: platform_payments
ALTER TABLE public."platform_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."platform_payments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_platform_payments ON public."platform_payments";
CREATE POLICY tenant_isolation_platform_payments ON public."platform_payments"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: platform_privacy_requests
ALTER TABLE public."platform_privacy_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."platform_privacy_requests" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_platform_privacy_requests ON public."platform_privacy_requests";
CREATE POLICY tenant_isolation_platform_privacy_requests ON public."platform_privacy_requests"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: platform_subscription_lifecycle_events
ALTER TABLE public."platform_subscription_lifecycle_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."platform_subscription_lifecycle_events" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_platform_subscription_lifecycle_events ON public."platform_subscription_lifecycle_events";
CREATE POLICY tenant_isolation_platform_subscription_lifecycle_events ON public."platform_subscription_lifecycle_events"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: platform_subscriptions
ALTER TABLE public."platform_subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."platform_subscriptions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_platform_subscriptions ON public."platform_subscriptions";
CREATE POLICY tenant_isolation_platform_subscriptions ON public."platform_subscriptions"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: platform_support_cases
ALTER TABLE public."platform_support_cases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."platform_support_cases" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_platform_support_cases ON public."platform_support_cases";
CREATE POLICY tenant_isolation_platform_support_cases ON public."platform_support_cases"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: pos_order_lines
ALTER TABLE public."pos_order_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."pos_order_lines" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_pos_order_lines ON public."pos_order_lines";
CREATE POLICY tenant_isolation_pos_order_lines ON public."pos_order_lines"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: pos_orders
ALTER TABLE public."pos_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."pos_orders" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_pos_orders ON public."pos_orders";
CREATE POLICY tenant_isolation_pos_orders ON public."pos_orders"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: referral_codes
ALTER TABLE public."referral_codes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."referral_codes" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_referral_codes ON public."referral_codes";
CREATE POLICY tenant_isolation_referral_codes ON public."referral_codes"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: referral_events
ALTER TABLE public."referral_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."referral_events" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_referral_events ON public."referral_events";
CREATE POLICY tenant_isolation_referral_events ON public."referral_events"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: resources
ALTER TABLE public."resources" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."resources" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_resources ON public."resources";
CREATE POLICY tenant_isolation_resources ON public."resources"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: rooms
ALTER TABLE public."rooms" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."rooms" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_rooms ON public."rooms";
CREATE POLICY tenant_isolation_rooms ON public."rooms"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: session_payroll_records
ALTER TABLE public."session_payroll_records" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."session_payroll_records" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_session_payroll_records ON public."session_payroll_records";
CREATE POLICY tenant_isolation_session_payroll_records ON public."session_payroll_records"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: simple_appointments
ALTER TABLE public."simple_appointments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."simple_appointments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_simple_appointments ON public."simple_appointments";
CREATE POLICY tenant_isolation_simple_appointments ON public."simple_appointments"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: spot_layouts
ALTER TABLE public."spot_layouts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."spot_layouts" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_spot_layouts ON public."spot_layouts";
CREATE POLICY tenant_isolation_spot_layouts ON public."spot_layouts"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: spots
ALTER TABLE public."spots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."spots" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_spots ON public."spots";
CREATE POLICY tenant_isolation_spots ON public."spots"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: staff_hours
ALTER TABLE public."staff_hours" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."staff_hours" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_staff_hours ON public."staff_hours";
CREATE POLICY tenant_isolation_staff_hours ON public."staff_hours"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: staff_profiles
ALTER TABLE public."staff_profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."staff_profiles" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_staff_profiles ON public."staff_profiles";
CREATE POLICY tenant_isolation_staff_profiles ON public."staff_profiles"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: staff_tasks
ALTER TABLE public."staff_tasks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."staff_tasks" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_staff_tasks ON public."staff_tasks";
CREATE POLICY tenant_isolation_staff_tasks ON public."staff_tasks"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: studio_tasks
ALTER TABLE public."studio_tasks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."studio_tasks" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_studio_tasks ON public."studio_tasks";
CREATE POLICY tenant_isolation_studio_tasks ON public."studio_tasks"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: subscriptions
ALTER TABLE public."subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."subscriptions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_subscriptions ON public."subscriptions";
CREATE POLICY tenant_isolation_subscriptions ON public."subscriptions"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: team_invitations
ALTER TABLE public."team_invitations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."team_invitations" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_team_invitations ON public."team_invitations";
CREATE POLICY tenant_isolation_team_invitations ON public."team_invitations"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: tenant_feature_overrides
ALTER TABLE public."tenant_feature_overrides" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."tenant_feature_overrides" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_tenant_feature_overrides ON public."tenant_feature_overrides";
CREATE POLICY tenant_isolation_tenant_feature_overrides ON public."tenant_feature_overrides"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: tenant_purchased_addons
ALTER TABLE public."tenant_purchased_addons" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."tenant_purchased_addons" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_tenant_purchased_addons ON public."tenant_purchased_addons";
CREATE POLICY tenant_isolation_tenant_purchased_addons ON public."tenant_purchased_addons"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: tenant_quota_overrides
ALTER TABLE public."tenant_quota_overrides" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."tenant_quota_overrides" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_tenant_quota_overrides ON public."tenant_quota_overrides";
CREATE POLICY tenant_isolation_tenant_quota_overrides ON public."tenant_quota_overrides"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: tuition_ledger_entries
ALTER TABLE public."tuition_ledger_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."tuition_ledger_entries" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_tuition_ledger_entries ON public."tuition_ledger_entries";
CREATE POLICY tenant_isolation_tuition_ledger_entries ON public."tuition_ledger_entries"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: tuition_ledgers
ALTER TABLE public."tuition_ledgers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."tuition_ledgers" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_tuition_ledgers ON public."tuition_ledgers";
CREATE POLICY tenant_isolation_tuition_ledgers ON public."tuition_ledgers"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: tuition_ledger_installments
ALTER TABLE public."tuition_ledger_installments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."tuition_ledger_installments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_tuition_ledger_installments ON public."tuition_ledger_installments";
CREATE POLICY tenant_isolation_tuition_ledger_installments ON public."tuition_ledger_installments"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: tuition_ledger_discounts
ALTER TABLE public."tuition_ledger_discounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."tuition_ledger_discounts" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_tuition_ledger_discounts ON public."tuition_ledger_discounts";
CREATE POLICY tenant_isolation_tuition_ledger_discounts ON public."tuition_ledger_discounts"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: usage_counters
ALTER TABLE public."usage_counters" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."usage_counters" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_usage_counters ON public."usage_counters";
CREATE POLICY tenant_isolation_usage_counters ON public."usage_counters"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: user_notification_preferences
ALTER TABLE public."user_notification_preferences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."user_notification_preferences" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_user_notification_preferences ON public."user_notification_preferences";
CREATE POLICY tenant_isolation_user_notification_preferences ON public."user_notification_preferences"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: workspaces
ALTER TABLE public."workspaces" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."workspaces" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_workspaces ON public."workspaces";
CREATE POLICY tenant_isolation_workspaces ON public."workspaces"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: signed_waivers
ALTER TABLE public."signed_waivers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."signed_waivers" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_signed_waivers ON public."signed_waivers";
CREATE POLICY tenant_isolation_signed_waivers ON public."signed_waivers"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );


-- Table: member_subscriptions
ALTER TABLE public."member_subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."member_subscriptions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_member_subscriptions ON public."member_subscriptions";
CREATE POLICY tenant_isolation_member_subscriptions ON public."member_subscriptions"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: member_subscription_periods
ALTER TABLE public."member_subscription_periods" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."member_subscription_periods" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_member_subscription_periods ON public."member_subscription_periods";
CREATE POLICY tenant_isolation_member_subscription_periods ON public."member_subscription_periods"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: member_provider_subscription_mappings
ALTER TABLE public."member_provider_subscription_mappings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."member_provider_subscription_mappings" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_member_provider_subscription_mappings ON public."member_provider_subscription_mappings";
CREATE POLICY tenant_isolation_member_provider_subscription_mappings ON public."member_provider_subscription_mappings"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: refunds
ALTER TABLE public."refunds" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."refunds" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_refunds ON public."refunds";
CREATE POLICY tenant_isolation_refunds ON public."refunds"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: payment_attempts
ALTER TABLE public."payment_attempts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payment_attempts" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_payment_attempts ON public."payment_attempts";
CREATE POLICY tenant_isolation_payment_attempts ON public."payment_attempts"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" IS NOT NULL AND "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" IS NOT NULL AND "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- Table: provider_customer_mappings
ALTER TABLE public."provider_customer_mappings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."provider_customer_mappings" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_provider_customer_mappings ON public."provider_customer_mappings";
CREATE POLICY tenant_isolation_provider_customer_mappings ON public."provider_customer_mappings"
  FOR ALL TO stuvin_app
  USING (
    ("domain" = 'MEMBER' AND EXISTS (
      SELECT 1 FROM public."customer_profiles" cp
      WHERE cp."id" = "provider_customer_mappings"."entityId"
        AND cp."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )) OR
    ("domain" = 'PLATFORM' AND "entityId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  )
  WITH CHECK (
    ("domain" = 'MEMBER' AND EXISTS (
      SELECT 1 FROM public."customer_profiles" cp
      WHERE cp."id" = "provider_customer_mappings"."entityId"
        AND cp."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )) OR
    ("domain" = 'PLATFORM' AND "entityId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  );

-- Table: provider_subscription_mappings
ALTER TABLE public."provider_subscription_mappings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."provider_subscription_mappings" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_provider_subscription_mappings ON public."provider_subscription_mappings";
CREATE POLICY tenant_isolation_provider_subscription_mappings ON public."provider_subscription_mappings"
  FOR ALL TO stuvin_app
  USING (
    EXISTS (
      SELECT 1 FROM public."platform_subscriptions" ps
      WHERE ps."id" = "provider_subscription_mappings"."subscriptionId"
        AND ps."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public."platform_subscriptions" ps
      WHERE ps."id" = "provider_subscription_mappings"."subscriptionId"
        AND ps."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )
  );

-- Table: platform_payment_events
ALTER TABLE public."platform_payment_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."platform_payment_events" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_platform_payment_events ON public."platform_payment_events";
CREATE POLICY tenant_isolation_platform_payment_events ON public."platform_payment_events"
  FOR ALL TO stuvin_app
  USING (
    "organizationId" IS NOT NULL AND "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  )
  WITH CHECK (
    "organizationId" IS NOT NULL AND "organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
  );

-- ==============================================================================
-- DOMAIN 01 / DOMAIN A & B: CHILD TABLES CORRELATED RLS (MISSION F03)
-- Strict Parent-Correlated Tenant Isolation for Tables Without Direct organizationId
-- ==============================================================================

-- 1. Table: invoice_lines -> invoices
ALTER TABLE public."invoice_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."invoice_lines" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_invoice_lines ON public."invoice_lines";
CREATE POLICY tenant_isolation_invoice_lines ON public."invoice_lines"
  FOR ALL TO stuvin_app
  USING (
    EXISTS (
      SELECT 1 FROM public."invoices" inv
      WHERE inv."id" = "invoice_lines"."invoiceId"
        AND inv."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public."invoices" inv
      WHERE inv."id" = "invoice_lines"."invoiceId"
        AND inv."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )
  );

-- 2. Table: platform_invoice_lines -> platform_invoices
ALTER TABLE public."platform_invoice_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."platform_invoice_lines" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_platform_invoice_lines ON public."platform_invoice_lines";
CREATE POLICY tenant_isolation_platform_invoice_lines ON public."platform_invoice_lines"
  FOR ALL TO stuvin_app
  USING (
    EXISTS (
      SELECT 1 FROM public."platform_invoices" pi
      WHERE pi."id" = "platform_invoice_lines"."platformInvoiceId"
        AND pi."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public."platform_invoices" pi
      WHERE pi."id" = "platform_invoice_lines"."platformInvoiceId"
        AND pi."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )
  );

-- 3. Table: platform_dunning_attempts -> platform_dunning_cases
ALTER TABLE public."platform_dunning_attempts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."platform_dunning_attempts" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_platform_dunning_attempts ON public."platform_dunning_attempts";
CREATE POLICY tenant_isolation_platform_dunning_attempts ON public."platform_dunning_attempts"
  FOR ALL TO stuvin_app
  USING (
    EXISTS (
      SELECT 1 FROM public."platform_dunning_cases" pdc
      WHERE pdc."id" = "platform_dunning_attempts"."caseId"
        AND pdc."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public."platform_dunning_cases" pdc
      WHERE pdc."id" = "platform_dunning_attempts"."caseId"
        AND pdc."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )
  );

-- 4. Table: platform_refunds -> platform_payments
ALTER TABLE public."platform_refunds" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."platform_refunds" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_platform_refunds ON public."platform_refunds";
CREATE POLICY tenant_isolation_platform_refunds ON public."platform_refunds"
  FOR ALL TO stuvin_app
  USING (
    EXISTS (
      SELECT 1 FROM public."platform_payments" pp
      WHERE pp."id" = "platform_refunds"."platformPaymentId"
        AND pp."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public."platform_payments" pp
      WHERE pp."id" = "platform_refunds"."platformPaymentId"
        AND pp."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )
  );

-- 5. Table: platform_impersonation_sessions -> platform_support_cases
ALTER TABLE public."platform_impersonation_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."platform_impersonation_sessions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_platform_impersonation_sessions ON public."platform_impersonation_sessions";
CREATE POLICY tenant_isolation_platform_impersonation_sessions ON public."platform_impersonation_sessions"
  FOR ALL TO stuvin_app
  USING (
    EXISTS (
      SELECT 1 FROM public."platform_support_cases" psc
      WHERE psc."id" = "platform_impersonation_sessions"."supportCaseId"
        AND psc."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public."platform_support_cases" psc
      WHERE psc."id" = "platform_impersonation_sessions"."supportCaseId"
        AND psc."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )
  );

-- 6. Table: platform_support_case_notes -> platform_support_cases
ALTER TABLE public."platform_support_case_notes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."platform_support_case_notes" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_platform_support_case_notes ON public."platform_support_case_notes";
CREATE POLICY tenant_isolation_platform_support_case_notes ON public."platform_support_case_notes"
  FOR ALL TO stuvin_app
  USING (
    EXISTS (
      SELECT 1 FROM public."platform_support_cases" psc
      WHERE psc."id" = "platform_support_case_notes"."caseId"
        AND psc."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public."platform_support_cases" psc
      WHERE psc."id" = "platform_support_case_notes"."caseId"
        AND psc."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )
  );

-- 7. Table: platform_support_case_resources -> platform_support_cases
ALTER TABLE public."platform_support_case_resources" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."platform_support_case_resources" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_platform_support_case_resources ON public."platform_support_case_resources";
CREATE POLICY tenant_isolation_platform_support_case_resources ON public."platform_support_case_resources"
  FOR ALL TO stuvin_app
  USING (
    EXISTS (
      SELECT 1 FROM public."platform_support_cases" psc
      WHERE psc."id" = "platform_support_case_resources"."caseId"
        AND psc."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public."platform_support_cases" psc
      WHERE psc."id" = "platform_support_case_resources"."caseId"
        AND psc."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )
  );

-- 8. Table: platform_support_case_timelines -> platform_support_cases
ALTER TABLE public."platform_support_case_timelines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."platform_support_case_timelines" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_platform_support_case_timelines ON public."platform_support_case_timelines";
CREATE POLICY tenant_isolation_platform_support_case_timelines ON public."platform_support_case_timelines"
  FOR ALL TO stuvin_app
  USING (
    EXISTS (
      SELECT 1 FROM public."platform_support_cases" psc
      WHERE psc."id" = "platform_support_case_timelines"."caseId"
        AND psc."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public."platform_support_cases" psc
      WHERE psc."id" = "platform_support_case_timelines"."caseId"
        AND psc."organizationId" = NULLIF(current_setting('app.current_organization_id', true), '')
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO stuvin_app, stuvin_platform_admin;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO stuvin_app, stuvin_platform_admin;

-- Preserve restricted business evidence after the final broad bootstrap grant.
-- Table grants and residual column grants are both reset before canonical grants.
DO $$
DECLARE protected_table TEXT; quoted_columns TEXT;
BEGIN
  FOREACH protected_table IN ARRAY ARRAY[
    'email_dispatch_provider_receipts', 'email_dispatch_verifications',
    'enrollment_billing_agreements', 'tuition_configuration_revisions',
    'class_checkout_review_cases', 'class_checkout_review_commands',
    'platform_studio_referrals', 'refund_returns', 'bank_receipts', 'bank_receipt_reviews', 'payment_plan_commands', 'bank_receipt_applications', 'bank_application_cancellations', '_prisma_migrations'
  ] LOOP
    IF to_regclass(format('public.%I',protected_table)) IS NOT NULL THEN
      SELECT string_agg(format('%I',attname),',' ORDER BY attnum) INTO quoted_columns
        FROM pg_attribute WHERE attrelid=to_regclass(format('public.%I',protected_table))
          AND attnum>0 AND NOT attisdropped;
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC,stuvin_app,stuvin_platform_admin',protected_table);
      EXECUTE format('REVOKE SELECT (%s), INSERT (%s), UPDATE (%s), REFERENCES (%s) ON TABLE public.%I FROM PUBLIC,stuvin_app,stuvin_platform_admin',
        quoted_columns,quoted_columns,quoted_columns,quoted_columns,protected_table);
    END IF;
  END LOOP;
  IF to_regclass('public.email_dispatch_provider_receipts') IS NOT NULL THEN
    GRANT SELECT ON TABLE public.email_dispatch_provider_receipts TO stuvin_app;
    GRANT UPDATE(status,"errorCode","processedAt","updatedAt") ON TABLE public.email_dispatch_provider_receipts TO stuvin_app;
    GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.email_dispatch_provider_receipts TO stuvin_platform_admin;
  END IF;
  IF to_regclass('public.email_dispatch_verifications') IS NOT NULL THEN
    GRANT SELECT ON TABLE public.email_dispatch_verifications TO stuvin_app;
    GRANT INSERT(id,"dispatchId","scopeKey","actorId","snapshotHash") ON TABLE public.email_dispatch_verifications TO stuvin_app;
    GRANT UPDATE("appliedAt","appliedBy","previousState","resultState") ON TABLE public.email_dispatch_verifications TO stuvin_app;
    GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.email_dispatch_verifications TO stuvin_platform_admin;
  END IF;
  FOREACH protected_table IN ARRAY ARRAY['enrollment_billing_agreements','tuition_configuration_revisions','class_checkout_review_commands'] LOOP
    IF to_regclass(format('public.%I',protected_table)) IS NOT NULL THEN
      EXECUTE format('GRANT SELECT,INSERT ON TABLE public.%I TO stuvin_app',protected_table);
      EXECUTE format('GRANT SELECT,INSERT,DELETE ON TABLE public.%I TO stuvin_platform_admin',protected_table);
    END IF;
  END LOOP;
  IF to_regclass('public.class_checkout_review_cases') IS NOT NULL THEN
    GRANT SELECT,INSERT,UPDATE ON TABLE public.class_checkout_review_cases TO stuvin_app;
    GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.class_checkout_review_cases TO stuvin_platform_admin;
  END IF;
  IF to_regclass('public.platform_studio_referrals') IS NOT NULL THEN
    GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.platform_studio_referrals TO stuvin_platform_admin;
  END IF;
  IF to_regclass('public.refund_returns') IS NOT NULL THEN
    GRANT SELECT,INSERT ON TABLE public.refund_returns TO stuvin_app,stuvin_platform_admin;
  END IF;
  IF to_regclass('public.bank_receipts') IS NOT NULL THEN
    GRANT SELECT,INSERT ON TABLE public.bank_receipts TO stuvin_app,stuvin_platform_admin;
  END IF;
  IF to_regclass('public.bank_receipt_reviews') IS NOT NULL THEN
    GRANT SELECT,INSERT ON TABLE public.bank_receipt_reviews TO stuvin_app,stuvin_platform_admin;
  END IF;
  IF to_regclass('public.bank_receipt_applications') IS NOT NULL THEN
    GRANT SELECT,INSERT ON TABLE public.bank_receipt_applications TO stuvin_app;
    GRANT SELECT ON TABLE public.bank_receipt_applications TO stuvin_platform_admin;
  END IF;
  IF to_regclass('public.bank_application_cancellations') IS NOT NULL THEN
    GRANT SELECT,INSERT ON TABLE public.bank_application_cancellations TO stuvin_app;
    GRANT SELECT ON TABLE public.bank_application_cancellations TO stuvin_platform_admin;
  END IF;
  IF to_regclass('public.payment_plan_commands') IS NOT NULL THEN
    GRANT SELECT,INSERT ON TABLE public.payment_plan_commands TO stuvin_app;
    GRANT SELECT ON TABLE public.payment_plan_commands TO stuvin_platform_admin;
  END IF;
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    GRANT SELECT ON TABLE public._prisma_migrations TO stuvin_platform_admin;
  END IF;
END $$;

-- C1 network governance: restore participant policies after all broad grants.
DO $$
DECLARE item TEXT; policy_row RECORD; columns TEXT;
BEGIN
 IF to_regclass('public.network_pass_commands') IS NULL THEN RETURN; END IF;
 FOREACH item IN ARRAY ARRAY['network_membership_networks','network_membership_passes','network_pass_agreements','network_pass_commands','customer_network_pass_holders'] LOOP
  FOR policy_row IN SELECT polname FROM pg_policy WHERE polrelid=to_regclass(format('public.%I',item)) LOOP
   EXECUTE format('DROP POLICY %I ON public.%I',policy_row.polname,item);
  END LOOP;
  SELECT string_agg(format('%I',attname),',' ORDER BY attnum) INTO columns FROM pg_attribute
   WHERE attrelid=to_regclass(format('public.%I',item)) AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC,stuvin_app,stuvin_platform_admin',item);
  EXECUTE format('REVOKE SELECT (%s), INSERT (%s), UPDATE (%s), REFERENCES (%s) ON TABLE public.%I FROM PUBLIC,stuvin_app,stuvin_platform_admin',columns,columns,columns,columns,item);
 END LOOP;
-- passes may read agreements; holder policy never reads agreements.
ALTER TABLE public.network_membership_networks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_membership_networks FORCE ROW LEVEL SECURITY;
CREATE POLICY network_owner_read ON public.network_membership_networks FOR SELECT TO stuvin_app USING("ownerOrgId"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_context('org.settings.read'));
CREATE POLICY network_owner_insert ON public.network_membership_networks FOR INSERT TO stuvin_app WITH CHECK("ownerOrgId"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_context('org.settings.write'));
ALTER TABLE public.network_pass_agreements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_pass_agreements FORCE ROW LEVEL SECURITY;
CREATE POLICY network_agreement_read ON public.network_pass_agreements FOR SELECT TO stuvin_app USING(
 NULLIF(current_setting('app.current_organization_id',true),'') IN ("issuerOrganizationId","partnerOrganizationId") AND public.stuvin_network_context('org.settings.read'));
CREATE POLICY network_agreement_insert ON public.network_pass_agreements FOR INSERT TO stuvin_app WITH CHECK(
 NULLIF(current_setting('app.current_organization_id',true),'') IN ("issuerOrganizationId","partnerOrganizationId") AND public.stuvin_network_context('org.settings.write'));
CREATE POLICY network_agreement_update ON public.network_pass_agreements FOR UPDATE TO stuvin_app USING(
 NULLIF(current_setting('app.current_organization_id',true),'') IN ("issuerOrganizationId","partnerOrganizationId") AND public.stuvin_network_context('org.settings.write')) WITH CHECK(
 NULLIF(current_setting('app.current_organization_id',true),'') IN ("issuerOrganizationId","partnerOrganizationId") AND public.stuvin_network_context('org.settings.write'));
ALTER TABLE public.network_pass_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_pass_commands FORCE ROW LEVEL SECURITY;
CREATE POLICY network_command_read ON public.network_pass_commands FOR SELECT TO stuvin_app USING(
 NULLIF(current_setting('app.current_organization_id',true),'') IN ("issuerOrganizationId","partnerOrganizationId") AND public.stuvin_network_context('org.settings.read'));
CREATE POLICY network_command_insert ON public.network_pass_commands FOR INSERT TO stuvin_app WITH CHECK(
 "organizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND "actorId"=NULLIF(current_setting('app.current_user_id',true),'')
 AND "sessionId"=NULLIF(current_setting('app.current_session_id',true),'') AND public.stuvin_network_context('org.settings.write'));
ALTER TABLE public.network_membership_passes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_membership_passes FORCE ROW LEVEL SECURITY;
CREATE POLICY network_pass_read ON public.network_membership_passes FOR SELECT TO stuvin_app USING(public.stuvin_network_context('org.settings.read') AND (
 "issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'')
 OR ("issuerState"='LEGACY_REVIEW' AND EXISTS(SELECT 1 FROM public.network_membership_networks n WHERE n.id="networkId" AND n."ownerOrgId"=NULLIF(current_setting('app.current_organization_id',true),'')))
 OR EXISTS(SELECT 1 FROM public.network_pass_agreements a WHERE a."passId"=network_membership_passes.id AND a."partnerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),''))
));
CREATE POLICY network_pass_insert ON public.network_membership_passes FOR INSERT TO stuvin_app WITH CHECK("issuerState"='RECORDED' AND "issuerOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_context('org.settings.write'));
ALTER TABLE public.customer_network_pass_holders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_network_pass_holders FORCE ROW LEVEL SECURITY;
CREATE POLICY network_holder_customer_owner_read ON public.customer_network_pass_holders FOR SELECT TO stuvin_app USING(EXISTS(
 SELECT 1 FROM public.customer_profiles c WHERE c.id="customerId" AND c."organizationId"=NULLIF(current_setting('app.current_organization_id',true),'')
 AND CASE WHEN c."userId"=NULLIF(current_setting('app.current_user_id',true),'') THEN EXISTS(
  SELECT 1 FROM public.sessions s JOIN public.users u ON u.id=s."userId" WHERE s.id=NULLIF(current_setting('app.current_session_id',true),'')
   AND u.id=c."userId" AND u."disabledAt" IS NULL AND s."expiresAt">statement_timestamp()) ELSE public.stuvin_network_context('org.settings.read') END
));
REVOKE ALL ON public.network_membership_networks,public.network_membership_passes,public.network_pass_agreements,public.network_pass_commands,public.customer_network_pass_holders FROM PUBLIC,stuvin_app,stuvin_platform_admin;
GRANT SELECT,INSERT ON public.network_membership_networks,public.network_membership_passes,public.network_pass_commands TO stuvin_app;
GRANT SELECT,INSERT,UPDATE ON public.network_pass_agreements TO stuvin_app;
GRANT SELECT ON public.customer_network_pass_holders TO stuvin_app;
GRANT SELECT ON public.network_membership_networks,public.network_membership_passes,public.network_pass_agreements,public.network_pass_commands,public.customer_network_pass_holders TO stuvin_platform_admin;
END $$;

-- Restore the ID-only partner lookup after generic ALL TABLES grants (which include views).
DO $$ BEGIN
 IF to_regclass('public.stuvin_network_partner_lookup_rows') IS NOT NULL THEN
  REVOKE SELECT(id),INSERT(id),UPDATE(id),REFERENCES(id) ON public.stuvin_network_partner_lookup_rows FROM PUBLIC,stuvin_app,stuvin_platform_admin;
  REVOKE ALL ON public.stuvin_network_partner_lookup_rows FROM PUBLIC,stuvin_app,stuvin_platform_admin;
  ALTER VIEW public.stuvin_network_partner_lookup_rows OWNER TO stuvin_platform_admin;
  GRANT SELECT ON public.stuvin_network_partner_lookup_rows TO stuvin_app;
  REVOKE ALL ON FUNCTION public.stuvin_network_partner_lookup(TEXT) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION public.stuvin_network_partner_lookup(TEXT) TO stuvin_app;
 END IF;
END $$;

-- STUVIN Appointments catalog installer fragment — catalog, lifecycle and explicit authority selectors.
-- Integrate after the full installer's generic grants, inside its owner transaction.
-- This does not create tables, infer legacy data or reserve a migration number.
DO $appointment_catalog_installer$
DECLARE name TEXT; col TEXT; present INTEGER;
BEGIN
 SELECT count(*) INTO present FROM unnest(ARRAY['appointment_catalog_revisions','appointment_catalog_categories','appointment_service_profiles','appointment_catalog_addons','appointment_service_addons','appointment_price_levels','appointment_instructor_levels','appointment_service_level_rates','appointment_instructor_service_rates','appointment_catalog_quotes']) t(name) WHERE to_regclass('public.'||t.name) IS NOT NULL;
 IF present=0 THEN
  IF EXISTS(SELECT 1 FROM public._prisma_migrations WHERE migration_name IN ('20261102010000_appointment_catalog_quotes','20261102020000_appointment_subscription_authority','20261102030000_appointment_authority_null_guards') AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN RAISE EXCEPTION 'Applied appointment catalog migration has no schema'; END IF;
  IF EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.appointments'::regclass AND attname='catalogQuoteId' AND attnum>0 AND NOT attisdropped) THEN RAISE EXCEPTION 'Appointment catalog schema missing while binding column exists'; END IF;
  RETURN; END IF;
 IF present<>10 THEN RAISE EXCEPTION 'Appointment catalog schema is incomplete'; END IF;
 FOREACH name IN ARRAY ARRAY['appointment_catalog_revisions','appointment_catalog_categories','appointment_service_profiles','appointment_catalog_addons','appointment_service_addons','appointment_price_levels','appointment_instructor_levels','appointment_service_level_rates','appointment_instructor_service_rates','appointment_catalog_quotes'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',name);
  EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',name);
  -- A generic installer must not widen history or leave a permissive second policy.
  FOR col IN SELECT polname FROM pg_policy WHERE polrelid=to_regclass('public.'||name) LOOP
   EXECUTE format('DROP POLICY %I ON public.%I',col,name);
  END LOOP;
  EXECUTE format('CREATE POLICY tenant_catalog ON public.%I FOR ALL TO stuvin_app USING ("organizationId"=NULLIF(current_setting(''app.current_organization_id'',true),'''')) WITH CHECK ("organizationId"=NULLIF(current_setting(''app.current_organization_id'',true),''''))',name);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,stuvin_app,stuvin_platform_admin',name);
  FOR col IN SELECT attname FROM pg_attribute WHERE attrelid=to_regclass('public.'||name) AND attnum>0 AND NOT attisdropped LOOP
   EXECUTE format('REVOKE SELECT(%I),INSERT(%I),UPDATE(%I),REFERENCES(%I) ON public.%I FROM PUBLIC,stuvin_app,stuvin_platform_admin',col,col,col,col,name);
  END LOOP;
  EXECUTE format('GRANT SELECT,INSERT ON public.%I TO stuvin_app',name);
  EXECUTE format('GRANT SELECT ON public.%I TO stuvin_platform_admin',name);
  IF name='appointment_catalog_quotes' THEN EXECUTE 'GRANT UPDATE("boundAppointmentId","revokedAt","revokedBySessionId") ON public.appointment_catalog_quotes TO stuvin_app';
  ELSE EXECUTE format('GRANT UPDATE ON public.%I TO stuvin_app',name); END IF;
 END LOOP;
 EXECUTE $appointment_definition$CREATE OR REPLACE FUNCTION public.stuvin_appointment_money_scale(currency TEXT) RETURNS INTEGER LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $fn$ SELECT CASE WHEN currency IN ('BIF','CLP','DJF','GNF','JPY','KMF','KRW','MGA','PYG','RWF','UGX','VND','VUV','XAF','XOF','XPF') THEN 0 WHEN currency IN ('BHD','JOD','KWD','OMR','TND') THEN 3 ELSE 2 END $fn$;$appointment_definition$;
 EXECUTE $appointment_definition$CREATE OR REPLACE FUNCTION public.stuvin_appointment_quote_hash(value JSONB) RETURNS TEXT LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $fn$ SELECT encode(sha256(convert_to(value::TEXT,'UTF8')),'hex') $fn$;$appointment_definition$;
 EXECUTE $appointment_definition$CREATE OR REPLACE FUNCTION public.stuvin_appointment_permission_match(granted TEXT, required TEXT) RETURNS BOOLEAN
LANGUAGE SQL IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT granted IN ('*','org.admin') OR granted=required OR (
  split_part(granted,'.',1)=split_part(required,'.',1)
  AND (split_part(granted,'.',2)=split_part(required,'.',2) OR split_part(granted,'.',2)='*'
   OR (split_part(granted,'.',2)='manage' AND split_part(required,'.',2) IN ('read','write','delete','create','update','view')))
  AND (split_part(granted,'.',3)='' OR split_part(required,'.',3)='' OR split_part(granted,'.',3) IN ('*','workspace',split_part(required,'.',3)))
 );
$fn$;$appointment_definition$;
 EXECUTE $appointment_definition$CREATE OR REPLACE FUNCTION public.stuvin_appointment_staff_context(required TEXT) RETURNS BOOLEAN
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
$fn$;$appointment_definition$;
 EXECUTE $appointment_definition$CREATE OR REPLACE FUNCTION public.stuvin_appointment_history_actor(kind TEXT) RETURNS BOOLEAN LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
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
END $fn$;$appointment_definition$;
 EXECUTE $appointment_definition$CREATE OR REPLACE FUNCTION public.stuvin_appointment_actor(kind TEXT) RETURNS BOOLEAN LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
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
END $fn$;$appointment_definition$;
 EXECUTE $appointment_definition$CREATE OR REPLACE FUNCTION public.stuvin_appointment_revision_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF pg_trigger_depth()<2 OR TG_OP='DELETE' OR NEW."organizationId" IS DISTINCT FROM NULLIF(current_setting('app.current_organization_id',true),'') THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_CATALOG_REVISION_PROTOCOL_REQUIRED'; END IF;
 IF TG_OP='UPDATE' AND (NEW."organizationId"<>OLD."organizationId" OR NEW.version<>OLD.version+1) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='APPOINTMENT_CATALOG_REVISION_INVALID'; END IF;
 NEW."updatedAt":=clock_timestamp() AT TIME ZONE 'UTC'; RETURN NEW;
END $fn$;$appointment_definition$;
 EXECUTE $appointment_definition$CREATE OR REPLACE FUNCTION public.stuvin_appointment_catalog_mutation() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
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
END $fn$;$appointment_definition$;
 EXECUTE $appointment_definition$CREATE OR REPLACE FUNCTION public.stuvin_appointment_quote_terms(service_id TEXT,instructor_id TEXT,location_id TEXT,room_id TEXT,resource_ids JSONB,addon_choices JSONB,start_utc TIMESTAMP(3),actor_kind TEXT)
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
END $fn$;$appointment_definition$;
 EXECUTE $appointment_definition$CREATE OR REPLACE FUNCTION public.stuvin_appointment_quote_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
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
END $fn$;$appointment_definition$;
 EXECUTE $appointment_definition$CREATE OR REPLACE FUNCTION public.stuvin_appointment_bound_commercial_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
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
END $fn$;$appointment_definition$;
 EXECUTE $appointment_definition$CREATE OR REPLACE FUNCTION public.stuvin_appointment_bound_quote_evidence() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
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
END $fn$;$appointment_definition$;
 EXECUTE 'DROP TRIGGER IF EXISTS appointment_catalog_revision_protocol ON public.appointment_catalog_revisions';
 EXECUTE $appointment_definition$CREATE TRIGGER appointment_catalog_revision_protocol BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_catalog_revisions FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_revision_guard();$appointment_definition$;
 EXECUTE 'DROP TRIGGER IF EXISTS appointment_catalog_categories_mutation ON public.appointment_catalog_categories';
 EXECUTE $appointment_definition$CREATE TRIGGER appointment_catalog_categories_mutation BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_catalog_categories FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_catalog_mutation();$appointment_definition$;
 EXECUTE 'DROP TRIGGER IF EXISTS appointment_service_profiles_mutation ON public.appointment_service_profiles';
 EXECUTE $appointment_definition$CREATE TRIGGER appointment_service_profiles_mutation BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_service_profiles FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_catalog_mutation();$appointment_definition$;
 EXECUTE 'DROP TRIGGER IF EXISTS appointment_catalog_addons_mutation ON public.appointment_catalog_addons';
 EXECUTE $appointment_definition$CREATE TRIGGER appointment_catalog_addons_mutation BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_catalog_addons FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_catalog_mutation();$appointment_definition$;
 EXECUTE 'DROP TRIGGER IF EXISTS appointment_service_addons_mutation ON public.appointment_service_addons';
 EXECUTE $appointment_definition$CREATE TRIGGER appointment_service_addons_mutation BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_service_addons FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_catalog_mutation();$appointment_definition$;
 EXECUTE 'DROP TRIGGER IF EXISTS appointment_price_levels_mutation ON public.appointment_price_levels';
 EXECUTE $appointment_definition$CREATE TRIGGER appointment_price_levels_mutation BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_price_levels FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_catalog_mutation();$appointment_definition$;
 EXECUTE 'DROP TRIGGER IF EXISTS appointment_instructor_levels_mutation ON public.appointment_instructor_levels';
 EXECUTE $appointment_definition$CREATE TRIGGER appointment_instructor_levels_mutation BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_instructor_levels FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_catalog_mutation();$appointment_definition$;
 EXECUTE 'DROP TRIGGER IF EXISTS appointment_service_level_rates_mutation ON public.appointment_service_level_rates';
 EXECUTE $appointment_definition$CREATE TRIGGER appointment_service_level_rates_mutation BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_service_level_rates FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_catalog_mutation();$appointment_definition$;
 EXECUTE 'DROP TRIGGER IF EXISTS appointment_instructor_service_rates_mutation ON public.appointment_instructor_service_rates';
 EXECUTE $appointment_definition$CREATE TRIGGER appointment_instructor_service_rates_mutation BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_instructor_service_rates FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_catalog_mutation();$appointment_definition$;
 EXECUTE 'DROP TRIGGER IF EXISTS appointment_catalog_quote_protocol ON public.appointment_catalog_quotes';
 EXECUTE $appointment_definition$CREATE TRIGGER appointment_catalog_quote_protocol BEFORE INSERT OR UPDATE OR DELETE ON public.appointment_catalog_quotes FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_quote_guard();$appointment_definition$;
 EXECUTE 'DROP TRIGGER IF EXISTS appointment_bound_commercial_protocol ON public.appointments';
 EXECUTE $appointment_definition$CREATE TRIGGER appointment_bound_commercial_protocol BEFORE INSERT OR UPDATE OR DELETE ON public.appointments FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_bound_commercial_guard();$appointment_definition$;
 EXECUTE 'DROP TRIGGER IF EXISTS appointment_bound_quote_evidence ON public.appointments';
 EXECUTE $appointment_definition$CREATE CONSTRAINT TRIGGER appointment_bound_quote_evidence AFTER INSERT OR UPDATE ON public.appointments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.stuvin_appointment_bound_quote_evidence();$appointment_definition$;
 EXECUTE 'REVOKE ALL ON FUNCTION public.stuvin_appointment_money_scale(TEXT) FROM PUBLIC,stuvin_app,stuvin_platform_admin';
 EXECUTE 'REVOKE ALL ON FUNCTION public.stuvin_appointment_quote_hash(JSONB) FROM PUBLIC,stuvin_app,stuvin_platform_admin';
 EXECUTE 'REVOKE ALL ON FUNCTION public.stuvin_appointment_permission_match(TEXT,TEXT) FROM PUBLIC,stuvin_app,stuvin_platform_admin';
 EXECUTE 'REVOKE ALL ON FUNCTION public.stuvin_appointment_staff_context(TEXT) FROM PUBLIC,stuvin_app,stuvin_platform_admin';
 EXECUTE 'REVOKE ALL ON FUNCTION public.stuvin_appointment_history_actor(TEXT) FROM PUBLIC,stuvin_app,stuvin_platform_admin';
 EXECUTE 'REVOKE ALL ON FUNCTION public.stuvin_appointment_actor(TEXT) FROM PUBLIC,stuvin_app,stuvin_platform_admin';
 EXECUTE 'REVOKE ALL ON FUNCTION public.stuvin_appointment_revision_guard() FROM PUBLIC,stuvin_app,stuvin_platform_admin';
 EXECUTE 'REVOKE ALL ON FUNCTION public.stuvin_appointment_catalog_mutation() FROM PUBLIC,stuvin_app,stuvin_platform_admin';
 EXECUTE 'REVOKE ALL ON FUNCTION public.stuvin_appointment_quote_terms(TEXT,TEXT,TEXT,TEXT,JSONB,JSONB,TIMESTAMP,TEXT) FROM PUBLIC,stuvin_app,stuvin_platform_admin';
 EXECUTE 'REVOKE ALL ON FUNCTION public.stuvin_appointment_quote_guard() FROM PUBLIC,stuvin_app,stuvin_platform_admin';
 EXECUTE 'REVOKE ALL ON FUNCTION public.stuvin_appointment_bound_commercial_guard() FROM PUBLIC,stuvin_app,stuvin_platform_admin';
 EXECUTE 'REVOKE ALL ON FUNCTION public.stuvin_appointment_bound_quote_evidence() FROM PUBLIC,stuvin_app,stuvin_platform_admin';
 EXECUTE 'GRANT EXECUTE ON FUNCTION public.stuvin_appointment_permission_match(TEXT,TEXT) TO stuvin_app';
 EXECUTE 'GRANT EXECUTE ON FUNCTION public.stuvin_appointment_staff_context(TEXT) TO stuvin_app';
 EXECUTE 'GRANT EXECUTE ON FUNCTION public.stuvin_appointment_actor(TEXT) TO stuvin_app';
 EXECUTE 'GRANT EXECUTE ON FUNCTION public.stuvin_appointment_history_actor(TEXT) TO stuvin_app';
 EXECUTE 'GRANT EXECUTE ON FUNCTION public.stuvin_appointment_money_scale(TEXT) TO stuvin_app';
 EXECUTE 'GRANT EXECUTE ON FUNCTION public.stuvin_appointment_quote_hash(JSONB) TO stuvin_app';
 EXECUTE 'GRANT EXECUTE ON FUNCTION public.stuvin_appointment_quote_terms(TEXT,TEXT,TEXT,TEXT,JSONB,JSONB,TIMESTAMP,TEXT) TO stuvin_app';
END $appointment_catalog_installer$;

-- STUVIN144: preserve tenant evidence authority after legacy broad grants.
DO $tuition_return144$
DECLARE item text; column_name text; policy_name text;
BEGIN
  FOREACH item IN ARRAY ARRAY['tuition_refund_return_resolutions','tuition_refund_return_compensations'] LOOP
    IF to_regclass('public.'||item) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',item);
      EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',item);
      FOR policy_name IN SELECT polname FROM pg_policy WHERE polrelid=to_regclass('public.'||item) LOOP
        EXECUTE format('DROP POLICY %I ON public.%I',policy_name,item);
      END LOOP;
      EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO stuvin_app USING ("organizationId"=NULLIF(current_setting(''app.current_organization_id'',true),'''')) WITH CHECK ("organizationId"=NULLIF(current_setting(''app.current_organization_id'',true),''''))',
        CASE WHEN item='tuition_refund_return_resolutions' THEN 'tenant_isolation_tuition_return_resolutions' ELSE 'tenant_isolation_tuition_return_compensations' END,item);
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC,stuvin_app,stuvin_platform_admin',item);
      FOR column_name IN SELECT attname FROM pg_attribute WHERE attrelid=to_regclass('public.'||item) AND attnum>0 AND NOT attisdropped LOOP
        EXECUTE format('REVOKE SELECT (%I), INSERT (%I), UPDATE (%I), REFERENCES (%I) ON TABLE public.%I FROM PUBLIC,stuvin_app,stuvin_platform_admin',column_name,column_name,column_name,column_name,item);
      END LOOP;
      IF item='tuition_refund_return_resolutions' THEN
        EXECUTE format('GRANT SELECT,INSERT,UPDATE ON TABLE public.%I TO stuvin_app,stuvin_platform_admin',item);
      ELSE EXECUTE format('GRANT SELECT,INSERT ON TABLE public.%I TO stuvin_app,stuvin_platform_admin',item); END IF;
    END IF;
  END LOOP;
  IF to_regclass('public.tuition_refund_return_compensation_facts') IS NOT NULL THEN
    ALTER VIEW public.tuition_refund_return_compensation_facts SET(security_invoker=true);
    REVOKE ALL PRIVILEGES ON public.tuition_refund_return_compensation_facts FROM PUBLIC,stuvin_app,stuvin_platform_admin;
    GRANT SELECT ON public.tuition_refund_return_compensation_facts TO stuvin_app,stuvin_platform_admin;
  END IF;
END;
$tuition_return144$;

-- STUVIN Teacher CREATE journal permissions after the generic bootstrap grants.
DO $tail$ DECLARE policy RECORD; columns TEXT; BEGIN
 IF to_regclass('public.teacher_create_commands') IS NULL THEN RETURN; END IF;
 FOR policy IN SELECT polname FROM pg_policy WHERE polrelid='public.teacher_create_commands'::regclass LOOP
  EXECUTE format('DROP POLICY %I ON public.teacher_create_commands',policy.polname);
 END LOOP;
 SELECT string_agg(quote_ident(attname),',') INTO columns FROM pg_attribute WHERE attrelid='public.teacher_create_commands'::regclass AND attnum>0 AND NOT attisdropped;
 EXECUTE format('REVOKE SELECT (%s),INSERT (%s),UPDATE (%s),REFERENCES (%s) ON public.teacher_create_commands FROM PUBLIC,stuvin_app,stuvin_platform_admin',columns,columns,columns,columns);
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
END $tail$;

-- STUVIN C2 actor-bound journal and explicit scope policies after generic grants.
DO $network_c2_tail$ DECLARE tab TEXT; pol RECORD; columns TEXT; fn RECORD; BEGIN
 IF to_regclass('public.network_pass_c2_commands') IS NULL THEN RETURN; END IF;
 FOREACH tab IN ARRAY ARRAY['network_pass_c2_commands','network_pass_c2_configs','network_pass_c2_targets','network_pass_c2_target_locations','network_pass_c2_config_revocations','network_pass_c2_links','network_pass_c2_link_revocations'] LOOP
  FOR pol IN SELECT polname FROM pg_policy WHERE polrelid=to_regclass('public.'||tab) LOOP EXECUTE format('DROP POLICY %I ON public.%I',pol.polname,tab); END LOOP;
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',tab);
  SELECT string_agg(format('%I',attname),',' ORDER BY attnum) INTO columns FROM pg_attribute WHERE attrelid=to_regclass('public.'||tab) AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE SELECT (%s),INSERT (%s),UPDATE (%s),REFERENCES (%s) ON public.%I FROM PUBLIC,stuvin_app,stuvin_platform_admin',columns,columns,columns,columns,tab);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,stuvin_app,stuvin_platform_admin',tab);
  EXECUTE format('GRANT SELECT,INSERT ON public.%I TO stuvin_app',tab);
  EXECUTE format('GRANT SELECT ON public.%I TO stuvin_platform_admin',tab);
 END LOOP;

CREATE POLICY network_c2_command_read ON public.network_pass_c2_commands FOR SELECT TO stuvin_app USING("organizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND "actorId"=NULLIF(current_setting('app.current_user_id',true),'') AND public.stuvin_network_c2_fresh('org.settings.read'));
CREATE POLICY network_c2_command_insert ON public.network_pass_c2_commands FOR INSERT TO stuvin_app WITH CHECK("organizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND "actorId"=NULLIF(current_setting('app.current_user_id',true),'') AND "sessionId"=NULLIF(current_setting('app.current_session_id',true),'') AND public.stuvin_network_c2_fresh('org.settings.write'));
CREATE POLICY network_c2_config_read ON public.network_pass_c2_configs FOR SELECT TO stuvin_app USING(NULLIF(current_setting('app.current_organization_id',true),'') IN ("serviceOrganizationId","issuerOrganizationId") AND public.stuvin_network_c2_fresh('org.settings.read'));
CREATE POLICY network_c2_config_insert ON public.network_pass_c2_configs FOR INSERT TO stuvin_app WITH CHECK("serviceOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_c2_fresh('org.settings.write'));

 FOREACH tab IN ARRAY ARRAY['network_pass_c2_targets','network_pass_c2_target_locations','network_pass_c2_config_revocations'] LOOP
  EXECUTE format('CREATE POLICY network_c2_child_read ON public.%I FOR SELECT TO stuvin_app USING(public.stuvin_network_c2_fresh(''org.settings.read'') AND EXISTS(SELECT 1 FROM public.network_pass_c2_configs c WHERE c.id=%I."configId" AND c."serviceOrganizationId"=%I."serviceOrganizationId"))',tab,tab,tab);
  EXECUTE format('CREATE POLICY network_c2_child_insert ON public.%I FOR INSERT TO stuvin_app WITH CHECK("serviceOrganizationId"=NULLIF(current_setting(''app.current_organization_id'',true),'''') AND public.stuvin_network_c2_fresh(''org.settings.write''))',tab);
 END LOOP;

CREATE POLICY network_c2_link_read ON public.network_pass_c2_links FOR SELECT TO stuvin_app USING("sourceOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_c2_fresh('org.settings.read'));
CREATE POLICY network_c2_link_insert ON public.network_pass_c2_links FOR INSERT TO stuvin_app WITH CHECK("sourceOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_c2_fresh('org.settings.write'));
CREATE POLICY network_c2_link_revoke_read ON public.network_pass_c2_link_revocations FOR SELECT TO stuvin_app USING("sourceOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_c2_fresh('org.settings.read'));
CREATE POLICY network_c2_link_revoke_insert ON public.network_pass_c2_link_revocations FOR INSERT TO stuvin_app WITH CHECK("sourceOrganizationId"=NULLIF(current_setting('app.current_organization_id',true),'') AND public.stuvin_network_c2_fresh('org.settings.write'));

 FOR fn IN SELECT p.oid::regprocedure signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND (p.proname LIKE 'stuvin_network_c2_%' OR p.proname LIKE 'stuvin_guard_network_c2_%') LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,stuvin_app,stuvin_platform_admin',fn.signature);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO stuvin_app',fn.signature);
 END LOOP;

-- The readonly view evaluates only these pure composite-row projection helpers.
GRANT EXECUTE ON FUNCTION public.stuvin_network_c2_class_facts(public.class_schedules),public.stuvin_network_c2_service_facts(public.appointment_service_profiles,public.offerings) TO stuvin_platform_admin;

-- Restore the same explicit reader ownership and narrow view ACL after generic bootstrap.
ALTER VIEW public.stuvin_network_c2_live_links OWNER TO stuvin_platform_admin;
ALTER VIEW public.stuvin_network_c2_public_rows OWNER TO stuvin_platform_admin;
ALTER VIEW public.stuvin_network_c2_delivery_rows OWNER TO stuvin_platform_admin;
ALTER VIEW public.stuvin_network_c2_issuer_org_rows OWNER TO stuvin_platform_admin;
ALTER VIEW public.stuvin_network_c2_issuer_subscription_rows OWNER TO stuvin_platform_admin;
REVOKE ALL ON public.stuvin_network_c2_live_links,public.stuvin_network_c2_public_rows,public.stuvin_network_c2_delivery_rows,public.stuvin_network_c2_issuer_org_rows,public.stuvin_network_c2_issuer_subscription_rows FROM PUBLIC,stuvin_app;
GRANT SELECT ON public.stuvin_network_c2_live_links,public.stuvin_network_c2_public_rows,public.stuvin_network_c2_delivery_rows,public.stuvin_network_c2_issuer_org_rows,public.stuvin_network_c2_issuer_subscription_rows TO stuvin_platform_admin;
GRANT SELECT ON public.stuvin_network_c2_public_rows,public.stuvin_network_c2_delivery_rows,public.stuvin_network_c2_issuer_org_rows,public.stuvin_network_c2_issuer_subscription_rows TO stuvin_app;

END $network_c2_tail$;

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
