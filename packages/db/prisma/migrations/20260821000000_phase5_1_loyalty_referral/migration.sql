-- Phase 5.1 — Loyalty & Referral
-- Creates loyalty_programs, loyalty_tiers, loyalty_accounts, loyalty_transactions,
-- referral_codes, referral_events tables.

-- Enums
CREATE TYPE "LoyaltyProgramStatus" AS ENUM ('ACTIVE', 'PAUSED', 'ARCHIVED');
CREATE TYPE "LoyaltyTransactionType" AS ENUM (
  'EARN_PAYMENT', 'EARN_ATTENDANCE', 'EARN_REFERRAL', 'EARN_MANUAL',
  'EARN_TIER_BONUS', 'REDEEM', 'ADJUST', 'EXPIRE'
);
CREATE TYPE "ReferralCodeStatus" AS ENUM ('ACTIVE', 'REVOKED');
CREATE TYPE "ReferralEventStatus" AS ENUM ('PENDING', 'QUALIFIED', 'REWARD_GRANTED', 'REJECTED');

-- loyalty_programs: One per organization
CREATE TABLE "loyalty_programs" (
  "id"                TEXT                   NOT NULL,
  "organizationId"    TEXT                   NOT NULL,
  "name"              TEXT                   NOT NULL DEFAULT 'Loyalty Program',
  "status"            "LoyaltyProgramStatus" NOT NULL DEFAULT 'ACTIVE',
  "pointsPer1000Vnd"  INTEGER                NOT NULL DEFAULT 1,
  "pointsForCheckIn"  INTEGER                NOT NULL DEFAULT 5,
  "pointsForReferral" INTEGER                NOT NULL DEFAULT 100,
  "pointsPerCredit"   INTEGER                NOT NULL DEFAULT 100,
  "createdAt"         TIMESTAMP(3)           NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"         TIMESTAMP(3)           NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt"         TIMESTAMP(3),
  CONSTRAINT "loyalty_programs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "loyalty_programs_organizationId_key"    ON "loyalty_programs"("organizationId");
CREATE UNIQUE INDEX "loyalty_programs_id_organizationId_key" ON "loyalty_programs"("id", "organizationId");

-- loyalty_tiers
CREATE TABLE "loyalty_tiers" (
  "id"              TEXT             NOT NULL,
  "organizationId"  TEXT             NOT NULL,
  "programId"       TEXT             NOT NULL,
  "name"            TEXT             NOT NULL,
  "minPoints"       INTEGER          NOT NULL,
  "bonusMultiplier" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  "perks"           JSONB,
  "position"        INTEGER          NOT NULL,
  "createdAt"       TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"       TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "loyalty_tiers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "loyalty_tiers_id_organizationId_key"             ON "loyalty_tiers"("id", "organizationId");
CREATE UNIQUE INDEX "loyalty_tiers_programId_position_key"            ON "loyalty_tiers"("programId", "position");
CREATE UNIQUE INDEX "loyalty_tiers_orgId_programId_name_key"          ON "loyalty_tiers"("organizationId", "programId", "name");
CREATE INDEX       "loyalty_tiers_orgId_programId_minPoints_idx"      ON "loyalty_tiers"("organizationId", "programId", "minPoints");

-- loyalty_accounts: One per customer per program
CREATE TABLE "loyalty_accounts" (
  "id"             TEXT         NOT NULL,
  "organizationId" TEXT         NOT NULL,
  "customerId"     TEXT         NOT NULL,
  "programId"      TEXT         NOT NULL,
  "currentTierId"  TEXT,
  "currentPoints"  INTEGER      NOT NULL DEFAULT 0,
  "lifetimePoints" INTEGER      NOT NULL DEFAULT 0,
  "version"        INTEGER      NOT NULL DEFAULT 1,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "loyalty_accounts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "loyalty_accounts_id_organizationId_key"                   ON "loyalty_accounts"("id", "organizationId");
CREATE UNIQUE INDEX "loyalty_accounts_orgId_customerId_programId_key"          ON "loyalty_accounts"("organizationId", "customerId", "programId");
CREATE INDEX       "loyalty_accounts_organizationId_customerId_idx"            ON "loyalty_accounts"("organizationId", "customerId");

-- loyalty_transactions: Immutable ledger
CREATE TABLE "loyalty_transactions" (
  "id"             TEXT                     NOT NULL,
  "organizationId" TEXT                     NOT NULL,
  "customerId"     TEXT                     NOT NULL,
  "accountId"      TEXT                     NOT NULL,
  "type"           "LoyaltyTransactionType" NOT NULL,
  "points"         INTEGER                  NOT NULL,
  "balanceAfter"   INTEGER                  NOT NULL,
  "lifetimeAfter"  INTEGER                  NOT NULL,
  "sourceType"     TEXT                     NOT NULL,
  "sourceId"       TEXT                     NOT NULL,
  "description"    TEXT,
  "idempotencyKey" TEXT                     NOT NULL,
  "createdAt"      TIMESTAMP(3)             NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "loyalty_transactions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "loyalty_transactions_idempotencyKey_key"                       ON "loyalty_transactions"("idempotencyKey");
CREATE INDEX       "loyalty_transactions_orgId_customerId_createdAt_idx"            ON "loyalty_transactions"("organizationId", "customerId", "createdAt");
CREATE INDEX       "loyalty_transactions_orgId_accountId_createdAt_idx"             ON "loyalty_transactions"("organizationId", "accountId", "createdAt");

-- referral_codes
CREATE TABLE "referral_codes" (
  "id"             TEXT                 NOT NULL,
  "organizationId" TEXT                 NOT NULL,
  "customerId"     TEXT                 NOT NULL,
  "code"           TEXT                 NOT NULL,
  "codeHash"       TEXT                 NOT NULL,
  "status"         "ReferralCodeStatus" NOT NULL DEFAULT 'ACTIVE',
  "totalUses"      INTEGER              NOT NULL DEFAULT 0,
  "createdAt"      TIMESTAMP(3)         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"      TIMESTAMP(3)         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt"      TIMESTAMP(3),
  CONSTRAINT "referral_codes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "referral_codes_id_organizationId_key"        ON "referral_codes"("id", "organizationId");
CREATE UNIQUE INDEX "referral_codes_organizationId_codeHash_key"  ON "referral_codes"("organizationId", "codeHash");
CREATE INDEX       "referral_codes_organizationId_customerId_idx" ON "referral_codes"("organizationId", "customerId");

-- referral_events
CREATE TABLE "referral_events" (
  "id"                  TEXT                  NOT NULL,
  "organizationId"      TEXT                  NOT NULL,
  "referralCodeId"      TEXT                  NOT NULL,
  "referrerId"          TEXT                  NOT NULL,
  "refereeId"           TEXT                  NOT NULL,
  "status"              "ReferralEventStatus" NOT NULL DEFAULT 'PENDING',
  "qualifiedAt"         TIMESTAMP(3),
  "rewardGrantedAt"     TIMESTAMP(3),
  "rewardEntitlementId" TEXT,
  "idempotencyKey"      TEXT                  NOT NULL,
  "createdAt"           TIMESTAMP(3)          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"           TIMESTAMP(3)          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "referral_events_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "referral_events_idempotencyKey_key"               ON "referral_events"("idempotencyKey");
CREATE UNIQUE INDEX "referral_events_organizationId_refereeId_key"     ON "referral_events"("organizationId", "refereeId");
CREATE INDEX       "referral_events_organizationId_referrerId_idx"     ON "referral_events"("organizationId", "referrerId");
CREATE INDEX       "referral_events_organizationId_referralCodeId_idx" ON "referral_events"("organizationId", "referralCodeId");

-- Foreign Keys
ALTER TABLE "loyalty_tiers"
  ADD CONSTRAINT "loyalty_tiers_programId_fkey"
  FOREIGN KEY ("programId") REFERENCES "loyalty_programs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "loyalty_accounts"
  ADD CONSTRAINT "loyalty_accounts_programId_fkey"
  FOREIGN KEY ("programId") REFERENCES "loyalty_programs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "loyalty_accounts"
  ADD CONSTRAINT "loyalty_accounts_currentTierId_fkey"
  FOREIGN KEY ("currentTierId") REFERENCES "loyalty_tiers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "loyalty_transactions"
  ADD CONSTRAINT "loyalty_transactions_accountId_fkey"
  FOREIGN KEY ("accountId") REFERENCES "loyalty_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "referral_events"
  ADD CONSTRAINT "referral_events_referralCodeId_fkey"
  FOREIGN KEY ("referralCodeId") REFERENCES "referral_codes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
