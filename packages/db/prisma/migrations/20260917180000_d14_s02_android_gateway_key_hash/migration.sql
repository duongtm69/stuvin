-- AlterTable
ALTER TABLE "org_messaging_configs" ADD COLUMN "androidGwApiKeyHash" TEXT;

-- CreateIndex
CREATE INDEX "org_messaging_configs_androidGwApiKeyHash_idx" ON "org_messaging_configs"("androidGwApiKeyHash");
