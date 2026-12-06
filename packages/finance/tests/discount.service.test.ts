import { describe, expect } from 'vitest'
import type { TenantPrismaClient } from '@stuvin/db'
import { isolatedFinanceFixture } from './helpers/isolated-finance-fixture.ts'
import { Prisma } from '@stuvin/db'
import { DiscountService } from '../src/discount.service.ts'

const fixture = isolatedFinanceFixture('discount')
const prisma = fixture.db
const { it } = fixture
const db = prisma as unknown as TenantPrismaClient

const FIXTURE_ORG_ID = fixture.organizationId

describe('DiscountService', () => {
  const service = new DiscountService(db)



  async function createDiscount(data: any) {
    return prisma.discount.create({
      data: {
        organizationId: FIXTURE_ORG_ID,
        ...data
      }
    })
  }

  describe('applyDiscount', () => {
    it('applies a percentage discount correctly', async () => {
      await createDiscount({
        code: 'SUMMER20',
        type: 'PERCENTAGE',
        value: 20,
      })

      const result = await service.applyDiscount(FIXTURE_ORG_ID, 'SUMMER20', new Prisma.Decimal(1000), {})
      
      expect(result.success).toBe(true)
      expect(result.discountAmount.toNumber()).toBe(200)
      expect(result.finalTotal.toNumber()).toBe(800)

      const updated = await prisma.discount.findUnique({ where: { organizationId_code: { organizationId: FIXTURE_ORG_ID, code: 'SUMMER20' } } })
      expect(updated?.uses).toBe(1)
    })

    it('applies a fixed amount discount correctly', async () => {
      await createDiscount({
        code: 'MINUS50',
        type: 'FIXED_AMOUNT',
        value: 50,
      })

      const result = await service.applyDiscount(FIXTURE_ORG_ID, 'MINUS50', new Prisma.Decimal(100), {})
      
      expect(result.success).toBe(true)
      expect(result.discountAmount.toNumber()).toBe(50)
      expect(result.finalTotal.toNumber()).toBe(50)
    })

    it('does not allow discount to exceed subtotal', async () => {
      await createDiscount({
        code: 'MINUS500',
        type: 'FIXED_AMOUNT',
        value: 500,
      })

      const result = await service.applyDiscount(FIXTURE_ORG_ID, 'MINUS500', new Prisma.Decimal(100), {})
      
      expect(result.success).toBe(true)
      expect(result.discountAmount.toNumber()).toBe(100)
      expect(result.finalTotal.toNumber()).toBe(0)
    })

    it('validates active status and dates', async () => {
      await createDiscount({
        code: 'INACTIVE',
        type: 'PERCENTAGE',
        value: 10,
        isActive: false
      })
      await expect(service.applyDiscount(FIXTURE_ORG_ID, 'INACTIVE', new Prisma.Decimal(100), {})).rejects.toThrow('VALIDATION_ERROR')

      await createDiscount({
        code: 'EXPIRED',
        type: 'PERCENTAGE',
        value: 10,
        validUntil: new Date(Date.now() - 100000)
      })
      await expect(service.applyDiscount(FIXTURE_ORG_ID, 'EXPIRED', new Prisma.Decimal(100), {})).rejects.toThrow('VALIDATION_ERROR')
    })

    it('enforces maxUses', async () => {
      await createDiscount({
        code: 'LIMITED',
        type: 'PERCENTAGE',
        value: 10,
        maxUses: 1,
        uses: 1
      })
      await expect(service.applyDiscount(FIXTURE_ORG_ID, 'LIMITED', new Prisma.Decimal(100), {})).rejects.toThrow('VALIDATION_ERROR: Discount usage limit reached')
    })

    it('enforces eligibleCustomerIds', async () => {
      await createDiscount({
        code: 'VIP_ONLY',
        type: 'PERCENTAGE',
        value: 10,
        eligibleCustomerIds: ['vip1']
      })
      
      await expect(service.applyDiscount(FIXTURE_ORG_ID, 'VIP_ONLY', new Prisma.Decimal(100), { customerId: 'regular1' })).rejects.toThrow('Customer is not eligible')
      await expect(service.applyDiscount(FIXTURE_ORG_ID, 'VIP_ONLY', new Prisma.Decimal(100), {})).rejects.toThrow('Customer is not eligible')
      
      const res = await service.applyDiscount(FIXTURE_ORG_ID, 'VIP_ONLY', new Prisma.Decimal(100), { customerId: 'vip1' })
      expect(res.success).toBe(true)
    })

    it('requires offering, location, and customer context when a discount restricts them', async () => {
      await createDiscount({
        code: 'RESTRICTED',
        type: 'PERCENTAGE',
        value: 10,
        eligibleOfferingIds: ['offering-allowed'],
        eligibleLocationIds: ['location-allowed'],
        maxUsesPerCustomer: 1,
      })
      await expect(service.applyDiscount(FIXTURE_ORG_ID, 'RESTRICTED', new Prisma.Decimal(100), {}))
        .rejects.toThrow('Offering is not eligible')
      await expect(service.applyDiscount(FIXTURE_ORG_ID, 'RESTRICTED', new Prisma.Decimal(100), { offeringId: 'offering-allowed' }))
        .rejects.toThrow('Location is not eligible')
      await expect(service.applyDiscount(FIXTURE_ORG_ID, 'RESTRICTED', new Prisma.Decimal(100), { offeringId: 'offering-allowed', locationId: 'location-allowed' }))
        .rejects.toThrow('Customer identity is required')
    })
  })
})
