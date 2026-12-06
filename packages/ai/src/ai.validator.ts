import { z } from 'zod'

export const generateReportInsightSchema = z.object({
  days: z.number().int().min(1).max(90).default(30),
}).strict()

export const generateMarketingCopySchema = z.object({
  campaignName: z.string().min(1).max(100),
  offeringName: z.string().max(100).optional(),
  discountPercent: z.number().min(1).max(100).optional(),
  targetAudience: z.string().max(100).optional(),
  tone: z.enum(['FRIENDLY', 'URGENT', 'LUXURY', 'PROFESSIONAL']).optional().default('FRIENDLY'),
})

export type GenerateReportInsightInput = z.infer<typeof generateReportInsightSchema>
export type GenerateMarketingCopyInput = z.infer<typeof generateMarketingCopySchema>
