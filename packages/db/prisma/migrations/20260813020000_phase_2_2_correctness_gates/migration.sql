/*
  Warnings:

  - The values [PAYER] on the enum `CustomerStudentRelationshipType` will be removed. If these variants are still used in the database, this will fail.
  - You are about to drop the column `isPayer` on the `customer_student_relationships` table. All the data in the column will be lost.
  - A unique constraint covering the columns `[id,organizationId]` on the table `customer_profiles` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[organizationId,customerId,studentId]` on the table `customer_student_relationships` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[id,organizationId]` on the table `students` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterEnum
BEGIN;
CREATE TYPE "CustomerStudentRelationshipType_new" AS ENUM ('SELF', 'GUARDIAN', 'PARENT', 'SPOUSE', 'OTHER');
ALTER TABLE "public"."customer_student_relationships" ALTER COLUMN "relationshipType" DROP DEFAULT;
ALTER TABLE "customer_student_relationships" ALTER COLUMN "relationshipType" TYPE "CustomerStudentRelationshipType_new" USING ("relationshipType"::text::"CustomerStudentRelationshipType_new");
ALTER TYPE "CustomerStudentRelationshipType" RENAME TO "CustomerStudentRelationshipType_old";
ALTER TYPE "CustomerStudentRelationshipType_new" RENAME TO "CustomerStudentRelationshipType";
DROP TYPE "public"."CustomerStudentRelationshipType_old";
ALTER TABLE "customer_student_relationships" ALTER COLUMN "relationshipType" SET DEFAULT 'GUARDIAN';
COMMIT;

-- DropForeignKey
ALTER TABLE "customer_student_relationships" DROP CONSTRAINT "customer_student_relationships_customerId_fkey";

-- DropForeignKey
ALTER TABLE "customer_student_relationships" DROP CONSTRAINT "customer_student_relationships_studentId_fkey";

-- DropIndex
DROP INDEX "customer_student_relationships_organizationId_customerId_st_key";

-- AlterTable
ALTER TABLE "customer_student_relationships" DROP COLUMN "isPayer",
ADD COLUMN     "isEmergencyContact" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isFinancialContact" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "customer_profiles_id_organizationId_key" ON "customer_profiles"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "customer_student_relationships_organizationId_customerId_st_key" ON "customer_student_relationships"("organizationId", "customerId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "students_id_organizationId_key" ON "students"("id", "organizationId");

-- AddForeignKey
ALTER TABLE "customer_student_relationships" ADD CONSTRAINT "customer_student_relationships_customerId_organizationId_fkey" FOREIGN KEY ("customerId", "organizationId") REFERENCES "customer_profiles"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_student_relationships" ADD CONSTRAINT "customer_student_relationships_studentId_organizationId_fkey" FOREIGN KEY ("studentId", "organizationId") REFERENCES "students"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreatePartialIndexes for Core Correctness Gates
CREATE UNIQUE INDEX "customer_student_relationships_studentId_self_key" ON "customer_student_relationships"("studentId") WHERE "relationshipType" = 'SELF';
CREATE UNIQUE INDEX "customer_student_relationships_customerId_self_key" ON "customer_student_relationships"("customerId") WHERE "relationshipType" = 'SELF';
CREATE UNIQUE INDEX "customer_student_relationships_studentId_primary_key" ON "customer_student_relationships"("studentId") WHERE "isPrimaryContact" = true;
CREATE UNIQUE INDEX "customer_student_relationships_studentId_emergency_key" ON "customer_student_relationships"("studentId") WHERE "isEmergencyContact" = true;
