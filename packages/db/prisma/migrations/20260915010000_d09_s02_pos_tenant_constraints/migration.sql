-- Step 1: Add composite unique index on offerings(id, organizationId)
CREATE UNIQUE INDEX IF NOT EXISTS "offerings_id_organizationId_key" ON "offerings"("id", "organizationId");

-- Step 2: Add composite unique index on inventory_items(id, organizationId)
CREATE UNIQUE INDEX IF NOT EXISTS "inventory_items_id_organizationId_key" ON "inventory_items"("id", "organizationId");

-- Step 3: Add composite unique index on pos_orders(id, organizationId)
CREATE UNIQUE INDEX IF NOT EXISTS "pos_orders_id_organizationId_key" ON "pos_orders"("id", "organizationId");

-- Step 4: Add composite unique index on payments(id, organizationId)
CREATE UNIQUE INDEX IF NOT EXISTS "payments_id_organizationId_key" ON "payments"("id", "organizationId");

-- Step 5: Update pos_orders.customerId foreign key to composite (customerId, organizationId)
ALTER TABLE "pos_orders" DROP CONSTRAINT IF EXISTS "pos_orders_customerId_fkey";
ALTER TABLE "pos_orders" ADD CONSTRAINT "pos_orders_customerId_organizationId_fkey"
  FOREIGN KEY ("customerId", "organizationId") REFERENCES "customer_profiles"("id", "organizationId")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Step 6: Update pos_order_lines foreign keys to composite
ALTER TABLE "pos_order_lines" DROP CONSTRAINT IF EXISTS "pos_order_lines_orderId_fkey";
ALTER TABLE "pos_order_lines" ADD CONSTRAINT "pos_order_lines_orderId_organizationId_fkey"
  FOREIGN KEY ("orderId", "organizationId") REFERENCES "pos_orders"("id", "organizationId")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "pos_order_lines" DROP CONSTRAINT IF EXISTS "pos_order_lines_offeringId_fkey";
ALTER TABLE "pos_order_lines" ADD CONSTRAINT "pos_order_lines_offeringId_organizationId_fkey"
  FOREIGN KEY ("offeringId", "organizationId") REFERENCES "offerings"("id", "organizationId")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "pos_order_lines" DROP CONSTRAINT IF EXISTS "pos_order_lines_inventoryItemId_fkey";
ALTER TABLE "pos_order_lines" ADD CONSTRAINT "pos_order_lines_inventoryItemId_organizationId_fkey"
  FOREIGN KEY ("inventoryItemId", "organizationId") REFERENCES "inventory_items"("id", "organizationId")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Step 7: Update inventory_ledger_entries foreign key to composite
ALTER TABLE "inventory_ledger_entries" DROP CONSTRAINT IF EXISTS "inventory_ledger_entries_inventoryItemId_fkey";
ALTER TABLE "inventory_ledger_entries" ADD CONSTRAINT "inventory_ledger_entries_inventoryItemId_organizationId_fkey"
  FOREIGN KEY ("inventoryItemId", "organizationId") REFERENCES "inventory_items"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Step 8: Update payments.posOrderId foreign key to composite
ALTER TABLE "payments" DROP CONSTRAINT IF EXISTS "payments_posOrderId_fkey";
ALTER TABLE "payments" ADD CONSTRAINT "payments_posOrderId_organizationId_fkey"
  FOREIGN KEY ("posOrderId", "organizationId") REFERENCES "pos_orders"("id", "organizationId")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Step 9: Update refunds.paymentId foreign key to composite
ALTER TABLE "refunds" DROP CONSTRAINT IF EXISTS "refunds_paymentId_fkey";
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_paymentId_organizationId_fkey"
  FOREIGN KEY ("paymentId", "organizationId") REFERENCES "payments"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;
