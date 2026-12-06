import type { Offering, OfferingPrice, OfferingLocationAvailability } from '@stuvin/db'
import { z } from 'zod'
import { CreateOfferingSchema, UpdateOfferingSchema, CreateOfferingPriceSchema } from './validator'

export type CreateOfferingInput = z.infer<typeof CreateOfferingSchema>
export type UpdateOfferingInput = z.infer<typeof UpdateOfferingSchema>
export type CreateOfferingPriceInput = z.infer<typeof CreateOfferingPriceSchema>

export interface OfferingWithPrices extends Offering {
  prices: OfferingPrice[]
  locationAvailabilities: OfferingLocationAvailability[]
}

export interface TenantContext {
  organizationId: string
  userId: string
  role: string
  permissions: string[]
  currency?: string
  sessionId?: string
}

/** Price resolved at a deterministic transaction timestamp */
export interface ResolvedPrice {
  offeringId: string
  priceId: string
  amount: string  // Decimal serialized as string for snapshot safety
  currency: string
  pricingModel: string
  resolvedAt: Date
}
