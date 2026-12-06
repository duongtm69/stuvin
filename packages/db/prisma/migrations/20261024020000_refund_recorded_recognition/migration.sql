-- STUVIN records successful refunds at database acceptance time. Provider creation
-- or request timestamps are not interchangeable with this journal timestamp.
CREATE TYPE "RefundRecognitionSource" AS ENUM ('RECORDED_TRANSACTION', 'VERIFIED_LEGACY_AUDIT');

ALTER TABLE public.refunds
  ADD COLUMN "recognizedAt" TIMESTAMP(3),
  ADD COLUMN "recognitionSource" "RefundRecognitionSource",
  ADD CONSTRAINT refunds_recognition_pair_check CHECK (
    ("recognizedAt" IS NULL) = ("recognitionSource" IS NULL)
  );

-- Protect new writes while historical anomalies remain available for reconciliation.
ALTER TABLE public.refunds
  ADD CONSTRAINT refunds_amount_positive_check CHECK (amount > 0) NOT VALID,
  ADD CONSTRAINT refunds_currency_format_check CHECK (currency ~ '^[A-Z]{3}$') NOT VALID;

-- Existing rows deliberately remain unresolved; no guessed historical dates.
CREATE INDEX "refunds_organizationId_recognizedAt_idx"
  ON public.refunds ("organizationId", "recognizedAt");

CREATE FUNCTION public.stuvin_record_refund_recognition()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD.status = 'SUCCEEDED' OR OLD."recognizedAt" IS NOT NULL) THEN
    IF ROW(NEW.id, NEW."organizationId", NEW."paymentId", NEW.amount, NEW.currency,
      NEW.status, NEW.reason, NEW."requestedBy", NEW."approvedBy", NEW.provider,
      NEW."providerRefundId", NEW."idempotencyKey", NEW.metadata, NEW."createdAt",
      NEW."recognizedAt", NEW."recognitionSource") IS DISTINCT FROM
      ROW(OLD.id, OLD."organizationId", OLD."paymentId", OLD.amount, OLD.currency,
      OLD.status, OLD.reason, OLD."requestedBy", OLD."approvedBy", OLD.provider,
      OLD."providerRefundId", OLD."idempotencyKey", OLD.metadata, OLD."createdAt",
      OLD."recognizedAt", OLD."recognitionSource") THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'IMMUTABLE_REFUND_RECORD';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."recognizedAt" IS NOT NULL OR NEW."recognitionSource" IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'REFUND_RECOGNITION_IS_DATABASE_MANAGED';
  END IF;

  IF NEW.status = 'SUCCEEDED' THEN
    NEW."recognizedAt" := pg_catalog.statement_timestamp() AT TIME ZONE 'UTC';
    NEW."recognitionSource" := 'RECORDED_TRANSACTION';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER stuvin_refund_recorded_recognition
BEFORE INSERT OR UPDATE ON public.refunds
FOR EACH ROW EXECUTE FUNCTION public.stuvin_record_refund_recognition();
