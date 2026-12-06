import { z } from 'zod'

export const studioAiAgentSettingsPatchSchema = z.object({
  enabled: z.boolean(),
  operatingHours: z.enum(['ALWAYS', 'OUTSIDE_HOURS', 'DISABLED']),
  businessHours: z.object({
    start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  }).strict().refine((hours) => hours.start !== hours.end).nullable(),
  tone: z.enum(['WARM_ENCOURAGING', 'PROFESSIONAL', 'YOUTHFUL']),
  escalateOnRefund: z.boolean(),
  escalateLowConfidence: z.boolean(),
  confidenceThreshold: z.number().min(0).max(1),
  handoffMessage: z.string().max(1000),
  customPromptInstructions: z.string().max(5000),
  faqs: z.array(z.object({
    id: z.string().min(1).max(100),
    question: z.string().trim().min(1).max(500),
    answer: z.string().trim().min(1).max(5000),
    category: z.enum(['GENERAL', 'SCHEDULE', 'PRICING', 'POLICIES', 'FACILITIES']),
    enabled: z.boolean(),
  }).strict()).max(100),
}).partial().strict()
