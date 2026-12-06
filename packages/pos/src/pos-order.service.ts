import crypto from 'node:crypto'
import { withTenantContext, Prisma, lockMemberInvoicePayments, type TenantPrismaClient } from '@stuvin/db'
import {
  type TenantContext,
  type CreatePosOrderInput,
  type CheckoutPosOrderInput,
  type RefundPosOrderInput,
  type VoidPosOrderInput,
  type ListPosOrdersFilter,
  type PosCheckoutPayload,
  type PosCheckoutResult,
  type PaymentProvider,
  PosNotFoundError,
  PosConcurrencyError,
  PosStatusError,
  PosDomainError,
  InsufficientStockError,
  GiftCardPolicyError,
} from './types.ts'
import { PosPolicies } from './policies.ts'

const POS_TRANSACTION_OPTIONS = { maxWait: 10000, timeout: 20000 } as const

function generatePosPaymentCode(): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
  let suffix = ''
  for (let index = 0; index < 10; index++) suffix += alphabet.charAt(crypto.randomInt(0, alphabet.length))
  return `STV${suffix}`
}

function addBillingInterval(start: Date, unit: 'DAY' | 'WEEK' | 'MONTH' | 'YEAR' | null, count: number | null): Date | null {
  if (!unit || !count || count <= 0) return null
  const end = new Date(start)
  if (unit === 'DAY' || unit === 'WEEK') {
    end.setUTCDate(end.getUTCDate() + count * (unit === 'WEEK' ? 7 : 1))
    return end
  }
  const originalDay = end.getUTCDate()
  end.setUTCDate(1)
  if (unit === 'MONTH') end.setUTCMonth(end.getUTCMonth() + count)
  else end.setUTCFullYear(end.getUTCFullYear() + count)
  const lastDay = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate()
  end.setUTCDate(Math.min(originalDay, lastDay))
  return end
}

function normalizeGiftCardCode(raw: string | undefined): string | null {
  if (!raw?.trim()) return null
  const supplied = raw.trim().toUpperCase()
  const code = supplied.startsWith('GC-') ? supplied : `GC-${supplied}`
  if (!/^GC-[A-Z0-9-]{3,47}$/.test(code)) {
    throw new PosDomainError('Gift card code must contain 3–47 letters, digits or hyphens', 'INVALID_GIFT_CARD_CODE', 400)
  }
  return code
}

export class PosOrderService {
  constructor(private readonly db: TenantPrismaClient) {}

  private async releaseInventoryReservations(
    tx: Parameters<Parameters<TenantPrismaClient['$transaction']>[0]>[0],
    organizationId: string,
    orderId: string,
    lines: Array<{ id: string; itemType: string; inventoryItemId: string | null; quantity: number; itemSnapshot: Prisma.JsonValue | null }>,
    performedBy: string | null,
  ) {
    for (const line of lines) {
      if (line.itemType !== 'RETAIL_PRODUCT' || !line.inventoryItemId) continue
      const snapshot = line.itemSnapshot && typeof line.itemSnapshot === 'object' && !Array.isArray(line.itemSnapshot)
        ? line.itemSnapshot as Record<string, unknown>
        : {}
      if (snapshot.inventoryReservation !== 'HELD') continue
      const item = await tx.inventoryItem.findFirst({ where: { id: line.inventoryItemId, organizationId } })
      if (!item) throw new PosNotFoundError('InventoryItem', line.inventoryItemId)
      const restored = await tx.inventoryItem.updateMany({
        where: { id: item.id, organizationId },
        data: { currentStock: { increment: line.quantity }, version: { increment: 1 } },
      })
      if (restored.count !== 1) throw new PosNotFoundError('InventoryItem', item.id)
      const available = await tx.inventoryItem.findFirst({ where: { id: item.id, organizationId }, select: { currentStock: true } })
      if (!available) throw new PosNotFoundError('InventoryItem', item.id)
      await tx.inventoryLedgerEntry.create({ data: {
        organizationId, inventoryItemId: item.id, movementType: 'RESERVATION_RELEASE',
        quantityChange: line.quantity, balanceAfter: available.currentStock, unitCost: item.costPrice,
        totalCost: Number(item.costPrice) * line.quantity, referenceType: 'POS_ORDER', referenceId: orderId,
        idempotencyKey: `pos_release_${line.id}`, performedBy,
      } })
      await tx.posOrderLine.update({ where: { id: line.id }, data: { itemSnapshot: { ...snapshot, inventoryReservation: 'RELEASED' } } })
    }
  }

  private generateOrderNumber(): string {
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '')
    const rand = crypto.randomInt(1000, 9999)
    return `POS-${today}-${rand}`
  }

  async createOrder(ctx: TenantContext, input: CreatePosOrderInput) {
    PosPolicies.assertCanWritePos(ctx)

    if (!input.lines || input.lines.length === 0) {
      throw new PosDomainError('POS order must contain at least one line item', 'EMPTY_ORDER_LINES', 400)
    }

    let subtotal = 0
    let discount = 0
    let tax = 0

    const processedLines = input.lines.map((line) => {
      if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0 || line.quantity > 1000) {
        throw new PosDomainError('Line item quantity must be greater than 0', 'INVALID_QUANTITY', 400)
      }
      if (!Number.isSafeInteger(line.unitPrice) || line.unitPrice < 0) {
        throw new PosDomainError('Line item unit price cannot be negative', 'INVALID_PRICE', 400)
      }

      if (line.discountAmount !== undefined && line.discountAmount < 0) {
        throw new PosDomainError('Line item discount cannot be negative', 'INVALID_DISCOUNT', 400)
      }
      if (line.taxAmount !== undefined && line.taxAmount < 0) {
        throw new PosDomainError('Line item tax cannot be negative', 'INVALID_TAX', 400)
      }
      if (line.discountAmount || line.taxAmount) {
        throw new PosDomainError('Legacy POS orders require server-managed discounts and tax', 'UNTRUSTED_CART_TERMS', 400)
      }

      const lineSubtotal = line.unitPrice * line.quantity
      const lineDiscount = line.discountAmount ?? 0
      const lineTax = line.taxAmount ?? 0
      const lineTotal = lineSubtotal - lineDiscount + lineTax

      if (lineTotal < 0) {
        throw new PosDomainError('Line item total cannot be negative', 'INVALID_LINE_TOTAL', 400)
      }

      subtotal += lineSubtotal
      discount += lineDiscount
      tax += lineTax

      return {
        offeringId: line.offeringId ?? null,
        inventoryItemId: line.inventoryItemId ?? null,
        giftCardId: line.giftCardId ?? null,
        itemType: line.itemType,
        itemName: line.itemName.trim(),
        sku: line.sku?.trim() ?? null,
        unitPrice: line.unitPrice,
        quantity: line.quantity,
        discountAmount: lineDiscount,
        taxAmount: lineTax,
        totalAmount: lineTotal,
        itemSnapshot: line.itemSnapshot ? JSON.parse(JSON.stringify(line.itemSnapshot)) : null,
      }
    })

    const total = subtotal - discount + tax
    if (!Number.isSafeInteger(subtotal) || !Number.isSafeInteger(total) || total < 0) {
      throw new PosDomainError('Order total cannot be negative', 'INVALID_ORDER_TOTAL', 400)
    }
    const orderNumber = this.generateOrderNumber()

    return await this.db.$transaction(async (tx) => {
      await (tx as unknown as { $executeRawUnsafe?: (query: string, ...values: unknown[]) => Promise<unknown> }).$executeRawUnsafe?.("SELECT set_config('app.current_organization_id', $1, true)", ctx.organizationId)
      if (input.currency && input.currency !== 'VND') {
        throw new PosDomainError('POS currently supports VND only', 'UNSUPPORTED_CURRENCY', 409)
      }
      if (input.customerId) {
        const customer = await tx.customerProfile.findFirst({ where: { id: input.customerId, organizationId: ctx.organizationId, deletedAt: null }, select: { id: true } })
        if (!customer) throw new PosNotFoundError('CustomerProfile', input.customerId)
      }
      for (const line of processedLines) {
        if (line.itemType === 'RETAIL_PRODUCT' && line.inventoryItemId && !line.giftCardId) {
          const item = await tx.inventoryItem.findFirst({ where: { id: line.inventoryItemId, organizationId: ctx.organizationId, status: 'ACTIVE', deletedAt: null } })
          if (!item) throw new PosNotFoundError('Active InventoryItem', line.inventoryItemId)
          if (input.locationId && item.locationId !== input.locationId) throw new PosDomainError('Product is not stocked at the selected location', 'WRONG_LOCATION', 409)
          if (Number(item.retailPrice) !== line.unitPrice) throw new PosDomainError('Product price changed; refresh the order', 'CATALOG_PRICE_CHANGED', 409)
          line.itemName = item.name
          line.sku = item.sku
        } else if (line.itemType === 'GIFT_CARD' && !line.inventoryItemId && !line.offeringId && !line.giftCardId) {
          if (line.quantity !== 1 || line.unitPrice <= 0 || line.unitPrice > 100_000_000) throw new PosDomainError('Invalid gift card face value', 'INVALID_GIFT_CARD_VALUE', 400)
        } else {
          throw new PosDomainError('Use the dedicated POS checkout for this item type', 'UNSUPPORTED_LEGACY_POS_ITEM', 409)
        }
      }
      // Check idempotency if key provided
      if (input.idempotencyKey) {
        const existing = await tx.posOrder.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include: { lines: true, payments: true },
        })
        if (existing) {
          return existing
        }
      }

      return await tx.posOrder.create({
        data: {
          organizationId: ctx.organizationId,
          orderNumber,
          status: 'OPEN',
          customerId: input.customerId ?? null,
          cashierUserId: ctx.userId,
          locationId: input.locationId ?? null,
          currency: input.currency ?? 'VND',
          subtotalAmount: subtotal,
          discountAmount: discount,
          taxAmount: tax,
          totalAmount: total,
          paidAmount: 0,
          refundedAmount: 0,
          notes: input.notes?.trim() ?? null,
          version: 1,
          idempotencyKey: input.idempotencyKey ?? null,
          lines: {
            create: processedLines.map((l) => ({
              ...l,
              organizationId: ctx.organizationId,
            })),
          },
        },
        include: {
          lines: true,
          customer: { select: { id: true, fullName: true, phone: true, email: true } },
          location: { select: { id: true, name: true } },
        },
      })
    }, POS_TRANSACTION_OPTIONS)
  }

  async getOrder(ctx: TenantContext, id: string) {
    PosPolicies.assertCanReadPos(ctx)

    return await withTenantContext(ctx.organizationId, async (tx) => {
      const order = await tx.posOrder.findFirst({
        where: { id, organizationId: ctx.organizationId, deletedAt: null },
        include: {
          lines: {
            include: {
              inventoryItem: { select: { id: true, sku: true, name: true, currentStock: true } },
              giftCard: { select: { id: true, code: true, currentBalance: true } },
            },
          },
          payments: true,
          customer: { select: { id: true, fullName: true, phone: true, email: true } },
          location: { select: { id: true, name: true } },
        },
      })
      if (!order) {
        throw new PosNotFoundError('PosOrder', id)
      }
      return order
    })
  }

  async listOrders(ctx: TenantContext, filter: ListPosOrdersFilter = {}) {
    PosPolicies.assertCanReadPos(ctx)

    return await withTenantContext(ctx.organizationId, async (tx) => {
      const where: Record<string, unknown> = {
        organizationId: ctx.organizationId,
        deletedAt: null,
      }

      if (filter.locationId) {
        where.locationId = filter.locationId
      }

      if (filter.customerId) {
        where.customerId = filter.customerId
      }

      if (filter.cashierUserId) {
        where.cashierUserId = filter.cashierUserId
      }

      if (filter.status) {
        where.status = Array.isArray(filter.status) ? { in: filter.status } : filter.status
      }

      if (filter.startDate || filter.endDate) {
        const createdAt: Record<string, Date> = {}
        if (filter.startDate) createdAt.gte = new Date(filter.startDate)
        if (filter.endDate) createdAt.lte = new Date(filter.endDate)
        where.createdAt = createdAt
      }

      return await tx.posOrder.findMany({
        where,
        include: {
          lines: true,
          payments: true,
          customer: { select: { id: true, fullName: true, phone: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: filter.limit ?? 50,
        skip: filter.offset ?? 0,
      })
    })
  }

  async checkoutOrder(ctx: TenantContext, input: CheckoutPosOrderInput) {
    PosPolicies.assertCanWritePos(ctx)

    if (!input.tenders || input.tenders.length === 0) {
      throw new PosDomainError('Checkout requires at least one payment tender', 'EMPTY_TENDERS', 400)
    }
    if (input.tenders.some((t) => t.provider !== 'CASH' && t.provider !== 'GIFT_CARD')) {
      throw new PosDomainError('This payment method has no verified settlement integration', 'UNVERIFIED_PAYMENT_METHOD', 409)
    }

    return await this.db.$transaction(async (tx) => {
      await (tx as unknown as { $executeRawUnsafe?: (query: string, ...values: unknown[]) => Promise<unknown> }).$executeRawUnsafe?.("SELECT set_config('app.current_organization_id', $1, true)", ctx.organizationId)
      // 1. Advisory transaction lock
      const lockKey = `org:${ctx.organizationId}:posorder:${input.orderId}`
      if ('$executeRaw' in tx && typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`
      }

      // 2. Fetch order with lines
      const order = await tx.posOrder.findFirst({
        where: { id: input.orderId, organizationId: ctx.organizationId, deletedAt: null },
        include: {
          lines: {
            include: { inventoryItem: true },
          },
          customer: true,
        },
      })
      if (!order) {
        throw new PosNotFoundError('PosOrder', input.orderId)
      }

      // Check idempotency if key provided
      if (input.idempotencyKey) {
        const existingEvent = await tx.outboxEvent.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
        })
        if (existingEvent) {
          const currentOrder = await tx.posOrder.findUnique({
            where: { id: input.orderId },
            include: {
              lines: true,
              payments: true,
              customer: { select: { id: true, fullName: true, phone: true } },
            },
          })
          if (currentOrder) return currentOrder
        }
      }

      if (order.status !== 'OPEN' && order.status !== 'DRAFT') {
        throw new PosStatusError(order.status, 'checkout')
      }

      if (order.version !== input.expectedVersion) {
        throw new PosConcurrencyError(`Version conflict for PosOrder "${order.id}". Expected ${input.expectedVersion}, found ${order.version}`)
      }

      let catalogTotal = 0
      for (const line of order.lines) {
        const quantity = line.quantity
        const unitPrice = Number(line.unitPrice)
        if (!Number.isSafeInteger(quantity) || quantity <= 0 || !Number.isSafeInteger(unitPrice) || Number(line.discountAmount ?? 0) !== 0 || Number(line.taxAmount ?? 0) !== 0) {
          throw new PosDomainError('Order contains unsupported client-managed terms', 'UNTRUSTED_CART_TERMS', 409)
        }
        if (line.itemType === 'RETAIL_PRODUCT' && line.inventoryItemId) {
          const item = await tx.inventoryItem.findFirst({ where: { id: line.inventoryItemId, organizationId: ctx.organizationId, status: 'ACTIVE', deletedAt: null } })
          if (!item) throw new PosNotFoundError('Active InventoryItem', line.inventoryItemId)
          if (order.locationId && item.locationId !== order.locationId) throw new PosDomainError('Product is not stocked at the selected location', 'WRONG_LOCATION', 409)
          if (Number(item.retailPrice) !== unitPrice) throw new PosDomainError('Product price changed; refresh the order', 'CATALOG_PRICE_CHANGED', 409)
        } else if (line.itemType === 'GIFT_CARD' && !line.inventoryItemId && !line.offeringId && !line.giftCardId) {
          if (quantity !== 1 || unitPrice <= 0 || unitPrice > 100_000_000) throw new PosDomainError('Invalid gift card face value', 'INVALID_GIFT_CARD_VALUE', 409)
        } else {
          throw new PosDomainError('Order contains an unsupported item', 'UNSUPPORTED_LEGACY_POS_ITEM', 409)
        }
        catalogTotal += unitPrice * quantity
      }
      if (!Number.isSafeInteger(catalogTotal) || catalogTotal !== Number(order.totalAmount)) {
        throw new PosDomainError('Order total does not match the catalog', 'CATALOG_PRICE_CHANGED', 409)
      }

      const totalAmount = Number(order.totalAmount)
      const totalTendered = input.tenders.reduce((acc, t) => acc + t.amount, 0)

      if (input.tenders.some((t) => !Number.isSafeInteger(t.amount) || t.amount <= 0) || !Number.isSafeInteger(totalTendered)) {
        throw new PosDomainError('Invalid tender amount', 'INVALID_TENDER_AMOUNT', 400)
      }

      if (totalTendered < totalAmount) {
        throw new PosDomainError(`Tender amount ${totalTendered} is less than order total ${totalAmount}`, 'UNDERPAID_ORDER', 400)
      }
      if (totalTendered > totalAmount) throw new PosDomainError('Tender amount exceeds order total', 'OVERPAID_ORDER', 400)

      // 3. V1 Gift Card Policy Check: Cannot buy a gift card using a gift card
      const containsGiftCardLine = order.lines.some((l) => l.itemType === 'GIFT_CARD')
      const usesGiftCardTender = input.tenders.some((t) => t.provider === 'GIFT_CARD')
      if (containsGiftCardLine && usesGiftCardTender) {
        throw new GiftCardPolicyError('Using a gift card to purchase another gift card is prohibited in V1')
      }

      // The verified order is the obligation; tenders and its paid status commit together.
      const completedAt = new Date()
      const invoice = await tx.invoice.create({ data: {
        organizationId: ctx.organizationId, customerProfileId: order.customerId,
        sourceType: 'POS_CHECKOUT', sourceId: order.id, sourceKey: `pos:${order.id}`,
        amount: order.totalAmount, currency: order.currency, description: `POS Checkout Order ${order.orderNumber}`,
        pricingSourceType: 'POS_CHECKOUT', pricingSourceId: order.id, status: 'PENDING',
        paymentCode: generatePosPaymentCode(), issuedAt: completedAt,
        discountAmount: order.discountAmount,
      } })

      // 4. Process Tenders & Create Payments
      const paymentRecords = []
      for (const tender of input.tenders) {
        if (tender.amount <= 0) {
          throw new PosDomainError('Tender amount must be greater than 0', 'INVALID_TENDER_AMOUNT', 400)
        }

        if (tender.provider === 'GIFT_CARD') {
          if (!tender.giftCardCode) {
            throw new PosDomainError('Gift card code required for GIFT_CARD tender', 'MISSING_GIFT_CARD_CODE', 400)
          }

          // Lock and redeem gift card
          const card = await tx.giftCard.findUnique({
            where: {
              organizationId_code: {
                organizationId: ctx.organizationId,
                code: tender.giftCardCode.trim().toUpperCase(),
              },
            },
          })
          if (!card || card.deletedAt) {
            throw new PosNotFoundError('GiftCard', tender.giftCardCode)
          }

          const cardLockKey = `org:${ctx.organizationId}:giftcard:${card.id}`
          if ('$executeRaw' in tx && typeof tx.$executeRaw === 'function') {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${cardLockKey}))`
          }

          const lockedCard = await tx.giftCard.findUniqueOrThrow({ where: { id: card.id } })
          if (lockedCard.status !== 'ACTIVE') {
            throw new PosDomainError(`Gift card "${lockedCard.code}" is not active (status: ${lockedCard.status})`, 'GIFT_CARD_INACTIVE', 400)
          }
          if (lockedCard.expiresAt && lockedCard.expiresAt <= new Date()) {
            throw new PosDomainError(`Gift card "${lockedCard.code}" has expired`, 'GIFT_CARD_EXPIRED', 400)
          }

          const currentBal = Number(lockedCard.currentBalance)
          if (currentBal < tender.amount) {
            throw new PosDomainError(`Insufficient gift card balance for "${lockedCard.code}". Available: ${currentBal}, Tender: ${tender.amount}`, 'INSUFFICIENT_GIFT_CARD_BALANCE', 400)
          }

          const newBal = currentBal - tender.amount
          await tx.giftCardLedgerEntry.create({
            data: {
              organizationId: ctx.organizationId,
              giftCardId: lockedCard.id,
              movementType: 'REDEMPTION',
              amountChange: -tender.amount,
              balanceAfter: newBal,
              referenceType: 'POS_ORDER',
              referenceId: order.id,
              notes: `Payment for order ${order.orderNumber}`,
              performedBy: ctx.userId,
            },
          })

          await tx.giftCard.update({
            where: { id: lockedCard.id },
            data: {
              currentBalance: newBal,
              status: newBal === 0 ? 'REDEEMED' : 'ACTIVE',
              version: { increment: 1 },
            },
          })
        }

        const extTxId = `pos_${order.id}_${crypto.randomUUID().slice(0, 8)}`
        const payment = await tx.payment.create({
          data: {
            organizationId: ctx.organizationId,
            posOrderId: order.id,
            invoiceId: invoice.id,
            amount: tender.amount,
            provider: tender.provider,
            externalTransactionId: extTxId,
            providerReferenceCode: tender.referenceCode ?? null,
            status: 'COMPLETED',
            receivedAt: new Date(),
            metadata: {
              orderNumber: order.orderNumber,
              notes: tender.notes ?? null,
            },
          },
        })
        paymentRecords.push(payment)
      }

      // 5. Deduct Inventory for Physical Products
      for (const line of order.lines) {
        if (line.inventoryItemId) {
          const invLockKey = `org:${ctx.organizationId}:inventory:${line.inventoryItemId}`
          if ('$executeRaw' in tx && typeof tx.$executeRaw === 'function') {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${invLockKey}))`
          }

          const item = await tx.inventoryItem.findUniqueOrThrow({ where: { id: line.inventoryItemId } })
          if (item.status !== 'ACTIVE') {
            throw new PosDomainError(`Cannot sell archived inventory item "${item.name}"`, 'ITEM_ARCHIVED', 400)
          }

          if (item.currentStock < line.quantity && !item.allowBackorder) {
            throw new InsufficientStockError(item.sku, line.quantity, item.currentStock)
          }

          const newStock = item.currentStock - line.quantity
          await tx.inventoryLedgerEntry.create({
            data: {
              organizationId: ctx.organizationId,
              inventoryItemId: item.id,
              movementType: 'SALE',
              quantityChange: -line.quantity,
              balanceAfter: newStock,
              unitCost: item.costPrice,
              totalCost: Number(item.costPrice) * line.quantity,
              referenceType: 'POS_ORDER',
              referenceId: order.id,
              performedBy: ctx.userId,
            },
          })

          await tx.inventoryItem.update({
            where: { id: item.id },
            data: {
              currentStock: newStock,
              version: { increment: 1 },
            },
          })
        }

        // 6. Provision Gift Card for GIFT_CARD lines
        if (line.itemType === 'GIFT_CARD') {
          const cardValue = Number(line.unitPrice) * line.quantity
          const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
          let gcCode = 'GC-'
          for (let i = 0; i < 12; i++) {
            if (i > 0 && i % 4 === 0) gcCode += '-'
            gcCode += chars.charAt(crypto.randomInt(0, chars.length))
          }
          const codeHash = crypto.createHash('sha256').update(gcCode).digest('hex')

          const newCard = await tx.giftCard.create({
            data: {
              organizationId: ctx.organizationId,
              code: gcCode,
              codeHash,
              initialBalance: cardValue,
              currentBalance: cardValue,
              currency: order.currency,
              status: 'ACTIVE',
              recipientName: order.customer?.fullName ?? null,
              recipientEmail: order.customer?.email ?? null,
              purchaserCustomerId: order.customerId ?? null,
              activatedAt: new Date(),
              version: 1,
            },
          })

          await tx.giftCardLedgerEntry.create({
            data: {
              organizationId: ctx.organizationId,
              giftCardId: newCard.id,
              movementType: 'ACTIVATION',
              amountChange: cardValue,
              balanceAfter: cardValue,
              referenceType: 'POS_ORDER',
              referenceId: order.id,
              notes: `Issued via POS order ${order.orderNumber}`,
              performedBy: ctx.userId,
            },
          })

          await tx.posOrderLine.update({
            where: { id: line.id },
            data: { giftCardId: newCard.id },
          })
        }
      }

      await tx.invoice.update({ where: { id: invoice.id }, data: { status: 'PAID', paidAt: completedAt } })

      // 7. Create receipt snapshot
      const receiptSnapshot = {
        orderNumber: order.orderNumber,
        completedAt: completedAt.toISOString(),
        customer: order.customer ? { id: order.customer.id, name: order.customer.fullName, phone: order.customer.phone } : null,
        cashierUserId: ctx.userId,
        items: order.lines.map((l) => ({
          itemName: l.itemName,
          sku: l.sku,
          quantity: l.quantity,
          unitPrice: Number(l.unitPrice),
          totalAmount: Number(l.totalAmount),
        })),
        totals: {
          subtotal: Number(order.subtotalAmount),
          discount: Number(order.discountAmount),
          tax: Number(order.taxAmount),
          total: Number(order.totalAmount),
          paid: totalTendered,
        },
        payments: paymentRecords.map((p) => ({
          id: p.id,
          provider: p.provider,
          amount: Number(p.amount),
        })),
      }

      // 8. Update Order
      const updatedOrder = await tx.posOrder.update({
        where: { id: order.id },
        data: {
          status: 'COMPLETED',
          paidAmount: totalTendered,
          completedAt,
          receiptSnapshot,
          version: { increment: 1 },
        },
        include: {
          lines: true,
          payments: true,
          customer: true,
        },
      })

      // 9. Outbox event
      await tx.outboxEvent.create({
        data: {
          organizationId: ctx.organizationId,
          eventType: 'pos.order.completed',
          idempotencyKey: input.idempotencyKey ?? `pos_evt_${updatedOrder.id}_${updatedOrder.version}_${Date.now()}`,
          payload: {
            orderId: updatedOrder.id,
            orderNumber: updatedOrder.orderNumber,
            totalAmount: Number(updatedOrder.totalAmount),
            paidAmount: Number(updatedOrder.paidAmount),
            completedAt: updatedOrder.completedAt?.toISOString(),
          },
        },
      })

      return updatedOrder
    }, POS_TRANSACTION_OPTIONS)
  }

  async refundOrder(ctx: TenantContext, input: RefundPosOrderInput) {
    PosPolicies.assertCanRefundPos(ctx)

    if (!input.refundLines || input.refundLines.length === 0) {
      throw new PosDomainError('Refund requires at least one line item', 'EMPTY_REFUND_LINES', 400)
    }
    if (new Set(input.refundLines.map((line) => line.orderLineId)).size !== input.refundLines.length) {
      throw new PosDomainError('An order line can be refunded only once per request', 'DUPLICATE_REFUND_LINE', 400)
    }
    if (!input.refundTenders?.length || input.refundTenders.some((tender) => tender.provider !== 'CASH' || !Number.isSafeInteger(tender.amount) || tender.amount <= 0)) {
      throw new PosDomainError('Only cashier-attested cash refunds are available', 'UNVERIFIED_REFUND_METHOD', 409)
    }

    return await this.db.$transaction(async (tx) => {
      await (tx as unknown as { $executeRawUnsafe?: (query: string, ...values: unknown[]) => Promise<unknown> }).$executeRawUnsafe?.("SELECT set_config('app.current_organization_id', $1, true)", ctx.organizationId)
      const lockKey = `org:${ctx.organizationId}:posorder:${input.orderId}`
      if ('$executeRaw' in tx && typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`
      }

      const order = await tx.posOrder.findFirst({
        where: { id: input.orderId, organizationId: ctx.organizationId, deletedAt: null },
        include: {
          lines: { include: { inventoryItem: true } },
          payments: true,
        },
      })
      if (!order) {
        throw new PosNotFoundError('PosOrder', input.orderId)
      }

      // Check idempotency if key provided
      if (input.idempotencyKey) {
        const existingEvent = await tx.outboxEvent.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
        })
        if (existingEvent) {
          const currentOrder = await tx.posOrder.findUnique({
            where: { id: input.orderId },
            include: {
              lines: true,
              payments: true,
              customer: { select: { id: true, fullName: true, phone: true } },
            },
          })
          if (currentOrder) return currentOrder
        }
      }

      if (order.status !== 'COMPLETED' && order.status !== 'PARTIALLY_REFUNDED') {
        throw new PosStatusError(order.status, 'refund')
      }

      if (order.version !== input.expectedVersion) {
        throw new PosConcurrencyError(`Version conflict for PosOrder "${order.id}". Expected ${input.expectedVersion}, found ${order.version}`)
      }

      if (Number(order.refundedAmount) > 0 && order.lines.some((line) => {
        const snapshot = line.itemSnapshot
        return !snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)
          || !Number.isSafeInteger((snapshot as Record<string, unknown>).refundedQuantity)
      })) {
        throw new PosDomainError('Reconcile historical line refunds before another refund', 'REFUND_HISTORY_UNVERIFIED', 409)
      }

      const invoice = await tx.invoice.findFirst({
        where: { organizationId: ctx.organizationId, sourceType: 'POS_CHECKOUT', sourceId: order.id },
      })
      if (!invoice || !await lockMemberInvoicePayments(tx, ctx.organizationId, invoice.id)) {
        throw new PosDomainError('Reconcile the order invoice before recording a refund', 'REFUND_INVOICE_REQUIRED', 409)
      }
      const pricedLines = [...order.lines].sort((a, b) => a.id.localeCompare(b.id))
      const grossTotal = pricedLines.reduce((sum, line) => sum + Number(line.totalAmount), 0)
      if (!Number.isSafeInteger(grossTotal) || grossTotal <= 0 || Number(order.totalAmount) < 0) {
        throw new PosDomainError('POS order has invalid financial totals', 'INVALID_ORDER_TOTAL', 409)
      }
      const lineNetAmounts = new Map<string, number>()
      let allocated = 0
      pricedLines.forEach((line, index) => {
        const net = index === pricedLines.length - 1
          ? Number(order.totalAmount) - allocated
          : Math.floor(Number(order.totalAmount) * Number(line.totalAmount) / grossTotal)
        lineNetAmounts.set(line.id, net)
        allocated += net
      })

      let totalRefundAmount = 0
      for (const refLine of input.refundLines) {
        if (!Number.isSafeInteger(refLine.quantity) || refLine.quantity <= 0) {
          throw new PosDomainError('Refund quantity must be positive', 'INVALID_REFUND_QUANTITY', 400)
        }
        const line = order.lines.find((l) => l.id === refLine.orderLineId)
        if (!line) {
          throw new PosNotFoundError('PosOrderLine', refLine.orderLineId)
        }
        if (refLine.quantity > line.quantity) {
          throw new PosDomainError(`Refund quantity ${refLine.quantity} exceeds purchased quantity ${line.quantity}`, 'REFUND_QUANTITY_EXCEEDED', 400)
        }

        const snapshot = line.itemSnapshot && typeof line.itemSnapshot === 'object' && !Array.isArray(line.itemSnapshot)
          ? line.itemSnapshot as Record<string, unknown>
          : {}
        const alreadyRefunded = Number(snapshot.refundedQuantity ?? 0)
        if (!Number.isSafeInteger(alreadyRefunded) || alreadyRefunded < 0 || alreadyRefunded + refLine.quantity > line.quantity) {
          throw new PosDomainError('Refund quantity exceeds unrefunded units', 'REFUND_QUANTITY_EXCEEDED', 409)
        }
        const lineNet = lineNetAmounts.get(line.id) ?? 0
        const lineRefund = Math.floor(lineNet * (alreadyRefunded + refLine.quantity) / line.quantity)
          - Math.floor(lineNet * alreadyRefunded / line.quantity)
        totalRefundAmount += lineRefund

        if (line.itemType === 'MEMBERSHIP' || line.itemType === 'CREDIT_PACK') {
          if (!invoice || !line.offeringId) throw new PosDomainError('Entitlement refund has no invoice or offering', 'INVALID_REFUND_LINE', 409)
          const entitlements = await tx.entitlement.findMany({
            where: { organizationId: ctx.organizationId, invoiceId: invoice.id, offeringId: line.offeringId, status: 'ACTIVE', deletedAt: null },
            orderBy: { createdAt: 'asc' },
          })
          const revocable = entitlements.filter((entitlement) => entitlement.remainingCredits === entitlement.initialCredits)
          if (revocable.length < refLine.quantity) throw new PosDomainError('Entitlement has been used or is unavailable for refund', 'ENTITLEMENT_ALREADY_USED', 409)
          let revoked = 0
          for (const entitlement of revocable) {
            const activeBookings = await tx.enrollment.count({ where: {
              organizationId: ctx.organizationId, entitlementId: entitlement.id, deletedAt: null,
              status: { notIn: ['CANCELLED', 'CANCELLED_EARLY', 'CANCELLED_BY_STUDIO'] },
            } })
            if (activeBookings > 0) continue
            await tx.entitlement.update({ where: { id: entitlement.id }, data: { status: 'REVOKED', remainingCredits: 0, version: { increment: 1 } } })
            if (entitlement.remainingCredits && entitlement.remainingCredits > 0) {
              await tx.creditLedgerEntry.create({ data: {
                organizationId: ctx.organizationId, customerId: entitlement.customerId, entitlementId: entitlement.id,
                type: 'CREDIT_FORFEITED', amount: -entitlement.remainingCredits, balanceAfter: 0,
                sourceType: 'POS_REFUND', sourceId: order.id,
                idempotencyKey: `cle_pos_ref_${order.id}_${order.version}_${entitlement.id}`,
              } })
            }
            revoked += 1
            if (revoked === refLine.quantity) break
          }
          if (revoked < refLine.quantity) throw new PosDomainError('Entitlement has linked bookings or used credits', 'ENTITLEMENT_ALREADY_USED', 409)
        } else if (line.itemType === 'GIFT_CARD') {
          if (!line.giftCardId || line.quantity !== 1) throw new PosDomainError('Gift card refund has no issued card', 'INVALID_REFUND_LINE', 409)
          const card = await tx.giftCard.findFirst({ where: { id: line.giftCardId, organizationId: ctx.organizationId, deletedAt: null } })
          if (!card || card.status !== 'ACTIVE' || !card.currentBalance.equals(card.initialBalance)) {
            throw new PosDomainError('Gift card has been used or is unavailable for refund', 'GIFT_CARD_ALREADY_USED', 409)
          }
          await tx.giftCard.update({ where: { id: card.id }, data: { currentBalance: 0, status: 'DISABLED', disabledAt: new Date(), disableReason: 'POS refund', version: { increment: 1 } } })
          await tx.giftCardLedgerEntry.create({ data: {
            organizationId: ctx.organizationId, giftCardId: card.id, movementType: 'ADJUSTMENT',
            amountChange: card.currentBalance.neg(), balanceAfter: 0, referenceType: 'POS_REFUND',
            referenceId: order.id, performedBy: ctx.userId,
          } })
        } else if (line.itemType !== 'RETAIL_PRODUCT') {
          throw new PosDomainError('Unsupported POS refund item', 'INVALID_REFUND_LINE', 409)
        }
        if (refLine.restockToInventory && !line.inventoryItemId) {
          throw new PosDomainError('Cannot restock a POS line without an inventory item', 'INVALID_REFUND_LINE', 409)
        }

        // Restock inventory if requested
        if (refLine.restockToInventory && line.inventoryItemId) {
          const invLockKey = `org:${ctx.organizationId}:inventory:${line.inventoryItemId}`
          if ('$executeRaw' in tx && typeof tx.$executeRaw === 'function') {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${invLockKey}))`
          }

          const item = await tx.inventoryItem.findUniqueOrThrow({ where: { id: line.inventoryItemId } })
          const newStock = item.currentStock + refLine.quantity

          await tx.inventoryLedgerEntry.create({
            data: {
              organizationId: ctx.organizationId,
              inventoryItemId: item.id,
              movementType: 'REFUND_RESTOCK',
              quantityChange: refLine.quantity,
              balanceAfter: newStock,
              unitCost: item.costPrice,
              totalCost: Number(item.costPrice) * refLine.quantity,
              referenceType: 'POS_REFUND',
              referenceId: order.id,
              performedBy: ctx.userId,
            },
          })

          await tx.inventoryItem.update({
            where: { id: item.id },
            data: {
              currentStock: newStock,
              version: { increment: 1 },
            },
          })
        }
        await tx.posOrderLine.update({
          where: { id: line.id },
          data: { itemSnapshot: { ...snapshot, refundedQuantity: alreadyRefunded + refLine.quantity } },
        })
      }

      const tenderRefundAmount = input.refundTenders.reduce((sum, tender) => sum + tender.amount, 0)
      if (!Number.isSafeInteger(totalRefundAmount) || tenderRefundAmount !== totalRefundAmount) {
        throw new PosDomainError('Refund payment must match returned line value', 'REFUND_AMOUNT_MISMATCH', 409)
      }
      if (totalRefundAmount <= 0 || Number(order.refundedAmount) + totalRefundAmount > Number(order.paidAmount)) {
        throw new PosDomainError('Refund exceeds the captured order amount', 'REFUND_EXCEEDS_PAID', 409)
      }

      const capturedPayments = await tx.payment.findMany({
        where: {
          organizationId: ctx.organizationId,
          amount: { gt: 0 },
          status: 'COMPLETED',
          OR: [
            { posOrderId: order.id },
            ...(invoice ? [{ invoiceId: invoice.id }] : []),
          ],
        },
        orderBy: { receivedAt: 'asc' },
      })
      const recordedRefunds: Array<{ id: string; paymentId: string; amount: Prisma.Decimal; recognizedAt: Date }> = []
      let remainingToAllocate = totalRefundAmount
      for (const payment of capturedPayments) {
        if (remainingToAllocate === 0) break
        await tx.$queryRaw`SELECT id FROM payments WHERE id = ${payment.id} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`
        const priorRefunds = await tx.refund.findMany({
          where: { organizationId: ctx.organizationId, paymentId: payment.id, status: { in: ['REQUESTED', 'PROCESSING', 'SUCCEEDED'] } },
          select: { amount: true },
        })
        const reserved = priorRefunds.reduce((sum, refund) => sum + Number(refund.amount), 0)
        const available = Number(payment.amount) - reserved
        if (!Number.isSafeInteger(available) || available <= 0) continue
        const amount = Math.min(available, remainingToAllocate)
        const recordedRefund = await tx.refund.create({ data: {
          organizationId: ctx.organizationId, paymentId: payment.id, amount, currency: order.currency,
          status: 'SUCCEEDED', reason: input.reason, requestedBy: ctx.userId, approvedBy: ctx.userId,
          provider: 'CASH', idempotencyKey: `pos_ref_${order.id}_${order.version}_${payment.id}`,
          metadata: { orderId: order.id, refundLines: input.refundLines.map((line) => ({ orderLineId: line.orderLineId, quantity: line.quantity })) },
        } })
        if (!recordedRefund.recognizedAt || recordedRefund.recognitionSource !== 'RECORDED_TRANSACTION') {
          throw new PosDomainError('Refund recognition schema is not ready', 'REFUND_RECOGNITION_SCHEMA_REQUIRED', 503)
        }
        recordedRefunds.push({ id: recordedRefund.id, paymentId: payment.id, amount: recordedRefund.amount, recognizedAt: recordedRefund.recognizedAt })
        remainingToAllocate -= amount
      }
      if (remainingToAllocate !== 0) {
        throw new PosDomainError('Captured payments cannot cover this refund', 'REFUND_EXCEEDS_PAYMENT', 409)
      }

      // Preserve the legacy cash movement with an exact canonical receipt binding.
      for (const refund of recordedRefunds) {
        await tx.payment.create({ data: {
          organizationId: ctx.organizationId, posOrderId: order.id, invoiceId: invoice.id,
          amount: refund.amount.neg(), provider: 'CASH', externalTransactionId: `pos-refund:${refund.id}`,
          status: 'REFUNDED', receivedAt: refund.recognizedAt,
          metadata: {
            refundId: refund.id, originalPaymentId: refund.paymentId, currency: order.currency,
            orderId: order.id, reason: input.reason, orderNumber: order.orderNumber,
            refundLines: input.refundLines.map(line => ({ orderLineId: line.orderLineId, quantity: line.quantity })),
          },
        } })
      }

      const newRefundedAmount = Number(order.refundedAmount) + totalRefundAmount
      if (newRefundedAmount > Number(order.totalAmount)) {
        throw new PosDomainError(`Cumulative refund amount ${newRefundedAmount} exceeds order total amount ${order.totalAmount}`, 'REFUND_EXCEEDS_TOTAL', 400)
      }
      const isFullRefund = newRefundedAmount >= Number(order.totalAmount)
      const newStatus = isFullRefund ? 'REFUNDED' : 'PARTIALLY_REFUNDED'

      if (isFullRefund && invoice?.status === 'PAID') {
        await tx.invoice.update({ where: { id: invoice.id }, data: { status: 'REFUNDED' } })
      }

      const updatedOrder = await tx.posOrder.update({
        where: { id: order.id },
        data: {
          refundedAmount: newRefundedAmount,
          status: newStatus,
          version: { increment: 1 },
        },
        include: {
          lines: true,
          payments: true,
        },
      })

      await tx.outboxEvent.create({
        data: {
          organizationId: ctx.organizationId,
          eventType: 'pos.order.refunded',
          idempotencyKey: input.idempotencyKey ?? `pos_ref_evt_${updatedOrder.id}_${updatedOrder.version}_${Date.now()}`,
          payload: {
            orderId: updatedOrder.id,
            orderNumber: updatedOrder.orderNumber,
            refundedAmount: newRefundedAmount,
            refundLines: input.refundLines.map((line) => ({ orderLineId: line.orderLineId, quantity: line.quantity })),
            status: newStatus,
            reason: input.reason,
          },
        },
      })

      return updatedOrder
    }, POS_TRANSACTION_OPTIONS)
  }

  async voidOrder(ctx: TenantContext, input: VoidPosOrderInput) {
    PosPolicies.assertCanWritePos(ctx)

    return await this.db.$transaction(async (tx) => {
      await (tx as unknown as { $executeRawUnsafe?: (query: string, ...values: unknown[]) => Promise<unknown> }).$executeRawUnsafe?.("SELECT set_config('app.current_organization_id', $1, true)", ctx.organizationId)
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM pos_orders WHERE id = ${input.orderId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE
      `
      if (locked.length !== 1) throw new PosNotFoundError('PosOrder', input.orderId)
      const order = await tx.posOrder.findFirst({
        where: { id: input.orderId, organizationId: ctx.organizationId, deletedAt: null },
        include: { lines: true },
      })
      if (!order) {
        throw new PosNotFoundError('PosOrder', input.orderId)
      }

      if (order.status !== 'DRAFT' && order.status !== 'OPEN') {
        throw new PosStatusError(order.status, 'void')
      }

      if (order.version !== input.expectedVersion) {
        throw new PosConcurrencyError(`Version conflict for PosOrder "${order.id}". Expected ${input.expectedVersion}, found ${order.version}`)
      }

      const invoice = await tx.invoice.findFirst({
        where: { organizationId: ctx.organizationId, sourceType: 'POS_CHECKOUT', sourceId: order.id },
      })
      if (invoice) {
        const lockedInvoice = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM invoices WHERE id = ${invoice.id} AND "organizationId" = ${ctx.organizationId} FOR UPDATE
        `
        if (lockedInvoice.length !== 1) throw new PosNotFoundError('Invoice', invoice.id)
        const pending = await tx.invoice.findFirst({ where: { id: invoice.id, organizationId: ctx.organizationId, status: 'PENDING' } })
        if (!pending) throw new PosDomainError('Paid or cancelled POS invoices cannot be voided', 'POS_INVOICE_NOT_PENDING', 409)
        const [transfers, payments] = await Promise.all([
          tx.paymentTransaction.count({ where: { organizationId: ctx.organizationId, invoiceId: invoice.id } }),
          tx.payment.count({ where: { organizationId: ctx.organizationId, invoiceId: invoice.id } }),
        ])
        if (transfers > 0 || payments > 0) throw new PosDomainError('POS order has recorded payment evidence', 'POS_PAYMENT_RECORDED', 409)
        await tx.invoice.update({ where: { id: invoice.id }, data: { status: 'CANCELLED' } })
        if (invoice.discountId) {
          await tx.discount.updateMany({
            where: { id: invoice.discountId, organizationId: ctx.organizationId, uses: { gt: 0 } },
            data: { uses: { decrement: 1 }, version: { increment: 1 } },
          })
        }
      }
      await this.releaseInventoryReservations(tx, ctx.organizationId, order.id, order.lines, ctx.userId)

      return await tx.posOrder.update({
        where: { id: order.id },
        data: {
          status: 'VOIDED',
          voidedAt: new Date(),
          voidReason: input.reason.trim(),
          version: { increment: 1 },
        },
      })
    }, POS_TRANSACTION_OPTIONS)
  }

  /** Return held stock only after an unpaid POS invoice reaches its due date. */
  async expirePendingOrder(organizationId: string, orderId: string, now = new Date()): Promise<boolean> {
    return this.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", organizationId)
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM pos_orders WHERE id = ${orderId} AND "organizationId" = ${organizationId} FOR UPDATE
      `
      if (locked.length !== 1) return false
      const order = await tx.posOrder.findFirst({ where: { id: orderId, organizationId, status: 'OPEN' }, include: { lines: true } })
      if (!order) return false
      const invoice = await tx.invoice.findFirst({
        where: { organizationId, sourceType: 'POS_CHECKOUT', sourceId: orderId, status: 'PENDING', dueAt: { lte: now } },
      })
      if (!invoice) return false
      const lockedInvoice = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM invoices WHERE id = ${invoice.id} AND "organizationId" = ${organizationId} AND status = 'PENDING' FOR UPDATE
      `
      if (lockedInvoice.length !== 1) return false
      const [transfers, payments] = await Promise.all([
        tx.paymentTransaction.count({ where: { organizationId, invoiceId: invoice.id } }),
        tx.payment.count({ where: { organizationId, invoiceId: invoice.id } }),
      ])
      if (transfers > 0 || payments > 0) return false
      const cancelled = await tx.invoice.updateMany({
        where: { id: invoice.id, organizationId, status: 'PENDING', dueAt: { lte: now } },
        data: { status: 'CANCELLED' },
      })
      if (cancelled.count !== 1) return false
      await this.releaseInventoryReservations(tx, organizationId, order.id, order.lines, order.cashierUserId)
      if (invoice.discountId) {
        await tx.discount.updateMany({
          where: { id: invoice.discountId, organizationId, uses: { gt: 0 } },
          data: { uses: { decrement: 1 }, version: { increment: 1 } },
        })
      }
      await tx.posOrder.update({
        where: { id: order.id },
        data: { status: 'VOIDED', voidedAt: now, voidReason: 'Unpaid POS invoice expired', version: { increment: 1 } },
      })
      return true
    }, POS_TRANSACTION_OPTIONS)
  }

  /**
   * processPosCheckout — POS Checkout Engine theo chuẩn STUVIN
   *
   * Quy trình 1 Transaction duy nhất:
   * 1. Tính toán Toán học: subTotal, discountAmount, finalTotal, amountPaid, changeDue.
   * 2. Tạo PosOrder và chi tiết PosOrderLine.
   * 3. Tạo Hóa Đơn (Invoice) với trạng thái tương ứng (PAID nếu amountPaid == finalTotal, PENDING nếu PAY_LATER).
   * 4. Ghi nhận Thanh Toán (Payment) liên kết với Invoice và PosOrder (nếu amountPaid > 0).
   * 5. Cấp phát Dịch vụ (Provisioning):
   *    - PRODUCT: Trừ kho trong InventoryItem và tạo InventoryLedgerEntry.
   *    - OFFERING: Tạo Entitlement cho khách hàng (số buổi, hạn sử dụng) và tạo CreditLedgerEntry (CREDIT_GRANTED).
   *    - GIFT_CARD: Kích hoạt GiftCard và tạo GiftCardLedgerEntry.
   */
  async processPosCheckout(
    ctx: TenantContext,
    payload: PosCheckoutPayload,
  ): Promise<PosCheckoutResult> {
    if (!ctx || typeof ctx !== 'object' || typeof ctx.organizationId !== 'string' || typeof ctx.userId !== 'string') {
      throw new PosDomainError('Authenticated tenant context is required', 'TENANT_CONTEXT_REQUIRED', 401)
    }
    PosPolicies.assertCanWritePos(ctx)

    if (!payload.cartItems || payload.cartItems.length === 0) {
      throw new PosDomainError('Cart cannot be empty for POS checkout', 'EMPTY_CART', 400)
    }
    if (payload.currency && payload.currency !== 'VND') {
      throw new PosDomainError('POS currently supports VND only', 'UNSUPPORTED_CURRENCY', 409)
    }

    const requestFingerprint = crypto.createHash('sha256').update(JSON.stringify({
      customerId: payload.customerId?.trim() || null,
      cartItems: payload.cartItems.map((item) => ({ itemId: item.itemId, itemType: item.itemType, quantity: item.quantity, unitPrice: item.unitPrice, giftCardCode: item.giftCardCode?.trim().toUpperCase() || null, giftCardExpiresAt: item.giftCardExpiresAt ?? null })),
      discountCode: payload.discountCode?.trim().toUpperCase() || null,
      discountAmount: payload.discountAmount ?? 0,
      paymentMethod: payload.paymentMethod,
      amountPaid: payload.amountPaid ?? 0,
      locationId: payload.locationId ?? null,
      currency: payload.currency ?? 'VND',
    })).digest('hex')
    const scopedIdempotencyKey = payload.idempotencyKey
      ? crypto.createHash('sha256').update(`${ctx.organizationId}:${payload.idempotencyKey}`).digest('hex')
      : null

    return await this.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", ctx.organizationId)
      // 2. Check Idempotency if provided
      if (scopedIdempotencyKey) {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${ctx.organizationId}), hashtext(${scopedIdempotencyKey}))::text AS locked`
        const existing = await tx.posOrder.findUnique({
          where: { idempotencyKey: scopedIdempotencyKey },
          include: { lines: true, payments: true },
        })
        if (existing) {
          const snapshot = existing.receiptSnapshot
          const storedFingerprint = snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot)
            ? (snapshot as Record<string, unknown>).requestFingerprint
            : null
          if (existing.organizationId !== ctx.organizationId || storedFingerprint !== requestFingerprint) {
            throw new PosConcurrencyError('Idempotency key belongs to a different checkout request')
          }
          const inv = await tx.invoice.findFirst({
            where: { sourceId: existing.id, organizationId: ctx.organizationId },
            include: { payments: true, entitlements: true },
          })
          const issuedCards = await tx.giftCard.findMany({
            where: {
              organizationId: ctx.organizationId,
              id: { in: existing.lines.flatMap((line) => line.giftCardId ? [line.giftCardId] : []) },
            },
            select: { id: true, code: true, initialBalance: true },
          })
          return {
            success: true,
            orderNumber: existing.orderNumber,
            order: existing,
            invoice: inv,
            payment: existing.payments?.[0] ?? null,
            provisionedEntitlements: [],
            issuedGiftCards: issuedCards.map((card) => ({ giftCardId: card.id, code: card.code, initialBalance: Number(card.initialBalance) })),
            finalTotal: Number(existing.totalAmount),
            amountPaid: Number(existing.paidAmount),
            changeDue: 0,
            status: existing.status,
          }
        }
      }

      // Resolve an existing customer only. Walk-in product sales may remain anonymous.
      let effectiveCustomerId = payload.customerId?.trim() || null

      if (payload.customerId) {
        const customer = await tx.customerProfile.findFirst({
          where: { id: payload.customerId, organizationId: ctx.organizationId, deletedAt: null },
        })
        if (!customer) throw new PosNotFoundError('CustomerProfile', payload.customerId)
        effectiveCustomerId = customer.id
      }

      // 4. Generate Identifiers
      const orderNumber = this.generateOrderNumber()
      const paymentCode = generatePosPaymentCode()

      // Resolve catalog identities and prices under the same tenant transaction as the sale.
      const candidateOfferingIds = payload.cartItems
        .filter((i) => i.itemType === 'OFFERING')
        .map((i) => i.offeringId ?? i.itemId)
      const pricingAt = new Date()
      const dbOfferings = candidateOfferingIds.length > 0
        ? await tx.offering.findMany({
            where: { id: { in: candidateOfferingIds }, organizationId: ctx.organizationId, status: 'ACTIVE', deletedAt: null },
            include: { prices: {
              where: { organizationId: ctx.organizationId, currency: 'VND', status: 'ACTIVE', deletedAt: null, effectiveFrom: { lte: pricingAt }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: pricingAt } }] },
              orderBy: { effectiveFrom: 'desc' },
              take: 1,
            } },
          })
        : []
      const validOfferingIdSet = new Set(dbOfferings.map((o) => o.id))
      const dbOfferingsMap = new Map(dbOfferings.map((o) => [o.id, o]))

      const candidateInventoryIds = payload.cartItems
        .filter((i) => i.itemType === 'PRODUCT')
        .map((i) => i.inventoryItemId ?? i.itemId)
      const dbInventory = candidateInventoryIds.length > 0
        ? await tx.inventoryItem.findMany({
            where: { id: { in: candidateInventoryIds }, organizationId: ctx.organizationId, status: 'ACTIVE', deletedAt: null },
            select: { id: true, name: true, sku: true, retailPrice: true, locationId: true },
          })
        : []
      const validInventoryIdSet = new Set(dbInventory.map((i) => i.id))
      const dbInventoryMap = new Map(dbInventory.map((i) => [i.id, i]))

      const candidateGiftCardIds = payload.cartItems
        .filter((i) => i.itemType === 'GIFT_CARD')
        .map((i) => i.itemId)
      const dbGiftCards = candidateGiftCardIds.length > 0
        ? await tx.giftCard.findMany({
            where: { id: { in: candidateGiftCardIds }, organizationId: ctx.organizationId },
            select: { id: true },
          })
        : []
      const validGiftCardIdSet = new Set(dbGiftCards.map((g) => g.id))

      const cartItems = payload.cartItems.map((item) => {
        if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0 || item.quantity > 1000 || !item.itemId) {
          throw new PosDomainError('Invalid cart item or quantity', 'INVALID_CART_ITEM', 400)
        }
        if (item.discountAmount || item.taxAmount || item.credits !== undefined || item.validityDays !== undefined) {
          throw new PosDomainError('Line discounts, tax, and entitlement terms must be set by the server', 'UNTRUSTED_CART_TERMS', 400)
        }
        if (item.itemType === 'OFFERING') {
          if (!effectiveCustomerId) throw new PosDomainError('Customer is required for an entitlement purchase', 'CUSTOMER_REQUIRED', 400)
          const offering = dbOfferingsMap.get(item.offeringId ?? item.itemId)
          if (!offering) throw new PosNotFoundError('Active Offering', item.itemId)
          if (!['MEMBERSHIP', 'CREDIT_PACK'].includes(offering.type)) {
            throw new PosDomainError('This offering requires its dedicated booking or subscription flow', 'UNSUPPORTED_POS_OFFERING', 409)
          }
          const price = offering.prices[0]
          if (!price) throw new PosDomainError('Offering has no active price', 'MISSING_CATALOG_PRICE', 409)
          if (price.currency !== 'VND') throw new PosDomainError('POS currently supports VND only', 'UNSUPPORTED_CURRENCY', 409)
          const unitPrice = Number(price.amount)
          if (!Number.isSafeInteger(unitPrice) || unitPrice < 0 || item.unitPrice !== unitPrice) {
            throw new PosDomainError('Offering price changed; refresh the cart', 'CATALOG_PRICE_CHANGED', 409)
          }
          return { ...item, unitPrice, itemName: offering.name, offeringId: offering.id }
        }
        if (item.itemType === 'PRODUCT') {
          const product = dbInventoryMap.get(item.inventoryItemId ?? item.itemId)
          if (!product) throw new PosNotFoundError('Active InventoryItem', item.itemId)
          if (payload.locationId && product.locationId !== payload.locationId) {
            throw new PosDomainError('Product is not stocked at the selected location', 'WRONG_LOCATION', 409)
          }
          const unitPrice = Number(product.retailPrice)
          if (!Number.isSafeInteger(unitPrice) || unitPrice < 0 || item.unitPrice !== unitPrice) {
            throw new PosDomainError('Product price changed; refresh the cart', 'CATALOG_PRICE_CHANGED', 409)
          }
          return { ...item, unitPrice, itemName: product.name, sku: product.sku, inventoryItemId: product.id }
        }
        if (item.itemType === 'GIFT_CARD') {
          if (validGiftCardIdSet.has(item.itemId)) {
            throw new PosDomainError('Existing gift cards must be redeemed, not sold again', 'EXISTING_GIFT_CARD', 409)
          }
          if (!item.itemId.startsWith('gc-new-')) {
            throw new PosDomainError('Gift card is not a new issuance request', 'INVALID_GIFT_CARD_ID', 400)
          }
          if (!Number.isSafeInteger(item.unitPrice) || item.unitPrice <= 0 || item.unitPrice > 100_000_000 || item.quantity !== 1) {
            throw new PosDomainError('Invalid gift card face value', 'INVALID_GIFT_CARD_VALUE', 400)
          }
          if (item.giftCardExpiresAt) {
            const expiresAt = new Date(item.giftCardExpiresAt)
            if (!Number.isFinite(expiresAt.getTime()) || expiresAt <= pricingAt) {
              throw new PosDomainError('Gift card expiration must be in the future', 'INVALID_GIFT_CARD_EXPIRY', 400)
            }
          }
          return { ...item, giftCardCode: normalizeGiftCardCode(item.giftCardCode) ?? undefined }
        }
        throw new PosDomainError('Unsupported POS item type', 'UNSUPPORTED_POS_ITEM', 400)
      })
      const newGiftCardIds = cartItems.filter((item) => item.itemType === 'GIFT_CARD').map((item) => item.itemId)
      if (new Set(newGiftCardIds).size !== newGiftCardIds.length) {
        throw new PosDomainError('Gift card issuance IDs must be unique within an order', 'DUPLICATE_GIFT_CARD_ID', 400)
      }

      const subTotal = cartItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
      if (!Number.isSafeInteger(subTotal) || subTotal < 0) {
        throw new PosDomainError('Cart amount exceeds supported limits', 'INVALID_CART_TOTAL', 400)
      }
      let discountAmount = 0
      let discountId: string | null = null
      if (payload.discountCode) {
        if (cartItems.some((item) => item.itemType === 'GIFT_CARD')) {
          throw new PosDomainError('Gift cards cannot be purchased with a discount', 'GIFT_CARD_DISCOUNT', 409)
        }
        const discount = await tx.discount.findFirst({
          where: {
            organizationId: ctx.organizationId,
            code: { equals: payload.discountCode.trim(), mode: 'insensitive' },
            isActive: true,
            deletedAt: null,
          },
        })
        const now = new Date()
        if (!discount || (discount.validFrom && discount.validFrom > now) || (discount.validUntil && discount.validUntil <= now)) {
          throw new PosDomainError('Discount code is invalid or expired', 'INVALID_DISCOUNT', 400)
        }
        if (discount.maxUses !== null && discount.uses >= discount.maxUses) {
          throw new PosDomainError('Discount usage limit reached', 'DISCOUNT_EXHAUSTED', 409)
        }
        if (discount.eligibleCustomerIds.length > 0 && (!effectiveCustomerId || !discount.eligibleCustomerIds.includes(effectiveCustomerId))) {
          throw new PosDomainError('Customer is not eligible for this discount', 'DISCOUNT_CUSTOMER', 409)
        }
        if (discount.eligibleOfferingIds.length > 0 && cartItems.some((item) => item.itemType !== 'OFFERING' || !discount.eligibleOfferingIds.includes(item.offeringId ?? item.itemId))) {
          throw new PosDomainError('Cart contains an ineligible offering', 'DISCOUNT_OFFERING', 409)
        }
        if (discount.eligibleLocationIds.length > 0 && (!payload.locationId || !discount.eligibleLocationIds.includes(payload.locationId))) {
          throw new PosDomainError('Location is not eligible for this discount', 'DISCOUNT_LOCATION', 409)
        }
        if (discount.maxUsesPerCustomer !== null) {
          if (!effectiveCustomerId) throw new PosDomainError('Customer is required for this discount', 'CUSTOMER_REQUIRED', 400)
          const previousUses = await tx.invoice.count({ where: { organizationId: ctx.organizationId, customerProfileId: effectiveCustomerId, discountId: discount.id, status: { in: ['PENDING', 'PAID'] } } })
          if (previousUses >= discount.maxUsesPerCustomer) {
            throw new PosDomainError('Customer discount usage limit reached', 'DISCOUNT_CUSTOMER_LIMIT', 409)
          }
        }
        const value = Number(discount.value)
        discountAmount = discount.type === 'PERCENTAGE'
          ? Math.round(subTotal * value / 100)
          : Math.min(subTotal, value)
        if (!Number.isSafeInteger(discountAmount) || discountAmount < 0 || discountAmount > subTotal) {
          throw new PosDomainError('Discount configuration is invalid', 'INVALID_DISCOUNT_VALUE', 409)
        }
        const consumed = await tx.discount.updateMany({ where: { id: discount.id, organizationId: ctx.organizationId, version: discount.version, ...(discount.maxUses !== null ? { uses: { lt: discount.maxUses } } : {}) }, data: { uses: { increment: 1 }, version: { increment: 1 } } })
        if (consumed.count !== 1) throw new PosConcurrencyError('Discount was used concurrently; retry checkout')
        discountId = discount.id
      } else if ((payload.discountAmount ?? 0) > 0) {
        throw new PosDomainError('A configured discount code is required', 'UNVERIFIED_DISCOUNT', 409)
      }

      const finalTotal = subTotal - discountAmount
      const isCash = payload.paymentMethod === 'CASH'
      const isPendingPayment = ['PAY_LATER', 'VIETQR', 'SEPAY'].includes(payload.paymentMethod)
      if (!isCash && !isPendingPayment) {
        throw new PosDomainError('This payment method has no verified settlement integration', 'UNVERIFIED_PAYMENT_METHOD', 409)
      }
      if (payload.paymentMethod === 'VIETQR' || payload.paymentMethod === 'SEPAY') {
        const account = await tx.paymentProviderAccount.findFirst({
          where: {
            organizationId: ctx.organizationId,
            provider: 'SEPAY',
            isActive: true,
            bankCode: { not: null },
            bankAccount: { not: null },
            encryptedSecret: { not: null },
          },
          select: { id: true },
        })
        if (!account) {
          throw new PosDomainError('Configure a verified bank webhook account before offering VietQR', 'PAYMENT_ACCOUNT_NOT_CONFIGURED', 409)
        }
      }
      const cashGiven = payload.amountPaid ?? 0
      if (isCash && (!Number.isSafeInteger(cashGiven) || cashGiven < finalTotal)) {
        throw new PosDomainError('Cash tendered is below the order total', 'INSUFFICIENT_CASH', 400)
      }
      const isPaidInFull = finalTotal === 0 || isCash
      const actualPaidForOrder = isCash ? finalTotal : 0
      const amountPaid = isCash ? cashGiven : 0
      const changeDue = isCash ? cashGiven - finalTotal : 0
      const orderStatus = isPaidInFull ? 'COMPLETED' : 'OPEN'
      const invoiceStatus = isPaidInFull ? 'PAID' : 'PENDING'
      const reservationExpiresAt = !isPaidInFull
        ? new Date(Date.now() + (payload.paymentMethod === 'PAY_LATER' ? 24 * 60 : 30) * 60_000)
        : null

      // 5. Create PosOrder & PosOrderLines
      const createdOrder = await tx.posOrder.create({
        data: {
          organizationId: ctx.organizationId,
          orderNumber,
          status: orderStatus,
          customerId: effectiveCustomerId,
          cashierUserId: ctx.userId,
          locationId: payload.locationId ?? null,
          currency: payload.currency ?? 'VND',
          subtotalAmount: subTotal,
          discountAmount: discountAmount,
          taxAmount: 0,
          totalAmount: finalTotal,
          paidAmount: actualPaidForOrder,
          refundedAmount: 0,
          notes: payload.notes?.trim() ?? null,
          version: 1,
          idempotencyKey: scopedIdempotencyKey,
          completedAt: isPaidInFull ? new Date() : null,
          lines: {
            create: cartItems.map((item) => {
              const lineTotal = item.unitPrice * item.quantity - (item.discountAmount ?? 0)
              const rawOffId = item.offeringId ?? item.itemId
              const rawInvId = item.inventoryItemId ?? item.itemId

              let mappedItemType: 'CLASS' | 'MEMBERSHIP' | 'CREDIT_PACK' | 'SERVICE' | 'RETAIL_PRODUCT' | 'GIFT_CARD' = 'CLASS'
              if (item.itemType === 'PRODUCT') {
                mappedItemType = 'RETAIL_PRODUCT'
              } else if (item.itemType === 'GIFT_CARD') {
                mappedItemType = 'GIFT_CARD'
              } else if (dbOfferingsMap.has(rawOffId)) {
                mappedItemType = dbOfferingsMap.get(rawOffId)?.type as typeof mappedItemType
              } else {
                mappedItemType = 'CLASS'
              }

              return {
                organizationId: ctx.organizationId,
                itemType: mappedItemType as never,
                itemName: item.itemName?.trim() || `${item.itemType} - ${item.itemId}`,
                sku: item.sku?.trim() ?? null,
                unitPrice: item.unitPrice,
                quantity: item.quantity,
                discountAmount: item.discountAmount ?? 0,
                taxAmount: item.taxAmount ?? 0,
                totalAmount: lineTotal,
                ...(item.itemType === 'GIFT_CARD' ? { itemSnapshot: { requestItemId: item.itemId, giftCardCode: item.giftCardCode ?? null, giftCardExpiresAt: item.giftCardExpiresAt ?? null } } : {}),
                offeringId: item.itemType === 'OFFERING' && validOfferingIdSet.has(rawOffId) ? rawOffId : null,
                inventoryItemId: item.itemType === 'PRODUCT' && validInventoryIdSet.has(rawInvId) ? rawInvId : null,
                giftCardId: item.itemType === 'GIFT_CARD' && validGiftCardIdSet.has(item.itemId) ? item.itemId : null,
              }
            }),
          },
        },
        include: { lines: true },
      })

      // 6. Create Invoice
      const invoice = await tx.invoice.create({
        data: {
          organizationId: ctx.organizationId,
          customerProfileId: effectiveCustomerId,
          sourceType: 'POS_CHECKOUT',
          sourceId: createdOrder.id,
          sourceKey: `pos:${createdOrder.id}`,
          amount: finalTotal,
          currency: payload.currency ?? 'VND',
          description: `POS Checkout Order ${createdOrder.orderNumber}`,
          pricingSourceType: 'POS_CHECKOUT',
          pricingSourceId: createdOrder.id,
          status: invoiceStatus,
          dueAt: reservationExpiresAt,
          paymentCode,
          discountId,
          discountAmount,
          issuedAt: new Date(),
          paidAt: isPaidInFull ? new Date() : null,
        },
      })

      // Cash is a cashier-attested tender. Bank transfers remain pending until a verified webhook settles the invoice.
      let paymentRecord = null
      if (actualPaidForOrder > 0 && isCash) {
        const provider: PaymentProvider = 'CASH'

        const extTxId = `pos_pay_${createdOrder.id}_${Date.now()}_${crypto.randomUUID().slice(0, 4)}`

        paymentRecord = await tx.payment.create({
          data: {
            organizationId: ctx.organizationId,
            invoiceId: invoice.id,
            posOrderId: createdOrder.id,
            amount: actualPaidForOrder,
            provider,
            externalTransactionId: extTxId,
            status: 'COMPLETED',
            receivedAt: new Date(),
            metadata: {
              orderNumber: createdOrder.orderNumber,
              paymentMethod: payload.paymentMethod,
              staffId: ctx.userId,
              changeDue,
            },
          },
        })
      }

      // Pending sales reserve available units now; the verified payment later turns the hold into a sale.
      if (!isPaidInFull) {
        for (const line of createdOrder.lines.filter((entry) => entry.itemType === 'RETAIL_PRODUCT')) {
          const inventoryItemId = line.inventoryItemId
          if (!inventoryItemId) throw new PosDomainError('Product order line is missing inventory', 'INVALID_POS_LINE', 409)
          const inventory = await tx.inventoryItem.findFirst({ where: { id: inventoryItemId, organizationId: ctx.organizationId } })
          if (!inventory) throw new PosNotFoundError('InventoryItem', inventoryItemId)
          const held = await tx.inventoryItem.updateMany({
            where: { id: inventoryItemId, organizationId: ctx.organizationId, status: 'ACTIVE', deletedAt: null,
              OR: [{ allowBackorder: true }, { currentStock: { gte: line.quantity } }],
            },
            data: { currentStock: { decrement: line.quantity }, version: { increment: 1 } },
          })
          if (held.count !== 1) throw new InsufficientStockError(inventory.sku, line.quantity, inventory.currentStock)
          const available = await tx.inventoryItem.findFirst({ where: { id: inventoryItemId, organizationId: ctx.organizationId }, select: { currentStock: true } })
          if (!available) throw new PosNotFoundError('InventoryItem', inventoryItemId)
          await tx.inventoryLedgerEntry.create({ data: {
            organizationId: ctx.organizationId, inventoryItemId, movementType: 'RESERVATION_HOLD',
            quantityChange: -line.quantity, balanceAfter: available.currentStock, unitCost: inventory.costPrice,
            totalCost: Number(inventory.costPrice) * line.quantity, referenceType: 'POS_ORDER', referenceId: createdOrder.id,
            idempotencyKey: `pos_hold_${line.id}`, performedBy: ctx.userId,
          } })
          await tx.posOrderLine.update({ where: { id: line.id }, data: { itemSnapshot: { inventoryReservation: 'HELD' } } })
        }
      }

      // 8. Provisioning (Cấp phát Dịch vụ & Hàng hóa)
      const provisionedEntitlements = []
      const issuedGiftCards: Array<{ giftCardId: string; code: string; initialBalance: number }> = []

      for (const item of isPaidInFull ? cartItems : []) {
        // ---- 8.1 PRODUCT: Trừ kho Inventory ----
        if (item.itemType === 'PRODUCT') {
          const invId = item.inventoryItemId ?? item.itemId
          const invItem = await tx.inventoryItem.findFirst({
            where: { id: invId, organizationId: ctx.organizationId },
          })

          if (invItem) {
            const decrement = await tx.inventoryItem.updateMany({
              where: {
                id: invItem.id,
                organizationId: ctx.organizationId,
                status: 'ACTIVE',
                deletedAt: null,
                OR: [{ allowBackorder: true }, { currentStock: { gte: item.quantity } }],
              },
              data: { currentStock: { decrement: item.quantity }, version: { increment: 1 } },
            })
            if (decrement.count !== 1) {
              throw new InsufficientStockError(invItem.sku, item.quantity, invItem.currentStock)
            }
            const updatedInventory = await tx.inventoryItem.findFirst({
              where: { id: invItem.id, organizationId: ctx.organizationId },
              select: { currentStock: true },
            })
            if (!updatedInventory) throw new PosNotFoundError('InventoryItem', invItem.id)
            await tx.inventoryLedgerEntry.create({
              data: {
                organizationId: ctx.organizationId,
                inventoryItemId: invItem.id,
                movementType: 'SALE',
                quantityChange: -item.quantity,
                balanceAfter: updatedInventory.currentStock,
                unitCost: invItem.costPrice,
                totalCost: Number(invItem.costPrice) * item.quantity,
                referenceType: 'POS_ORDER',
                referenceId: createdOrder.id,
                performedBy: ctx.userId,
              },
            })

          }
        }

        // ---- 8.2 OFFERING (Gói tập / Thẻ tập): Tạo Entitlement & Credit Ledger ----
        if (item.itemType === 'OFFERING') {
          if (!effectiveCustomerId) throw new PosDomainError('Customer is required for an entitlement purchase', 'CUSTOMER_REQUIRED', 400)
          const offeringId = item.offeringId ?? item.itemId
          const offering = await tx.offering.findFirst({
            where: { id: offeringId, organizationId: ctx.organizationId },
          })

          if (offering) {
            const validFrom = new Date()
            const validUntil = addBillingInterval(validFrom, offering.intervalUnit, offering.intervalCount)
            const credits = offering.creditsPerPeriod
            if (offering.type === 'CREDIT_PACK' && (!credits || credits <= 0)) {
              throw new PosDomainError('Credit pack has no configured credits', 'MISSING_CREDIT_CONFIG', 409)
            }

            for (let count = 0; count < item.quantity; count += 1) {
              const entitlement = await tx.entitlement.create({
                data: {
                  organizationId: ctx.organizationId,
                  customerId: effectiveCustomerId,
                  offeringId: offering.id,
                  invoiceId: invoice.id,
                  status: 'ACTIVE',
                  initialCredits: credits,
                  remainingCredits: credits,
                  validFrom,
                  validUntil,
                  version: 1,
                },
              })

              if (credits !== null && credits > 0) {
                await tx.creditLedgerEntry.create({
                  data: {
                    organizationId: ctx.organizationId,
                    customerId: effectiveCustomerId,
                    entitlementId: entitlement.id,
                    type: 'CREDIT_GRANTED',
                    amount: credits,
                    balanceAfter: credits,
                    sourceType: 'POS_CHECKOUT',
                    sourceId: createdOrder.id,
                    idempotencyKey: `cle_pos_${entitlement.id}`,
                  },
                })
              }

              provisionedEntitlements.push({
                entitlementId: entitlement.id,
                offeringId: offering.id,
                initialCredits: credits,
                remainingCredits: credits,
                validUntil,
              })
            }
          }
        }

        // ---- 8.3 GIFT_CARD: Kích hoạt / Cấp phát Thẻ Quà Tặng ----
        if (item.itemType === 'GIFT_CARD') {
          // Check if it's an existing card or a new card
          const isExisting = validGiftCardIdSet.has(item.itemId)
          if (!isExisting) {
            const code = item.giftCardCode || `GC-${crypto.randomBytes(3).toString('hex').toUpperCase()}-${Date.now().toString(36).toUpperCase().slice(-4)}`
            const codeHash = crypto.createHash('sha256').update(code).digest('hex')

            const existingCard = await tx.giftCard.findFirst({
              where: { organizationId: ctx.organizationId, code },
            })

            if (existingCard) throw new PosDomainError('Gift card code is already in use', 'GIFT_CARD_CODE_EXISTS', 409)
              const newCard = await tx.giftCard.create({
                data: {
                  organizationId: ctx.organizationId,
                  code,
                  codeHash,
                  initialBalance: item.unitPrice,
                  currentBalance: item.unitPrice,
                  currency: payload.currency ?? 'VND',
                  status: 'ACTIVE',
                  purchaserCustomerId: effectiveCustomerId,
                  activatedAt: new Date(),
                  expiresAt: item.giftCardExpiresAt ? new Date(item.giftCardExpiresAt) : null,
                },
              })

              await tx.giftCardLedgerEntry.create({
                data: {
                  organizationId: ctx.organizationId,
                  giftCardId: newCard.id,
                  movementType: 'ACTIVATION',
                  amountChange: item.unitPrice,
                  balanceAfter: item.unitPrice,
                  referenceType: 'POS_ORDER',
                  referenceId: createdOrder.id,
                  performedBy: ctx.userId,
                },
              })
              const createdLine = createdOrder.lines.find((line) => {
                if (line.itemType !== 'GIFT_CARD' || !line.itemSnapshot || typeof line.itemSnapshot !== 'object' || Array.isArray(line.itemSnapshot)) return false
                return (line.itemSnapshot as Record<string, unknown>).requestItemId === item.itemId
              })
              if (!createdLine) throw new PosDomainError('Gift card order line is missing', 'INVALID_POS_LINE', 409)
              await tx.posOrderLine.update({ where: { id: createdLine.id }, data: { giftCardId: newCard.id } })
              issuedGiftCards.push({ giftCardId: newCard.id, code, initialBalance: item.unitPrice })
          }
        }
      }

      // 9. Snapshot receipt
      const receiptSnapshot = {
        requestFingerprint,
        orderNumber: createdOrder.orderNumber,
        invoiceId: invoice.id,
        paymentCode: invoice.paymentCode,
        paymentMethod: payload.paymentMethod,
        reservationExpiresAt: reservationExpiresAt?.toISOString() ?? null,
        completedAt: isPaidInFull ? new Date().toISOString() : null,
        customer: { id: effectiveCustomerId, studentId: effectiveCustomerId },
        cashierUserId: ctx.userId,
        items: cartItems.map((item) => ({
          itemId: item.itemId,
          itemType: item.itemType,
          itemName: item.itemName || `${item.itemType} - ${item.itemId}`,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          totalAmount: item.unitPrice * item.quantity - (item.discountAmount ?? 0),
        })),
        totals: {
          subTotal,
          discountAmount,
          finalTotal,
          amountPaid,
          changeDue,
        },
        payment: paymentRecord
          ? {
              id: paymentRecord.id,
              provider: paymentRecord.provider,
              amount: Number(paymentRecord.amount),
            }
          : null,
        provisionedEntitlements,
        issuedGiftCards,
      }

      const finalizedOrder = await tx.posOrder.update({
        where: { id: createdOrder.id },
        data: { receiptSnapshot },
        include: { lines: true, payments: true },
      })

      return {
        success: true,
        orderNumber: finalizedOrder.orderNumber,
        order: finalizedOrder,
        invoice,
        payment: paymentRecord,
        provisionedEntitlements,
        issuedGiftCards,
        finalTotal,
        amountPaid,
        changeDue,
        status: finalizedOrder.status,
      }
    }, POS_TRANSACTION_OPTIONS)
  }

  /** Complete a pending POS order only after a settled invoice and recorded money are present. */
  async settlePaidOrder(organizationId: string, orderId: string): Promise<boolean> {
    return this.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", organizationId)
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM pos_orders WHERE id = ${orderId} AND "organizationId" = ${organizationId} FOR UPDATE
      `
      if (locked.length !== 1) return false

      const order = await tx.posOrder.findFirst({
        where: { id: orderId, organizationId },
        include: { lines: true },
      })
      if (!order || order.status !== 'OPEN') return false
      const invoice = await tx.invoice.findFirst({
        where: { organizationId, sourceType: 'POS_CHECKOUT', sourceId: order.id, status: 'PAID' },
      })
      if (!invoice || !invoice.amount.equals(order.totalAmount)) return false

      const payment = await tx.payment.findFirst({
        where: { organizationId, invoiceId: invoice.id, status: 'COMPLETED', amount: { gt: 0 } },
        orderBy: { receivedAt: 'desc' },
      })
      const paid = await tx.payment.aggregate({
        where: { organizationId, invoiceId: invoice.id, status: 'COMPLETED', amount: { gt: 0 } },
        _sum: { amount: true },
      })
      if (!payment || !paid._sum.amount || paid._sum.amount.lessThan(invoice.amount)) return false

      const provisionedEntitlements: Array<{
        entitlementId: string
        offeringId: string
        initialCredits: number | null
        remainingCredits: number | null
        validUntil: Date | null
      }> = []
      const issuedGiftCards: Array<{ giftCardId: string; code: string; initialBalance: number }> = []
      for (const line of order.lines) {
        if (line.itemType === 'RETAIL_PRODUCT') {
          if (!line.inventoryItemId) throw new PosDomainError('POS product line has no inventory item', 'INVALID_POS_LINE', 409)
          const snapshot = line.itemSnapshot && typeof line.itemSnapshot === 'object' && !Array.isArray(line.itemSnapshot)
            ? line.itemSnapshot as Record<string, unknown>
            : {}
          const held = snapshot.inventoryReservation === 'HELD'
          if (held) await this.releaseInventoryReservations(tx, organizationId, order.id, [line], order.cashierUserId)
          const item = await tx.inventoryItem.findFirst({ where: { id: line.inventoryItemId, organizationId } })
          if (!item) throw new PosNotFoundError('InventoryItem', line.inventoryItemId)
          const decrement = await tx.inventoryItem.updateMany({
            where: { id: item.id, organizationId, status: 'ACTIVE', deletedAt: null, OR: [{ allowBackorder: true }, { currentStock: { gte: line.quantity } }] },
            data: { currentStock: { decrement: line.quantity }, version: { increment: 1 } },
          })
          if (decrement.count !== 1) throw new InsufficientStockError(item.sku, line.quantity, item.currentStock)
          const updated = await tx.inventoryItem.findFirst({ where: { id: item.id, organizationId }, select: { currentStock: true } })
          if (!updated) throw new PosNotFoundError('InventoryItem', item.id)
          await tx.inventoryLedgerEntry.create({ data: {
            organizationId, inventoryItemId: item.id, movementType: 'SALE', quantityChange: -line.quantity,
            balanceAfter: updated.currentStock, unitCost: item.costPrice,
            totalCost: Number(item.costPrice) * line.quantity, referenceType: 'POS_ORDER', referenceId: order.id,
            performedBy: order.cashierUserId,
          } })
          if (held) {
            await tx.posOrderLine.update({
              where: { id: line.id },
              data: { itemSnapshot: { ...snapshot, inventoryReservation: 'COMPLETED' } },
            })
          }
        } else if (line.itemType === 'MEMBERSHIP' || line.itemType === 'CREDIT_PACK') {
          if (!line.offeringId || !order.customerId) throw new PosDomainError('POS entitlement line has no offering or customer', 'INVALID_POS_LINE', 409)
          const offering = await tx.offering.findFirst({ where: { id: line.offeringId, organizationId, status: 'ACTIVE', deletedAt: null } })
          if (!offering) throw new PosNotFoundError('Active Offering', line.offeringId)
          if (offering.type !== line.itemType) throw new PosDomainError('Offering type changed before settlement', 'OFFERING_CHANGED', 409)
          const credits = offering.creditsPerPeriod
          if (offering.type === 'CREDIT_PACK' && (!credits || credits <= 0)) throw new PosDomainError('Credit pack has no configured credits', 'MISSING_CREDIT_CONFIG', 409)
          const validFrom = new Date()
          const validUntil = addBillingInterval(validFrom, offering.intervalUnit, offering.intervalCount)
          for (let count = 0; count < line.quantity; count += 1) {
            const entitlement = await tx.entitlement.create({ data: {
              organizationId, customerId: order.customerId, offeringId: offering.id, invoiceId: invoice.id,
              status: 'ACTIVE', initialCredits: credits, remainingCredits: credits, validFrom, validUntil, version: 1,
            } })
            if (credits !== null && credits > 0) {
              await tx.creditLedgerEntry.create({ data: {
                organizationId, customerId: order.customerId, entitlementId: entitlement.id, type: 'CREDIT_GRANTED',
                amount: credits, balanceAfter: credits, sourceType: 'POS_CHECKOUT', sourceId: order.id,
                idempotencyKey: `cle_pos_${entitlement.id}`,
              } })
            }
            provisionedEntitlements.push({ entitlementId: entitlement.id, offeringId: offering.id, initialCredits: credits, remainingCredits: credits, validUntil })
          }
        } else if (line.itemType === 'GIFT_CARD') {
          if (line.giftCardId || !Number.isSafeInteger(Number(line.unitPrice)) || Number(line.unitPrice) <= 0) {
            throw new PosDomainError('POS gift card line is invalid', 'INVALID_POS_LINE', 409)
          }
          const storedCode = line.itemSnapshot && typeof line.itemSnapshot === 'object' && !Array.isArray(line.itemSnapshot)
            ? (line.itemSnapshot as Record<string, unknown>).giftCardCode
            : null
          const storedExpiration = line.itemSnapshot && typeof line.itemSnapshot === 'object' && !Array.isArray(line.itemSnapshot)
            ? (line.itemSnapshot as Record<string, unknown>).giftCardExpiresAt
            : null
          const code = typeof storedCode === 'string' ? normalizeGiftCardCode(storedCode)! : `GC-${crypto.randomBytes(3).toString('hex').toUpperCase()}-${Date.now().toString(36).toUpperCase().slice(-4)}`
          const expiresAt = typeof storedExpiration === 'string' ? new Date(storedExpiration) : null
          if (expiresAt && (!Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date())) {
            throw new PosDomainError('Gift card expired before payment settlement', 'GIFT_CARD_EXPIRED_BEFORE_SETTLEMENT', 409)
          }
          const card = await tx.giftCard.create({ data: {
            organizationId, code, codeHash: crypto.createHash('sha256').update(code).digest('hex'),
            initialBalance: line.unitPrice, currentBalance: line.unitPrice, currency: order.currency,
            status: 'ACTIVE', purchaserCustomerId: order.customerId, activatedAt: new Date(), expiresAt,
          } })
          await tx.giftCardLedgerEntry.create({ data: {
            organizationId, giftCardId: card.id, movementType: 'ACTIVATION', amountChange: line.unitPrice,
            balanceAfter: line.unitPrice, referenceType: 'POS_ORDER', referenceId: order.id, performedBy: order.cashierUserId,
          } })
          await tx.posOrderLine.update({ where: { id: line.id }, data: { giftCardId: card.id } })
          issuedGiftCards.push({ giftCardId: card.id, code: card.code, initialBalance: Number(card.initialBalance) })
        } else {
          throw new PosDomainError('Unsupported POS line awaiting settlement', 'INVALID_POS_LINE', 409)
        }
      }

      const oldSnapshot = order.receiptSnapshot && typeof order.receiptSnapshot === 'object' && !Array.isArray(order.receiptSnapshot)
        ? order.receiptSnapshot as Record<string, unknown>
        : {}
      await tx.posOrder.update({
        where: { id: order.id },
        data: {
          status: 'COMPLETED', paidAmount: invoice.amount, completedAt: new Date(), version: { increment: 1 },
          receiptSnapshot: {
            ...oldSnapshot, completedAt: new Date().toISOString(),
            payment: { id: payment.id, provider: payment.provider, amount: Number(invoice.amount) },
            provisionedEntitlements,
            issuedGiftCards,
          },
        },
      })
      return true
    }, POS_TRANSACTION_OPTIONS)
  }
}

