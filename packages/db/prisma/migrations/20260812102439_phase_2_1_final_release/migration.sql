/*
  Warnings:

  - The values [FLAT] on the enum `PayRateType` will be removed. If these variants are still used in the database, this will fail.
  - You are about to drop the column `hourlyRate` on the `staff_hours` table. All the data in the column will be lost.

*/
-- AlterEnum
BEGIN;
CREATE TYPE "PayRateType_new" AS ENUM ('HOURLY', 'PER_CLASS', 'PER_HEAD');
ALTER TABLE "pay_rates" ALTER COLUMN "type" TYPE "PayRateType_new" USING ("type"::text::"PayRateType_new");
ALTER TYPE "PayRateType" RENAME TO "PayRateType_old";
ALTER TYPE "PayRateType_new" RENAME TO "PayRateType";
DROP TYPE "public"."PayRateType_old";
COMMIT;

-- AlterTable
ALTER TABLE "spots" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedBy" TEXT;

-- AlterTable
ALTER TABLE "staff_hours" DROP COLUMN "hourlyRate",
ADD COLUMN     "payRateId" TEXT,
ADD COLUMN     "rateAmount" INTEGER,
ADD COLUMN     "rateCurrency" TEXT;
