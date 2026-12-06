BEGIN;

-- Refuse unsafe legacy references; repair requires an explicit business decision.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.class_schedules c
    LEFT JOIN public.tuition_ledgers l
      ON l.id=c."tuitionLedgerId" AND l."organizationId"=c."organizationId"
    WHERE c."tuitionLedgerId" IS NOT NULL AND l.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Tuition class assignments contain missing or cross-tenant ledgers'
      USING ERRCODE='23514';
  END IF;
END $$;

ALTER TABLE public.class_schedules
  DROP CONSTRAINT "class_schedules_tuitionLedgerId_fkey";
ALTER TABLE public.class_schedules
  ADD CONSTRAINT tuition_class_ledger_tenant_fkey
  FOREIGN KEY ("tuitionLedgerId","organizationId")
  REFERENCES public.tuition_ledgers(id,"organizationId")
  ON UPDATE CASCADE ON DELETE SET NULL ("tuitionLedgerId");

CREATE INDEX class_schedules_tuition_tenant_idx
  ON public.class_schedules("organizationId","tuitionLedgerId");

-- Existing unsupported assignments remain readable and removable. Reassignment
-- or changing the assigned class kind must satisfy the current policy.
CREATE FUNCTION public.tuition_class_assignment_kind() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."tuitionLedgerId" IS NULL OR NEW."classType" IN ('COURSE','SEMESTER') THEN
    RETURN NEW;
  END IF;
  IF TG_OP='UPDATE' THEN
    IF ROW(NEW."tuitionLedgerId",NEW."organizationId",NEW."classType")
      IS NOT DISTINCT FROM ROW(OLD."tuitionLedgerId",OLD."organizationId",OLD."classType") THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'New tuition assignments require a Course or Semester'
    USING ERRCODE='23514';
END $$;
CREATE TRIGGER tuition_class_assignment_kind
  BEFORE INSERT OR UPDATE OF "tuitionLedgerId","organizationId","classType"
  ON public.class_schedules FOR EACH ROW
  EXECUTE FUNCTION public.tuition_class_assignment_kind();

COMMIT;
