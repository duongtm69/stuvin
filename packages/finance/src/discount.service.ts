import type { TenantPrismaClient } from '@stuvin/db'
import { Prisma } from '@stuvin/db'

export class DiscountService {
  constructor(private readonly db: TenantPrismaClient) {}

  async createDiscount(data: Prisma.DiscountUncheckedCreateInput) {
    return this.db.discount.create({
      data,
    })
  }

  /**
   * Evaluates and applies a discount to a given subtotal.
   * Increments the usage counter using OCC if successful.
   * Returns the discount amount and final total.
   */
  async applyDiscount(
    organizationId: string,
    code: string,
    subtotal: Prisma.Decimal,
    context: {
      customerId?: string
      offeringId?: string
      locationId?: string
    }
  ) {
    return this.db.$transaction(async (tx) => {
      const discount = await tx.discount.findUnique({
        where: {
          organizationId_code: {
            organizationId,
            code,
          },
        },
      })

      if (!discount || !discount.isActive || discount.deletedAt) {
        throw new Error('VALIDATION_ERROR: Invalid or inactive discount code.')
      }

      if (discount.validFrom && new Date() < discount.validFrom) {
        throw new Error('VALIDATION_ERROR: Discount is not yet active.')
      }
      if (discount.validUntil && new Date() > discount.validUntil) {
        throw new Error('VALIDATION_ERROR: Discount is expired.')
      }
      if (discount.maxUses !== null && discount.uses >= discount.maxUses) {
        throw new Error('VALIDATION_ERROR: Discount usage limit reached.')
      }

      // Check Eligibility Arrays
      if (discount.eligibleCustomerIds.length > 0) {
        if (!context.customerId || !discount.eligibleCustomerIds.includes(context.customerId)) {
          throw new Error('VALIDATION_ERROR: Customer is not eligible for this discount.')
        }
      }
      if (discount.eligibleOfferingIds.length > 0) {
        if (!context.offeringId || !discount.eligibleOfferingIds.includes(context.offeringId)) {
          throw new Error('VALIDATION_ERROR: Offering is not eligible for this discount.')
        }
      }
      if (discount.eligibleLocationIds.length > 0) {
        if (!context.locationId || !discount.eligibleLocationIds.includes(context.locationId)) {
          throw new Error('VALIDATION_ERROR: Location is not eligible for this discount.')
        }
      }

      // Per-customer usage limit
      if (discount.maxUsesPerCustomer !== null && !context.customerId) {
        throw new Error('VALIDATION_ERROR: Customer identity is required for this discount.')
      }
      if (discount.maxUsesPerCustomer !== null && context.customerId) {
        const uses = await tx.invoice.count({
          where: {
            organizationId,
            customerProfileId: context.customerId,
            discountId: discount.id,
            status: { in: ['PENDING', 'PAID'] },
          },
        })
        if (uses >= discount.maxUsesPerCustomer) {
          throw new Error('VALIDATION_ERROR: Customer usage limit reached.')
        }
      }

      // Calculate Amount
      let discountAmount = new Prisma.Decimal(0)
      if (discount.type === 'PERCENTAGE') {
        discountAmount = subtotal.mul(discount.value).div(100).toDecimalPlaces(4)
      } else if (discount.type === 'FIXED_AMOUNT') {
        discountAmount = discount.value
      }

      // Ensure discount doesn't exceed subtotal
      if (discountAmount.greaterThan(subtotal)) {
        discountAmount = subtotal
      }

      // Update uses via OCC
      const updateResult = await tx.discount.updateMany({
        where: {
          id: discount.id,
          version: discount.version,
          ...(discount.maxUses !== null ? { uses: { lt: discount.maxUses } } : {}),
        },
        data: {
          uses: { increment: 1 },
          version: { increment: 1 },
        },
      })

      if (updateResult.count === 0) {
        throw new Error('CONCURRENCY_CONFLICT: Discount could not be applied due to concurrent usage.')
      }

      return {
        success: true,
        discountId: discount.id,
        discountAmount,
        finalTotal: subtotal.sub(discountAmount),
      }
    })
  }

  /**
   * Refunds a discount usage (when an invoice is cancelled).
   */
  async refundDiscountUsage(organizationId: string, discountId: string) {
    const result = await this.db.discount.updateMany({
      where: { id: discountId, organizationId, uses: { gt: 0 } },
      data: { uses: { decrement: 1 }, version: { increment: 1 } },
    })
    return result.count > 0
  }
}
