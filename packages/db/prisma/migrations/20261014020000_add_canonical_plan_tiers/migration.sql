-- Align PostgreSQL PlanTier with the canonical PRO and SCALE values used by
-- Prisma and subscription billing. Existing legacy values remain readable.
ALTER TYPE "PlanTier" ADD VALUE IF NOT EXISTS 'PRO';
ALTER TYPE "PlanTier" ADD VALUE IF NOT EXISTS 'SCALE';
