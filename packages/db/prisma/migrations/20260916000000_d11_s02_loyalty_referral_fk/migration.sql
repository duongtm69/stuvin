-- Cleanup orphaned referral codes from ephemeral test runs
DELETE FROM "referral_codes" WHERE "customerId" NOT IN (SELECT id FROM "customer_profiles");

-- AddForeignKey: loyalty_accounts -> customer_profiles
ALTER TABLE "loyalty_accounts" DROP CONSTRAINT IF EXISTS "loyalty_accounts_customerId_fkey";
ALTER TABLE "loyalty_accounts" ADD CONSTRAINT "loyalty_accounts_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey: loyalty_transactions -> customer_profiles
ALTER TABLE "loyalty_transactions" DROP CONSTRAINT IF EXISTS "loyalty_transactions_customerId_fkey";
ALTER TABLE "loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey: referral_codes -> customer_profiles
ALTER TABLE "referral_codes" DROP CONSTRAINT IF EXISTS "referral_codes_customerId_fkey";
ALTER TABLE "referral_codes" ADD CONSTRAINT "referral_codes_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey: referral_events (referrer) -> customer_profiles
ALTER TABLE "referral_events" DROP CONSTRAINT IF EXISTS "referral_events_referrerId_fkey";
ALTER TABLE "referral_events" ADD CONSTRAINT "referral_events_referrerId_fkey" FOREIGN KEY ("referrerId") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey: referral_events (referee) -> customer_profiles
ALTER TABLE "referral_events" DROP CONSTRAINT IF EXISTS "referral_events_refereeId_fkey";
ALTER TABLE "referral_events" ADD CONSTRAINT "referral_events_refereeId_fkey" FOREIGN KEY ("refereeId") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
