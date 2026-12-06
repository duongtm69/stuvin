-- CreateEnum
CREATE TYPE "CustomerStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "TagStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CustomFieldType" AS ENUM ('TEXT', 'NUMBER', 'BOOLEAN', 'DATE', 'SINGLE_SELECT', 'MULTI_SELECT');

-- CreateEnum
CREATE TYPE "FieldDefStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CommunicationChannel" AS ENUM ('EMAIL', 'SMS', 'ZALO', 'PUSH');

-- CreateEnum
CREATE TYPE "PreferenceState" AS ENUM ('GRANTED', 'REVOKED', 'PENDING');

-- AlterTable
ALTER TABLE "students" ADD COLUMN     "customerProfileId" TEXT;

-- CreateTable
CREATE TABLE "customer_profiles" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT,
    "code" TEXT,
    "fullName" TEXT NOT NULL,
    "preferredName" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "dateOfBirth" TIMESTAMP(3),
    "gender" "Gender",
    "avatarUrl" TEXT,
    "locale" TEXT NOT NULL DEFAULT 'vi-VN',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    "status" "CustomerStatus" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "archivedBy" TEXT,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "customer_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_tag_definitions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#64748B',
    "description" TEXT,
    "status" "TagStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "customer_tag_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_tag_assignments" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "assignedBy" TEXT,

    CONSTRAINT "customer_tag_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_notes" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "isSensitive" BOOLEAN NOT NULL DEFAULT false,
    "authorUserId" TEXT,
    "authorName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "editedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "customer_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_custom_field_definitions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "fieldType" "CustomFieldType" NOT NULL,
    "options" TEXT[],
    "isRequired" BOOLEAN NOT NULL DEFAULT false,
    "status" "FieldDefStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_custom_field_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_custom_field_values" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "fieldDefinitionId" TEXT NOT NULL,
    "valueText" TEXT,
    "valueNumber" DECIMAL(14,4),
    "valueBoolean" BOOLEAN,
    "valueDate" TIMESTAMP(3),
    "valueJson" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_custom_field_values_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_timeline_events" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sourceDomain" TEXT NOT NULL,
    "sourceEntityId" TEXT,
    "actorUserId" TEXT,
    "actorName" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_timeline_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_communication_preferences" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "channel" "CommunicationChannel" NOT NULL,
    "consentState" "PreferenceState" NOT NULL DEFAULT 'PENDING',
    "source" TEXT NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMP(3),
    "actorUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_communication_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customer_profiles_organizationId_idx" ON "customer_profiles"("organizationId");

-- CreateIndex
CREATE INDEX "customer_profiles_organizationId_status_idx" ON "customer_profiles"("organizationId", "status");

-- CreateIndex
CREATE INDEX "customer_profiles_organizationId_email_idx" ON "customer_profiles"("organizationId", "email");

-- CreateIndex
CREATE INDEX "customer_profiles_organizationId_phone_idx" ON "customer_profiles"("organizationId", "phone");

-- CreateIndex
CREATE INDEX "customer_tag_definitions_organizationId_idx" ON "customer_tag_definitions"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "customer_tag_definitions_organizationId_name_key" ON "customer_tag_definitions"("organizationId", "name");

-- CreateIndex
CREATE INDEX "customer_tag_assignments_organizationId_idx" ON "customer_tag_assignments"("organizationId");

-- CreateIndex
CREATE INDEX "customer_tag_assignments_customerId_idx" ON "customer_tag_assignments"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "customer_tag_assignments_organizationId_customerId_tagId_key" ON "customer_tag_assignments"("organizationId", "customerId", "tagId");

-- CreateIndex
CREATE INDEX "customer_notes_organizationId_idx" ON "customer_notes"("organizationId");

-- CreateIndex
CREATE INDEX "customer_notes_customerId_idx" ON "customer_notes"("customerId");

-- CreateIndex
CREATE INDEX "customer_custom_field_definitions_organizationId_idx" ON "customer_custom_field_definitions"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "customer_custom_field_definitions_organizationId_key_key" ON "customer_custom_field_definitions"("organizationId", "key");

-- CreateIndex
CREATE INDEX "customer_custom_field_values_organizationId_idx" ON "customer_custom_field_values"("organizationId");

-- CreateIndex
CREATE INDEX "customer_custom_field_values_customerId_idx" ON "customer_custom_field_values"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "customer_custom_field_values_organizationId_customerId_fiel_key" ON "customer_custom_field_values"("organizationId", "customerId", "fieldDefinitionId");

-- CreateIndex
CREATE INDEX "customer_timeline_events_organizationId_idx" ON "customer_timeline_events"("organizationId");

-- CreateIndex
CREATE INDEX "customer_timeline_events_customerId_occurredAt_idx" ON "customer_timeline_events"("customerId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "customer_timeline_events_organizationId_idempotencyKey_key" ON "customer_timeline_events"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "customer_communication_preferences_organizationId_idx" ON "customer_communication_preferences"("organizationId");

-- CreateIndex
CREATE INDEX "customer_communication_preferences_customerId_idx" ON "customer_communication_preferences"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "customer_communication_preferences_organizationId_customerI_key" ON "customer_communication_preferences"("organizationId", "customerId", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "students_customerProfileId_key" ON "students"("customerProfileId");

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_customerProfileId_fkey" FOREIGN KEY ("customerProfileId") REFERENCES "customer_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_tag_assignments" ADD CONSTRAINT "customer_tag_assignments_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_tag_assignments" ADD CONSTRAINT "customer_tag_assignments_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "customer_tag_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_notes" ADD CONSTRAINT "customer_notes_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_custom_field_values" ADD CONSTRAINT "customer_custom_field_values_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_custom_field_values" ADD CONSTRAINT "customer_custom_field_values_fieldDefinitionId_fkey" FOREIGN KEY ("fieldDefinitionId") REFERENCES "customer_custom_field_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_timeline_events" ADD CONSTRAINT "customer_timeline_events_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_communication_preferences" ADD CONSTRAINT "customer_communication_preferences_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
