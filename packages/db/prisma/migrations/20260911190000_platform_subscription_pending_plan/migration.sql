-- AlterTable
ALTER TABLE "platform_subscriptions" ADD COLUMN "pendingPlanTier" "PlanTier";
ALTER TABLE "platform_subscriptions" ADD COLUMN "pendingPlanInvoiceId" TEXT;
ALTER TABLE "platform_subscriptions" ADD COLUMN "pendingPlanEffectiveAt" TIMESTAMP(3);
