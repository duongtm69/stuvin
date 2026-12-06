/*
  Warnings:

  - The values [CREDIT_ADDED,CREDIT_REVERSED] on the enum `CreditLedgerEntryType` will be removed. If these variants are still used in the database, this will fail.
  - A unique constraint covering the columns `[organizationId,customerId,studentId]` on the table `customer_student_relationships` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterEnum
BEGIN;
CREATE TYPE "CreditLedgerEntryType_new" AS ENUM ('CREDIT_GRANTED', 'CREDIT_CONSUMED', 'CREDIT_RESTORED', 'CREDIT_FORFEITED');
ALTER TABLE "credit_ledger_entries" ALTER COLUMN "type" TYPE "CreditLedgerEntryType_new" USING ("type"::text::"CreditLedgerEntryType_new");
ALTER TYPE "CreditLedgerEntryType" RENAME TO "CreditLedgerEntryType_old";
ALTER TYPE "CreditLedgerEntryType_new" RENAME TO "CreditLedgerEntryType";
DROP TYPE "public"."CreditLedgerEntryType_old";
COMMIT;

