CREATE TABLE "customer_documents" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "filename" VARCHAR(180) NOT NULL,
  "mimeType" VARCHAR(100) NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "checksumSha256" VARCHAR(64) NOT NULL,
  "content" BYTEA,
  "uploadedBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt" TIMESTAMP(3),
  "deletedBy" TEXT,
  CONSTRAINT "customer_documents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "customer_documents_customerId_organizationId_fkey" FOREIGN KEY ("customerId", "organizationId") REFERENCES "customer_profiles"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "customer_documents_size_check" CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 10485760),
  CONSTRAINT "customer_documents_content_check" CHECK (
    ("deletedAt" IS NULL AND "content" IS NOT NULL AND octet_length("content") = "sizeBytes")
    OR ("deletedAt" IS NOT NULL AND "content" IS NULL)
  )
);
CREATE INDEX "customer_documents_organizationId_customerId_deletedAt_idx" ON "customer_documents"("organizationId", "customerId", "deletedAt");
ALTER TABLE "customer_documents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customer_documents" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_customer_documents ON "customer_documents"
  FOR ALL TO stuvin_app
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
GRANT SELECT, INSERT, UPDATE, DELETE ON "customer_documents" TO stuvin_app, stuvin_platform_admin;
