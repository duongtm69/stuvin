import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTenantDb, PrismaClient, withTenantContext } from '@stuvin/db'
import { PosOrderService } from '../src/pos-order.service.ts'

const isolatedDatabase = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? '')
    const app = new URL(process.env.APP_DATABASE_URL ?? '')
    return [admin, app].every((url) =>
      ['127.0.0.1', 'localhost'].includes(url.hostname)
      && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname),
    ) && admin.pathname === app.pathname && app.username === 'stuvin_app'
  } catch {
    return false
  }
})()

describe.skipIf(!isolatedDatabase)('POS checkout financial authority on PostgreSQL', () => {
  const admin = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const suffix = `${process.pid}_${Date.now()}`
  const organizationId = `pos_checkout_${suffix}`
  const ctx = { organizationId, userId: `cashier_${suffix}`, permissions: ['pos.write', 'pos.refund'] }
  const service = new PosOrderService(createTenantDb(organizationId))
  const nativeLockTasks = new Set<Promise<unknown>>()
  let customerId = ''
  let productId = ''
  let locationId = ''

  beforeAll(async () => {
    await admin.organization.create({ data: { id: organizationId, slug: organizationId, name: 'POS Checkout Test Studio' } })
    const location = await admin.location.create({ data: { organizationId, name: 'Checkout test branch', status: 'ACTIVE' } })
    locationId = location.id
    const customer = await admin.customerProfile.create({ data: { organizationId, fullName: 'Checkout Buyer', email: `pos_checkout_${suffix}@example.com` } })
    customerId = customer.id
    const product = await admin.inventoryItem.create({ data: {
      organizationId, locationId, sku: `POS-${suffix}`, name: 'Studio product', retailPrice: 300000,
      costPrice: 100000, currentStock: 3, status: 'ACTIVE',
    } })
    productId = product.id
    await admin.paymentProviderAccount.create({ data: {
      organizationId, provider: 'SEPAY', bankCode: 'MB', bankAccount: `991${process.pid}${Date.now()}`,
      encryptedSecret: 'integration-fixture', isActive: true,
    } })
    await admin.discount.create({ data: {
      organizationId, code: 'POS50', type: 'FIXED_AMOUNT', value: 50000,
      maxUses: 1, maxUsesPerCustomer: 1, eligibleCustomerIds: [customerId],
      eligibleOfferingIds: [], eligibleLocationIds: [locationId],
    } })
  })

  afterAll(async () => {
    await Promise.allSettled([...nativeLockTasks])
    await admin.outboxEvent.deleteMany({ where: { organizationId } })
    await admin.refund.deleteMany({ where: { organizationId } })
    await admin.payment.deleteMany({ where: { organizationId } })
    await admin.creditLedgerEntry.deleteMany({ where: { organizationId } })
    await admin.entitlement.deleteMany({ where: { organizationId } })
    await admin.invoice.deleteMany({ where: { organizationId } })
    await admin.posOrderLine.deleteMany({ where: { organizationId } })
    await admin.posOrder.deleteMany({ where: { organizationId } })
    await admin.giftCardLedgerEntry.deleteMany({ where: { organizationId } })
    await admin.giftCard.deleteMany({ where: { organizationId } })
    await admin.inventoryLedgerEntry.deleteMany({ where: { organizationId } })
    await admin.inventoryItem.deleteMany({ where: { organizationId } })
    await admin.discount.deleteMany({ where: { organizationId } })
    await admin.offeringPrice.deleteMany({ where: { organizationId } })
    await admin.offering.deleteMany({ where: { organizationId } })
    await admin.paymentProviderAccount.deleteMany({ where: { organizationId } })
    await admin.customerProfile.deleteMany({ where: { organizationId } })
    await admin.location.deleteMany({ where: { organizationId } })
    await admin.organization.deleteMany({ where: { id: organizationId } })
    await admin.$disconnect()
  })

  const cart = (unitPrice: number) => [{ itemId: productId, itemType: 'PRODUCT' as const, quantity: 1, unitPrice }]

  it('rejects forged prices, missing catalog items, and unverified discounts without any write', async () => {
    await expect(service.processPosCheckout(ctx, {
      customerId, cartItems: cart(1), paymentMethod: 'CASH', amountPaid: 1, locationId,
    })).rejects.toMatchObject({ code: 'CATALOG_PRICE_CHANGED' })
    await expect(service.processPosCheckout(ctx, {
      customerId, cartItems: [{ itemId: 'product_does_not_exist', itemType: 'PRODUCT', quantity: 1, unitPrice: 300000 }],
      paymentMethod: 'CASH', amountPaid: 300000, locationId,
    })).rejects.toMatchObject({ code: 'POS_NOT_FOUND' })
    await expect(service.processPosCheckout(ctx, {
      customerId, cartItems: cart(300000), paymentMethod: 'CASH', amountPaid: 1,
      discountAmount: 299999, locationId,
    })).rejects.toMatchObject({ code: 'UNVERIFIED_DISCOUNT' })
    expect(await admin.posOrder.count({ where: { organizationId } })).toBe(0)
    expect((await admin.inventoryItem.findUniqueOrThrow({ where: { id: productId } })).currentStock).toBe(3)
  })

  it('keeps the legacy draft/checkout path bound to the catalog and verified tenders', async () => {
    await expect(service.createOrder(ctx, { locationId, lines: [{
      inventoryItemId: productId, itemType: 'RETAIL_PRODUCT', itemName: 'Forged product',
      unitPrice: 1, quantity: 1,
    }] })).rejects.toMatchObject({ code: 'CATALOG_PRICE_CHANGED' })
    await expect(service.createOrder(ctx, { locationId, lines: [{
      inventoryItemId: productId, itemType: 'RETAIL_PRODUCT', itemName: 'Forged discount',
      unitPrice: 300000, quantity: 1, discountAmount: 299999,
    }] })).rejects.toMatchObject({ code: 'UNTRUSTED_CART_TERMS' })
    const order = await service.createOrder(ctx, { locationId, lines: [{
      inventoryItemId: productId, itemType: 'RETAIL_PRODUCT', itemName: 'Catalog product',
      unitPrice: 300000, quantity: 1,
    }] })
    await expect(service.checkoutOrder(ctx, { orderId: order.id, expectedVersion: 1, tenders: [{ provider: 'CARD', amount: 300000 }] }))
      .rejects.toMatchObject({ code: 'UNVERIFIED_PAYMENT_METHOD' })
    await admin.inventoryItem.update({ where: { id: productId }, data: { retailPrice: 400000 } })
    try {
      await expect(service.checkoutOrder(ctx, { orderId: order.id, expectedVersion: 1, tenders: [{ provider: 'CASH', amount: 300000 }] }))
        .rejects.toMatchObject({ code: 'CATALOG_PRICE_CHANGED' })
    } finally {
      await admin.inventoryItem.update({ where: { id: productId }, data: { retailPrice: 300000 } })
    }
    expect(await admin.payment.count({ where: { organizationId, posOrderId: order.id } })).toBe(0)
    expect((await admin.posOrder.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('OPEN')
  })

  it('uses a real discount and catalog price, then atomically records cash, invoice, and stock', async () => {
    const result = await service.processPosCheckout(ctx, {
      customerId, cartItems: cart(300000), discountCode: 'POS50', discountAmount: 1,
      paymentMethod: 'CASH', amountPaid: 300000, locationId,
    })
    expect(result.finalTotal).toBe(250000)
    expect(result.changeDue).toBe(50000)
    expect(result.status).toBe('COMPLETED')
    const invoice = await admin.invoice.findFirstOrThrow({ where: { organizationId, sourceId: (result.order as { id: string }).id } })
    expect(invoice.status).toBe('PAID')
    expect(Number(invoice.amount)).toBe(250000)
    expect(Number(invoice.discountAmount)).toBe(50000)
    expect(await admin.payment.count({ where: { organizationId, invoiceId: invoice.id, provider: 'CASH' } })).toBe(1)
    expect((await admin.inventoryItem.findUniqueOrThrow({ where: { id: productId } })).currentStock).toBe(2)
    expect((await admin.discount.findFirstOrThrow({ where: { organizationId, code: 'POS50' } })).uses).toBe(1)
  })

  it('refunds discounted units at their paid value and rejects a third refund', async () => {
    const item = await admin.inventoryItem.create({ data: {
      organizationId, locationId, sku: `REF-${suffix}`, name: 'Discounted retail item',
      retailPrice: 300000, costPrice: 100000, currentStock: 2, status: 'ACTIVE',
    } })
    await admin.discount.create({ data: {
      organizationId, code: `REF10${process.pid}`, type: 'PERCENTAGE', value: 10,
      eligibleCustomerIds: [], eligibleOfferingIds: [], eligibleLocationIds: [],
    } })
    const sale = await service.processPosCheckout(ctx, {
      customerId, locationId, discountCode: `REF10${process.pid}`,
      cartItems: [{ itemId: item.id, itemType: 'PRODUCT', quantity: 2, unitPrice: 300000 }],
      paymentMethod: 'CASH', amountPaid: 540000,
    })
    const orderId = (sale.order as { id: string }).id
    const line = await admin.posOrderLine.findFirstOrThrow({ where: { organizationId, orderId } })
    expect(sale.finalTotal).toBe(540000)
    for (const [version, status] of [[1, 'PARTIALLY_REFUNDED'], [2, 'REFUNDED']] as const) {
      const refunded = await service.refundOrder(ctx, {
        orderId, expectedVersion: version,
        refundLines: [{ orderLineId: line.id, quantity: 1, restockToInventory: true }],
        refundTenders: [{ provider: 'CASH', amount: 270000 }],
        reason: 'Returned unopened product',
      })
      expect(refunded.status).toBe(status)
    }
    await expect(service.refundOrder(ctx, {
      orderId, expectedVersion: 3,
      refundLines: [{ orderLineId: line.id, quantity: 1, restockToInventory: true }],
      refundTenders: [{ provider: 'CASH', amount: 270000 }], reason: 'Duplicate return',
    })).rejects.toMatchObject({ code: 'INVALID_STATUS_TRANSITION' })
    const invoice = await admin.invoice.findFirstOrThrow({ where: { organizationId, sourceId: orderId } })
    expect(invoice.status).toBe('REFUNDED')
    expect(await admin.refund.count({ where: { organizationId, payment: { posOrderId: orderId }, status: 'SUCCEEDED' } })).toBe(2)
    expect(await admin.payment.count({ where: { organizationId, posOrderId: orderId, amount: { lt: 0 } } })).toBe(2)
    expect((await admin.inventoryItem.findUniqueOrThrow({ where: { id: item.id } })).currentStock).toBe(2)
  })

  it('reserves pending stock, prevents overselling, then settles or releases each hold', async () => {
    const pendingProduct = await admin.inventoryItem.create({ data: {
      organizationId, locationId, sku: `PENDING-${suffix}`, name: 'Reserved product',
      retailPrice: 300000, currentStock: 2, status: 'ACTIVE',
    } })
    const pendingCart = [{ itemId: pendingProduct.id, itemType: 'PRODUCT' as const, quantity: 1, unitPrice: 300000 }]
    let pendingOrderId = ''
    let pendingInvoiceId = ''
    let payLaterOrderId = ''
    for (const paymentMethod of ['VIETQR', 'PAY_LATER'] as const) {
      const result = await service.processPosCheckout(ctx, {
        customerId: '', cartItems: pendingCart, paymentMethod, amountPaid: 300000, locationId,
      })
      expect(result.status).toBe('OPEN')
      expect(result.amountPaid).toBe(0)
      expect(result.payment).toBeNull()
      const invoice = await admin.invoice.findFirstOrThrow({ where: { organizationId, sourceId: (result.order as { id: string }).id } })
      expect(invoice.status).toBe('PENDING')
      if (paymentMethod === 'VIETQR') {
        pendingOrderId = (result.order as { id: string }).id
        pendingInvoiceId = invoice.id
      } else {
        payLaterOrderId = (result.order as { id: string }).id
      }
    }
    expect((await admin.inventoryItem.findUniqueOrThrow({ where: { id: pendingProduct.id } })).currentStock).toBe(0)
    await expect(service.processPosCheckout(ctx, {
      customerId: '', cartItems: pendingCart, paymentMethod: 'CASH', amountPaid: 300000, locationId,
    })).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' })
    await expect(service.processPosCheckout(ctx, {
      customerId, cartItems: cart(300000), paymentMethod: 'CREDIT_CARD', amountPaid: 300000, locationId,
    })).rejects.toMatchObject({ code: 'UNVERIFIED_PAYMENT_METHOD' })

    await admin.invoice.update({ where: { id: pendingInvoiceId }, data: { status: 'PAID', paidAt: new Date() } })
    expect(await service.settlePaidOrder(organizationId, pendingOrderId)).toBe(false)
    expect((await admin.inventoryItem.findUniqueOrThrow({ where: { id: pendingProduct.id } })).currentStock).toBe(0)
    await admin.payment.create({ data: {
      organizationId, invoiceId: pendingInvoiceId, amount: 300000, provider: 'SEPAY',
      externalTransactionId: `settled_${suffix}`, status: 'COMPLETED', receivedAt: new Date(),
    } })
    expect(await service.settlePaidOrder(organizationId, pendingOrderId)).toBe(true)
    expect(await service.settlePaidOrder(organizationId, pendingOrderId)).toBe(false)
    expect((await admin.posOrder.findUniqueOrThrow({ where: { id: pendingOrderId } })).status).toBe('COMPLETED')
    expect((await admin.inventoryItem.findUniqueOrThrow({ where: { id: pendingProduct.id } })).currentStock).toBe(0)
    expect(await admin.inventoryLedgerEntry.count({ where: { organizationId, referenceId: pendingOrderId } })).toBe(3)
    const payLaterOrder = await admin.posOrder.findUniqueOrThrow({ where: { id: payLaterOrderId } })
    await service.voidOrder(ctx, { orderId: payLaterOrderId, expectedVersion: payLaterOrder.version, reason: 'Customer cancelled' })
    expect((await admin.inventoryItem.findUniqueOrThrow({ where: { id: pendingProduct.id } })).currentStock).toBe(1)
    expect((await admin.invoice.findFirstOrThrow({ where: { organizationId, sourceId: payLaterOrderId } })).status).toBe('CANCELLED')
    expect(await admin.inventoryLedgerEntry.count({ where: { organizationId, referenceId: payLaterOrderId } })).toBe(2)
  })

  it('requires a verified bank webhook account before creating a VietQR invoice', async () => {
    await admin.paymentProviderAccount.updateMany({ where: { organizationId }, data: { isActive: false } })
    try {
      await expect(service.processPosCheckout(ctx, {
        customerId, cartItems: cart(300000), paymentMethod: 'VIETQR', amountPaid: 0, locationId,
      })).rejects.toMatchObject({ code: 'PAYMENT_ACCOUNT_NOT_CONFIGURED' })
    } finally {
      await admin.paymentProviderAccount.updateMany({ where: { organizationId }, data: { isActive: true } })
    }
  })

  it('grants one real entitlement per purchased credit pack unit', async () => {
    const offering = await admin.offering.create({ data: {
      organizationId, name: `Credit Pack ${suffix}`, type: 'CREDIT_PACK', status: 'ACTIVE', creditsPerPeriod: 5,
    } })
    await admin.offeringPrice.create({ data: {
      organizationId, offeringId: offering.id, amount: 100000, currency: 'VND',
      effectiveFrom: new Date(Date.now() - 60_000), status: 'ACTIVE',
    } })
    const result = await service.processPosCheckout(ctx, {
      customerId, cartItems: [{ itemId: offering.id, itemType: 'OFFERING', quantity: 2, unitPrice: 100000 }],
      paymentMethod: 'CASH', amountPaid: 200000,
    })
    const orderId = (result.order as { id: string }).id
    expect(result.provisionedEntitlements).toHaveLength(2)
    expect(await admin.entitlement.count({ where: { organizationId, offeringId: offering.id } })).toBe(2)
    expect(await admin.creditLedgerEntry.count({ where: { organizationId, sourceId: orderId } })).toBe(2)
    const line = await admin.posOrderLine.findFirstOrThrow({ where: { organizationId, orderId, offeringId: offering.id } })
    await service.refundOrder(ctx, {
      orderId, expectedVersion: 1,
      refundLines: [{ orderLineId: line.id, quantity: 1 }],
      refundTenders: [{ provider: 'CASH', amount: 100000 }],
      reason: 'Unused credit pack returned',
    })
    expect(await admin.entitlement.count({ where: { organizationId, offeringId: offering.id, status: 'REVOKED', remainingCredits: 0 } })).toBe(1)
    expect(await admin.creditLedgerEntry.count({ where: { organizationId, sourceType: 'POS_REFUND', sourceId: orderId, type: 'CREDIT_FORFEITED' } })).toBe(1)
  })

  it('replays the same idempotency request once and rejects a changed cart', async () => {
    const key = `sale_${suffix}`
    const request = {
      customerId, cartItems: cart(300000), paymentMethod: 'CASH' as const,
      amountPaid: 300000, locationId, idempotencyKey: key,
    }
    const first = await service.processPosCheckout(ctx, request)
    const replay = await service.processPosCheckout(ctx, request)
    expect((replay.order as { id: string }).id).toBe((first.order as { id: string }).id)
    expect(await admin.payment.count({ where: { organizationId, posOrderId: (first.order as { id: string }).id } })).toBe(1)
    expect((await admin.inventoryItem.findUniqueOrThrow({ where: { id: productId } })).currentStock).toBe(1)
    await expect(service.processPosCheckout(ctx, { ...request, cartItems: [{ ...cart(300000)[0]!, quantity: 2 }] }))
      .rejects.toMatchObject({ code: 'CONCURRENCY_CONFLICT' })
  })

  it('issues a requested gift card code only after verified settlement', async () => {
    const requestedCode = `GC-T${process.pid}${Date.now().toString(36).toUpperCase()}`
    const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString()
    const result = await service.processPosCheckout(ctx, {
      customerId: '',
      cartItems: [{ itemId: `gc-new-${suffix}`, itemType: 'GIFT_CARD', quantity: 1, unitPrice: 200000, giftCardCode: requestedCode, giftCardExpiresAt: expiresAt }],
      paymentMethod: 'VIETQR', amountPaid: 200000,
    })
    expect(await admin.giftCard.count({ where: { organizationId, code: requestedCode } })).toBe(0)
    const invoice = await admin.invoice.findFirstOrThrow({ where: { organizationId, sourceId: (result.order as { id: string }).id } })
    await admin.invoice.update({ where: { id: invoice.id }, data: { status: 'PAID', paidAt: new Date() } })
    await admin.payment.create({ data: {
      organizationId, invoiceId: invoice.id, amount: 200000, provider: 'SEPAY',
      externalTransactionId: `gift_${suffix}`, status: 'COMPLETED', receivedAt: new Date(),
    } })
    expect(await service.settlePaidOrder(organizationId, (result.order as { id: string }).id)).toBe(true)
    const card = await admin.giftCard.findFirstOrThrow({ where: { organizationId, code: requestedCode } })
    expect(Number(card.currentBalance)).toBe(200000)
    expect(card.expiresAt?.toISOString()).toBe(expiresAt)
    expect(await admin.giftCardLedgerEntry.count({ where: { organizationId, giftCardId: card.id } })).toBe(1)
    expect(await admin.posOrderLine.count({ where: { organizationId, orderId: (result.order as { id: string }).id, giftCardId: card.id } })).toBe(1)
  })

  it('returns the issued cash gift card code on an idempotent retry', async () => {
    const key = `gift_cash_${suffix}`
    const request = {
      customerId: '', idempotencyKey: key,
      cartItems: [{ itemId: `gc-new-cash-${suffix}`, itemType: 'GIFT_CARD' as const, quantity: 1, unitPrice: 150000 }],
      paymentMethod: 'CASH' as const, amountPaid: 150000,
    }
    const created = await service.processPosCheckout(ctx, request)
    const replay = await service.processPosCheckout(ctx, request)
    expect(created.issuedGiftCards).toHaveLength(1)
    expect(replay.issuedGiftCards).toEqual(created.issuedGiftCards)
    const cardId = created.issuedGiftCards![0]!.giftCardId
    expect(await admin.giftCard.count({ where: { id: cardId, organizationId } })).toBe(1)
    expect(await admin.posOrderLine.count({ where: { organizationId, orderId: (created.order as { id: string }).id, giftCardId: cardId } })).toBe(1)
    const orderId = (created.order as { id: string }).id
    const line = await admin.posOrderLine.findFirstOrThrow({ where: { organizationId, orderId, giftCardId: cardId } })
    await service.refundOrder(ctx, {
      orderId, expectedVersion: 1,
      refundLines: [{ orderLineId: line.id, quantity: 1 }],
      refundTenders: [{ provider: 'CASH', amount: 150000 }],
      reason: 'Unused gift card returned',
    })
    const disabled = await admin.giftCard.findUniqueOrThrow({ where: { id: cardId } })
    expect(disabled.status).toBe('DISABLED')
    expect(Number(disabled.currentBalance)).toBe(0)
  })

  it('locks the invoice before cash payment and stock when refund competes with collection', async () => {
    const operation = (async () => {
      const item = await admin.inventoryItem.create({ data: {
        organizationId, locationId, sku: `LOCK-${suffix}`, name: 'STUVIN refund lock fixture',
        retailPrice: 300000, costPrice: 100000, currentStock: 1, status: 'ACTIVE',
      } })
      const sale = await service.processPosCheckout(ctx, {
        customerId, locationId, paymentMethod: 'CASH', amountPaid: 300000,
        cartItems: [{ itemId: item.id, itemType: 'PRODUCT', quantity: 1, unitPrice: 300000 }],
      })
      const orderId = (sale.order as { id: string }).id
      const invoice = await admin.invoice.findFirstOrThrow({ where: { organizationId, sourceId: orderId } })
      const payment = await admin.payment.findFirstOrThrow({ where: { organizationId, invoiceId: invoice.id, amount: { gt: 0 } } })
      const line = await admin.posOrderLine.findFirstOrThrow({ where: { organizationId, orderId } })
      const url = new URL(process.env.APP_DATABASE_URL!); url.searchParams.set('connection_limit', '1')
      const worker = new PrismaClient({ datasourceUrl: url.toString() }), observer = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL! })
      let release!: () => void, ready!: () => void, settled = false
      const gate = new Promise<void>(resolve => { release = resolve }), acquired = new Promise<void>(resolve => { ready = resolve })
      const keeper = withTenantContext(organizationId, async tx => { await tx.$queryRaw`SELECT id FROM invoices WHERE id=${invoice.id} FOR UPDATE`; ready(); await gate }, observer)
      let attempt: ReturnType<PosOrderService['refundOrder']> | undefined
      try {
        await Promise.race([acquired, keeper])
        const backend = await worker.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() pid`
        expect(backend).toHaveLength(1)
        const pid = backend[0]!.pid
        attempt = new PosOrderService(createTenantDb(organizationId, worker)).refundOrder(ctx, {
          orderId, expectedVersion: 1, idempotencyKey: `pos_lock_refund_${suffix}`,
          refundLines: [{ orderLineId: line.id, quantity: 1, restockToInventory: true }],
          refundTenders: [{ provider: 'CASH', amount: 300000 }], reason: 'STUVIN owned fixture returned',
        })
        void attempt.then(() => { settled = true }, () => { settled = true })
        const deadline = Date.now() + 3000
        let blocked = false
        while (!settled && Date.now() < deadline) {
          const rows = await workerObserver()
          if (rows[0]?.waiting) { blocked = true; break }
          await new Promise(resolve => setTimeout(resolve, 10))
        }
        async function workerObserver() {
          return admin.$queryRaw<Array<{ waiting: boolean }>>`SELECT wait_event_type='Lock' AS waiting FROM pg_stat_activity WHERE pid=${pid!}`
        }
        expect(blocked).toBe(true)
        await withTenantContext(organizationId, async tx => {
          await tx.$queryRaw`SELECT id FROM payments WHERE id=${payment.id} FOR UPDATE NOWAIT`
          await tx.$queryRaw`SELECT id FROM inventory_items WHERE id=${item.id} FOR UPDATE NOWAIT`
        })
        release(); await keeper
        expect((await attempt).status).toBe('REFUNDED')
        expect((await admin.payment.findUniqueOrThrow({ where: { id: payment.id } })).amount.toString()).toBe('300000')
        expect(await admin.refund.count({ where: { organizationId, paymentId: payment.id, status: 'SUCCEEDED' } })).toBe(1)
        expect((await admin.payment.aggregate({ where: { invoiceId: invoice.id }, _sum: { amount: true } }))._sum.amount?.toString()).toBe('0')
        expect((await admin.inventoryItem.findUniqueOrThrow({ where: { id: item.id } })).currentStock).toBe(1)
      } finally {
        release(); await Promise.allSettled([keeper, ...(attempt ? [attempt] : [])]); await worker.$disconnect(); await observer.$disconnect()
      }
    })()
    nativeLockTasks.add(operation)
    try { await operation } finally { nativeLockTasks.delete(operation) }
  })
})
