-- AlterTable
ALTER TABLE "platform_subscriptions" ADD COLUMN "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "provider_customer_mappings_domain_entityId_provider_key" ON "provider_customer_mappings"("domain", "entityId", "provider");
