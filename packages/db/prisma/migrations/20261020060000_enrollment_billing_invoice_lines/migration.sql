BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $$
BEGIN
  IF EXISTS (
    SELECT a.id FROM public.enrollment_billing_agreements a
    LEFT JOIN public.invoice_lines l ON l."invoiceId"=a."invoiceId"
    GROUP BY a.id,a.amount,a.currency,a."pricingSourceType",a."pricingSourceId"
    HAVING count(l.id)<>1 OR count(l.id) FILTER (WHERE l.quantity=1 AND l."unitAmount"=a.amount
      AND l."lineTotal"=a.amount AND l.currency=a.currency AND l.discount=0 AND l.tax=0
      AND l."pricingSourceType"=a."pricingSourceType" AND l."pricingSourceId"=a."pricingSourceId")<>1
  ) THEN
    RAISE EXCEPTION 'Existing billing agreement invoice lines require reconciliation';
  END IF;
END $$;

-- Line writers also update their invoice row. This gives agreement insertion a
-- shared serialization point, including a stale Repeatable Read transaction.
CREATE FUNCTION enrollment_billing_guard_invoice_lines() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE invoice_ids TEXT[]; target_id TEXT; locked_id TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN invoice_ids := ARRAY[NEW."invoiceId"];
  ELSIF TG_OP = 'DELETE' THEN invoice_ids := ARRAY[OLD."invoiceId"];
  ELSE invoice_ids := ARRAY[OLD."invoiceId", NEW."invoiceId"];
  END IF;

  FOR target_id IN SELECT DISTINCT value FROM unnest(invoice_ids) AS ids(value) ORDER BY value LOOP
    UPDATE public.invoices SET "updatedAt" = clock_timestamp() WHERE id=target_id RETURNING id INTO locked_id;
    IF NOT FOUND THEN
      -- An invoice FK cascade runs after its parent disappears. Agreement FKs
      -- prevent deleting agreed public.invoices; the line's tenant policy still applies.
      IF TG_OP='DELETE' THEN RETURN OLD; END IF;
      RAISE EXCEPTION 'Invoice line requires an accessible invoice' USING ERRCODE='23503';
    END IF;
    IF EXISTS(SELECT 1 FROM public.enrollment_billing_agreements WHERE "invoiceId"=target_id) THEN
      RAISE EXCEPTION 'Agreed invoice lines are immutable; record an explicit adjustment' USING ERRCODE='23514';
    END IF;
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER enrollment_billing_guard_invoice_lines
  BEFORE INSERT OR UPDATE OR DELETE ON public.invoice_lines
  FOR EACH ROW EXECUTE FUNCTION enrollment_billing_guard_invoice_lines();

CREATE FUNCTION enrollment_billing_validate_invoice_lines() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE line_count INTEGER; matching_count INTEGER; locked_id TEXT;
BEGIN
  UPDATE public.invoices SET "updatedAt"=clock_timestamp()
    WHERE id=NEW."invoiceId" AND "organizationId"=NEW."organizationId" RETURNING id INTO locked_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Billing agreement requires an accessible invoice' USING ERRCODE='23503';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE quantity=1 AND "unitAmount"=NEW.amount
    AND "lineTotal"=NEW.amount AND currency=NEW.currency AND discount=0 AND tax=0
    AND "pricingSourceType"=NEW."pricingSourceType" AND "pricingSourceId"=NEW."pricingSourceId")
    INTO line_count,matching_count FROM public.invoice_lines WHERE "invoiceId"=NEW."invoiceId";
  IF line_count<>1 OR matching_count<>1 THEN
    RAISE EXCEPTION 'Billing agreement requires one exact enrollment invoice line' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER enrollment_billing_validate_invoice_lines
  BEFORE INSERT ON public.enrollment_billing_agreements
  FOR EACH ROW EXECUTE FUNCTION enrollment_billing_validate_invoice_lines();

COMMIT;
