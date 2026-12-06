-- Resolve only omitted providers on new subscriptions. Existing rows and explicit choices are unchanged.
-- Tenant clients can read runtime configuration but cannot change a platform-wide default.
ALTER TABLE public.platform_runtime_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_runtime_configs FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_runtime_config_read ON public.platform_runtime_configs
  FOR SELECT TO stuvin_app USING (true);

CREATE FUNCTION public.stuvin_default_platform_provider()
RETURNS public."PlatformPaymentProvider"
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
  config public.platform_runtime_configs%ROWTYPE;
BEGIN
  SELECT * INTO config FROM public.platform_runtime_configs
    WHERE key = 'billing.platform_default_provider';
  IF NOT FOUND THEN
    RETURN 'STRIPE'::public."PlatformPaymentProvider";
  END IF;
  IF config."isSecret" OR config.category IS DISTINCT FROM 'billing'
    OR jsonb_typeof(config.value) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid platform provider default configuration' USING ERRCODE = '22023';
  END IF;
  IF config.value->>'scope' IS DISTINCT FROM 'NEW_SIGNUPS_ONLY'
    OR jsonb_typeof(config.value->'provider') IS DISTINCT FROM 'string'
    OR NOT coalesce(config.value->>'provider' = ANY(ARRAY['STRIPE','SEPAY','VNPAY','VIETQR','MANUAL','POLAR','PAYPAL']), false)
    OR (config.value - 'provider' - 'scope') <> '{}'::jsonb THEN
    RAISE EXCEPTION 'Invalid platform provider default configuration' USING ERRCODE = '22023';
  END IF;
  RETURN (config.value->>'provider')::public."PlatformPaymentProvider";
END;
$$;

ALTER TABLE public.platform_subscriptions ALTER COLUMN "preferredProvider"
  SET DEFAULT public.stuvin_default_platform_provider();
