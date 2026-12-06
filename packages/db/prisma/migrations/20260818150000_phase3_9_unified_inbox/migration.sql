-- CreateEnum
CREATE TYPE "InboxSubjectType" AS ENUM ('CUSTOMER', 'LEAD');

-- CreateEnum
CREATE TYPE "InboxChannel" AS ENUM ('IN_APP', 'EMAIL');

-- CreateEnum
CREATE TYPE "InboxConversationStatus" AS ENUM ('OPEN', 'PENDING', 'CLOSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "InboxParticipantType" AS ENUM ('CUSTOMER', 'LEAD', 'STAFF', 'SYSTEM');

-- CreateEnum
CREATE TYPE "InboxParticipantRole" AS ENUM ('CUSTOMER_PARTICIPANT', 'STAFF_ASSIGNEE', 'OBSERVER');

-- CreateEnum
CREATE TYPE "InboxParticipantStatus" AS ENUM ('ACTIVE', 'REMOVED');

-- CreateEnum
CREATE TYPE "InboxSenderType" AS ENUM ('CUSTOMER', 'LEAD', 'STAFF', 'SYSTEM');

-- CreateEnum
CREATE TYPE "InboxMessageDirection" AS ENUM ('INBOUND', 'OUTBOUND', 'INTERNAL');

-- CreateEnum
CREATE TYPE "InboxMessagePurpose" AS ENUM ('SUPPORT', 'TRANSACTIONAL', 'INTERNAL');

-- CreateEnum
CREATE TYPE "InboxDeliveryState" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'DELIVERED', 'FAILED', 'UNKNOWN_RECONCILIATION_REQUIRED');

-- CreateEnum
CREATE TYPE "InboxConversationEventType" AS ENUM ('CREATED', 'ASSIGNED', 'UNASSIGNED', 'STATUS_CHANGED', 'MESSAGE_SENT', 'MESSAGE_RECEIVED', 'MESSAGE_REDACTED');

-- CreateTable
CREATE TABLE "inbox_conversations" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "subjectType" "InboxSubjectType" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "channel" "InboxChannel" NOT NULL,
    "status" "InboxConversationStatus" NOT NULL DEFAULT 'OPEN',
    "assignedStaffProfileId" TEXT,
    "latestMessageAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "inbox_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_participants" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "participantType" "InboxParticipantType" NOT NULL,
    "participantId" TEXT NOT NULL,
    "role" "InboxParticipantRole" NOT NULL,
    "status" "InboxParticipantStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbox_participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_messages" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "senderType" "InboxSenderType" NOT NULL,
    "senderId" TEXT,
    "direction" "InboxMessageDirection" NOT NULL,
    "channel" "InboxChannel" NOT NULL,
    "purpose" "InboxMessagePurpose" NOT NULL,
    "body" TEXT NOT NULL,
    "bodyPreview" VARCHAR(500) NOT NULL,
    "providerMessageId" TEXT,
    "inReplyToProviderMessageId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "redactedAt" TIMESTAMP(3),
    "redactedBy" TEXT,
    "redactionReason" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbox_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_message_deliveries" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "state" "InboxDeliveryState" NOT NULL DEFAULT 'PENDING',
    "stableDeliveryId" TEXT NOT NULL,
    "lockedUntil" TIMESTAMP(3),
    "lockedBy" TEXT,
    "leaseDurationMs" INTEGER NOT NULL DEFAULT 30000,
    "provider" TEXT NOT NULL,
    "providerMessageId" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "lastErrorCategory" TEXT,
    "lastError" TEXT,
    "reconciliationNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbox_message_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_delivery_attempts" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "deliveryId" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "status" "StepExecutionResult" NOT NULL,
    "errorCode" TEXT,
    "errorCategory" TEXT,
    "providerResponse" JSONB,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inbox_delivery_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_read_cursors" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "lastReadMessageId" TEXT NOT NULL,
    "lastReadAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbox_read_cursors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_conversation_events" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "type" "InboxConversationEventType" NOT NULL,
    "actorId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inbox_conversation_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "inbox_conversations_organizationId_status_idx" ON "inbox_conversations"("organizationId", "status");

-- CreateIndex
CREATE INDEX "inbox_conversations_organizationId_subjectType_subjectId_idx" ON "inbox_conversations"("organizationId", "subjectType", "subjectId");

-- CreateIndex
CREATE INDEX "inbox_conversations_organizationId_assignedStaffProfileId_idx" ON "inbox_conversations"("organizationId", "assignedStaffProfileId");

-- CreateIndex
CREATE INDEX "inbox_conversations_organizationId_latestMessageAt_idx" ON "inbox_conversations"("organizationId", "latestMessageAt");

-- CreateIndex
CREATE UNIQUE INDEX "inbox_conversations_id_organizationId_key" ON "inbox_conversations"("id", "organizationId");

-- CreateIndex
CREATE INDEX "inbox_participants_organizationId_conversationId_idx" ON "inbox_participants"("organizationId", "conversationId");

-- CreateIndex
CREATE INDEX "inbox_participants_organizationId_participantType_participa_idx" ON "inbox_participants"("organizationId", "participantType", "participantId");

-- CreateIndex
CREATE UNIQUE INDEX "inbox_participants_organizationId_conversationId_participan_key" ON "inbox_participants"("organizationId", "conversationId", "participantType", "participantId");

-- CreateIndex
CREATE INDEX "inbox_messages_organizationId_conversationId_receivedAt_idx" ON "inbox_messages"("organizationId", "conversationId", "receivedAt");

-- CreateIndex
CREATE INDEX "inbox_messages_organizationId_providerMessageId_idx" ON "inbox_messages"("organizationId", "providerMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "inbox_messages_organizationId_idempotencyKey_key" ON "inbox_messages"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "inbox_messages_id_organizationId_key" ON "inbox_messages"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "inbox_message_deliveries_messageId_key" ON "inbox_message_deliveries"("messageId");

-- CreateIndex
CREATE UNIQUE INDEX "inbox_message_deliveries_stableDeliveryId_key" ON "inbox_message_deliveries"("stableDeliveryId");

-- CreateIndex
CREATE INDEX "inbox_message_deliveries_organizationId_state_idx" ON "inbox_message_deliveries"("organizationId", "state");

-- CreateIndex
CREATE INDEX "inbox_message_deliveries_organizationId_lockedUntil_idx" ON "inbox_message_deliveries"("organizationId", "lockedUntil");

-- CreateIndex
CREATE UNIQUE INDEX "inbox_message_deliveries_id_organizationId_key" ON "inbox_message_deliveries"("id", "organizationId");

-- CreateIndex
CREATE INDEX "inbox_delivery_attempts_organizationId_idx" ON "inbox_delivery_attempts"("organizationId");

-- CreateIndex
CREATE INDEX "inbox_delivery_attempts_deliveryId_idx" ON "inbox_delivery_attempts"("deliveryId");

-- CreateIndex
CREATE INDEX "inbox_read_cursors_organizationId_actorUserId_idx" ON "inbox_read_cursors"("organizationId", "actorUserId");

-- CreateIndex
CREATE UNIQUE INDEX "inbox_read_cursors_organizationId_conversationId_actorUserI_key" ON "inbox_read_cursors"("organizationId", "conversationId", "actorUserId");

-- CreateIndex
CREATE INDEX "inbox_conversation_events_organizationId_conversationId_occ_idx" ON "inbox_conversation_events"("organizationId", "conversationId", "occurredAt");

-- AddForeignKey
ALTER TABLE "inbox_participants" ADD CONSTRAINT "inbox_participants_conversationId_organizationId_fkey" FOREIGN KEY ("conversationId", "organizationId") REFERENCES "inbox_conversations"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_messages" ADD CONSTRAINT "inbox_messages_conversationId_organizationId_fkey" FOREIGN KEY ("conversationId", "organizationId") REFERENCES "inbox_conversations"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_message_deliveries" ADD CONSTRAINT "inbox_message_deliveries_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "inbox_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_delivery_attempts" ADD CONSTRAINT "inbox_delivery_attempts_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "inbox_message_deliveries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_read_cursors" ADD CONSTRAINT "inbox_read_cursors_conversationId_organizationId_fkey" FOREIGN KEY ("conversationId", "organizationId") REFERENCES "inbox_conversations"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_conversation_events" ADD CONSTRAINT "inbox_conversation_events_conversationId_organizationId_fkey" FOREIGN KEY ("conversationId", "organizationId") REFERENCES "inbox_conversations"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "inbox_rate_limit_hits" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inbox_rate_limit_hits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "inbox_rate_limit_hits_organizationId_key_createdAt_idx" ON "inbox_rate_limit_hits"("organizationId", "key", "createdAt");

