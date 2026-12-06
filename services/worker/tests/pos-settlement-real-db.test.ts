import { drainedTest } from './helpers/drained-test'
import { requireIsolatedWorkerDatabase } from './helpers/isolated-worker-db'
import { afterAll, beforeAll, describe, expect } from 'vitest'
import { PrismaClient, createTenantDb } from '@stuvin/db'
import { PosOrderService } from '@stuvin/pos'
import { expireDuePosOrders, settlePaidPosOrders } from '../src/pos-settlement'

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

describe.skipIf(!isolatedDatabase)('POS settlement worker on PostgreSQL', () => {
  const { it, drain, afterPending } = drainedTest()
  const admin = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const suffix = `${process.pid}_${Date.now()}`
  const organizationId = `pos_worker_${suffix}`
  const service = new PosOrderService(createTenantDb(organizationId))
  let locationId = ''
  let productId = ''

  beforeAll(() => afterPending(async () => {
    requireIsolatedWorkerDatabase()
    await admin.$transaction(async tx => {
      await tx.organization.create({ data: { id: organizationId, slug: organizationId, name: 'POS Worker Studio' } })
      const location = await tx.location.create({ data: { organizationId, name: 'Worker branch', status: 'ACTIVE' } })
      locationId = location.id
      const product = await tx.inventoryItem.create({ data: {
        organizationId, locationId, sku: `WORKER-${suffix}`, name: 'Worker product',
        retailPrice: 120000, currentStock: 2, status: 'ACTIVE',
      } })
      productId = product.id
      await tx.paymentProviderAccount.create({ data: {
        organizationId, provider: 'SEPAY', bankCode: 'MB', bankAccount: `992${process.pid}${Date.now()}`,
        encryptedSecret: 'integration-fixture', isActive: true,
      } })
    })
  }))

  afterAll(async () => {
    await drain()
    try {
      await admin.$transaction([
        admin.paymentTransaction.deleteMany({ where: { organizationId } }),
        admin.payment.deleteMany({ where: { organizationId } }),
        admin.invoice.deleteMany({ where: { organizationId } }),
        admin.posOrderLine.deleteMany({ where: { organizationId } }),
        admin.posOrder.deleteMany({ where: { organizationId } }),
        admin.inventoryLedgerEntry.deleteMany({ where: { organizationId } }),
        admin.inventoryItem.deleteMany({ where: { organizationId } }),
        admin.paymentProviderAccount.deleteMany({ where: { organizationId } }),
        admin.location.deleteMany({ where: { organizationId } }),
        admin.organization.deleteMany({ where: { id: organizationId } }),
      ])
    } finally { await admin.$disconnect() }
  })

  it('discovers paid POS invoices, waits for money evidence, and fulfills once', async () => {
    const result = await service.processPosCheckout({ organizationId, userId: 'worker_cashier', permissions: ['pos.write'] }, {
      customerId: '', cartItems: [{ itemId: productId, itemType: 'PRODUCT', unitPrice: 120000, quantity: 1 }],
      paymentMethod: 'VIETQR', amountPaid: 120000, locationId,
    })
    const orderId = (result.order as { id: string }).id
    const invoice = await admin.invoice.findFirstOrThrow({ where: { organizationId, sourceId: orderId } })
    expect((await admin.inventoryItem.findUniqueOrThrow({ where: { id: productId } })).currentStock).toBe(1)
    expect(await admin.inventoryLedgerEntry.count({ where: { organizationId, referenceId: orderId, movementType: 'RESERVATION_HOLD' } })).toBe(1)
    expect((await settlePaidPosOrders(admin, { organizationId })).scanned).toBe(0)
    await admin.invoice.update({ where: { id: invoice.id }, data: { status: 'PAID', paidAt: new Date() } })
    expect(await settlePaidPosOrders(admin, { organizationId })).toMatchObject({ scanned: 1, completed: 0, skipped: 1, errors: 0 })
    await admin.payment.create({ data: {
      organizationId, invoiceId: invoice.id, amount: 120000, provider: 'SEPAY',
      externalTransactionId: `worker_${suffix}`, status: 'COMPLETED', receivedAt: new Date(),
    } })
    expect(await settlePaidPosOrders(admin, { organizationId })).toMatchObject({ scanned: 1, completed: 1, skipped: 0, errors: 0 })
    expect(await settlePaidPosOrders(admin, { organizationId })).toMatchObject({ scanned: 0, completed: 0, skipped: 0, errors: 0 })
    expect((await admin.inventoryItem.findUniqueOrThrow({ where: { id: productId } })).currentStock).toBe(1)
    expect(await admin.inventoryLedgerEntry.count({ where: { organizationId, referenceId: orderId } })).toBe(3)
  })

  it('expires unpaid POS invoices and returns reserved stock exactly once', async () => {
    const result = await service.processPosCheckout({ organizationId, userId: 'worker_cashier', permissions: ['pos.write'] }, {
      customerId: '', cartItems: [{ itemId: productId, itemType: 'PRODUCT', unitPrice: 120000, quantity: 1 }],
      paymentMethod: 'VIETQR', locationId,
    })
    const orderId = (result.order as { id: string }).id
    const invoice = await admin.invoice.findFirstOrThrow({ where: { organizationId, sourceId: orderId } })
    expect((await admin.inventoryItem.findUniqueOrThrow({ where: { id: productId } })).currentStock).toBe(0)
    await admin.invoice.update({ where: { id: invoice.id }, data: { dueAt: new Date(Date.now() - 60_000) } })
    expect(await expireDuePosOrders(admin, { organizationId })).toMatchObject({ scanned: 1, expired: 1, skipped: 0, errors: 0 })
    expect(await expireDuePosOrders(admin, { organizationId })).toMatchObject({ scanned: 0, expired: 0, skipped: 0, errors: 0 })
    expect((await admin.inventoryItem.findUniqueOrThrow({ where: { id: productId } })).currentStock).toBe(1)
    expect((await admin.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe('CANCELLED')
    expect((await admin.posOrder.findUniqueOrThrow({ where: { id: orderId } })).status).toBe('VOIDED')
    expect(await admin.inventoryLedgerEntry.count({ where: { organizationId, referenceId: orderId } })).toBe(2)
  })

  it('keeps an overdue hold when a bank transfer still needs reconciliation', async () => {
    const result = await service.processPosCheckout({ organizationId, userId: 'worker_cashier', permissions: ['pos.write'] }, {
      customerId: '', cartItems: [{ itemId: productId, itemType: 'PRODUCT', unitPrice: 120000, quantity: 1 }],
      paymentMethod: 'VIETQR', locationId,
    })
    const orderId = (result.order as { id: string }).id
    const invoice = await admin.invoice.findFirstOrThrow({ where: { organizationId, sourceId: orderId } })
    await admin.invoice.update({ where: { id: invoice.id }, data: { dueAt: new Date(Date.now() - 60_000) } })
    await admin.paymentTransaction.create({ data: {
      organizationId, invoiceId: invoice.id, provider: 'SEPAY', externalTransactionId: `pending_bank_${suffix}`,
      amount: 50000, currency: 'VND', outcome: 'UNDERPAID', receivedAt: new Date(),
    } })
    expect(await expireDuePosOrders(admin, { organizationId })).toMatchObject({ scanned: 0, expired: 0, errors: 0 })
    expect(await service.expirePendingOrder(organizationId, orderId)).toBe(false)
    expect((await admin.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe('PENDING')
    expect((await admin.inventoryItem.findUniqueOrThrow({ where: { id: productId } })).currentStock).toBe(0)
  })
})
