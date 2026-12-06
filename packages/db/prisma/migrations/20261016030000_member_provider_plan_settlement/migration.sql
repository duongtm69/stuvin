ALTER TABLE "member_subscription_periods" ADD COLUMN "commercialSnapshot" JSONB;
CREATE UNIQUE INDEX "invoices_id_organizationId_key" ON "invoices"("id", "organizationId");
CREATE TABLE "member_provider_invoice_settlements" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "providerAccountId" VARCHAR(255) NOT NULL,
  "externalInvoiceId" VARCHAR(255) NOT NULL,
  "currency" VARCHAR(3) NOT NULL,
  "totalAmount" DECIMAL(19,4) NOT NULL,
  "cashPaid" DECIMAL(19,4) NOT NULL,
  "balanceBefore" DECIMAL(19,4) NOT NULL,
  "balanceAfter" DECIMAL(19,4) NOT NULL,
  "pricingSnapshot" JSONB NOT NULL,
  "settledAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "member_provider_settlement_organization_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "member_provider_settlement_invoice_tenant_fkey" FOREIGN KEY ("invoiceId", "organizationId") REFERENCES "invoices"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "member_provider_settlement_balance_check" CHECK ("cashPaid" >= 0 AND "balanceBefore" + "totalAmount" - "cashPaid" = "balanceAfter")
);
CREATE UNIQUE INDEX "member_provider_settlement_invoice_key" ON "member_provider_invoice_settlements"("invoiceId");
CREATE UNIQUE INDEX "member_provider_settlement_invoice_tenant_key" ON "member_provider_invoice_settlements"("invoiceId", "organizationId");
CREATE UNIQUE INDEX "member_provider_settlement_account_invoice_key" ON "member_provider_invoice_settlements"("providerAccountId", "externalInvoiceId");
CREATE INDEX "member_provider_settlement_organization_settled_idx" ON "member_provider_invoice_settlements"("organizationId", "settledAt");
CREATE INDEX "member_provider_plan_operations_subscription_idx" ON "member_provider_operations"("organizationId", ("request"->>'subscriptionId')) WHERE "kind" = 'PLAN_CHANGE';
ALTER TABLE "member_provider_invoice_settlements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "member_provider_invoice_settlements" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_member_provider_invoice_settlements ON "member_provider_invoice_settlements" FOR ALL TO stuvin_app
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
GRANT SELECT, INSERT, UPDATE, DELETE ON "member_provider_invoice_settlements" TO stuvin_app, stuvin_platform_admin;
