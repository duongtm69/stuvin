-- AlterTable
ALTER TABLE "notifications" ADD COLUMN "idempotencyKey" VARCHAR(255);

-- CreateIndex
CREATE UNIQUE INDEX "notifications_idempotencyKey_key" ON "notifications"("idempotencyKey");
