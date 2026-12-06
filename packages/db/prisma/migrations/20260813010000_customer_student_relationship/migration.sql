-- CreateEnum
CREATE TYPE "CustomerStudentRelationshipType" AS ENUM ('SELF', 'GUARDIAN', 'PARENT', 'SPOUSE', 'PAYER', 'OTHER');

-- CreateTable
CREATE TABLE "customer_student_relationships" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "relationshipType" "CustomerStudentRelationshipType" NOT NULL DEFAULT 'GUARDIAN',
    "isPrimaryContact" BOOLEAN NOT NULL DEFAULT false,
    "isPayer" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_student_relationships_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customer_student_relationships_organizationId_idx" ON "customer_student_relationships"("organizationId");

-- CreateIndex
CREATE INDEX "customer_student_relationships_studentId_idx" ON "customer_student_relationships"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "customer_student_relationships_organizationId_customerId_st_key" ON "customer_student_relationships"("organizationId", "customerId", "studentId", "relationshipType");

-- AddForeignKey
ALTER TABLE "customer_student_relationships" ADD CONSTRAINT "customer_student_relationships_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_student_relationships" ADD CONSTRAINT "customer_student_relationships_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;
