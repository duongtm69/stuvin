import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { prisma, platformPrisma, createTenantDb, withTenantContext } from '@stuvin/db'
import { readRecordedCashReport } from '../../finance/src/recorded-cash-report.ts'
const adminDb = platformPrisma ?? prisma
import { InventoryService } from '../src/inventory.service.ts'
import { GiftCardService } from '../src/gift-card.service.ts'
import { PosOrderService } from '../src/pos-order.service.ts'
import type { TenantContext } from '../src/types.ts'

const run = randomUUID().replaceAll('-', '')
const TEST_ORG = `pos_race_${run}`
const TEST_ORG_B = `${TEST_ORG}_b`
const TEST_USER = `${TEST_ORG}_actor`
function requireClone() {
  const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
  if (!urls.every(url => ['127.0.0.1', 'localhost'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname)) || !urls.every(url => url.pathname === urls[0]!.pathname) || urls[1]!.username !== 'stuvin_app') throw new Error('POS concurrency fixtures require a guarded isolated local clone')
}

const ctx: TenantContext = {
  organizationId: TEST_ORG,
  userId: TEST_USER,
  permissions: ['pos.read', 'pos.write', 'pos.refund', 'inventory.read', 'inventory.manage', 'gift_card.manage'],
}

const ctxRestricted: TenantContext = {
  organizationId: TEST_ORG,
  userId: TEST_USER,
  permissions: ['pos.read'],
}

const ctxB: TenantContext = {
  organizationId: TEST_ORG_B,
  userId: 'usr_pos_concurrency_b',
  permissions: ['pos.read', 'pos.write', 'pos.refund', 'inventory.read', 'inventory.manage', 'gift_card.manage'],
}

describe('POS, Inventory & Gift Card Real-Database Concurrency & Invariants', () => {
  let tenantDb: ReturnType<typeof createTenantDb>
  let inventoryService: InventoryService
  let giftCardService: GiftCardService
  let posOrderService: PosOrderService

  let locationId: string

  beforeAll(async () => {
    requireClone()
    tenantDb = createTenantDb(TEST_ORG)
    inventoryService = new InventoryService(tenantDb)
    giftCardService = new GiftCardService(tenantDb)
    posOrderService = new PosOrderService(tenantDb)

    // Ensure Organizations and User
    await adminDb.organization.upsert({
      where: { id: TEST_ORG },
      update: {},
      create: {
        id: TEST_ORG,
        name: 'POS Concurrency Test Studio',
        slug: `pos-test-${Date.now()}`,
        currency: 'VND',
      },
    })

    await adminDb.organization.upsert({
      where: { id: TEST_ORG_B },
      update: {},
      create: {
        id: TEST_ORG_B,
        name: 'POS Studio B',
        slug: `pos-test-b-${Date.now()}`,
        currency: 'VND',
      },
    })

    await adminDb.user.upsert({
      where: { id: TEST_USER },
      update: {},
      create: {
        id: TEST_USER,
        name: 'POS Test Admin',
        email: `pos-admin-${Date.now()}@stuvin.local`,
      },
    })

    const loc = await adminDb.location.create({
      data: {
        organizationId: TEST_ORG,
        name: 'POS Test Branch',
        status: 'ACTIVE',
      },
    })
    locationId = loc.id
  })

  afterAll(async () => {
    requireClone()
    await adminDb.outboxEvent.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await adminDb.refund.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await adminDb.posOrderLine.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await adminDb.payment.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await adminDb.invoice.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] }, sourceType: 'POS_CHECKOUT' } })
    await adminDb.posOrder.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await adminDb.inventoryLedgerEntry.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await adminDb.inventoryItem.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await adminDb.offeringPrice.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await adminDb.offering.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await adminDb.giftCardLedgerEntry.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await adminDb.giftCard.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await adminDb.location.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await adminDb.membership.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await adminDb.organization.deleteMany({ where: { id: { in: [TEST_ORG, TEST_ORG_B] } } })
    await adminDb.user.deleteMany({ where: { id: TEST_USER } })
  })

  // -------------------------------------------------------------
  // REQUIREMENT 2: Atomic Checkout Transaction & Rollback Proof
  // -------------------------------------------------------------
  it('Requirement 2: checkout is an atomic transaction updating PosOrder + Payment + InventoryLedgerEntry + GiftCardLedgerEntry together', async () => {
    // 1. Setup inventory item
    const item = await inventoryService.createInventoryItem(ctx, {
      locationId,
      sku: `PROD-ATOMIC-${Date.now()}`,
      name: 'Atomic Yoga Mat',
      initialStock: 10,
      costPrice: 150000,
      retailPrice: 300000,
    })

    // 2. Create POS order with 1x retail product and 1x digital gift card issuance
    const order = await posOrderService.createOrder(ctx, {
      locationId,
      lines: [
        {
          inventoryItemId: item.id,
          itemType: 'RETAIL_PRODUCT',
          itemName: item.name,
          sku: item.sku,
          unitPrice: 300000,
          quantity: 1,
        },
        {
          itemType: 'GIFT_CARD',
          itemName: 'Issued Gift Voucher 100k',
          unitPrice: 100000,
          quantity: 1,
        },
      ],
    })
    expect(Number(order.totalAmount)).toBe(400000)

    // 4. Cash checkout; an unverified card tender cannot mark an order paid.
    const checkedOut = await posOrderService.checkoutOrder(ctx, {
      orderId: order.id,
      expectedVersion: 1,
      tenders: [{ provider: 'CASH', amount: 400000 }],
    })

    // Assert Atomic State:
    // a. Order is COMPLETED
    expect(checkedOut.status).toBe('COMPLETED')
    expect(checkedOut.version).toBe(2)

    // b. One attested cash payment is linked to posOrderId
    const payments = await adminDb.payment.findMany({ where: { posOrderId: order.id } })
    expect(payments.length).toBe(1)
    expect(payments.reduce((s, p) => s + Number(p.amount), 0)).toBe(400000)
    const invoice = await adminDb.invoice.findFirstOrThrow({ where: { organizationId: TEST_ORG, sourceType: 'POS_CHECKOUT', sourceId: order.id } })
    expect(invoice.status).toBe('PAID')
    expect(invoice.amount.toString()).toBe('400000')
    expect(invoice.currency).toBe('VND')
    expect(payments[0]!.invoiceId).toBe(invoice.id)

    // c. Inventory stock decremented and InventoryLedgerEntry created (SALE)
    const itemAfter = await inventoryService.getInventoryItem(ctx, item.id)
    expect(itemAfter.currentStock).toBe(9)
    const invLedger = await adminDb.inventoryLedgerEntry.findFirst({
      where: { referenceId: order.id, movementType: 'SALE' },
    })
    expect(invLedger).not.toBeNull()
    expect(invLedger?.quantityChange).toBe(-1)

    // d. Issued Gift Card created with ACTIVATION ledger entry
    const issuedLine = checkedOut.lines.find((l) => l.itemType === 'GIFT_CARD')
    expect(issuedLine?.giftCardId).not.toBeNull()
    const issuedCard = await giftCardService.getGiftCard(ctx, issuedLine!.giftCardId!)
    expect(Number(issuedCard.currentBalance)).toBe(100000)
    const gcLedger = await adminDb.giftCardLedgerEntry.findFirst({
      where: { referenceId: order.id, movementType: 'ACTIVATION' },
    })
    expect(gcLedger).not.toBeNull()
    expect(Number(gcLedger?.amountChange)).toBe(100000)
  })

  it('Requirement 2 (Rollback): transaction failure rolls back all records atomically (0 payments, 0 stock changes)', async () => {
    const item = await inventoryService.createInventoryItem(ctx, {
      locationId,
      sku: `PROD-ROLLBACK-${Date.now()}`,
      name: 'Rollback Kettlebell',
      initialStock: 3,
      costPrice: 100000,
      retailPrice: 200000,
    })

    const order = await posOrderService.createOrder(ctx, {
      locationId,
      lines: [
        {
          inventoryItemId: item.id,
          itemType: 'RETAIL_PRODUCT',
          itemName: item.name,
          sku: item.sku,
          unitPrice: 200000,
          quantity: 1,
        },
      ],
    })

    // Attempt checkout with underpaid tender (fails domain validation)
    await expect(
      posOrderService.checkoutOrder(ctx, {
        orderId: order.id,
        expectedVersion: 1,
        tenders: [{ provider: 'CASH', amount: 50000 }], // Needs 200000
      }),
    ).rejects.toThrow(/is less than order total/)

    // Verify atomic rollback
    const payments = await adminDb.payment.findMany({ where: { posOrderId: order.id } })
    expect(payments.length).toBe(0)

    const itemAfter = await inventoryService.getInventoryItem(ctx, item.id)
    expect(itemAfter.currentStock).toBe(3)

    const invLedger = await adminDb.inventoryLedgerEntry.findFirst({
      where: { referenceId: order.id },
    })
    expect(invLedger).toBeNull()

    const orderAfter = await posOrderService.getOrder(ctx, order.id)
    expect(orderAfter.status).toBe('OPEN')
  })

  it('rolls back its invoice and payments when stock disappears after the draft was created', async () => {
    const item = await inventoryService.createInventoryItem(ctx, {
      locationId, sku: `POS-ROLLBACK-INVOICE-${run}`, name: 'STUVIN invoice rollback item',
      initialStock: 1, retailPrice: 200000, costPrice: 100000,
    })
    const order = await posOrderService.createOrder(ctx, { locationId, lines: [{ inventoryItemId: item.id, itemType: 'RETAIL_PRODUCT', itemName: item.name, unitPrice: 200000, quantity: 1 }] })
    await inventoryService.adjustStock(ctx, { inventoryItemId: item.id, movementType: 'ADJUSTMENT_OUT', quantityChange: -1, notes: 'STUVIN declared concurrent stock adjustment' })
    await expect(posOrderService.checkoutOrder(ctx, { orderId: order.id, expectedVersion: 1, tenders: [{ provider: 'CASH', amount: 200000 }] })).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' })
    expect(await adminDb.invoice.count({ where: { organizationId: TEST_ORG, sourceId: order.id } })).toBe(0)
    expect(await adminDb.payment.count({ where: { organizationId: TEST_ORG, posOrderId: order.id } })).toBe(0)
    expect(await adminDb.outboxEvent.count({ where: { organizationId: TEST_ORG, payload: { path: ['orderId'], equals: order.id } } })).toBe(0)
    expect((await posOrderService.getOrder(ctx, order.id)).status).toBe('OPEN')
    expect((await inventoryService.getInventoryItem(ctx, item.id)).currentStock).toBe(0)
    expect(await adminDb.inventoryLedgerEntry.count({ where: { organizationId: TEST_ORG, inventoryItemId: item.id, movementType: 'SALE' } })).toBe(0)
  })

  // -------------------------------------------------------------
  // REQUIREMENT 3: IdempotencyKey + PayloadHash Proof
  // -------------------------------------------------------------
  it('Requirement 3: idempotencyKey returns existing result and prevents duplicate payments, activations, or redemptions', async () => {
    // a. Gift Card Activation Idempotency
    const actKey = `gc_act_idem_${Date.now()}`
    const card1 = await giftCardService.createGiftCard(ctx, {
      initialBalance: 500000,
      idempotencyKey: actKey,
      notes: 'Idempotent activation',
    })
    const card2 = await giftCardService.createGiftCard(ctx, {
      initialBalance: 500000,
      idempotencyKey: actKey,
      notes: 'Idempotent activation duplicate call',
    })
    expect(card1.id).toBe(card2.id)
    const actEntries = await adminDb.giftCardLedgerEntry.findMany({ where: { idempotencyKey: actKey } })
    expect(actEntries.length).toBe(1)

    // b. Gift Card Redemption Idempotency
    const redKey = `gc_red_idem_${Date.now()}`
    const red1 = await giftCardService.redeemGiftCard(ctx, {
      giftCardId: card1.id,
      amount: 100000,
      idempotencyKey: redKey,
    })
    const red2 = await giftCardService.redeemGiftCard(ctx, {
      giftCardId: card1.id,
      amount: 100000,
      idempotencyKey: redKey,
    })
    expect(red1.entry.id).toBe(red2.entry.id)
    const cardAfterRed = await giftCardService.getGiftCard(ctx, card1.id)
    expect(Number(cardAfterRed.currentBalance)).toBe(400000) // Deducted exactly once

    // c. Checkout Idempotency
    const item = await inventoryService.createInventoryItem(ctx, {
      locationId,
      sku: `PROD-IDEM-${Date.now()}`,
      name: 'Idempotent Yoga Strap',
      initialStock: 10,
      costPrice: 40000,
      retailPrice: 80000,
    })
    const order = await posOrderService.createOrder(ctx, {
      locationId,
      lines: [
        {
          inventoryItemId: item.id,
          itemType: 'RETAIL_PRODUCT',
          itemName: item.name,
          sku: item.sku,
          unitPrice: 80000,
          quantity: 1,
        },
      ],
    })

    const chkKey = `pos_chk_idem_${Date.now()}`
    const chk1 = await posOrderService.checkoutOrder(ctx, {
      orderId: order.id,
      expectedVersion: 1,
      tenders: [{ provider: 'CASH', amount: 80000 }],
      idempotencyKey: chkKey,
    })
    const chk2 = await posOrderService.checkoutOrder(ctx, {
      orderId: order.id,
      expectedVersion: 1,
      tenders: [{ provider: 'CASH', amount: 80000 }],
      idempotencyKey: chkKey,
    })
    expect(chk1.id).toBe(chk2.id)
    expect(chk1.status).toBe('COMPLETED')

    const chkPayments = await adminDb.payment.findMany({ where: { posOrderId: order.id } })
    expect(chkPayments.length).toBe(1) // Exactly 1 payment
    expect(await adminDb.invoice.count({ where: { organizationId: TEST_ORG, sourceId: order.id, sourceType: 'POS_CHECKOUT' } })).toBe(1)

    const itemFinal = await inventoryService.getInventoryItem(ctx, item.id)
    expect(itemFinal.currentStock).toBe(9) // Deducted exactly once

    // d. Refund Idempotency
    const cashReport = () => withTenantContext(TEST_ORG, tx => readRecordedCashReport(tx, {
      organizationId: TEST_ORG, currency: 'VND', from: new Date(0), to: new Date(),
    }))
    const beforeRefundReport = await cashReport()
    expect(beforeRefundReport.reviewCount).toBe(0)
    const refKey = `pos_ref_idem_${Date.now()}`
    const ref1 = await posOrderService.refundOrder(ctx, {
      orderId: order.id,
      expectedVersion: 2,
      refundLines: [{ orderLineId: chk1.lines[0]!.id, quantity: 1, restockToInventory: true }],
      refundTenders: [{ provider: 'CASH', amount: 80000 }],
      reason: 'Customer return',
      idempotencyKey: refKey,
    })
    const ref2 = await posOrderService.refundOrder(ctx, {
      orderId: order.id,
      expectedVersion: 2,
      refundLines: [{ orderLineId: chk1.lines[0]!.id, quantity: 1, restockToInventory: true }],
      refundTenders: [{ provider: 'CASH', amount: 80000 }],
      reason: 'Customer return',
      idempotencyKey: refKey,
    })
    expect(ref1.id).toBe(ref2.id)
    expect(ref1.status).toBe('REFUNDED')
    const canonical = await adminDb.refund.findMany({ where: { payment: { posOrderId: order.id } } })
    expect(canonical).toHaveLength(1)
    expect(canonical[0]!.recognitionSource).toBe('RECORDED_TRANSACTION')
    const correction = await adminDb.payment.findUniqueOrThrow({ where: {
      provider_externalTransactionId: { provider: 'CASH', externalTransactionId: `pos-refund:${canonical[0]!.id}` },
    } })
    expect(correction.amount.toString()).toBe('-80000')
    expect(correction.receivedAt).toEqual(canonical[0]!.recognizedAt)
    expect(correction.metadata).toMatchObject({ refundId: canonical[0]!.id, originalPaymentId: canonical[0]!.paymentId, currency: 'VND', orderId: order.id })
    const afterRefundReport = await cashReport()
    expect(afterRefundReport.reviewCount).toBe(0)
    expect(afterRefundReport.net?.toString()).toBe(beforeRefundReport.net!.sub(80000).toString())


    const itemRestocked = await inventoryService.getInventoryItem(ctx, item.id)
    expect(itemRestocked.currentStock).toBe(10) // Restocked exactly once
  })

  // -------------------------------------------------------------
  // REQUIREMENT 4: Real-DB Concurrency Races
  // -------------------------------------------------------------
  it('Requirement 4a (Concurrent Duplicate Checkout Race): exactly 1 checkout succeeds, 1 is rejected', async () => {
    const item = await inventoryService.createInventoryItem(ctx, {
      locationId,
      sku: `PROD-RACE-CHK-${Date.now()}`,
      name: 'Race Resistance Band',
      initialStock: 10,
      costPrice: 50000,
      retailPrice: 100000,
    })

    const order = await posOrderService.createOrder(ctx, {
      locationId,
      lines: [
        {
          inventoryItemId: item.id,
          itemType: 'RETAIL_PRODUCT',
          itemName: item.name,
          sku: item.sku,
          unitPrice: 100000,
          quantity: 1,
        },
      ],
    })

    // Execute 2 concurrent checkouts on the same order with version 1
    const results = await Promise.allSettled([
      posOrderService.checkoutOrder(ctx, {
        orderId: order.id,
        expectedVersion: 1,
        tenders: [{ provider: 'CASH', amount: 100000 }],
      }),
      posOrderService.checkoutOrder(ctx, {
        orderId: order.id,
        expectedVersion: 1,
        tenders: [{ provider: 'CASH', amount: 100000 }],
      }),
    ])

    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')

    expect(fulfilled.length).toBe(1)
    expect(rejected.length).toBe(1)

    // Exactly 1 payment created, exactly 1 inventory deduction
    const payments = await adminDb.payment.findMany({ where: { posOrderId: order.id } })
    expect(payments.length).toBe(1)

    const itemAfter = await inventoryService.getInventoryItem(ctx, item.id)
    expect(itemAfter.currentStock).toBe(9)
  })

  it('Requirement 4b (Gift Card Double-Spend Race): 2 simultaneous redemptions exceeding balance -> exactly 1 succeeds, balance >= 0', async () => {
    const card = await giftCardService.createGiftCard(ctx, {
      initialBalance: 100000,
      notes: 'Double spend test card',
    })

    // 2 simultaneous redemptions of 80,000 VND each
    const results = await Promise.allSettled([
      giftCardService.redeemGiftCard(ctx, {
        giftCardId: card.id,
        amount: 80000,
        notes: 'Double spend race 1',
      }),
      giftCardService.redeemGiftCard(ctx, {
        giftCardId: card.id,
        amount: 80000,
        notes: 'Double spend race 2',
      }),
    ])

    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')

    expect(fulfilled.length).toBe(1)
    expect(rejected.length).toBe(1)

    const cardFinal = await giftCardService.getGiftCard(ctx, card.id)
    expect(Number(cardFinal.currentBalance)).toBe(20000) // 100k - 80k = 20k >= 0
    expect(Number(cardFinal.currentBalance)).toBeGreaterThanOrEqual(0)
  })

  it('Requirement 4c (Concurrent Partial Refund Race): 2 simultaneous partial refunds for last remaining unit -> exactly 1 succeeds, 1 rejected', async () => {
    const item = await inventoryService.createInventoryItem(ctx, {
      locationId,
      sku: `PROD-RACE-REF-${Date.now()}`,
      name: 'Race Pilate Ring',
      initialStock: 5,
      costPrice: 80000,
      retailPrice: 150000,
    })

    const order = await posOrderService.createOrder(ctx, {
      locationId,
      lines: [
        {
          inventoryItemId: item.id,
          itemType: 'RETAIL_PRODUCT',
          itemName: item.name,
          sku: item.sku,
          unitPrice: 150000,
          quantity: 1,
        },
      ],
    })

    const checkedOut = await posOrderService.checkoutOrder(ctx, {
      orderId: order.id,
      expectedVersion: 1,
      tenders: [{ provider: 'CASH', amount: 150000 }],
    })
    expect(checkedOut.version).toBe(2)

    // Two concurrent refunds trying to refund the 1 item at expectedVersion 2
    const results = await Promise.allSettled([
      posOrderService.refundOrder(ctx, {
        orderId: order.id,
        expectedVersion: 2,
        refundLines: [{ orderLineId: checkedOut.lines[0]!.id, quantity: 1, restockToInventory: true }],
        refundTenders: [{ provider: 'CASH', amount: 150000 }],
        reason: 'Concurrent return 1',
      }),
      posOrderService.refundOrder(ctx, {
        orderId: order.id,
        expectedVersion: 2,
        refundLines: [{ orderLineId: checkedOut.lines[0]!.id, quantity: 1, restockToInventory: true }],
        refundTenders: [{ provider: 'CASH', amount: 150000 }],
        reason: 'Concurrent return 2',
      }),
    ])

    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')

    expect(fulfilled.length).toBe(1)
    expect(rejected.length).toBe(1)

    const finalOrder = await posOrderService.getOrder(ctx, order.id)
    expect(finalOrder.status).toBe('REFUNDED')
    expect(Number(finalOrder.refundedAmount)).toBe(150000)
    expect(Number(finalOrder.refundedAmount)).toBeLessThanOrEqual(Number(finalOrder.totalAmount))
  })

  // -------------------------------------------------------------
  // REQUIREMENT 5: Invariants Proofs
  // -------------------------------------------------------------
  it('Requirement 5: cumulative refund cannot exceed captured amount & restock cannot exceed purchased quantity', async () => {
    const item = await inventoryService.createInventoryItem(ctx, {
      locationId,
      sku: `PROD-INV-PROOF-${Date.now()}`,
      name: 'Proof Chalk Bag',
      initialStock: 5,
      costPrice: 30000,
      retailPrice: 50000,
    })

    const order = await posOrderService.createOrder(ctx, {
      locationId,
      lines: [
        {
          inventoryItemId: item.id,
          itemType: 'RETAIL_PRODUCT',
          itemName: item.name,
          sku: item.sku,
          unitPrice: 50000,
          quantity: 2,
        },
      ],
    })

    const checkedOut = await posOrderService.checkoutOrder(ctx, {
      orderId: order.id,
      expectedVersion: 1,
      tenders: [{ provider: 'CASH', amount: 100000 }],
    })

    // a. Attempting to refund quantity > purchased quantity fails
    await expect(
      posOrderService.refundOrder(ctx, {
        orderId: order.id,
        expectedVersion: 2,
        refundLines: [{ orderLineId: checkedOut.lines[0]!.id, quantity: 3, restockToInventory: true }], // Only bought 2
        refundTenders: [{ provider: 'CASH', amount: 150000 }],
        reason: 'Over-refund attempt',
      }),
    ).rejects.toThrow(/exceeds purchased quantity/)

    // b. First refund 1 unit (50k)
    const ref1 = await posOrderService.refundOrder(ctx, {
      orderId: order.id,
      expectedVersion: 2,
      refundLines: [{ orderLineId: checkedOut.lines[0]!.id, quantity: 1, restockToInventory: true }],
      refundTenders: [{ provider: 'CASH', amount: 50000 }],
      reason: 'Valid partial refund',
    })
    expect(ref1.status).toBe('PARTIALLY_REFUNDED')
    expect(Number(ref1.refundedAmount)).toBe(50000)

    // c. Attempting to refund more than remaining captured amount
    await expect(
      posOrderService.refundOrder(ctx, {
        orderId: order.id,
        expectedVersion: 3,
        refundLines: [{ orderLineId: checkedOut.lines[0]!.id, quantity: 2, restockToInventory: true }],
        refundTenders: [{ provider: 'CASH', amount: 100000 }],
        reason: 'Over-amount attempt',
      }),
    ).rejects.toThrow(/exceeds purchased quantity|exceeds unrefunded units|exceeds order total/)
  })

  // -------------------------------------------------------------
  // REQUIREMENT 6: RBAC & Tenant Isolation
  // -------------------------------------------------------------
  it('Requirement 6: restricted user without pos.write is forbidden & cross-tenant query returns PosNotFoundError', async () => {
    // RBAC: Restricted user cannot create or checkout
    await expect(
      posOrderService.createOrder(ctxRestricted, {
        locationId,
        lines: [
          {
            itemType: 'RETAIL_PRODUCT',
            itemName: 'Forbidden Item',
            unitPrice: 50000,
            quantity: 1,
          },
        ],
      }),
    ).rejects.toThrow(/Permission denied/)

    // Create an order in Org A using its real catalog item.
    const tenantItem = await inventoryService.createInventoryItem(ctx, {
      locationId,
      sku: `PROD-TENANT-${Date.now()}`,
      name: 'Org A Item',
      initialStock: 1,
      retailPrice: 50000,
    })
    const orderA = await posOrderService.createOrder(ctx, {
      locationId,
      lines: [
        {
          inventoryItemId: tenantItem.id,
          itemType: 'RETAIL_PRODUCT',
          itemName: 'Org A Item',
          unitPrice: 50000,
          quantity: 1,
        },
      ],
    })

    // Tenant B cannot access Org A's order
    const posServiceB = new PosOrderService(createTenantDb(TEST_ORG_B))
    await expect(posServiceB.getOrder(ctxB, orderA.id)).rejects.toThrow(/PosOrder.*not found/)
  })
})
