-- Restore business fields present in Prisma and existing databases but absent
-- from migration history. Never apply destructive Prisma diff statements here.
BEGIN;
DO $$ BEGIN CREATE TYPE "StudioReferralStatus" AS ENUM ('PENDING', 'CONTACTED', 'QUALIFIED', 'CONVERTED', 'REWARDED', 'REJECTED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "class_schedules" ADD COLUMN IF NOT EXISTS "ageRestriction" TEXT DEFAULT 'ALL_AGES',
ADD COLUMN IF NOT EXISTS "allowPayLater" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "bannerImageUrl" TEXT,
ADD COLUMN IF NOT EXISTS "bookingWindowDays" INTEGER DEFAULT 14,
ADD COLUMN IF NOT EXISTS "cancellationCutoffHours" INTEGER DEFAULT 2,
ADD COLUMN IF NOT EXISTS "classType" TEXT NOT NULL DEFAULT 'CLASS',
ADD COLUMN IF NOT EXISTS "deliveryMode" TEXT NOT NULL DEFAULT 'IN_PERSON',
ADD COLUMN IF NOT EXISTS "enableWaitlist" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "isPrivate" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "manuallySendLocation" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "onlineMeetingUrl" TEXT,
ADD COLUMN IF NOT EXISTS "payRateAmount" DECIMAL(19,4),
ADD COLUMN IF NOT EXISTS "photoOfHostUrl" TEXT,
ADD COLUMN IF NOT EXISTS "priceType" TEXT NOT NULL DEFAULT 'FIXED_PRICE',
ADD COLUMN IF NOT EXISTS "scheduleType" TEXT NOT NULL DEFAULT 'ONE_OFF',
ADD COLUMN IF NOT EXISTS "skillLevel" TEXT DEFAULT 'ALL_LEVELS',
ADD COLUMN IF NOT EXISTS "specialInstructions" TEXT,
ADD COLUMN IF NOT EXISTS "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN IF NOT EXISTS "tuitionLedgerId" TEXT;

ALTER TABLE "inventory_items" ADD COLUMN IF NOT EXISTS "allowShipping" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "category" VARCHAR(100),
ADD COLUMN IF NOT EXISTS "displayInOnlineStore" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "imageUrl" TEXT,
ADD COLUMN IF NOT EXISTS "manageInventoryPerLocation" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "supplier" VARCHAR(255),
ADD COLUMN IF NOT EXISTS "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN IF NOT EXISTS "taxRate" DECIMAL(5,2);

ALTER TABLE "offerings" ADD COLUMN IF NOT EXISTS "featuredAtCheckout" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];

CREATE TABLE IF NOT EXISTS "platform_studio_referrals" (
    "id" TEXT NOT NULL,
    "referralCode" VARCHAR(50) NOT NULL,
    "referralFirstName" VARCHAR(100) NOT NULL,
    "referralLastName" VARCHAR(100) NOT NULL,
    "referralEmail" VARCHAR(255) NOT NULL,
    "referralPhone" VARCHAR(50) NOT NULL,
    "referralStudioName" VARCHAR(255) NOT NULL,
    "referralLocation" VARCHAR(255) NOT NULL,
    "referrerName" VARCHAR(100) NOT NULL,
    "referrerEmail" VARCHAR(255) NOT NULL,
    "referrerStudioName" VARCHAR(255) NOT NULL,
    "referrerOrgId" VARCHAR(50),
    "status" "StudioReferralStatus" NOT NULL DEFAULT 'PENDING',
    "referrerRewardMonths" INTEGER NOT NULL DEFAULT 2,
    "referralRewardMonths" INTEGER NOT NULL DEFAULT 3,
    "rewardNotes" TEXT,
    "rewardGrantedAt" TIMESTAMP(3),
    "assignedAdminId" VARCHAR(50),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_studio_referrals_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "platform_studio_referrals_referralCode_key" ON "platform_studio_referrals"("referralCode");

CREATE INDEX IF NOT EXISTS "platform_studio_referrals_status_idx" ON "platform_studio_referrals"("status");

CREATE INDEX IF NOT EXISTS "platform_studio_referrals_referralEmail_idx" ON "platform_studio_referrals"("referralEmail");

CREATE INDEX IF NOT EXISTS "platform_studio_referrals_referrerEmail_idx" ON "platform_studio_referrals"("referrerEmail");

CREATE INDEX IF NOT EXISTS "platform_studio_referrals_createdAt_idx" ON "platform_studio_referrals"("createdAt");

-- Referrals contain platform-managed personal details. No tenant app policy.
ALTER TABLE public.platform_studio_referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_studio_referrals FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_studio_referrals FROM stuvin_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.platform_studio_referrals TO stuvin_platform_admin;
COMMIT;

