-- AlterEnum: Add DRAFT to OfferingStatus
ALTER TYPE "OfferingStatus" ADD VALUE IF NOT EXISTS 'DRAFT';
