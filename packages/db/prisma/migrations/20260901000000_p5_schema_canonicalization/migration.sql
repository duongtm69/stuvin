-- CreateEnum
CREATE TYPE "WorkspaceType" AS ENUM ('STUDIO', 'CUSTOMER');

-- CreateEnum
CREATE TYPE "WorkspaceRole" AS ENUM ('OWNER', 'ADMIN', 'MANAGER', 'STAFF', 'INSTRUCTOR', 'CUSTOMER');

-- CreateEnum
CREATE TYPE "WorkspaceUserStatus" AS ENUM ('ACTIVE', 'INVITED', 'SUSPENDED', 'DEACTIVATED');

-- CreateEnum
CREATE TYPE "CustomerRelationshipType" AS ENUM ('PARENT', 'GUARDIAN', 'DEPENDENT', 'SPOUSE', 'AUTHORIZED_CAREGIVER', 'OTHER');

-- CreateEnum
CREATE TYPE "HealthScoreSegment" AS ENUM ('CHAMPION', 'HEALTHY', 'AT_RISK', 'CHURN_RISK');

-- CreateEnum
CREATE TYPE "RetentionRiskLevel" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "OutboxEventStatus" AS ENUM ('PENDING', 'PROCESSING', 'PROCESSED', 'RETRY', 'DEAD_LETTER');

-- CreateEnum
CREATE TYPE "AutomationTriggerType" AS ENUM ('TRIAL_ENDING', 'BIRTHDAY', 'NO_ATTENDANCE', 'MEMBERSHIP_EXPIRY', 'PAYMENT_FAILED');

-- CreateEnum
CREATE TYPE "AutomationChannel" AS ENUM ('EMAIL', 'SMS', 'ZALO', 'PUSH');

-- CreateEnum
CREATE TYPE "StudioTaskType" AS ENUM ('PAYMENT_OVERDUE', 'FAILED_PAYMENT', 'LEAD_FOLLOW_UP', 'MEMBERSHIP_EXPIRY', 'WAITLIST_APPROVAL', 'STAFF_APPROVAL', 'GENERAL');

-- CreateEnum
CREATE TYPE "StudioTaskPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "StudioTaskStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EmailDeliveryStatus" AS ENUM ('SENT', 'DELIVERED', 'FAILED', 'RETRYING');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED');

-- AlterEnum
BEGIN;
CREATE TYPE "DunningChannel_new" AS ENUM ('EMAIL', 'IN_APP', 'ZALO_ZNS', 'SMS');
ALTER TABLE "platform_dunning_attempts" ALTER COLUMN "channel" TYPE "DunningChannel_new" USING ("channel"::text::"DunningChannel_new");
ALTER TYPE "DunningChannel" RENAME TO "DunningChannel_old";
ALTER TYPE "DunningChannel_new" RENAME TO "DunningChannel";
DROP TYPE IF EXISTS "public"."DunningChannel_old" CASCADE;
COMMIT;

-- AlterEnum
BEGIN;
CREATE TYPE "DunningStatus_new" AS ENUM ('ACTIVE', 'RECOVERED', 'FAILED_SUSPENDED', 'EXPIRED', 'CANCELLED');
ALTER TABLE "public"."platform_dunning_cases" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "platform_dunning_cases" ALTER COLUMN "status" TYPE "DunningStatus_new" USING ("status"::text::"DunningStatus_new");
ALTER TYPE "DunningStatus" RENAME TO "DunningStatus_old";
ALTER TYPE "DunningStatus_new" RENAME TO "DunningStatus";
DROP TYPE IF EXISTS "public"."DunningStatus_old" CASCADE;
ALTER TABLE "platform_dunning_cases" ALTER COLUMN "status" SET DEFAULT 'ACTIVE';
COMMIT;

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "EntitlementStatus" ADD VALUE 'TRIAL';
ALTER TYPE "EntitlementStatus" ADD VALUE 'FROZEN';

-- AlterEnum
BEGIN;
CREATE TYPE "FeedbackBusinessValue_new" AS ENUM ('TIME_SAVINGS', 'REVENUE_INCREASE', 'LEGAL_REGULATORY_COMPLIANCE', 'IMPROVED_END_USER_EXPERIENCE', 'OTHER');
ALTER TABLE "public"."feedbacks" ALTER COLUMN "businessValue" DROP DEFAULT;
ALTER TABLE "feedbacks" ALTER COLUMN "businessValue" TYPE "FeedbackBusinessValue_new" USING ("businessValue"::text::"FeedbackBusinessValue_new");
ALTER TYPE "FeedbackBusinessValue" RENAME TO "FeedbackBusinessValue_old";
ALTER TYPE "FeedbackBusinessValue_new" RENAME TO "FeedbackBusinessValue";
DROP TYPE IF EXISTS "public"."FeedbackBusinessValue_old" CASCADE;
COMMIT;

-- AlterEnum
BEGIN;
CREATE TYPE "FeedbackStatus_new" AS ENUM ('PENDING', 'REVIEWED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED');
ALTER TABLE "public"."feedbacks" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "feedbacks" ALTER COLUMN "status" TYPE "FeedbackStatus_new" USING ("status"::text::"FeedbackStatus_new");
ALTER TYPE "FeedbackStatus" RENAME TO "FeedbackStatus_old";
ALTER TYPE "FeedbackStatus_new" RENAME TO "FeedbackStatus";
DROP TYPE IF EXISTS "public"."FeedbackStatus_old" CASCADE;
ALTER TABLE "feedbacks" ALTER COLUMN "status" SET DEFAULT 'PENDING';
COMMIT;

-- AlterEnum
BEGIN;
CREATE TYPE "FeedbackUrgency_new" AS ENUM ('DESIRABLE', 'IMPORTANT', 'CRITICAL');
ALTER TABLE "public"."feedbacks" ALTER COLUMN "urgency" DROP DEFAULT;
ALTER TABLE "feedbacks" ALTER COLUMN "urgency" TYPE "FeedbackUrgency_new" USING ("urgency"::text::"FeedbackUrgency_new");
ALTER TYPE "FeedbackUrgency" RENAME TO "FeedbackUrgency_old";
ALTER TYPE "FeedbackUrgency_new" RENAME TO "FeedbackUrgency";
DROP TYPE IF EXISTS "public"."FeedbackUrgency_old" CASCADE;
COMMIT;

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "InboxChannel" ADD VALUE 'SMS';
ALTER TYPE "InboxChannel" ADD VALUE 'ZALO';
ALTER TYPE "InboxChannel" ADD VALUE 'ANDROID_GW';

-- AlterEnum
ALTER TYPE "InboxParticipantType" ADD VALUE 'TEACHER';

-- AlterEnum
ALTER TYPE "InboxSenderType" ADD VALUE 'TEACHER';

-- AlterEnum
ALTER TYPE "InboxSubjectType" ADD VALUE 'TEACHER';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "OfferingType" ADD VALUE 'FAMILY_MEMBERSHIP';
ALTER TYPE "OfferingType" ADD VALUE 'CORPORATE_MEMBERSHIP';
ALTER TYPE "OfferingType" ADD VALUE 'GIFT_MEMBERSHIP';
ALTER TYPE "OfferingType" ADD VALUE 'BUNDLE_PACKAGE';
ALTER TYPE "OfferingType" ADD VALUE 'INTRO_OFFER';

-- AlterEnum
BEGIN;
CREATE TYPE "Role_new" AS ENUM ('ADMIN', 'OPERATOR', 'FRONT_DESK', 'INSTRUCTOR');
ALTER TABLE "public"."invitations" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "public"."memberships" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "memberships" ALTER COLUMN "role" TYPE "Role_new" USING ("role"::text::"Role_new");
ALTER TABLE "role_permissions" ALTER COLUMN "role" TYPE "Role_new" USING ("role"::text::"Role_new");
ALTER TABLE "invitations" ALTER COLUMN "role" TYPE "Role_new" USING ("role"::text::"Role_new");
ALTER TYPE "Role" RENAME TO "Role_old";
ALTER TYPE "Role_new" RENAME TO "Role";
DROP TYPE IF EXISTS "public"."Role_old" CASCADE;
ALTER TABLE "invitations" ALTER COLUMN "role" SET DEFAULT 'INSTRUCTOR';
ALTER TABLE "memberships" ALTER COLUMN "role" SET DEFAULT 'INSTRUCTOR';
COMMIT;

-- DropForeignKey
ALTER TABLE "appointments" DROP CONSTRAINT IF EXISTS "appointments_studentId_fkey";

-- DropForeignKey
ALTER TABLE "appointments" DROP CONSTRAINT IF EXISTS "appointments_teacherId_fkey";

-- DropForeignKey
ALTER TABLE "customer_student_relationships" DROP CONSTRAINT IF EXISTS "customer_student_relationships_customerId_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "customer_student_relationships" DROP CONSTRAINT IF EXISTS "customer_student_relationships_studentId_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "leads" DROP CONSTRAINT IF EXISTS "leads_studentId_fkey";

-- DropForeignKey
ALTER TABLE "payroll_records" DROP CONSTRAINT IF EXISTS "payroll_records_periodId_fkey";

-- DropForeignKey
ALTER TABLE "platform_invoices" DROP CONSTRAINT IF EXISTS "platform_invoices_subscriptionId_fkey";

-- DropForeignKey
ALTER TABLE "students" DROP CONSTRAINT IF EXISTS "students_customerProfileId_fkey";

-- DropIndex
DROP INDEX IF EXISTS "appointments_organizationId_teacherId_idx";

-- DropIndex
DROP INDEX IF EXISTS "attendance_records_organizationId_classSessionId_studentId_key";

-- DropIndex
DROP INDEX IF EXISTS "attendance_records_studentId_idx";

-- DropIndex
DROP INDEX IF EXISTS "class_schedules_teacherId_idx";

-- DropIndex
DROP INDEX IF EXISTS "idx_class_schedules_search_trgm";

-- DropIndex
DROP INDEX IF EXISTS "idx_customer_profiles_search_trgm";

-- DropIndex
DROP INDEX IF EXISTS "enrollments_studentId_idx";

-- DropIndex
DROP INDEX IF EXISTS "invoices_organizationId_studentId_idx";

-- DropIndex
DROP INDEX IF EXISTS "idx_leads_search_trgm";

-- DropIndex
DROP INDEX IF EXISTS "leads_organizationId_studentId_idx";

-- DropIndex
DROP INDEX IF EXISTS "leads_studentId_key";

-- DropIndex
DROP INDEX IF EXISTS "notifications_organizationId_recipientStudentId_idx";

-- DropIndex
DROP INDEX IF EXISTS "payroll_records_organizationId_periodId_teacherId_key";

-- DropIndex
DROP INDEX IF EXISTS "session_payroll_records_teacherId_idx";

-- DropIndex
DROP INDEX IF EXISTS "tuition_ledger_entries_organizationId_studentId_idx";

-- AlterTable
ALTER TABLE "admin_sessions" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "appointments" DROP COLUMN IF EXISTS "studentId",
DROP COLUMN IF EXISTS "teacherId",
ADD COLUMN     "customerProfileId" TEXT,
ADD COLUMN     "instructorProfileId" TEXT;

-- AlterTable
ALTER TABLE "attendance_records" DROP COLUMN IF EXISTS "studentId",
ADD COLUMN     "customerProfileId" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "class_schedules" DROP COLUMN IF EXISTS "teacherId",
ADD COLUMN     "instructorProfileId" TEXT;

-- AlterTable
ALTER TABLE "class_sessions" DROP COLUMN IF EXISTS "overrideTeacherId",
ADD COLUMN     "overrideInstructorProfileId" TEXT;

-- AlterTable
ALTER TABLE "daily_metric_snapshots" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "enrollments" DROP COLUMN IF EXISTS "studentId",
ADD COLUMN     "customerProfileId" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "entitlements" ADD COLUMN     "autoRenew" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "bundleDetails" TEXT,
ADD COLUMN     "corporateCode" TEXT,
ADD COLUMN     "failedPaymentCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "giftCode" TEXT,
ADD COLUMN     "isFamilyShared" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lastFailedPaymentAt" TIMESTAMP(3),
ADD COLUMN     "nextBillingDate" TIMESTAMP(3),
ADD COLUMN     "renewalInterval" TEXT,
ADD COLUMN     "scheduledOfferingId" TEXT,
ADD COLUMN     "sharedMemberLimit" INTEGER,
ADD COLUMN     "tier" TEXT;

-- AlterTable
ALTER TABLE "feedbacks" DROP COLUMN IF EXISTS "description",
DROP COLUMN IF EXISTS "title",
ADD COLUMN     "attachments" JSONB,
ADD COLUMN     "pageUrl" TEXT,
ADD COLUMN     "problemContext" TEXT NOT NULL,
ADD COLUMN     "proposedSolution" TEXT,
ADD COLUMN     "subject" TEXT NOT NULL,
ADD COLUMN     "userEmail" TEXT,
ADD COLUMN     "userName" TEXT,
ALTER COLUMN "status" SET DEFAULT 'PENDING',
ALTER COLUMN "urgency" DROP NOT NULL,
ALTER COLUMN "urgency" DROP DEFAULT,
ALTER COLUMN "businessValue" DROP NOT NULL,
ALTER COLUMN "businessValue" DROP DEFAULT,
ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "invitations" ALTER COLUMN "role" SET DEFAULT 'INSTRUCTOR';

-- AlterTable
ALTER TABLE "invoices" DROP COLUMN IF EXISTS "studentId",
ADD COLUMN     "customerProfileId" TEXT;

-- AlterTable
ALTER TABLE "leads" DROP COLUMN IF EXISTS "studentId",
ALTER COLUMN "displayName" SET NOT NULL,
ALTER COLUMN "pipelineStageId" SET NOT NULL;

-- AlterTable
ALTER TABLE "loyalty_accounts" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "loyalty_programs" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "loyalty_tiers" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "memberships" ADD COLUMN     "customRoleId" TEXT,
ALTER COLUMN "role" SET DEFAULT 'INSTRUCTOR';

-- AlterTable
ALTER TABLE "notifications" DROP COLUMN IF EXISTS "recipientStudentId",
ADD COLUMN     "recipientCustomerProfileId" TEXT;

-- AlterTable
ALTER TABLE "online_checkout_sessions" DROP COLUMN IF EXISTS "studentId";

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "onboardingCompleted" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "outbox_events" ADD COLUMN     "aggregateId" VARCHAR(100),
ADD COLUMN     "aggregateType" VARCHAR(100),
ADD COLUMN     "attemptCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lockedAt" TIMESTAMP(3),
ADD COLUMN     "lockedBy" VARCHAR(100),
ADD COLUMN     "nextAttemptAt" TIMESTAMP(3),
ADD COLUMN     "status" "OutboxEventStatus" NOT NULL DEFAULT 'PENDING';

-- AlterTable
ALTER TABLE "payment_plans" DROP COLUMN IF EXISTS "studentId",
ADD COLUMN     "customerProfileId" TEXT;

-- AlterTable
ALTER TABLE "payroll_records" DROP COLUMN IF EXISTS "teacherId",
ADD COLUMN     "instructorProfileId" TEXT,
ADD COLUMN     "staffProfileId" TEXT;

-- AlterTable
ALTER TABLE "platform_dunning_attempts" DROP COLUMN IF EXISTS "attemptNumber",
DROP COLUMN IF EXISTS "errorMessage",
DROP COLUMN IF EXISTS "recipient",
DROP COLUMN IF EXISTS "responsePayload",
DROP COLUMN IF EXISTS "success",
ADD COLUMN     "errorMsg" TEXT,
ADD COLUMN     "executedAt" TIMESTAMP(3),
ADD COLUMN     "metadata" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "scheduledAt" TIMESTAMP(3) NOT NULL,
ADD COLUMN     "stage" INTEGER NOT NULL,
ADD COLUMN     "status" TEXT NOT NULL,
ALTER COLUMN "channel" SET DEFAULT 'EMAIL';

-- AlterTable
ALTER TABLE "platform_dunning_cases" DROP COLUMN IF EXISTS "attemptCount",
DROP COLUMN IF EXISTS "closedAt",
DROP COLUMN IF EXISTS "lastAttemptAt",
DROP COLUMN IF EXISTS "metadata",
DROP COLUMN IF EXISTS "totalAmount",
ADD COLUMN     "currentStage" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "recoveryMethod" TEXT,
ADD COLUMN     "resolvedAt" TIMESTAMP(3),
ADD COLUMN     "suspensionEligibleAt" TIMESTAMP(3),
ALTER COLUMN "status" SET DEFAULT 'ACTIVE',
ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "platform_incidents" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "platform_invoices" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "platform_payment_events" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "platform_payments" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "platform_permissions" DROP COLUMN IF EXISTS "displayName",
DROP COLUMN IF EXISTS "module",
ADD COLUMN     "category" TEXT NOT NULL,
ADD COLUMN     "name" TEXT NOT NULL,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL;

-- AlterTable
ALTER TABLE "platform_role_assignments" ALTER COLUMN "assignedBy" DROP NOT NULL;

-- AlterTable
ALTER TABLE "platform_roles" DROP COLUMN IF EXISTS "displayName",
ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "platform_scheduled_jobs" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "platform_subscription_lifecycle_events" ALTER COLUMN "source" SET DEFAULT 'SYSTEM',
ALTER COLUMN "effectiveAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "platform_subscriptions" ALTER COLUMN "status" SET DEFAULT 'TRIAL',
ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "referral_codes" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "referral_events" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "session_payroll_records" DROP COLUMN IF EXISTS "teacherId",
ADD COLUMN     "instructorProfileId" TEXT,
ADD COLUMN     "staffProfileId" TEXT;

-- AlterTable
ALTER TABLE "staff_tasks" DROP COLUMN IF EXISTS "studentId",
ADD COLUMN     "customerProfileId" TEXT,
ADD COLUMN     "sendReminder" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "tenant_feature_overrides" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "tenant_purchased_addons" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "tenant_quota_overrides" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "tuition_ledger_entries" DROP COLUMN IF EXISTS "studentId",
ADD COLUMN     "customerProfileId" TEXT;

-- AlterTable
ALTER TABLE "two_factor_credentials" ALTER COLUMN "backupCodes" DROP DEFAULT,
ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "lastExperience" TEXT,
ADD COLUMN     "lastWorkspaceId" TEXT;

-- DropTable
DROP TABLE IF EXISTS "customer_student_relationships" CASCADE;

-- DropTable
DROP TABLE IF EXISTS "students" CASCADE;

-- DropTable
DROP TABLE IF EXISTS "teacher_pay_configs" CASCADE;

-- DropTable
DROP TABLE IF EXISTS "teachers" CASCADE;

-- DropEnum
DROP TYPE IF EXISTS "CustomerStudentRelationshipType" CASCADE;

-- DropEnum
DROP TYPE IF EXISTS "StudentStatus" CASCADE;

-- DropEnum
DROP TYPE IF EXISTS "TeacherStatus" CASCADE;

-- CreateTable
CREATE TABLE "app_activations" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "appId" TEXT NOT NULL,
    "activatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activatedBy" TEXT NOT NULL,
    "deactivatedAt" TIMESTAMP(3),
    "deactivatedBy" TEXT,

    CONSTRAINT "app_activations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspaces" (
    "id" TEXT NOT NULL,
    "type" "WorkspaceType" NOT NULL DEFAULT 'STUDIO',
    "name" TEXT NOT NULL,
    "slug" TEXT,
    "avatarUrl" TEXT,
    "organizationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "workspaces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_workspaces" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "role" "WorkspaceRole" NOT NULL DEFAULT 'CUSTOMER',
    "status" "WorkspaceUserStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "user_workspaces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_relationships" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "relatedCustomerId" TEXT NOT NULL,
    "relationshipType" "CustomerRelationshipType" NOT NULL DEFAULT 'GUARDIAN',
    "isPrimaryContact" BOOLEAN NOT NULL DEFAULT false,
    "isEmergencyContact" BOOLEAN NOT NULL DEFAULT false,
    "isFinancialContact" BOOLEAN NOT NULL DEFAULT false,
    "status" "RelationshipStatus" NOT NULL DEFAULT 'ACTIVE',
    "effectiveDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endDate" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "customer_relationships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_health_scores" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "segment" "HealthScoreSegment" NOT NULL DEFAULT 'HEALTHY',
    "attendanceFrequency" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "daysSinceLastVisit" INTEGER NOT NULL DEFAULT 0,
    "paymentHealthRatio" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "engagementScore" DOUBLE PRECISION NOT NULL DEFAULT 50.0,
    "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_health_scores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_retention_insights" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "healthScoreId" TEXT,
    "riskLevel" "RetentionRiskLevel" NOT NULL DEFAULT 'LOW',
    "reason" TEXT NOT NULL,
    "recommendation" TEXT NOT NULL,
    "suggestedAction" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "actionedAt" TIMESTAMP(3),
    "actionedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_retention_insights_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "class_reviews" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "classScheduleId" TEXT NOT NULL,
    "customerProfileId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" VARCHAR(1000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "class_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_automation_rules" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "triggerType" "AutomationTriggerType" NOT NULL,
    "channel" "AutomationChannel" NOT NULL DEFAULT 'PUSH',
    "templateTitle" TEXT NOT NULL,
    "templateBody" TEXT NOT NULL,
    "triggerDaysOffset" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "executedCount" INTEGER NOT NULL DEFAULT 0,
    "lastExecutedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "marketing_automation_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_announcements" (
    "id" TEXT NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "summary" VARCHAR(500),
    "body" TEXT NOT NULL,
    "actionUrl" VARCHAR(500),
    "actionLabel" VARCHAR(100),
    "targetAudience" VARCHAR(50) NOT NULL DEFAULT 'ALL',
    "targetOrgIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" VARCHAR(50) NOT NULL DEFAULT 'PUBLISHED',
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" VARCHAR(255),
    "authorName" VARCHAR(100) NOT NULL DEFAULT 'STUVIN Team',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "system_announcements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "studio_tasks" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "type" "StudioTaskType" NOT NULL DEFAULT 'GENERAL',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "priority" "StudioTaskPriority" NOT NULL DEFAULT 'MEDIUM',
    "status" "StudioTaskStatus" NOT NULL DEFAULT 'PENDING',
    "assignedTo" TEXT,
    "dueDate" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "sourceId" TEXT,
    "sourceType" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "studio_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_delivery_logs" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "recipientEmail" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'RESEND',
    "status" "EmailDeliveryStatus" NOT NULL DEFAULT 'SENT',
    "providerMessageId" TEXT,
    "errorMessage" TEXT,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_delivery_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_invitations" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'STAFF',
    "token" TEXT NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "invitedBy" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "team_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "simple_appointments" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT,
    "serviceName" TEXT NOT NULL,
    "teacherName" TEXT NOT NULL,
    "roomName" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "price" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'CONFIRMED',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "simple_appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "org_messaging_configs" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "routingStrategy" TEXT NOT NULL DEFAULT 'AUTO',
    "telnyxEnabled" BOOLEAN NOT NULL DEFAULT false,
    "telnyxApiKeyEnc" TEXT,
    "telnyxPhoneNumber" TEXT,
    "telnyxWebhookSecret" TEXT,
    "twilioEnabled" BOOLEAN NOT NULL DEFAULT false,
    "twilioAccountSid" TEXT,
    "twilioAuthTokenEnc" TEXT,
    "twilioPhoneNumber" TEXT,
    "twilioWebhookSecret" TEXT,
    "androidGwEnabled" BOOLEAN NOT NULL DEFAULT false,
    "androidGwUrl" TEXT,
    "androidGwApiKeyEnc" TEXT,
    "androidGwPhoneNumber" TEXT,
    "zaloEnabled" BOOLEAN NOT NULL DEFAULT false,
    "zaloOaId" TEXT,
    "zaloAppId" TEXT,
    "zaloAppSecretEnc" TEXT,
    "zaloAccessTokenEnc" TEXT,
    "zaloRefreshTokenEnc" TEXT,
    "zaloTokenExpiresAt" TIMESTAMP(3),
    "zaloWebhookSecret" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedByUserId" TEXT,

    CONSTRAINT "org_messaging_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "signed_waivers" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "participantCustomerProfileId" TEXT NOT NULL,
    "signerCustomerProfileId" TEXT,
    "signerUserId" TEXT,
    "signerFullName" TEXT NOT NULL,
    "signerEmail" TEXT,
    "relationshipType" "CustomerRelationshipType",
    "waiverType" TEXT NOT NULL,
    "waiverTitle" TEXT NOT NULL,
    "waiverVersion" TEXT NOT NULL,
    "contentSnapshot" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "acceptanceMechanism" TEXT NOT NULL DEFAULT 'DIGITAL_CHECKBOX',
    "sourceRoute" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "idempotencyKey" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "signed_waivers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "app_activations_organizationId_idx" ON "app_activations"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "app_activations_organizationId_appId_key" ON "app_activations"("organizationId", "appId");

-- CreateIndex
CREATE INDEX "workspaces_type_idx" ON "workspaces"("type");

-- CreateIndex
CREATE INDEX "workspaces_organizationId_idx" ON "workspaces"("organizationId");

-- CreateIndex
CREATE INDEX "user_workspaces_userId_idx" ON "user_workspaces"("userId");

-- CreateIndex
CREATE INDEX "user_workspaces_workspaceId_idx" ON "user_workspaces"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "user_workspaces_userId_workspaceId_role_key" ON "user_workspaces"("userId", "workspaceId", "role");

-- CreateIndex
CREATE INDEX "customer_relationships_organizationId_idx" ON "customer_relationships"("organizationId");

-- CreateIndex
CREATE INDEX "customer_relationships_customerId_idx" ON "customer_relationships"("customerId");

-- CreateIndex
CREATE INDEX "customer_relationships_relatedCustomerId_idx" ON "customer_relationships"("relatedCustomerId");

-- CreateIndex
CREATE UNIQUE INDEX "customer_relationships_organizationId_customerId_relatedCus_key" ON "customer_relationships"("organizationId", "customerId", "relatedCustomerId", "relationshipType");

-- CreateIndex
CREATE UNIQUE INDEX "customer_health_scores_customerId_key" ON "customer_health_scores"("customerId");

-- CreateIndex
CREATE INDEX "customer_health_scores_organizationId_idx" ON "customer_health_scores"("organizationId");

-- CreateIndex
CREATE INDEX "customer_health_scores_organizationId_segment_idx" ON "customer_health_scores"("organizationId", "segment");

-- CreateIndex
CREATE INDEX "customer_health_scores_organizationId_score_idx" ON "customer_health_scores"("organizationId", "score");

-- CreateIndex
CREATE UNIQUE INDEX "customer_health_scores_organizationId_customerId_key" ON "customer_health_scores"("organizationId", "customerId");

-- CreateIndex
CREATE INDEX "customer_retention_insights_organizationId_idx" ON "customer_retention_insights"("organizationId");

-- CreateIndex
CREATE INDEX "customer_retention_insights_organizationId_customerId_idx" ON "customer_retention_insights"("organizationId", "customerId");

-- CreateIndex
CREATE INDEX "customer_retention_insights_organizationId_riskLevel_idx" ON "customer_retention_insights"("organizationId", "riskLevel");

-- CreateIndex
CREATE INDEX "class_reviews_organizationId_idx" ON "class_reviews"("organizationId");

-- CreateIndex
CREATE INDEX "class_reviews_classScheduleId_idx" ON "class_reviews"("classScheduleId");

-- CreateIndex
CREATE INDEX "class_reviews_customerProfileId_idx" ON "class_reviews"("customerProfileId");

-- CreateIndex
CREATE UNIQUE INDEX "class_reviews_classScheduleId_customerProfileId_key" ON "class_reviews"("classScheduleId", "customerProfileId");

-- CreateIndex
CREATE INDEX "marketing_automation_rules_organizationId_idx" ON "marketing_automation_rules"("organizationId");

-- CreateIndex
CREATE INDEX "marketing_automation_rules_organizationId_triggerType_idx" ON "marketing_automation_rules"("organizationId", "triggerType");

-- CreateIndex
CREATE INDEX "marketing_automation_rules_organizationId_isActive_idx" ON "marketing_automation_rules"("organizationId", "isActive");

-- CreateIndex
CREATE INDEX "system_announcements_status_publishedAt_idx" ON "system_announcements"("status", "publishedAt");

-- CreateIndex
CREATE INDEX "studio_tasks_organizationId_idx" ON "studio_tasks"("organizationId");

-- CreateIndex
CREATE INDEX "studio_tasks_organizationId_status_idx" ON "studio_tasks"("organizationId", "status");

-- CreateIndex
CREATE INDEX "studio_tasks_organizationId_type_idx" ON "studio_tasks"("organizationId", "type");

-- CreateIndex
CREATE INDEX "email_delivery_logs_organizationId_idx" ON "email_delivery_logs"("organizationId");

-- CreateIndex
CREATE INDEX "email_delivery_logs_organizationId_status_idx" ON "email_delivery_logs"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "team_invitations_token_key" ON "team_invitations"("token");

-- CreateIndex
CREATE INDEX "team_invitations_organizationId_idx" ON "team_invitations"("organizationId");

-- CreateIndex
CREATE INDEX "team_invitations_organizationId_status_idx" ON "team_invitations"("organizationId", "status");

-- CreateIndex
CREATE INDEX "simple_appointments_organizationId_idx" ON "simple_appointments"("organizationId");

-- CreateIndex
CREATE INDEX "simple_appointments_organizationId_status_idx" ON "simple_appointments"("organizationId", "status");

-- CreateIndex
CREATE INDEX "simple_appointments_organizationId_startAt_idx" ON "simple_appointments"("organizationId", "startAt");

-- CreateIndex
CREATE UNIQUE INDEX "org_messaging_configs_organizationId_key" ON "org_messaging_configs"("organizationId");

-- CreateIndex
CREATE INDEX "signed_waivers_organizationId_idx" ON "signed_waivers"("organizationId");

-- CreateIndex
CREATE INDEX "signed_waivers_organizationId_participantCustomerProfileId_idx" ON "signed_waivers"("organizationId", "participantCustomerProfileId");

-- CreateIndex
CREATE INDEX "signed_waivers_organizationId_signerCustomerProfileId_idx" ON "signed_waivers"("organizationId", "signerCustomerProfileId");

-- CreateIndex
CREATE INDEX "signed_waivers_organizationId_contentHash_idx" ON "signed_waivers"("organizationId", "contentHash");

-- CreateIndex
CREATE INDEX "signed_waivers_organizationId_idempotencyKey_idx" ON "signed_waivers"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "appointments_organizationId_instructorProfileId_idx" ON "appointments"("organizationId", "instructorProfileId");

-- CreateIndex
CREATE INDEX "appointments_customerProfileId_idx" ON "appointments"("customerProfileId");

-- CreateIndex
CREATE INDEX "attendance_records_customerProfileId_idx" ON "attendance_records"("customerProfileId");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_records_organizationId_classSessionId_customerPr_key" ON "attendance_records"("organizationId", "classSessionId", "customerProfileId");

-- CreateIndex
CREATE INDEX "class_schedules_instructorProfileId_idx" ON "class_schedules"("instructorProfileId");

-- CreateIndex
CREATE INDEX "class_sessions_overrideInstructorProfileId_idx" ON "class_sessions"("overrideInstructorProfileId");

-- CreateIndex
CREATE INDEX "enrollments_customerProfileId_idx" ON "enrollments"("customerProfileId");

-- CreateIndex
CREATE INDEX "invoices_organizationId_customerProfileId_idx" ON "invoices"("organizationId", "customerProfileId");

-- CreateIndex
CREATE INDEX "invoices_customerProfileId_idx" ON "invoices"("customerProfileId");

-- CreateIndex
CREATE INDEX "memberships_customRoleId_idx" ON "memberships"("customRoleId");

-- CreateIndex
CREATE INDEX "notifications_organizationId_recipientCustomerProfileId_idx" ON "notifications"("organizationId", "recipientCustomerProfileId");

-- CreateIndex
CREATE INDEX "outbox_events_status_nextAttemptAt_idx" ON "outbox_events"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "outbox_events_lockedAt_idx" ON "outbox_events"("lockedAt");

-- CreateIndex
CREATE INDEX "payment_plans_customerProfileId_idx" ON "payment_plans"("customerProfileId");

-- CreateIndex
CREATE INDEX "payroll_records_staffProfileId_idx" ON "payroll_records"("staffProfileId");

-- CreateIndex
CREATE INDEX "payroll_records_instructorProfileId_idx" ON "payroll_records"("instructorProfileId");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_records_organizationId_periodId_staffProfileId_key" ON "payroll_records"("organizationId", "periodId", "staffProfileId");

-- CreateIndex
CREATE INDEX "session_payroll_records_instructorProfileId_idx" ON "session_payroll_records"("instructorProfileId");

-- CreateIndex
CREATE INDEX "session_payroll_records_staffProfileId_idx" ON "session_payroll_records"("staffProfileId");

-- CreateIndex
CREATE INDEX "staff_tasks_customerProfileId_idx" ON "staff_tasks"("customerProfileId");

-- CreateIndex
CREATE INDEX "tuition_ledger_entries_organizationId_customerProfileId_idx" ON "tuition_ledger_entries"("organizationId", "customerProfileId");

-- AddForeignKey
ALTER TABLE "app_activations" ADD CONSTRAINT "app_activations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_workspaces" ADD CONSTRAINT "user_workspaces_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_workspaces" ADD CONSTRAINT "user_workspaces_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_relationships" ADD CONSTRAINT "customer_relationships_customerId_organizationId_fkey" FOREIGN KEY ("customerId", "organizationId") REFERENCES "customer_profiles"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_relationships" ADD CONSTRAINT "customer_relationships_relatedCustomerId_organizationId_fkey" FOREIGN KEY ("relatedCustomerId", "organizationId") REFERENCES "customer_profiles"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_health_scores" ADD CONSTRAINT "customer_health_scores_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_retention_insights" ADD CONSTRAINT "customer_retention_insights_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_retention_insights" ADD CONSTRAINT "customer_retention_insights_healthScoreId_fkey" FOREIGN KEY ("healthScoreId") REFERENCES "customer_health_scores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_schedules" ADD CONSTRAINT "class_schedules_instructorProfileId_fkey" FOREIGN KEY ("instructorProfileId") REFERENCES "instructor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_reviews" ADD CONSTRAINT "class_reviews_classScheduleId_fkey" FOREIGN KEY ("classScheduleId") REFERENCES "class_schedules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_reviews" ADD CONSTRAINT "class_reviews_customerProfileId_fkey" FOREIGN KEY ("customerProfileId") REFERENCES "customer_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_customerProfileId_fkey" FOREIGN KEY ("customerProfileId") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_overrideInstructorProfileId_fkey" FOREIGN KEY ("overrideInstructorProfileId") REFERENCES "instructor_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_customerProfileId_fkey" FOREIGN KEY ("customerProfileId") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_payroll_records" ADD CONSTRAINT "session_payroll_records_staffProfileId_fkey" FOREIGN KEY ("staffProfileId") REFERENCES "staff_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_records" ADD CONSTRAINT "payroll_records_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "payroll_periods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_records" ADD CONSTRAINT "payroll_records_staffProfileId_fkey" FOREIGN KEY ("staffProfileId") REFERENCES "staff_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_customerProfileId_fkey" FOREIGN KEY ("customerProfileId") REFERENCES "customer_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_customerProfileId_fkey" FOREIGN KEY ("customerProfileId") REFERENCES "customer_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_instructorProfileId_fkey" FOREIGN KEY ("instructorProfileId") REFERENCES "instructor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feedbacks" ADD CONSTRAINT "feedbacks_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feedbacks" ADD CONSTRAINT "feedbacks_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_invoices" ADD CONSTRAINT "platform_invoices_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "platform_subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_payments" ADD CONSTRAINT "platform_payments_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "platform_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_role_permissions" ADD CONSTRAINT "platform_role_permissions_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "platform_roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_role_permissions" ADD CONSTRAINT "platform_role_permissions_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "platform_permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_role_assignments" ADD CONSTRAINT "platform_role_assignments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_role_assignments" ADD CONSTRAINT "platform_role_assignments_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "platform_roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_subscription_lifecycle_events" ADD CONSTRAINT "platform_subscription_lifecycle_events_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "platform_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_subscription_lifecycle_events" ADD CONSTRAINT "platform_subscription_lifecycle_events_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_dunning_cases" ADD CONSTRAINT "platform_dunning_cases_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_dunning_cases" ADD CONSTRAINT "platform_dunning_cases_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "platform_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_dunning_cases" ADD CONSTRAINT "platform_dunning_cases_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "platform_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_dunning_attempts" ADD CONSTRAINT "platform_dunning_attempts_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "platform_dunning_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_quota_overrides" ADD CONSTRAINT "tenant_quota_overrides_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_quota_overrides" ADD CONSTRAINT "tenant_quota_overrides_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "platform_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_feature_overrides" ADD CONSTRAINT "tenant_feature_overrides_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_feature_overrides" ADD CONSTRAINT "tenant_feature_overrides_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "platform_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_purchased_addons" ADD CONSTRAINT "tenant_purchased_addons_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_purchased_addons" ADD CONSTRAINT "tenant_purchased_addons_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "platform_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_messaging_configs" ADD CONSTRAINT "org_messaging_configs_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "signed_waivers" ADD CONSTRAINT "signed_waivers_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "signed_waivers" ADD CONSTRAINT "signed_waivers_participantCustomerProfileId_fkey" FOREIGN KEY ("participantCustomerProfileId") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "signed_waivers" ADD CONSTRAINT "signed_waivers_signerCustomerProfileId_fkey" FOREIGN KEY ("signerCustomerProfileId") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "signed_waivers" ADD CONSTRAINT "signed_waivers_signerUserId_fkey" FOREIGN KEY ("signerUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "automation_enrollments_journeyVersionId_sourceEventId_subjec_ke" RENAME TO "automation_enrollments_journeyVersionId_sourceEventId_subje_key";

-- RenameIndex
ALTER INDEX "automation_step_executions_organizationId_status_scheduledFo_id" RENAME TO "automation_step_executions_organizationId_status_scheduledF_idx";

-- RenameIndex
ALTER INDEX "campaign_recipients_campaignId_subjectType_subjectId_organizati" RENAME TO "campaign_recipients_campaignId_subjectType_subjectId_organi_key";

-- RenameIndex
ALTER INDEX "community_access_grants_organizationId_customerProfileId_status" RENAME TO "community_access_grants_organizationId_customerProfileId_st_idx";

-- RenameIndex
ALTER INDEX "community_access_tier_rules_organizationId_ruleType_referenceId" RENAME TO "community_access_tier_rules_organizationId_ruleType_referen_idx";

-- RenameIndex
ALTER INDEX "community_moderation_events_organizationId_entityType_entityId_" RENAME TO "community_moderation_events_organizationId_entityType_entit_idx";

-- RenameIndex
ALTER INDEX "customer_portal_accesses_organizationId_userId_customerProfileI" RENAME TO "customer_portal_accesses_organizationId_userId_customerProf_key";

-- RenameIndex
ALTER INDEX "loyalty_accounts_orgId_customerId_programId_key" RENAME TO "loyalty_accounts_organizationId_customerId_programId_key";

-- RenameIndex
ALTER INDEX "loyalty_tiers_orgId_programId_minPoints_idx" RENAME TO "loyalty_tiers_organizationId_programId_minPoints_idx";

-- RenameIndex
ALTER INDEX "loyalty_tiers_orgId_programId_name_key" RENAME TO "loyalty_tiers_organizationId_programId_name_key";

-- RenameIndex
ALTER INDEX "loyalty_transactions_orgId_accountId_createdAt_idx" RENAME TO "loyalty_transactions_organizationId_accountId_createdAt_idx";

-- RenameIndex
ALTER INDEX "loyalty_transactions_orgId_customerId_createdAt_idx" RENAME TO "loyalty_transactions_organizationId_customerId_createdAt_idx";

-- RenameIndex
ALTER INDEX "marketing_consent_records_organizationId_subjectType_subject_id" RENAME TO "marketing_consent_records_organizationId_subjectType_subjec_idx";

-- RenameIndex
ALTER INDEX "marketing_suppressions_organizationId_channel_normalizedDestina" RENAME TO "marketing_suppressions_organizationId_channel_normalizedDes_key";

-- RenameIndex
ALTER INDEX "platform_support_case_resources_caseId_resourceType_resourceId_" RENAME TO "platform_support_case_resources_caseId_resourceType_resourc_key";

