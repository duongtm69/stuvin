import { describe, it, expect, vi, beforeEach } from 'vitest'
import { StripePriceService } from '../src/stripe/stripe-price.service.ts'
import { UnlistedPlanPriceError } from '../src/pricing-catalog.ts'

describe('Gate R3: Canonical Product & Price Mapping', () => {
  let priceMappings: Map<string, any>
  let dbMock: any

  beforeEach(() => {
    priceMappings = new Map()
    dbMock = {
      providerPriceMapping: {
        findFirst: vi.fn(async ({ where }: any) => {
          for (const m of priceMappings.values()) {
            if (
              m.planTier === where.planTier &&
              m.billingCycle === where.billingCycle &&
              m.currency === where.currency &&
              m.provider === where.provider &&
              m.isActive === where.isActive
            ) {
              return m
            }
          }
          return null
        }),
        updateMany: vi.fn(async ({ where, data }: any) => {
          let count = 0
          for (const [key, m] of priceMappings.entries()) {
            if (
              m.planTier === where.planTier &&
              m.billingCycle === where.billingCycle &&
              m.currency === where.currency &&
              m.provider === where.provider &&
              m.isActive === where.isActive
            ) {
              priceMappings.set(key, { ...m, ...data })
              count++
            }
          }
          return { count }
        }),
        upsert: vi.fn(async ({ where, create, update }: any) => {
          const key = `${where.provider_externalPriceId.provider}:${where.provider_externalPriceId.externalPriceId}`
          if (priceMappings.has(key)) {
            const updated = { ...priceMappings.get(key), ...update }
            priceMappings.set(key, updated)
            return updated
          }
          const created = { id: `ppm_${Date.now()}`, ...create }
          priceMappings.set(key, created)
          return created
        }),
      },
    }
  })

  it('resolves canonical AUD, USD, and VND prices without runtime FX derivation', async () => {
    const service = new StripePriceService(dbMock)

    // AUD price
    const audPro = await service.resolveStripePrice('PRO', 'MONTHLY', 'AUD')
    expect(audPro.canonicalPriceDefinition.canonicalPriceId).toBe('pro_monthly_aud')
    expect(audPro.canonicalPriceDefinition.amount.amount.toString()).toBe('69')
    expect(audPro.canonicalPriceDefinition.currency).toBe('AUD')

    // USD price
    const usdStarter = await service.resolveStripePrice('STARTER', 'MONTHLY', 'USD')
    expect(usdStarter.canonicalPriceDefinition.canonicalPriceId).toBe('starter_monthly_usd')
    expect(usdStarter.canonicalPriceDefinition.amount.amount.toString()).toBe('19')
    expect(usdStarter.canonicalPriceDefinition.currency).toBe('USD')

    // VND price
    const vndScale = await service.resolveStripePrice('SCALE', 'MONTHLY', 'VND')
    expect(vndScale.canonicalPriceDefinition.canonicalPriceId).toBe('scale_monthly_vnd')
    expect(vndScale.canonicalPriceDefinition.amount.amount.toString()).toBe('1199000')
    expect(vndScale.canonicalPriceDefinition.currency).toBe('VND')
  })

  it('rejects unlisted or fabricated currency combinations fail-closed (no runtime FX)', async () => {
    const service = new StripePriceService(dbMock)

    // JPY is unlisted for platform SaaS
    await expect(service.resolveStripePrice('PRO', 'MONTHLY', 'JPY')).rejects.toThrow(
      UnlistedPlanPriceError,
    )
  })

  it('external price ID rotation updates provider mapping while canonical price identity remains stable', async () => {
    const service = new StripePriceService(dbMock)

    // Initial mapping: price_stripe_old_1
    await service.registerStripePriceMapping({
      planTier: 'PRO',
      billingCycle: 'MONTHLY',
      currency: 'AUD',
      externalPriceId: 'price_stripe_old_1',
      externalProductId: 'prod_stripe_pro',
    })

    const resolvedInitial = await service.resolveStripePrice('PRO', 'MONTHLY', 'AUD')
    expect(resolvedInitial.externalPriceId).toBe('price_stripe_old_1')
    expect(resolvedInitial.canonicalPriceDefinition.canonicalPriceId).toBe('pro_monthly_aud')

    // Rotate external price ID: price_stripe_new_2
    await service.registerStripePriceMapping({
      planTier: 'PRO',
      billingCycle: 'MONTHLY',
      currency: 'AUD',
      externalPriceId: 'price_stripe_new_2',
      externalProductId: 'prod_stripe_pro',
    })

    const resolvedRotated = await service.resolveStripePrice('PRO', 'MONTHLY', 'AUD')
    expect(resolvedRotated.externalPriceId).toBe('price_stripe_new_2')
    // Canonical price identity remains exactly the same!
    expect(resolvedRotated.canonicalPriceDefinition.canonicalPriceId).toBe('pro_monthly_aud')
  })
})
