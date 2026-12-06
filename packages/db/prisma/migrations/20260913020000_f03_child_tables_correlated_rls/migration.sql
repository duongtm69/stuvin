-- ==============================================================================
-- MIGRATION 20260913020000_f03_child_tables_correlated_rls
-- STUVIN DOMAIN 01: CORE FOUNDATION — MISSION F03 FINAL CLOSING
-- Enforce strict parent-correlated PostgreSQL Row Level Security (RLS) on all 8 child tables:
-- 1. invoice_lines (parent: invoices)
-- 2. platform_invoice_lines (parent: platform_invoices)
-- 3. platform_dunning_attempts (parent: platform_dunning_cases)
-- 4. platform_refunds (parent: platform_payments)
-- 5. platform_impersonation_sessions (parent: platform_support_cases)
-- 6. platform_support_case_notes (parent: platform_support_cases)
-- 7. platform_support_case_resources (parent: platform_support_cases)
-- 8. platform_support_case_timelines (parent: platform_support_cases)
-- ==============================================================================

-- 1. invoice_lines -> invoices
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

-- 2. platform_invoice_lines -> platform_invoices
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

-- 3. platform_dunning_attempts -> platform_dunning_cases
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

-- 4. platform_refunds -> platform_payments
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

-- 5. platform_impersonation_sessions -> platform_support_cases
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

-- 6. platform_support_case_notes -> platform_support_cases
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

-- 7. platform_support_case_resources -> platform_support_cases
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

-- 8. platform_support_case_timelines -> platform_support_cases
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

-- Ensure table permissions for both runtime roles
GRANT SELECT, INSERT, UPDATE, DELETE ON 
  public."invoice_lines",
  public."platform_invoice_lines",
  public."platform_dunning_attempts",
  public."platform_refunds",
  public."platform_impersonation_sessions",
  public."platform_support_case_notes",
  public."platform_support_case_resources",
  public."platform_support_case_timelines"
TO stuvin_app, stuvin_platform_admin;
