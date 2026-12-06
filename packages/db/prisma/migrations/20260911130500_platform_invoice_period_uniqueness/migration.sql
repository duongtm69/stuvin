-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "platform_invoices_subscriptionId_periodStart_periodEnd_key" ON "platform_invoices"("subscriptionId", "periodStart", "periodEnd");
