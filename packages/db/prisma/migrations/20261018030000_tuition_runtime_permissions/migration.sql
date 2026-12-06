-- Tuition plans must be accessible to the restricted app role only in tenant context.
BEGIN;
DO $$
DECLARE target_table text;
BEGIN
  FOREACH target_table IN ARRAY ARRAY['tuition_ledgers', 'tuition_ledger_installments', 'tuition_ledger_discounts'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', target_table);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', target_table);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'tenant_isolation_' || target_table, target_table);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO stuvin_app USING ("organizationId" = NULLIF(current_setting(''app.current_organization_id'',true),'''')) WITH CHECK ("organizationId" = NULLIF(current_setting(''app.current_organization_id'',true),''''))', 'tenant_isolation_' || target_table, target_table);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO stuvin_app, stuvin_platform_admin', target_table);
  END LOOP;
END $$;
COMMIT;
