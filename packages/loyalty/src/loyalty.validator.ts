import { z } from 'zod'

export const updateProgramSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  status: z.enum(['ACTIVE', 'PAUSED', 'ARCHIVED']).optional(),
  pointsPer1000Vnd: z.number().int().min(1).max(1000).optional(),
  pointsForCheckIn: z.number().int().min(0).max(500).optional(),
  pointsForReferral: z.number().int().min(0).max(10000).optional(),
  pointsPerCredit: z.number().int().min(1).max(10000).optional(),
})

export const upsertTierSchema = z.object({
  name: z.string().min(1).max(50),
  minPoints: z.number().int().min(0),
  bonusMultiplier: z.number().min(1.0).max(10.0).default(1.0),
  perks: z.record(z.unknown()).optional(),
  position: z.number().int().min(1),
})

export const redeemPointsSchema = z.object({
  credits: z.number().int().min(1).max(100),
  idempotencyKey: z.string().min(1).max(255),
})

export const generateReferralCodeSchema = z.object({
  customerId: z.string().min(1),
})

export const qualifyReferralSchema = z.object({
  referralCode: z.string().min(1).max(50),
  newCustomerId: z.string().min(1),
  idempotencyKey: z.string().min(1).max(255),
})

export type UpdateProgramInput = z.infer<typeof updateProgramSchema>
export type UpsertTierInput = z.infer<typeof upsertTierSchema>
export type RedeemPointsBody = z.infer<typeof redeemPointsSchema>
