-- Migration: Platform Admin P2.1 & P2.2 Complete
-- Users additions
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "disabledAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "disabledReason" TEXT;

-- PlatformSubscriptionStatus Enum extensions
ALTER TYPE "PlatformSubscriptionStatus" ADD VALUE IF NOT EXISTS 'PENDING_ACTIVATION';
ALTER TYPE "PlatformSubscriptionStatus" ADD VALUE IF NOT EXISTS 'TRIAL';
ALTER TYPE "PlatformSubscriptionStatus" ADD VALUE IF NOT EXISTS 'GRACE_PERIOD';
ALTER TYPE "PlatformSubscriptionStatus" ADD VALUE IF NOT EXISTS 'RESTRICTED';
ALTER TYPE "PlatformSubscriptionStatus" ADD VALUE IF NOT EXISTS 'SUSPENDED';
ALTER TYPE "PlatformSubscriptionStatus" ADD VALUE IF NOT EXISTS 'CANCELLED';
ALTER TYPE "PlatformSubscriptionStatus" ADD VALUE IF NOT EXISTS 'TRIAL_EXPIRED';
ALTER TYPE "PlatformSubscriptionStatus" ADD VALUE IF NOT EXISTS 'ARCHIVED';

-- New Enums
DO $$ BEGIN
  CREATE TYPE "OverrideEffect" AS ENUM ('ALLOW', 'DENY', 'INHERIT');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "LifecycleTransitionSource" AS ENUM ('SYSTEM', 'PAYMENT', 'ADMIN', 'TRIAL_EXPIRY', 'DUNNING', 'CANCELLATION');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "DunningStatus" AS ENUM ('OPEN', 'RESOLVED', 'EXHAUSTED', 'CANCELLED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "DunningChannel" AS ENUM ('EMAIL', 'SMS', 'ZALO', 'IN_APP');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "FeedbackStatus" AS ENUM ('OPEN', 'REVIEWING', 'PLANNED', 'IN_PROGRESS', 'COMPLETED', 'DECLINED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "FeedbackUrgency" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "FeedbackBusinessValue" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'STRATEGIC');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- PlatformSubscription updates
ALTER TABLE "platform_subscriptions" ADD COLUMN IF NOT EXISTS "planCatalogVersion" TEXT NOT NULL DEFAULT 'v1.0';

-- PlatformInvoice snapshot additions
ALTER TABLE "platform_invoices" ADD COLUMN IF NOT EXISTS "planTier" "PlanTier";
ALTER TABLE "platform_invoices" ADD COLUMN IF NOT EXISTS "planCatalogVersion" TEXT DEFAULT 'v1.0';
ALTER TABLE "platform_invoices" ADD COLUMN IF NOT EXISTS "marketingPlanName" TEXT;
ALTER TABLE "platform_invoices" ADD COLUMN IF NOT EXISTS "billingInterval" "BillingCycle" DEFAULT 'MONTHLY';
ALTER TABLE "platform_invoices" ADD COLUMN IF NOT EXISTS "unitPrice" DECIMAL(19,4);
ALTER TABLE "platform_invoices" ADD COLUMN IF NOT EXISTS "discount" DECIMAL(19,4) DEFAULT 0;
ALTER TABLE "platform_invoices" ADD COLUMN IF NOT EXISTS "finalAmount" DECIMAL(19,4);
ALTER TABLE "platform_invoices" ADD COLUMN IF NOT EXISTS "metadata" JSONB;

-- PlatformPayment table
CREATE TABLE IF NOT EXISTS "platform_payments" (
  "id" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "amount" DECIMAL(19,4) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'VND',
  "provider" "PlatformPaymentProvider" NOT NULL DEFAULT 'MANUAL',
  "transactionRef" TEXT NOT NULL,
  "paymentDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "note" TEXT,
  "receiptUrl" TEXT,
  "recordedBy" TEXT,
  "providerPayload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_payments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "platform_payments_invoiceId_idx" ON "platform_payments"("invoiceId");
CREATE INDEX IF NOT EXISTS "platform_payments_organizationId_idx" ON "platform_payments"("organizationId");
CREATE UNIQUE INDEX IF NOT EXISTS "platform_payments_provider_transactionRef_key" ON "platform_payments"("provider", "transactionRef");

-- Platform RBAC
CREATE TABLE IF NOT EXISTS "platform_roles" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "description" TEXT,
  "isSystem" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_roles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "platform_roles_name_key" ON "platform_roles"("name");

CREATE TABLE IF NOT EXISTS "platform_permissions" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "module" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "description" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_permissions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "platform_permissions_key_key" ON "platform_permissions"("key");

CREATE TABLE IF NOT EXISTS "platform_role_permissions" (
  "id" TEXT NOT NULL,
  "roleId" TEXT NOT NULL,
  "permissionId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_role_permissions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "platform_role_permissions_roleId_permissionId_key" ON "platform_role_permissions"("roleId", "permissionId");

CREATE TABLE IF NOT EXISTS "platform_role_assignments" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "roleId" TEXT NOT NULL,
  "assignedBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_role_assignments_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "platform_role_assignments_userId_roleId_key" ON "platform_role_assignments"("userId", "roleId");

-- Lifecycle Events
CREATE TABLE IF NOT EXISTS "platform_subscription_lifecycle_events" (
  "id" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "fromStatus" "PlatformSubscriptionStatus" NOT NULL,
  "toStatus" "PlatformSubscriptionStatus" NOT NULL,
  "source" "LifecycleTransitionSource" NOT NULL,
  "reason" TEXT NOT NULL,
  "actorId" TEXT,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "effectiveAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_subscription_lifecycle_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "platform_subscription_lifecycle_events_subscriptionId_idx" ON "platform_subscription_lifecycle_events"("subscriptionId");
CREATE INDEX IF NOT EXISTS "platform_subscription_lifecycle_events_organizationId_idx" ON "platform_subscription_lifecycle_events"("organizationId");
CREATE INDEX IF NOT EXISTS "platform_subscription_lifecycle_events_createdAt_idx" ON "platform_subscription_lifecycle_events"("createdAt");

-- Dunning
CREATE TABLE IF NOT EXISTS "platform_dunning_cases" (
  "id" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "status" "DunningStatus" NOT NULL DEFAULT 'OPEN',
  "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closedAt" TIMESTAMP(3),
  "lastAttemptAt" TIMESTAMP(3),
  "nextAttemptAt" TIMESTAMP(3),
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "totalAmount" DECIMAL(19,4) NOT NULL,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_dunning_cases_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "platform_dunning_cases_invoiceId_key" ON "platform_dunning_cases"("invoiceId");
CREATE INDEX IF NOT EXISTS "platform_dunning_cases_organizationId_idx" ON "platform_dunning_cases"("organizationId");
CREATE INDEX IF NOT EXISTS "platform_dunning_cases_subscriptionId_idx" ON "platform_dunning_cases"("subscriptionId");
CREATE INDEX IF NOT EXISTS "platform_dunning_cases_status_idx" ON "platform_dunning_cases"("status");

CREATE TABLE IF NOT EXISTS "platform_dunning_attempts" (
  "id" TEXT NOT NULL,
  "caseId" TEXT NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "channel" "DunningChannel" NOT NULL,
  "recipient" TEXT NOT NULL,
  "success" BOOLEAN NOT NULL,
  "responsePayload" JSONB,
  "errorMessage" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_dunning_attempts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "platform_dunning_attempts_caseId_idx" ON "platform_dunning_attempts"("caseId");

-- Overrides
CREATE TABLE IF NOT EXISTS "tenant_quota_overrides" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "subscriptionId" TEXT,
  "resourceKey" TEXT NOT NULL,
  "overrideLimit" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "actorId" TEXT,
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "tenant_quota_overrides_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "tenant_quota_overrides_organizationId_resourceKey_key" ON "tenant_quota_overrides"("organizationId", "resourceKey");
CREATE INDEX IF NOT EXISTS "tenant_quota_overrides_organizationId_idx" ON "tenant_quota_overrides"("organizationId");

CREATE TABLE IF NOT EXISTS "tenant_feature_overrides" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "subscriptionId" TEXT,
  "capabilityKey" TEXT NOT NULL,
  "effect" "OverrideEffect" NOT NULL DEFAULT 'ALLOW',
  "reason" TEXT NOT NULL,
  "actorId" TEXT,
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "tenant_feature_overrides_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "tenant_feature_overrides_organizationId_capabilityKey_key" ON "tenant_feature_overrides"("organizationId", "capabilityKey");
CREATE INDEX IF NOT EXISTS "tenant_feature_overrides_organizationId_idx" ON "tenant_feature_overrides"("organizationId");

-- Purchased Add-ons
CREATE TABLE IF NOT EXISTS "tenant_purchased_addons" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "subscriptionId" TEXT,
  "addonKey" TEXT NOT NULL,
  "resourceKey" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "unitPrice" DECIMAL(19,4) NOT NULL,
  "billingCycle" "BillingCycle" NOT NULL DEFAULT 'MONTHLY',
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "tenant_purchased_addons_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "tenant_purchased_addons_organizationId_idx" ON "tenant_purchased_addons"("organizationId");

-- Feedbacks table
CREATE TABLE IF NOT EXISTS "feedbacks" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "status" "FeedbackStatus" NOT NULL DEFAULT 'OPEN',
  "urgency" "FeedbackUrgency" NOT NULL DEFAULT 'MEDIUM',
  "businessValue" "FeedbackBusinessValue" NOT NULL DEFAULT 'MEDIUM',
  "adminNotes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "feedbacks_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "feedbacks_organizationId_idx" ON "feedbacks"("organizationId");
CREATE INDEX IF NOT EXISTS "feedbacks_userId_idx" ON "feedbacks"("userId");
CREATE INDEX IF NOT EXISTS "feedbacks_status_idx" ON "feedbacks"("status");
