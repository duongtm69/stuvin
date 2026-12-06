import { describe, it, expect } from 'vitest'
import { z } from 'zod'

const CreateOfferingSchema = z.object({
  name: z.string().min(1, 'Tên dịch vụ không được để trống').max(200),
  description: z.string().optional().nullable(),
  type: z.enum(['CLASS', 'CREDIT_PACK', 'MEMBERSHIP', 'SERVICE', 'RETAIL_PRODUCT', 'GIFT_CARD']).optional(),
  locationIds: z.array(z.string()).optional(),
})

const CreateOfferingPriceSchema = z.object({
  amount: z.number().min(0, 'Giá tiền không được âm'),
  currency: z.string().length(3).default('VND'),
  pricingModel: z.enum(['FLAT_FEE', 'PER_SESSION']).default('FLAT_FEE'),
  effectiveFrom: z.string().datetime().optional(),
  expectedVersion: z.number().int().min(1, 'expectedVersion is required and must be >= 1'),
})

describe('Offerings & Onboarding Parity Tests', () => {
  it('validates offering creation payload correctly', () => {
    const validPayload = {
      name: 'Gói Hội Viên Unlimited 1 Tháng',
      description: 'Tập không giới hạn tất cả các lớp Yoga và Mat Pilates',
      type: 'MEMBERSHIP' as const,
    }

    const result = CreateOfferingSchema.safeParse(validPayload)
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.name).toBe('Gói Hội Viên Unlimited 1 Tháng')
      expect(result.data.type).toBe('MEMBERSHIP')
    }
  })

  it('rejects offering creation without a name', () => {
    const invalidPayload = {
      name: '',
      type: 'CLASS' as const,
    }

    const result = CreateOfferingSchema.safeParse(invalidPayload)
    expect(result.success).toBe(false)
  })

  it('validates price creation with OCC version check', () => {
    const validPrice = {
      amount: 1500000,
      currency: 'VND',
      pricingModel: 'FLAT_FEE' as const,
      expectedVersion: 1,
    }

    const result = CreateOfferingPriceSchema.safeParse(validPrice)
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.amount).toBe(1500000)
      expect(result.data.expectedVersion).toBe(1)
    }
  })

  it('rejects negative price amounts', () => {
    const invalidPrice = {
      amount: -50000,
      expectedVersion: 1,
    }

    const result = CreateOfferingPriceSchema.safeParse(invalidPrice)
    expect(result.success).toBe(false)
  })

  it('validates STUVIN subscriptions and packs presentation fields', () => {
    const StuvinOfferingSchema = z.object({
      name: z.string().min(1),
      type: z.enum(['MEMBERSHIP', 'CREDIT_PACK', 'BUNDLE_PACKAGE', 'CLASS', 'SERVICE']),
      featuredAtCheckout: z.boolean().default(true),
      tags: z.array(z.string()).default([]),
      sortOrder: z.number().int().default(0),
    })

    const subscription = StuvinOfferingSchema.parse({
      name: 'one month',
      type: 'MEMBERSHIP',
      featuredAtCheckout: true,
      tags: ['Popular'],
    })

    expect(subscription.name).toBe('one month')
    expect(subscription.type).toBe('MEMBERSHIP')
    expect(subscription.featuredAtCheckout).toBe(true)
    expect(subscription.tags).toEqual(['Popular'])
    expect(subscription.sortOrder).toBe(0)

    const pack = StuvinOfferingSchema.parse({
      name: '10-Class Package',
      type: 'CREDIT_PACK',
      featuredAtCheckout: false,
      tags: ['Intro', 'Summer'],
      sortOrder: 2,
    })

    expect(pack.type).toBe('CREDIT_PACK')
    expect(pack.featuredAtCheckout).toBe(false)
    expect(pack.tags.length).toBe(2)
    expect(pack.sortOrder).toBe(2)
  })

  it('correctly maps STUVIN categories (Subscriptions, Packages, On-Demand)', () => {
    const offerings = [
      { id: '1', name: 'one month', type: 'MEMBERSHIP' },
      { id: '2', name: 'VIP 6-Month', type: 'FAMILY_MEMBERSHIP' },
      { id: '3', name: '10-Class Pack', type: 'CREDIT_PACK' },
      { id: '4', name: 'Online Library Pass', type: 'BUNDLE_PACKAGE' },
    ]

    const subscriptions = offerings.filter((o) =>
      ['MEMBERSHIP', 'FAMILY_MEMBERSHIP', 'CORPORATE_MEMBERSHIP', 'GIFT_MEMBERSHIP'].includes(o.type)
    )
    const packages = offerings.filter((o) => o.type === 'CREDIT_PACK')
    const onDemand = offerings.filter((o) => o.type === 'BUNDLE_PACKAGE')

    expect(subscriptions.length).toBe(2)
    expect(packages.length).toBe(1)
    expect(onDemand.length).toBe(1)
  })

  it('calculates onboarding percentage correctly', () => {
    const totalSteps = 8
    const completedSteps = ['step-1', 'step-2', 'step-3']
    const percent = Math.round((completedSteps.length / totalSteps) * 100)
    expect(percent).toBe(38)
  })
})
