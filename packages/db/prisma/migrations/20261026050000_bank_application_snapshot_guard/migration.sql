BEGIN;

-- STUVIN receipt budgets use one ingress fence and fresh reads after the fence.
-- A snapshot established before a competing commit must never authorize a new use of the same cash.
CREATE FUNCTION public.stuvin_require_bank_application_read_committed() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $function$
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BANK_APPLICATION_READ_COMMITTED_REQUIRED';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER stuvin_bank_application_isolation BEFORE INSERT ON public.bank_receipt_applications
  FOR EACH ROW EXECUTE FUNCTION public.stuvin_require_bank_application_read_committed();

COMMIT;
