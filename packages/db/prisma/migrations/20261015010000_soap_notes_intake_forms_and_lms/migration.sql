-- SOAP Notes expansion
ALTER TABLE "customer_notes" ADD COLUMN IF NOT EXISTS "noteType" TEXT NOT NULL DEFAULT 'GENERAL';
ALTER TABLE "customer_notes" ADD COLUMN IF NOT EXISTS "subjective" TEXT;
ALTER TABLE "customer_notes" ADD COLUMN IF NOT EXISTS "objective" TEXT;
ALTER TABLE "customer_notes" ADD COLUMN IF NOT EXISTS "assessment" TEXT;
ALTER TABLE "customer_notes" ADD COLUMN IF NOT EXISTS "plan" TEXT;
ALTER TABLE "customer_notes" ADD COLUMN IF NOT EXISTS "appointmentId" TEXT;
ALTER TABLE "customer_notes" ADD COLUMN IF NOT EXISTS "classSessionId" TEXT;
ALTER TABLE "customer_notes" ADD COLUMN IF NOT EXISTS "isLocked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "customer_notes" ADD COLUMN IF NOT EXISTS "lockedAt" TIMESTAMP(3);
ALTER TABLE "customer_notes" ADD COLUMN IF NOT EXISTS "lockedBy" TEXT;
ALTER TABLE "customer_notes" ADD COLUMN IF NOT EXISTS "lockedByName" TEXT;

-- Intake Forms
CREATE TABLE IF NOT EXISTS "intake_forms" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "fields" JSONB NOT NULL,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "isRequired" BOOLEAN NOT NULL DEFAULT false,
    "serviceIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "intake_forms_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "intake_forms_organizationId_idx" ON "intake_forms"("organizationId");
CREATE INDEX IF NOT EXISTS "intake_forms_organizationId_isPublished_idx" ON "intake_forms"("organizationId", "isPublished");

-- Intake Form Submissions
CREATE TABLE IF NOT EXISTS "intake_form_submissions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "customerId" TEXT,
    "customerName" TEXT NOT NULL,
    "customerEmail" TEXT,
    "customerPhone" TEXT,
    "appointmentId" TEXT,
    "classSessionId" TEXT,
    "responses" JSONB NOT NULL,
    "signatureUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "reviewedBy" TEXT,

    CONSTRAINT "intake_form_submissions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "intake_form_submissions_formId_fkey" FOREIGN KEY ("formId") REFERENCES "intake_forms"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "intake_form_submissions_organizationId_idx" ON "intake_form_submissions"("organizationId");
CREATE INDEX IF NOT EXISTS "intake_form_submissions_formId_idx" ON "intake_form_submissions"("formId");
CREATE INDEX IF NOT EXISTS "intake_form_submissions_customerId_idx" ON "intake_form_submissions"("customerId");
CREATE INDEX IF NOT EXISTS "intake_form_submissions_organizationId_customerId_idx" ON "intake_form_submissions"("organizationId", "customerId");

-- Customer Lesson Progress (LMS)
CREATE TABLE IF NOT EXISTS "customer_lesson_progress" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "isCompleted" BOOLEAN NOT NULL DEFAULT false,
    "completedAt" TIMESTAMP(3),
    "watchedSeconds" INTEGER NOT NULL DEFAULT 0,
    "lastWatchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_lesson_progress_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "customer_lesson_progress_organizationId_customerId_assetId_key" ON "customer_lesson_progress"("organizationId", "customerId", "assetId");
CREATE INDEX IF NOT EXISTS "customer_lesson_progress_organizationId_customerId_idx" ON "customer_lesson_progress"("organizationId", "customerId");
CREATE INDEX IF NOT EXISTS "customer_lesson_progress_collectionId_idx" ON "customer_lesson_progress"("collectionId");

-- New customer data must be available to the runtime role only inside its tenant context.
-- The migration runs before the generic RLS policy installer in production.
ALTER TABLE public."intake_forms" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."intake_forms" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_intake_forms ON public."intake_forms"
  FOR ALL TO stuvin_app
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));

ALTER TABLE public."intake_form_submissions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."intake_form_submissions" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_intake_form_submissions ON public."intake_form_submissions"
  FOR ALL TO stuvin_app
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));

ALTER TABLE public."customer_lesson_progress" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."customer_lesson_progress" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_customer_lesson_progress ON public."customer_lesson_progress"
  FOR ALL TO stuvin_app
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public."intake_forms",
  public."intake_form_submissions",
  public."customer_lesson_progress"
TO stuvin_app, stuvin_platform_admin;
