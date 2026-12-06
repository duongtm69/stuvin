ALTER TABLE "offering_prices" ADD COLUMN "stripePriceId" VARCHAR(255), ADD COLUMN "stripeAccountId" VARCHAR(255);
ALTER TABLE "offering_prices" ADD CONSTRAINT "offering_prices_stripe_mapping_pair" CHECK (("stripePriceId" IS NULL) = ("stripeAccountId" IS NULL));

CREATE TABLE "member_provider_operations" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "kind" VARCHAR(40) NOT NULL,
  "businessKey" VARCHAR(200) NOT NULL,
  "requestHash" VARCHAR(64) NOT NULL,
  "request" JSONB NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  "externalId" VARCHAR(255),
  "result" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "member_provider_operations_status_check" CHECK ("status" IN ('PENDING', 'UNKNOWN', 'COMPLETED')),
  CONSTRAINT "member_provider_operations_result_check" CHECK ("status" <> 'COMPLETED' OR ("externalId" IS NOT NULL AND "result" IS NOT NULL))
);
CREATE UNIQUE INDEX "member_provider_operations_organizationId_kind_businessKey_key" ON "member_provider_operations"("organizationId", "kind", "businessKey");
CREATE INDEX "member_provider_operations_organizationId_status_createdAt_idx" ON "member_provider_operations"("organizationId", "status", "createdAt");
ALTER TABLE "member_provider_operations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "member_provider_operations" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_member_provider_operations ON "member_provider_operations" FOR ALL TO stuvin_app
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
GRANT SELECT, INSERT, UPDATE, DELETE ON "member_provider_operations" TO stuvin_app, stuvin_platform_admin;
