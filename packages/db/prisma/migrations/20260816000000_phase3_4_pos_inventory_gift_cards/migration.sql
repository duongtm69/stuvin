-- CreateEnum
CREATE TYPE "PosOrderStatus" AS ENUM ('DRAFT', 'OPEN', 'COMPLETED', 'VOIDED', 'PARTIALLY_REFUNDED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "InventoryStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "InventoryMovementType" AS ENUM ('PURCHASE_RECEIPT', 'SALE', 'REFUND_RESTOCK', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'TRANSFER_IN', 'TRANSFER_OUT');

-- CreateEnum
CREATE TYPE "GiftCardStatus" AS ENUM ('ACTIVE', 'REDEEMED', 'EXPIRED', 'DISABLED');

-- CreateEnum
CREATE TYPE "GiftCardMovementType" AS ENUM ('ACTIVATION', 'REDEMPTION', 'REFUND', 'EXPIRATION', 'ADJUSTMENT');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "OfferingType" ADD VALUE 'RETAIL_PRODUCT';
ALTER TYPE "OfferingType" ADD VALUE 'GIFT_CARD';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PaymentProvider" ADD VALUE 'CASH';
ALTER TYPE "PaymentProvider" ADD VALUE 'CARD';
ALTER TYPE "PaymentProvider" ADD VALUE 'GIFT_CARD';

-- DropForeignKey
ALTER TABLE "payments" DROP CONSTRAINT "payments_invoiceId_fkey";

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "posOrderId" TEXT,
ALTER COLUMN "invoiceId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "pos_orders" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "orderNumber" TEXT NOT NULL,
    "status" "PosOrderStatus" NOT NULL DEFAULT 'DRAFT',
    "customerId" TEXT,
    "cashierUserId" TEXT,
    "locationId" TEXT,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'VND',
    "subtotalAmount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "discountAmount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "taxAmount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "totalAmount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "paidAmount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "refundedAmount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "notes" VARCHAR(1000),
    "receiptSnapshot" JSONB,
    "completedAt" TIMESTAMP(3),
    "voidedAt" TIMESTAMP(3),
    "voidReason" VARCHAR(255),
    "version" INTEGER NOT NULL DEFAULT 1,
    "idempotencyKey" VARCHAR(255),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "pos_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_order_lines" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "offeringId" TEXT,
    "inventoryItemId" TEXT,
    "giftCardId" TEXT,
    "itemType" "OfferingType" NOT NULL,
    "itemName" TEXT NOT NULL,
    "sku" TEXT,
    "unitPrice" DECIMAL(19,4) NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "discountAmount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "taxAmount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "totalAmount" DECIMAL(19,4) NOT NULL,
    "itemSnapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pos_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_items" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "offeringId" TEXT,
    "locationId" TEXT NOT NULL,
    "sku" VARCHAR(100) NOT NULL,
    "barcode" VARCHAR(100),
    "name" VARCHAR(255) NOT NULL,
    "unit" VARCHAR(50) NOT NULL DEFAULT 'cái',
    "costPrice" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "retailPrice" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "currentStock" INTEGER NOT NULL DEFAULT 0,
    "reorderPoint" INTEGER NOT NULL DEFAULT 0,
    "allowBackorder" BOOLEAN NOT NULL DEFAULT false,
    "status" "InventoryStatus" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "inventory_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_ledger_entries" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "movementType" "InventoryMovementType" NOT NULL,
    "quantityChange" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "unitCost" DECIMAL(19,4),
    "totalCost" DECIMAL(19,4),
    "referenceType" VARCHAR(50),
    "referenceId" VARCHAR(255),
    "notes" VARCHAR(500),
    "idempotencyKey" VARCHAR(255),
    "performedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gift_cards" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "codeHash" VARCHAR(64),
    "initialBalance" DECIMAL(19,4) NOT NULL,
    "currentBalance" DECIMAL(19,4) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'VND',
    "status" "GiftCardStatus" NOT NULL DEFAULT 'ACTIVE',
    "recipientName" VARCHAR(255),
    "recipientEmail" VARCHAR(255),
    "purchaserCustomerId" TEXT,
    "expiresAt" TIMESTAMP(3),
    "activatedAt" TIMESTAMP(3),
    "disabledAt" TIMESTAMP(3),
    "disableReason" VARCHAR(255),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "gift_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gift_card_ledger_entries" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "giftCardId" TEXT NOT NULL,
    "movementType" "GiftCardMovementType" NOT NULL,
    "amountChange" DECIMAL(19,4) NOT NULL,
    "balanceAfter" DECIMAL(19,4) NOT NULL,
    "referenceType" VARCHAR(50),
    "referenceId" VARCHAR(255),
    "notes" VARCHAR(500),
    "idempotencyKey" VARCHAR(255),
    "performedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gift_card_ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pos_orders_idempotencyKey_key" ON "pos_orders"("idempotencyKey");

-- CreateIndex
CREATE INDEX "pos_orders_organizationId_idx" ON "pos_orders"("organizationId");

-- CreateIndex
CREATE INDEX "pos_orders_organizationId_status_idx" ON "pos_orders"("organizationId", "status");

-- CreateIndex
CREATE INDEX "pos_orders_organizationId_customerId_idx" ON "pos_orders"("organizationId", "customerId");

-- CreateIndex
CREATE INDEX "pos_orders_organizationId_locationId_idx" ON "pos_orders"("organizationId", "locationId");

-- CreateIndex
CREATE UNIQUE INDEX "pos_orders_organizationId_orderNumber_key" ON "pos_orders"("organizationId", "orderNumber");

-- CreateIndex
CREATE INDEX "pos_order_lines_organizationId_idx" ON "pos_order_lines"("organizationId");

-- CreateIndex
CREATE INDEX "pos_order_lines_orderId_idx" ON "pos_order_lines"("orderId");

-- CreateIndex
CREATE INDEX "inventory_items_organizationId_idx" ON "inventory_items"("organizationId");

-- CreateIndex
CREATE INDEX "inventory_items_organizationId_locationId_idx" ON "inventory_items"("organizationId", "locationId");

-- CreateIndex
CREATE INDEX "inventory_items_organizationId_sku_idx" ON "inventory_items"("organizationId", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_items_organizationId_locationId_sku_key" ON "inventory_items"("organizationId", "locationId", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_ledger_entries_idempotencyKey_key" ON "inventory_ledger_entries"("idempotencyKey");

-- CreateIndex
CREATE INDEX "inventory_ledger_entries_organizationId_idx" ON "inventory_ledger_entries"("organizationId");

-- CreateIndex
CREATE INDEX "inventory_ledger_entries_inventoryItemId_idx" ON "inventory_ledger_entries"("inventoryItemId");

-- CreateIndex
CREATE INDEX "inventory_ledger_entries_organizationId_movementType_idx" ON "inventory_ledger_entries"("organizationId", "movementType");

-- CreateIndex
CREATE UNIQUE INDEX "gift_cards_codeHash_key" ON "gift_cards"("codeHash");

-- CreateIndex
CREATE INDEX "gift_cards_organizationId_idx" ON "gift_cards"("organizationId");

-- CreateIndex
CREATE INDEX "gift_cards_organizationId_status_idx" ON "gift_cards"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "gift_cards_organizationId_code_key" ON "gift_cards"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "gift_card_ledger_entries_idempotencyKey_key" ON "gift_card_ledger_entries"("idempotencyKey");

-- CreateIndex
CREATE INDEX "gift_card_ledger_entries_organizationId_idx" ON "gift_card_ledger_entries"("organizationId");

-- CreateIndex
CREATE INDEX "gift_card_ledger_entries_giftCardId_idx" ON "gift_card_ledger_entries"("giftCardId");

-- CreateIndex
CREATE INDEX "gift_card_ledger_entries_organizationId_movementType_idx" ON "gift_card_ledger_entries"("organizationId", "movementType");

-- CreateIndex
CREATE INDEX "payments_posOrderId_idx" ON "payments"("posOrderId");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_posOrderId_fkey" FOREIGN KEY ("posOrderId") REFERENCES "pos_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_orders" ADD CONSTRAINT "pos_orders_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_orders" ADD CONSTRAINT "pos_orders_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_order_lines" ADD CONSTRAINT "pos_order_lines_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "pos_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_order_lines" ADD CONSTRAINT "pos_order_lines_offeringId_fkey" FOREIGN KEY ("offeringId") REFERENCES "offerings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_order_lines" ADD CONSTRAINT "pos_order_lines_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "inventory_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_order_lines" ADD CONSTRAINT "pos_order_lines_giftCardId_fkey" FOREIGN KEY ("giftCardId") REFERENCES "gift_cards"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_offeringId_fkey" FOREIGN KEY ("offeringId") REFERENCES "offerings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_ledger_entries" ADD CONSTRAINT "inventory_ledger_entries_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gift_card_ledger_entries" ADD CONSTRAINT "gift_card_ledger_entries_giftCardId_fkey" FOREIGN KEY ("giftCardId") REFERENCES "gift_cards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
