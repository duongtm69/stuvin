import { prisma } from './index'

async function main() {
  console.log('Applying Platform Admin 2.2 schema additions...')

  // 1. Enums
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      CREATE TYPE "LifecycleTransitionSource" AS ENUM ('SYSTEM', 'PAYMENT', 'ADMIN', 'TRIAL_EXPIRY', 'DUNNING', 'CANCELLATION');
    EXCEPTION
      WHEN duplicate_object THEN null;
    END $$;
  `)

  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      CREATE TYPE "DunningStatus" AS ENUM ('ACTIVE', 'RECOVERED', 'FAILED_SUSPENDED', 'EXPIRED', 'CANCELLED');
    EXCEPTION
      WHEN duplicate_object THEN null;
    END $$;
  `)

  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      CREATE TYPE "DunningChannel" AS ENUM ('EMAIL', 'IN_APP', 'ZALO_ZNS', 'SMS');
    EXCEPTION
      WHEN duplicate_object THEN null;
    END $$;
  `)

  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      CREATE TYPE "OverrideEffect" AS ENUM ('ALLOW', 'DENY', 'INHERIT');
    EXCEPTION
      WHEN duplicate_object THEN null;
    END $$;
  `)

  // 2. Lifecycle Events
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "platform_subscription_lifecycle_events" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "subscriptionId" TEXT NOT NULL REFERENCES "platform_subscriptions"("id") ON DELETE CASCADE,
      "organizationId" TEXT NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
      "fromStatus" "PlatformSubscriptionStatus" NOT NULL,
      "toStatus" "PlatformSubscriptionStatus" NOT NULL,
      "source" "LifecycleTransitionSource" NOT NULL DEFAULT 'SYSTEM',
      "reason" TEXT NOT NULL,
      "actorId" TEXT,
      "effectiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "correlationId" TEXT,
      "metadata" JSONB NOT NULL DEFAULT '{}',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `)
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "platform_sub_lifecycle_events_subId_idx" ON "platform_subscription_lifecycle_events"("subscriptionId");`)
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "platform_sub_lifecycle_events_orgId_idx" ON "platform_subscription_lifecycle_events"("organizationId");`)
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "platform_sub_lifecycle_events_createdAt_idx" ON "platform_subscription_lifecycle_events"("createdAt");`)

  // 3. Dunning Cases & Attempts
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "platform_dunning_cases" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "organizationId" TEXT NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
      "subscriptionId" TEXT NOT NULL REFERENCES "platform_subscriptions"("id") ON DELETE CASCADE,
      "invoiceId" TEXT NOT NULL UNIQUE REFERENCES "platform_invoices"("id") ON DELETE CASCADE,
      "status" "DunningStatus" NOT NULL DEFAULT 'ACTIVE',
      "currentStage" INTEGER NOT NULL DEFAULT 0,
      "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "nextAttemptAt" TIMESTAMP(3),
      "resolvedAt" TIMESTAMP(3),
      "suspensionEligibleAt" TIMESTAMP(3),
      "recoveryMethod" TEXT,
      "notes" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `)
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "platform_dunning_cases_orgId_idx" ON "platform_dunning_cases"("organizationId");`)
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "platform_dunning_cases_subId_idx" ON "platform_dunning_cases"("subscriptionId");`)
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "platform_dunning_cases_status_idx" ON "platform_dunning_cases"("status");`)

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "platform_dunning_attempts" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "caseId" TEXT NOT NULL REFERENCES "platform_dunning_cases"("id") ON DELETE CASCADE,
      "stage" INTEGER NOT NULL,
      "channel" "DunningChannel" NOT NULL DEFAULT 'EMAIL',
      "scheduledAt" TIMESTAMP(3) NOT NULL,
      "executedAt" TIMESTAMP(3),
      "status" TEXT NOT NULL,
      "errorMsg" TEXT,
      "metadata" JSONB NOT NULL DEFAULT '{}',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `)
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "platform_dunning_attempts_caseId_idx" ON "platform_dunning_attempts"("caseId");`)

  // 4. Quota Overrides
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "tenant_quota_overrides" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "organizationId" TEXT NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
      "subscriptionId" TEXT REFERENCES "platform_subscriptions"("id") ON DELETE CASCADE,
      "resourceKey" TEXT NOT NULL,
      "overrideLimit" INTEGER NOT NULL,
      "reason" TEXT NOT NULL,
      "actorId" TEXT,
      "expiresAt" TIMESTAMP(3),
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "tenant_quota_overrides_orgId_resourceKey_key" UNIQUE ("organizationId", "resourceKey")
    );
  `)
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "tenant_quota_overrides_orgId_idx" ON "tenant_quota_overrides"("organizationId");`)

  // 5. Feature Overrides
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "tenant_feature_overrides" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "organizationId" TEXT NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
      "subscriptionId" TEXT REFERENCES "platform_subscriptions"("id") ON DELETE CASCADE,
      "capabilityKey" TEXT NOT NULL,
      "effect" "OverrideEffect" NOT NULL DEFAULT 'ALLOW',
      "reason" TEXT NOT NULL,
      "actorId" TEXT,
      "expiresAt" TIMESTAMP(3),
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "tenant_feature_overrides_orgId_capabilityKey_key" UNIQUE ("organizationId", "capabilityKey")
    );
  `)
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "tenant_feature_overrides_orgId_idx" ON "tenant_feature_overrides"("organizationId");`)

  // 6. Normalization: Backfill TRIALING -> TRIAL in DB
  const normalized = await prisma.$executeRawUnsafe(`
    UPDATE "platform_subscriptions" 
    SET "status" = 'TRIAL' 
    WHERE "status"::text = 'TRIALING';
  `)
  console.log(`Normalized ${normalized} subscription records to TRIAL status.`);

  console.log('✅ Platform Admin 2.2 schema applied successfully!')
}

if (process.argv[1]?.includes('apply-p2-2-schema')) {
  main().catch(console.error).finally(() => prisma.$disconnect())
}
