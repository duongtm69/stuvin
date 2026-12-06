import { z } from 'zod'
import { CatalogPriceSchema } from './catalog-price'

export const OFFERING_TYPES = [
  'CLASS',
  'CREDIT_PACK',
  'MEMBERSHIP',
  'SERVICE',
  'RETAIL_PRODUCT',
  'GIFT_CARD',
  'FAMILY_MEMBERSHIP',
  'CORPORATE_MEMBERSHIP',
  'GIFT_MEMBERSHIP',
  'BUNDLE_PACKAGE',
  'INTRO_OFFER',
] as const

const contractFields = {
  entitlementType: z.enum(['CREDIT_BASED', 'UNLIMITED', 'TIME_ACCESS']).nullable().optional(),
  creditsPerPeriod: z.number().int().positive().max(2147483647).nullable().optional(),
  intervalUnit: z.enum(['DAY', 'WEEK', 'MONTH', 'YEAR']).nullable().optional(),
  intervalCount: z.number().int().positive().max(10000).nullable().optional(),
  rolloverPolicy: z.enum(['EXPIRE', 'ROLLOVER_ALL']).nullable().optional(),
}

export const CreateOfferingSchema = z.object({
  ...contractFields,
  name: z.string().min(1, 'Tên dịch vụ không được để trống').max(200),
  description: z.string().optional().nullable(),
  type: z.enum(OFFERING_TYPES).optional(),
  locationIds: z.array(z.string()).optional(),
  featuredAtCheckout: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
  sortOrder: z.number().int().optional(),
  isAllLocations: z.boolean().optional(),
  isNetworkPass: z.boolean().optional(),
  networkId: z.string().optional().nullable(),
})

export const ActivateOfferingSchema = z.object({
  expectedVersion: z.number().int().min(1, 'expectedVersion is required and must be >= 1'),
})

export const ArchiveOfferingSchema = z.object({
  expectedVersion: z.number().int().min(1, 'expectedVersion is required and must be >= 1'),
})

export const UpdateOfferingSchema = z.object({
  ...contractFields,
  name: z.string().min(1, 'Tên dịch vụ không được để trống').max(200).optional(),
  description: z.string().optional().nullable(),
  type: z.enum(OFFERING_TYPES).optional(),
  locationIds: z.array(z.string()).optional(),
  featuredAtCheckout: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
  sortOrder: z.number().int().optional(),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']).optional(),
  isAllLocations: z.boolean().optional(),
  isNetworkPass: z.boolean().optional(),
  networkId: z.string().optional().nullable(),
  expectedVersion: z.number().int().min(1, 'expectedVersion must be >= 1').optional(),
})

export const CreateOfferingPriceSchema = CatalogPriceSchema.and(z.object({
  effectiveFrom: z.string().datetime().optional(),
  expectedVersion: z.number().int().min(1, 'expectedVersion is required and must be >= 1'),
}))
