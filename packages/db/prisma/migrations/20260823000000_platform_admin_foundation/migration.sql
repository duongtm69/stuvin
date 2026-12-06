-- Platform Admin Foundation Migration
-- Adds: isSuperAdmin, twoFactorEnabled to users
-- Adds: PaymentProvider enum values (VNPAY, VIETQR, STRIPE)
-- New tables: two_factor_credentials, admin_sessions, admin_audit_logs
-- New tables: platform_subscriptions, platform_invoices
-- New enums: PlatformSubscriptionStatus, BillingCycle, PlatformPaymentProvider, PlatformInvoiceStatus

-- ============================================================
-- Step 1: Add columns to users table
-- ============================================================
ALTER TABLE "users" ADD COLUMN "isSuperAdmin" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT false;

-- ============================================================
-- Step 2: Add new values to PaymentProvider enum
-- ============================================================
ALTER TYPE "PaymentProvider" ADD VALUE IF NOT EXISTS 'VNPAY';
ALTER TYPE "PaymentProvider" ADD VALUE IF NOT EXISTS 'VIETQR';
ALTER TYPE "PaymentProvider" ADD VALUE IF NOT EXISTS 'STRIPE';

-- ============================================================
-- Step 3: New enums for platform billing
-- ============================================================
CREATE TYPE "PlatformSubscriptionStatus" AS ENUM (
  'TRIALING',
  'ACTIVE',
  'PAST_DUE',
  'CANCELED',
  'PAUSED'
);

CREATE TYPE "BillingCycle" AS ENUM (
  'MONTHLY',
  'QUARTERLY',
  'YEARLY'
);

CREATE TYPE "PlatformPaymentProvider" AS ENUM (
  'STRIPE',
  'SEPAY',
  'VNPAY',
  'VIETQR',
  'MANUAL'
);

CREATE TYPE "PlatformInvoiceStatus" AS ENUM (
  'PENDING',
  'PAID',
  'PAST_DUE',
  'VOID',
  'REFUNDED'
);

-- ============================================================
-- Step 4: two_factor_credentials table
-- ============================================================
CREATE TABLE "two_factor_credentials" (
  "id"          TEXT NOT NULL,
  "userId"      TEXT NOT NULL,
  "totpSecret"  TEXT NOT NULL,
  "backupCodes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "two_factor_credentials_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "two_factor_credentials_userId_key" ON "two_factor_credentials"("userId");

ALTER TABLE "two_factor_credentials"
  ADD CONSTRAINT "two_factor_credentials_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================
-- Step 5: admin_sessions table
-- ============================================================
CREATE TABLE "admin_sessions" (
  "id"                TEXT NOT NULL,
  "userId"            TEXT NOT NULL,
  "twoFactorVerified" BOOLEAN NOT NULL DEFAULT false,
  "pendingTwoFactor"  BOOLEAN NOT NULL DEFAULT false,
  "ipAddress"         TEXT,
  "userAgent"         TEXT,
  "expiresAt"         TIMESTAMP(3) NOT NULL,
  "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "admin_sessions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "admin_sessions_userId_idx" ON "admin_sessions"("userId");

ALTER TABLE "admin_sessions"
  ADD CONSTRAINT "admin_sessions_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================
-- Step 6: admin_audit_logs table (append-only)
-- ============================================================
CREATE TABLE "admin_audit_logs" (
  "id"          TEXT NOT NULL,
  "actorId"     TEXT NOT NULL,
  "action"      TEXT NOT NULL,
  "targetType"  TEXT NOT NULL,
  "targetId"    TEXT NOT NULL,
  "targetOrgId" TEXT,
  "before"      JSONB,
  "after"       JSONB,
  "metadata"    JSONB NOT NULL DEFAULT '{}',
  "ipAddress"   TEXT,
  "userAgent"   TEXT,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "admin_audit_logs_actorId_idx" ON "admin_audit_logs"("actorId");
CREATE INDEX "admin_audit_logs_targetType_targetId_idx" ON "admin_audit_logs"("targetType", "targetId");
CREATE INDEX "admin_audit_logs_createdAt_idx" ON "admin_audit_logs"("createdAt");

-- ============================================================
-- Step 7: platform_subscriptions table
-- ============================================================
CREATE TABLE "platform_subscriptions" (
  "id"                   TEXT NOT NULL,
  "organizationId"       TEXT NOT NULL,
  "planTier"             "PlanTier" NOT NULL,
  "billingCycle"         "BillingCycle" NOT NULL DEFAULT 'MONTHLY',
  "status"               "PlatformSubscriptionStatus" NOT NULL DEFAULT 'TRIALING',

  "stripeCustomerId"     TEXT,
  "stripeSubscriptionId" TEXT,
  "stripePriceId"        TEXT,

  "currentPaymentCode"   TEXT,
  "preferredProvider"    "PlatformPaymentProvider" NOT NULL DEFAULT 'STRIPE',

  "trialEndsAt"          TIMESTAMP(3),
  "currentPeriodStart"   TIMESTAMP(3) NOT NULL,
  "currentPeriodEnd"     TIMESTAMP(3) NOT NULL,
  "canceledAt"           TIMESTAMP(3),
  "cancelReason"         TEXT,

  "createdAt"            TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"            TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "platform_subscriptions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "platform_subscriptions_organizationId_key" ON "platform_subscriptions"("organizationId");

ALTER TABLE "platform_subscriptions"
  ADD CONSTRAINT "platform_subscriptions_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================
-- Step 8: platform_invoices table
-- ============================================================
CREATE TABLE "platform_invoices" (
  "id"                    TEXT NOT NULL,
  "subscriptionId"        TEXT NOT NULL,
  "organizationId"        TEXT NOT NULL,

  "amount"                DECIMAL(19,4) NOT NULL,
  "currency"              VARCHAR(3) NOT NULL,
  "status"                "PlatformInvoiceStatus" NOT NULL DEFAULT 'PENDING',

  "provider"              "PlatformPaymentProvider",
  "paymentCode"           TEXT,
  "stripeInvoiceId"       TEXT,
  "stripePaymentIntentId" TEXT,
  "vnpayTxnRef"           TEXT,

  "paidAmount"            DECIMAL(19,4),
  "paidAt"                TIMESTAMP(3),

  "providerPayload"       JSONB,

  "periodStart"           TIMESTAMP(3) NOT NULL,
  "periodEnd"             TIMESTAMP(3) NOT NULL,
  "dueAt"                 TIMESTAMP(3) NOT NULL,

  "createdAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "platform_invoices_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "platform_invoices_organizationId_idx" ON "platform_invoices"("organizationId");
CREATE INDEX "platform_invoices_status_idx" ON "platform_invoices"("status");
CREATE INDEX "platform_invoices_paymentCode_idx" ON "platform_invoices"("paymentCode");

ALTER TABLE "platform_invoices"
  ADD CONSTRAINT "platform_invoices_subscriptionId_fkey"
  FOREIGN KEY ("subscriptionId") REFERENCES "platform_subscriptions"("id") ON UPDATE CASCADE;
