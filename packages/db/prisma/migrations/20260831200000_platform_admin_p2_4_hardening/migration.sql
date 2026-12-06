-- CreateEnum
CREATE TYPE "SupportCaseStatus" AS ENUM ('OPEN', 'ASSIGNED', 'WAITING', 'ESCALATED', 'RESOLVED', 'CLOSED');
CREATE TYPE "SupportCaseSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');
CREATE TYPE "SupportResourceType" AS ENUM ('USER', 'ORGANIZATION', 'PAYMENT', 'INVOICE', 'SUBSCRIPTION', 'WEBHOOK', 'INCIDENT', 'DOMAIN', 'MESSAGE');
CREATE TYPE "ImpersonationMode" AS ENUM ('OBSERVE', 'ACT');
CREATE TYPE "ApprovalActionType" AS ENUM ('REFUND', 'MANUAL_MARK_PAID', 'CREDIT_ADJUSTMENT', 'INVOICE_ADJUSTMENT', 'ENTITLEMENT_OVERRIDE', 'LARGE_BALANCE_CORRECTION', 'SUBSCRIPTION_CORRECTION');
CREATE TYPE "ApprovalRequestStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'EXECUTED', 'FAILED', 'CANCELLED');
CREATE TYPE "SecurityEventSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');
CREATE TYPE "SecurityEventStatus" AS ENUM ('OPEN', 'INVESTIGATING', 'MITIGATED', 'RESOLVED');
CREATE TYPE "PrivacyRequestType" AS ENUM ('EXPORT', 'DELETE', 'CORRECT');
CREATE TYPE "PrivacyRequestStatus" AS ENUM ('REQUESTED', 'IDENTITY_VERIFICATION', 'APPROVED', 'PROCESSING', 'COMPLETED', 'REJECTED', 'FAILED');

-- AlterEnum
ALTER TYPE "PaymentReconciliationStatus" ADD VALUE IF NOT EXISTS 'PENDING';
ALTER TYPE "PaymentReconciliationStatus" ADD VALUE IF NOT EXISTS 'UNDERPAID';
ALTER TYPE "PaymentReconciliationStatus" ADD VALUE IF NOT EXISTS 'OVERPAID';
ALTER TYPE "PaymentReconciliationStatus" ADD VALUE IF NOT EXISTS 'REFUNDED';
ALTER TYPE "PaymentReconciliationStatus" ADD VALUE IF NOT EXISTS 'CHARGEBACK';
ALTER TYPE "PaymentReconciliationStatus" ADD VALUE IF NOT EXISTS 'MANUAL_REVIEW';
ALTER TYPE "PaymentReconciliationStatus" ADD VALUE IF NOT EXISTS 'RESOLVED';

-- AlterTable admin_audit_logs
ALTER TABLE "admin_audit_logs" ADD COLUMN IF NOT EXISTS "actingMode" TEXT DEFAULT 'DIRECT';
ALTER TABLE "admin_audit_logs" ADD COLUMN IF NOT EXISTS "supportCaseId" TEXT;
ALTER TABLE "admin_audit_logs" ADD COLUMN IF NOT EXISTS "incidentId" TEXT;
CREATE INDEX IF NOT EXISTS "admin_audit_logs_supportCaseId_idx" ON "admin_audit_logs"("supportCaseId");

-- AlterTable platform_payments
ALTER TABLE "platform_payments" ADD COLUMN IF NOT EXISTS "reconciliationId" TEXT;
ALTER TABLE "platform_payments" ADD COLUMN IF NOT EXISTS "providerFee" DECIMAL(19,4) DEFAULT 0;
ALTER TABLE "platform_payments" ADD COLUMN IF NOT EXISTS "netSettlement" DECIMAL(19,4);
ALTER TABLE "platform_payments" ADD COLUMN IF NOT EXISTS "settledAt" TIMESTAMP(3);

-- AlterTable platform_incidents
ALTER TABLE "platform_incidents" ADD COLUMN IF NOT EXISTS "affectedServices" JSONB DEFAULT '[]';
ALTER TABLE "platform_incidents" ADD COLUMN IF NOT EXISTS "rootCause" TEXT;
ALTER TABLE "platform_incidents" ADD COLUMN IF NOT EXISTS "correctiveActions" TEXT;
ALTER TABLE "platform_incidents" ADD COLUMN IF NOT EXISTS "postMortemUrl" VARCHAR(500);

-- AlterTable platform_payment_events
ALTER TABLE "platform_payment_events" ADD COLUMN IF NOT EXISTS "expectedAmount" DECIMAL(19,4);
ALTER TABLE "platform_payment_events" ADD COLUMN IF NOT EXISTS "receivedAmount" DECIMAL(19,4);
ALTER TABLE "platform_payment_events" ADD COLUMN IF NOT EXISTS "providerFee" DECIMAL(19,4) DEFAULT 0;
ALTER TABLE "platform_payment_events" ADD COLUMN IF NOT EXISTS "netSettlement" DECIMAL(19,4);
ALTER TABLE "platform_payment_events" ADD COLUMN IF NOT EXISTS "settledAt" TIMESTAMP(3);
ALTER TABLE "platform_payment_events" ADD COLUMN IF NOT EXISTS "discrepancyReason" TEXT;

-- CreateTable platform_support_cases
CREATE TABLE IF NOT EXISTS "platform_support_cases" (
    "id" TEXT NOT NULL,
    "caseNumber" VARCHAR(50) NOT NULL,
    "organizationId" TEXT,
    "userId" TEXT,
    "category" VARCHAR(100) NOT NULL,
    "severity" "SupportCaseSeverity" NOT NULL DEFAULT 'MEDIUM',
    "status" "SupportCaseStatus" NOT NULL DEFAULT 'OPEN',
    "priority" INTEGER NOT NULL DEFAULT 3,
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT NOT NULL,
    "resolution" TEXT,
    "assigneeId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    CONSTRAINT "platform_support_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable platform_support_case_notes
CREATE TABLE IF NOT EXISTS "platform_support_case_notes" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "isInternal" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "platform_support_case_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable platform_support_case_timelines
CREATE TABLE IF NOT EXISTS "platform_support_case_timelines" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "actorId" TEXT,
    "eventType" VARCHAR(100) NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "platform_support_case_timelines_pkey" PRIMARY KEY ("id")
);

-- CreateTable platform_support_case_resources
CREATE TABLE IF NOT EXISTS "platform_support_case_resources" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "resourceType" "SupportResourceType" NOT NULL,
    "resourceId" VARCHAR(255) NOT NULL,
    "metadata" JSONB DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "platform_support_case_resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable platform_impersonation_sessions
CREATE TABLE IF NOT EXISTS "platform_impersonation_sessions" (
    "id" TEXT NOT NULL,
    "sessionToken" VARCHAR(255) NOT NULL,
    "mode" "ImpersonationMode" NOT NULL DEFAULT 'OBSERVE',
    "actorId" TEXT NOT NULL,
    "targetOrgId" TEXT NOT NULL,
    "targetOrgSlug" VARCHAR(100) NOT NULL,
    "targetUserId" TEXT,
    "reason" TEXT NOT NULL,
    "supportCaseId" TEXT,
    "incidentId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "endedReason" VARCHAR(255),
    "ipAddress" TEXT,
    "userAgent" TEXT,
    CONSTRAINT "platform_impersonation_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable platform_feature_flags
CREATE TABLE IF NOT EXISTS "platform_feature_flags" (
    "id" TEXT NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "isEnabled" BOOLEAN NOT NULL DEFAULT false,
    "rolloutPercentage" INTEGER NOT NULL DEFAULT 0,
    "scopes" TEXT[],
    "rules" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "platform_feature_flags_pkey" PRIMARY KEY ("id")
);

-- CreateTable platform_runtime_configs
CREATE TABLE IF NOT EXISTS "platform_runtime_configs" (
    "id" TEXT NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "category" VARCHAR(100) NOT NULL,
    "value" JSONB NOT NULL,
    "isSecret" BOOLEAN NOT NULL DEFAULT false,
    "maskedSuffix" VARCHAR(50),
    "description" TEXT,
    "lastRotatedAt" TIMESTAMP(3),
    "updatedBy" VARCHAR(100),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "platform_runtime_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable platform_approval_requests
CREATE TABLE IF NOT EXISTS "platform_approval_requests" (
    "id" TEXT NOT NULL,
    "actionType" "ApprovalActionType" NOT NULL,
    "resourceType" VARCHAR(100) NOT NULL,
    "resourceId" VARCHAR(255) NOT NULL,
    "organizationId" TEXT,
    "requestedBy" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "evidence" TEXT,
    "payloadHash" VARCHAR(64) NOT NULL,
    "payloadSnapshot" JSONB NOT NULL,
    "status" "ApprovalRequestStatus" NOT NULL DEFAULT 'REQUESTED',
    "approvedBy" TEXT,
    "rejectedBy" TEXT,
    "rejectionReason" TEXT,
    "executedAt" TIMESTAMP(3),
    "executionResult" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "platform_approval_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable platform_security_events
CREATE TABLE IF NOT EXISTS "platform_security_events" (
    "id" TEXT NOT NULL,
    "severity" "SecurityEventSeverity" NOT NULL DEFAULT 'MEDIUM',
    "eventType" VARCHAR(100) NOT NULL,
    "source" VARCHAR(100) NOT NULL,
    "description" TEXT NOT NULL,
    "affectedUserId" TEXT,
    "affectedOrgId" TEXT,
    "ipAddress" VARCHAR(45),
    "userAgent" VARCHAR(500),
    "status" "SecurityEventStatus" NOT NULL DEFAULT 'OPEN',
    "resolvedAt" TIMESTAMP(3),
    "resolvedBy" TEXT,
    "resolutionNotes" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "platform_security_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable platform_privacy_requests
CREATE TABLE IF NOT EXISTS "platform_privacy_requests" (
    "id" TEXT NOT NULL,
    "requestType" "PrivacyRequestType" NOT NULL,
    "status" "PrivacyRequestStatus" NOT NULL DEFAULT 'REQUESTED',
    "subjectUserId" TEXT NOT NULL,
    "organizationId" TEXT,
    "requestedBy" TEXT NOT NULL,
    "reason" TEXT,
    "exportFileUrl" VARCHAR(500),
    "exportExpiresAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "rejectedReason" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "platform_privacy_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable platform_break_glass_sessions
CREATE TABLE IF NOT EXISTS "platform_break_glass_sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "mfaVerified" BOOLEAN NOT NULL DEFAULT true,
    "approvedBy" TEXT,
    "auditEventId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "platform_break_glass_sessions_pkey" PRIMARY KEY ("id")
);

-- Unique & Indexes
CREATE UNIQUE INDEX IF NOT EXISTS "platform_support_cases_caseNumber_key" ON "platform_support_cases"("caseNumber");
CREATE INDEX IF NOT EXISTS "platform_support_cases_organizationId_idx" ON "platform_support_cases"("organizationId");
CREATE INDEX IF NOT EXISTS "platform_support_cases_userId_idx" ON "platform_support_cases"("userId");
CREATE INDEX IF NOT EXISTS "platform_support_cases_status_idx" ON "platform_support_cases"("status");
CREATE INDEX IF NOT EXISTS "platform_support_cases_assigneeId_idx" ON "platform_support_cases"("assigneeId");
CREATE INDEX IF NOT EXISTS "platform_support_cases_severity_idx" ON "platform_support_cases"("severity");

CREATE INDEX IF NOT EXISTS "platform_support_case_notes_caseId_idx" ON "platform_support_case_notes"("caseId");
CREATE INDEX IF NOT EXISTS "platform_support_case_timelines_caseId_idx" ON "platform_support_case_timelines"("caseId");

CREATE UNIQUE INDEX IF NOT EXISTS "platform_support_case_resources_caseId_resourceType_resourceId_key" ON "platform_support_case_resources"("caseId", "resourceType", "resourceId");
CREATE INDEX IF NOT EXISTS "platform_support_case_resources_caseId_idx" ON "platform_support_case_resources"("caseId");
CREATE INDEX IF NOT EXISTS "platform_support_case_resources_resourceType_resourceId_idx" ON "platform_support_case_resources"("resourceType", "resourceId");

CREATE UNIQUE INDEX IF NOT EXISTS "platform_impersonation_sessions_sessionToken_key" ON "platform_impersonation_sessions"("sessionToken");
CREATE INDEX IF NOT EXISTS "platform_impersonation_sessions_actorId_idx" ON "platform_impersonation_sessions"("actorId");
CREATE INDEX IF NOT EXISTS "platform_impersonation_sessions_targetOrgId_idx" ON "platform_impersonation_sessions"("targetOrgId");
CREATE INDEX IF NOT EXISTS "platform_impersonation_sessions_supportCaseId_idx" ON "platform_impersonation_sessions"("supportCaseId");
CREATE INDEX IF NOT EXISTS "platform_impersonation_sessions_expiresAt_idx" ON "platform_impersonation_sessions"("expiresAt");

CREATE UNIQUE INDEX IF NOT EXISTS "platform_feature_flags_key_key" ON "platform_feature_flags"("key");
CREATE UNIQUE INDEX IF NOT EXISTS "platform_runtime_configs_key_key" ON "platform_runtime_configs"("key");

CREATE INDEX IF NOT EXISTS "platform_approval_requests_requestedBy_idx" ON "platform_approval_requests"("requestedBy");
CREATE INDEX IF NOT EXISTS "platform_approval_requests_approvedBy_idx" ON "platform_approval_requests"("approvedBy");
CREATE INDEX IF NOT EXISTS "platform_approval_requests_status_idx" ON "platform_approval_requests"("status");
CREATE INDEX IF NOT EXISTS "platform_approval_requests_actionType_idx" ON "platform_approval_requests"("actionType");
CREATE INDEX IF NOT EXISTS "platform_approval_requests_organizationId_idx" ON "platform_approval_requests"("organizationId");

CREATE INDEX IF NOT EXISTS "platform_security_events_severity_idx" ON "platform_security_events"("severity");
CREATE INDEX IF NOT EXISTS "platform_security_events_status_idx" ON "platform_security_events"("status");
CREATE INDEX IF NOT EXISTS "platform_security_events_eventType_idx" ON "platform_security_events"("eventType");
CREATE INDEX IF NOT EXISTS "platform_security_events_createdAt_idx" ON "platform_security_events"("createdAt");

CREATE INDEX IF NOT EXISTS "platform_privacy_requests_subjectUserId_idx" ON "platform_privacy_requests"("subjectUserId");
CREATE INDEX IF NOT EXISTS "platform_privacy_requests_status_idx" ON "platform_privacy_requests"("status");
CREATE INDEX IF NOT EXISTS "platform_privacy_requests_requestType_idx" ON "platform_privacy_requests"("requestType");

CREATE INDEX IF NOT EXISTS "platform_break_glass_sessions_userId_idx" ON "platform_break_glass_sessions"("userId");
CREATE INDEX IF NOT EXISTS "platform_break_glass_sessions_expiresAt_idx" ON "platform_break_glass_sessions"("expiresAt");

-- Foreign keys
ALTER TABLE "platform_support_cases" ADD CONSTRAINT "platform_support_cases_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "platform_support_cases" ADD CONSTRAINT "platform_support_cases_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "platform_support_cases" ADD CONSTRAINT "platform_support_cases_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "platform_support_case_notes" ADD CONSTRAINT "platform_support_case_notes_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "platform_support_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "platform_support_case_notes" ADD CONSTRAINT "platform_support_case_notes_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "platform_support_case_timelines" ADD CONSTRAINT "platform_support_case_timelines_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "platform_support_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "platform_support_case_resources" ADD CONSTRAINT "platform_support_case_resources_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "platform_support_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "platform_impersonation_sessions" ADD CONSTRAINT "platform_impersonation_sessions_supportCaseId_fkey" FOREIGN KEY ("supportCaseId") REFERENCES "platform_support_cases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "platform_privacy_requests" ADD CONSTRAINT "platform_privacy_requests_subjectUserId_fkey" FOREIGN KEY ("subjectUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "platform_break_glass_sessions" ADD CONSTRAINT "platform_break_glass_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
