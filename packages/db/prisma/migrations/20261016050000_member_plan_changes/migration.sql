CREATE UNIQUE INDEX "member_subscriptions_id_organizationId_key" ON "member_subscriptions"("id", "organizationId");
CREATE TABLE "member_plan_changes" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "memberSubscriptionId" TEXT NOT NULL,
  "entitlementId" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "businessOperationId" VARCHAR(160) NOT NULL,
  "requestHash" VARCHAR(64) NOT NULL,
  "status" VARCHAR(30) NOT NULL DEFAULT 'SCHEDULED',
  "targetOfferingId" TEXT NOT NULL,
  "targetPriceId" TEXT NOT NULL,
  "effectiveAt" TIMESTAMP(3) NOT NULL,
  "snapshot" JSONB NOT NULL,
  "invoiceId" TEXT,
  "appliedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "member_plan_changes_organization_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "member_plan_changes_subscription_organization_fkey" FOREIGN KEY ("memberSubscriptionId", "organizationId") REFERENCES "member_subscriptions"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "member_plan_changes_status_check" CHECK ("status" IN ('SCHEDULED','APPLIED','CANCELED','RECONCILIATION_REQUIRED'))
);
CREATE UNIQUE INDEX "member_plan_changes_organizationId_businessOperationId_key" ON "member_plan_changes"("organizationId", "businessOperationId");
CREATE UNIQUE INDEX "member_plan_changes_one_scheduled_per_subscription" ON "member_plan_changes"("memberSubscriptionId") WHERE "status" = 'SCHEDULED';
CREATE INDEX "member_plan_changes_organizationId_memberSubscriptionId_status_idx" ON "member_plan_changes"("organizationId", "memberSubscriptionId", "status");
ALTER TABLE "member_plan_changes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "member_plan_changes" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_member_plan_changes ON "member_plan_changes" FOR ALL TO stuvin_app
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
GRANT SELECT, INSERT, UPDATE, DELETE ON "member_plan_changes" TO stuvin_app, stuvin_platform_admin;
