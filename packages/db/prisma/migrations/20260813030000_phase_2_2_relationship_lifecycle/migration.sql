-- CreateEnum
CREATE TYPE "RelationshipStatus" AS ENUM ('ACTIVE', 'ENDED');

-- AlterTable
ALTER TABLE "customer_student_relationships" ADD COLUMN     "effectiveDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "endDate" TIMESTAMP(3),
ADD COLUMN     "status" "RelationshipStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedBy" TEXT;

-- DropForeignKey
ALTER TABLE "customer_student_relationships" DROP CONSTRAINT "customer_student_relationships_customerId_organizationId_fkey";
ALTER TABLE "customer_student_relationships" DROP CONSTRAINT "customer_student_relationships_studentId_organizationId_fkey";

-- AddForeignKey with ON DELETE RESTRICT
ALTER TABLE "customer_student_relationships" ADD CONSTRAINT "customer_student_relationships_customerId_organizationId_fkey" FOREIGN KEY ("customerId", "organizationId") REFERENCES "customer_profiles"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_student_relationships" ADD CONSTRAINT "customer_student_relationships_studentId_organizationId_fkey" FOREIGN KEY ("studentId", "organizationId") REFERENCES "students"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Drop old partial unique indexes
DROP INDEX "customer_student_relationships_studentId_self_key";
DROP INDEX "customer_student_relationships_customerId_self_key";
DROP INDEX "customer_student_relationships_studentId_primary_key";
DROP INDEX "customer_student_relationships_studentId_emergency_key";
DROP INDEX "customer_student_relationships_organizationId_customerId_st_key";

-- Create new partial unique indexes with ACTIVE predicate and deletedAt IS NULL
CREATE UNIQUE INDEX "customer_student_relationships_studentId_self_key" ON "customer_student_relationships"("studentId") WHERE "relationshipType" = 'SELF' AND "status" = 'ACTIVE' AND "deletedAt" IS NULL;
CREATE UNIQUE INDEX "customer_student_relationships_customerId_self_key" ON "customer_student_relationships"("customerId") WHERE "relationshipType" = 'SELF' AND "status" = 'ACTIVE' AND "deletedAt" IS NULL;
CREATE UNIQUE INDEX "customer_student_relationships_studentId_primary_key" ON "customer_student_relationships"("studentId") WHERE "isPrimaryContact" = true AND "status" = 'ACTIVE' AND "deletedAt" IS NULL;
CREATE UNIQUE INDEX "customer_student_relationships_studentId_emergency_key" ON "customer_student_relationships"("studentId") WHERE "isEmergencyContact" = true AND "status" = 'ACTIVE' AND "deletedAt" IS NULL;
CREATE UNIQUE INDEX "customer_student_relationships_organizationId_customerId_st_key" ON "customer_student_relationships"("organizationId", "customerId", "studentId") WHERE "status" = 'ACTIVE' AND "deletedAt" IS NULL;

-- Add CHECK constraints
ALTER TABLE "customer_student_relationships" ADD CONSTRAINT "customer_student_relationships_status_end_date_check" 
  CHECK (("status" = 'ACTIVE' AND "endDate" IS NULL) OR ("status" = 'ENDED' AND "endDate" IS NOT NULL));

ALTER TABLE "customer_student_relationships" ADD CONSTRAINT "customer_student_relationships_end_date_after_effective_check" 
  CHECK ("endDate" IS NULL OR "endDate" >= "effectiveDate");

