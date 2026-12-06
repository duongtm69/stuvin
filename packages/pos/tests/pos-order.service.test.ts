import { describe, it, expect, beforeEach, vi } from 'vitest'
import { PosOrderService } from '../src/pos-order.service.ts'
import type { TenantContext } from '../src/types.ts'

const ctx: TenantContext = {
  organizationId: 'org_test_1',
  userId: 'usr_test_1',
  permissions: ['pos.read', 'pos.write', 'pos.refund'],
}

describe('PosOrderService Unit Tests', () => {
  let db: any
  let service: PosOrderService

  beforeEach(() => {
    db = {
      posOrder: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      posOrderLine: {
        update: vi.fn(),
      },
      payment: {
        create: vi.fn(),
      },
      inventoryItem: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        findUniqueOrThrow: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      inventoryLedgerEntry: {
        create: vi.fn(),
      },
      giftCard: {
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        findUniqueOrThrow: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      giftCardLedgerEntry: {
        create: vi.fn(),
      },
      customerProfile: {
        findFirst: vi.fn(),
      },
      student: {
        findFirst: vi.fn(),
      },
      invoice: {
        findFirst: vi.fn(),
        create: vi.fn().mockImplementation((args: any) => Promise.resolve({ id: 'inv_created_1', ...args.data })),
        update: vi.fn().mockImplementation((args: any) => Promise.resolve({ id: args.where.id, ...args.data })),
      },
      offering: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      entitlement: {
        create: vi.fn().mockImplementation((args: any) => Promise.resolve({ id: 'ent_created_1', ...args.data })),
      },
      creditLedgerEntry: {
        create: vi.fn().mockImplementation((args: any) => Promise.resolve({ id: 'cle_created_1', ...args.data })),
      },
      discount: {
        findFirst: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      outboxEvent: {
        create: vi.fn(),
      },
      $transaction: vi.fn((cb) => cb(db)),
      $executeRawUnsafe: vi.fn().mockResolvedValue(1),
    }
    service = new PosOrderService(db)
  })

  it('creates POS order with lines and calculated totals', async () => {
    db.posOrder.findUnique.mockResolvedValue(null)
    db.inventoryItem.findFirst.mockResolvedValue({ id: 'inv_1', organizationId: ctx.organizationId, sku: 'WATER-BOTTLE', name: 'Water Bottle', retailPrice: 150000, locationId: 'loc_1' })
    db.posOrder.create.mockResolvedValue({
      id: 'ord_1',
      orderNumber: 'POS-20260816-1234',
      status: 'OPEN',
      subtotalAmount: 300000,
      discountAmount: 0,
      taxAmount: 0,
      totalAmount: 300000,
      version: 1,
      lines: [
        {
          id: 'line_1',
          itemName: 'Water Bottle',
          unitPrice: 150000,
          quantity: 2,
          discountAmount: 0,
          totalAmount: 300000,
        },
      ],
    })

    const order = await service.createOrder(ctx, {
      lines: [
        {
          itemType: 'RETAIL_PRODUCT',
          inventoryItemId: 'inv_1',
          itemName: 'Water Bottle',
          unitPrice: 150000,
          quantity: 2,
        },
      ],
    })

    expect(order.id).toBe('ord_1')
    expect(Number(order.totalAmount)).toBe(300000)
  })

  it('rejects checkout when buying a gift card with a gift card (V1 Policy)', async () => {
    db.posOrder.findFirst.mockResolvedValue({
      id: 'ord_1',
      organizationId: 'org_test_1',
      status: 'OPEN',
      version: 1,
      totalAmount: 500000,
      lines: [
        {
          id: 'line_gc',
          itemType: 'GIFT_CARD',
          itemName: 'Voucher 500k',
          unitPrice: 500000,
          quantity: 1,
        },
      ],
    })

    await expect(
      service.checkoutOrder(ctx, {
        orderId: 'ord_1',
        expectedVersion: 1,
        tenders: [
          {
            provider: 'GIFT_CARD',
            amount: 500000,
            giftCardCode: 'GC-OLD-CARD-1234',
          },
        ],
      }),
    ).rejects.toThrow(/Using a gift card to purchase another gift card is prohibited/)
  })

  it('completes checkout, deducts inventory, creates payment and outbox event', async () => {
    db.posOrder.findFirst.mockResolvedValue({
      id: 'ord_1',
      organizationId: 'org_test_1',
      orderNumber: 'POS-20260816-1234',
      status: 'OPEN',
      version: 1,
      subtotalAmount: 200000,
      discountAmount: 0,
      taxAmount: 0,
      totalAmount: 200000,
      currency: 'VND',
      lines: [
        {
          id: 'line_1',
          inventoryItemId: 'inv_1',
          itemType: 'RETAIL_PRODUCT',
          itemName: 'T-Shirt',
          unitPrice: 200000,
          quantity: 1,
          totalAmount: 200000,
        },
      ],
    })

    db.inventoryItem.findUniqueOrThrow.mockResolvedValue({
      id: 'inv_1',
      sku: 'TSHIRT-L',
      name: 'T-Shirt L',
      status: 'ACTIVE',
      currentStock: 5,
      costPrice: 80000,
      allowBackorder: false,
    })
    db.inventoryItem.findFirst.mockResolvedValue({
      id: 'inv_1', organizationId: ctx.organizationId, locationId: null,
      sku: 'TSHIRT-L', name: 'T-Shirt L', status: 'ACTIVE', retailPrice: 200000,
    })

    db.payment.create.mockResolvedValue({ id: 'pmt_1', amount: 200000, provider: 'CASH' })
    db.posOrder.update.mockResolvedValue({
      id: 'ord_1',
      orderNumber: 'POS-20260816-1234',
      status: 'COMPLETED',
      totalAmount: 200000,
      paidAmount: 200000,
      version: 2,
    })

    const result = await service.checkoutOrder(ctx, {
      orderId: 'ord_1',
      expectedVersion: 1,
      tenders: [
        {
          provider: 'CASH',
          amount: 200000,
        },
      ],
    })

    expect(result.status).toBe('COMPLETED')
    expect(db.inventoryItem.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'inv_1' },
        data: expect.objectContaining({ currentStock: 4 }),
      }),
    )
    expect(db.outboxEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: 'pos.order.completed',
        }),
      }),
    )
  })

  describe('processPosCheckout() — Direct POS Checkout Engine', () => {
    it('rejects the legacy string tenant ID instead of granting a synthetic POS role', async () => {
      await expect(service.processPosCheckout('org_test_1' as unknown as TenantContext, {
        customerId: '',
        cartItems: [],
        paymentMethod: 'CASH',
        amountPaid: 0,
      })).rejects.toMatchObject({ code: 'TENANT_CONTEXT_REQUIRED' })
      expect(db.$transaction).not.toHaveBeenCalled()
    })

    it('rejects checkout when the permission list is absent', async () => {
      await expect(service.processPosCheckout({ organizationId: ctx.organizationId, userId: ctx.userId } as TenantContext, {
        customerId: '',
        cartItems: [],
        paymentMethod: 'CASH',
        amountPaid: 0,
      })).rejects.toMatchObject({ name: 'ForbiddenError' })
      expect(db.$transaction).not.toHaveBeenCalled()
    })

    it('calculates totals, creates invoice, payment and provisions entitlement & inventory in 1 tx', async () => {
      db.posOrder.create.mockImplementation((args: any) =>
        Promise.resolve({
          id: 'pos_ord_100',
          orderNumber: 'POS-20260822-9999',
          status: args.data.status,
          paidAmount: args.data.paidAmount,
          totalAmount: args.data.totalAmount,
          lines: args.data.lines?.create ?? [],
        })
      )
      db.posOrder.update.mockImplementation((args: any) =>
        Promise.resolve({
          id: args.where.id,
          orderNumber: 'POS-20260822-9999',
          status: 'COMPLETED',
          totalAmount: 1250000,
          paidAmount: 1250000,
          ...args.data,
        })
      )
      db.customerProfile.findFirst.mockResolvedValue({ id: 'cust_1', fullName: 'Nguyen Van A' })
      db.inventoryItem.findFirst.mockResolvedValue({
        id: 'prod_1',
        name: 'Yoga Mat',
        sku: 'MAT-01',
        status: 'ACTIVE',
        currentStock: 9,
        costPrice: 150000,
        allowBackorder: false,
      })
      db.offering.findFirst.mockResolvedValue({
        id: 'off_pack_10',
        name: 'Gói 10 Buổi Yoga',
        type: 'CREDIT_PACK',
        creditsPerPeriod: 10,
      })
      db.offering.findMany.mockResolvedValue([{ id: 'off_pack_10', name: 'Gói 10 Buổi Yoga', type: 'CREDIT_PACK', creditsPerPeriod: 10, prices: [{ amount: 1000000, currency: 'VND' }] }])
      db.inventoryItem.findMany.mockResolvedValue([{ id: 'prod_1', retailPrice: 300000, locationId: 'loc_1' }])
      db.discount.findFirst.mockResolvedValue({ id: 'discount_1', organizationId: ctx.organizationId, code: 'SAVE50', type: 'FIXED_AMOUNT', value: 50000, version: 1, uses: 0, maxUses: null, maxUsesPerCustomer: null, eligibleCustomerIds: [], eligibleOfferingIds: [], eligibleLocationIds: [], validFrom: null, validUntil: null })
      db.payment.create.mockImplementation((args: any) =>
        Promise.resolve({ id: 'pmt_100', ...args.data })
      )

      const result = await service.processPosCheckout(ctx, {
        customerId: 'cust_1',
        cartItems: [
          {
            itemId: 'off_pack_10',
            itemType: 'OFFERING',
            itemName: 'Gói 10 Buổi Yoga',
            quantity: 1,
            unitPrice: 1000000,
          },
          {
            itemId: 'prod_1',
            itemType: 'PRODUCT',
            itemName: 'Yoga Mat',
            quantity: 1,
            unitPrice: 300000,
          },
        ],
        discountAmount: 50000,
        discountCode: 'SAVE50',
        paymentMethod: 'CASH',
        amountPaid: 1250000,
      })

      expect(result.success).toBe(true)
      expect(result.finalTotal).toBe(1250000)
      expect(result.status).toBe('COMPLETED')
      expect(result.provisionedEntitlements.length).toBe(1)
      expect(result.provisionedEntitlements[0]?.initialCredits).toBe(10)
      expect(db.invoice.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'PAID',
            amount: 1250000,
            discountAmount: 50000,
          }),
        })
      )
      expect(db.payment.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            provider: 'CASH',
            amount: 1250000,
          }),
        })
      )
      expect(db.inventoryItem.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: 'prod_1' }),
          data: expect.objectContaining({ currentStock: { decrement: 1 } }),
        })
      )
      expect(db.entitlement.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            customerId: 'cust_1',
            offeringId: 'off_pack_10',
            status: 'ACTIVE',
            initialCredits: 10,
          }),
        })
      )
      expect(db.creditLedgerEntry.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            type: 'CREDIT_GRANTED',
            amount: 10,
            balanceAfter: 10,
          }),
        })
      )
    })

    it('handles PAY_LATER checkout with OPEN order and PENDING invoice without payment record', async () => {
      db.posOrder.create.mockImplementation((args: any) =>
        Promise.resolve({
          id: 'pos_ord_101',
          orderNumber: 'POS-20260822-8888',
          status: args.data.status,
          paidAmount: 0,
          totalAmount: 500000,
          lines: args.data.lines?.create ?? [],
        })
      )
      db.posOrder.update.mockImplementation((args: any) =>
        Promise.resolve({
          id: args.where.id,
          orderNumber: 'POS-20260822-8888',
          status: 'OPEN',
          totalAmount: 500000,
          paidAmount: 0,
        })
      )
      db.customerProfile.findFirst.mockResolvedValue({ id: 'cust_2' })
      db.offering.findMany.mockResolvedValue([{ id: 'off_dropin', name: 'Gói 5 Buổi', type: 'CREDIT_PACK', creditsPerPeriod: 5, prices: [{ amount: 500000, currency: 'VND' }] }])

      const result = await service.processPosCheckout(ctx, {
        customerId: 'cust_2',
        cartItems: [
          {
            itemId: 'off_dropin',
            itemType: 'OFFERING',
            quantity: 1,
            unitPrice: 500000,
          },
        ],
        paymentMethod: 'PAY_LATER',
        amountPaid: 0,
      })

      expect(result.success).toBe(true)
      expect(result.status).toBe('OPEN')
      expect(result.payment).toBeNull()
      expect(db.payment.create).not.toHaveBeenCalled()
      expect(db.entitlement.create).not.toHaveBeenCalled()
      expect(db.invoice.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'PENDING',
            amount: 500000,
          }),
        })
      )
    })
  })
})
