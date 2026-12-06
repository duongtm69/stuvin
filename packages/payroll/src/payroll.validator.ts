/**
 * packages/payroll/src/payroll.validator.ts
 *
 * Zod schemas cho tất cả input của payroll service.
 * Validate ở tầng API/handler trước khi vào service.
 */

import { z } from 'zod'

// ================================================================
// Period format validator — "2026-08"
// ================================================================

export const periodStringSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Period must be in "YYYY-MM" format (e.g. "2026-08")')

// ================================================================
// Schemas
// ================================================================

export const calculatePeriodSchema = z.object({
  period: periodStringSchema,
  teacherIds: z.array(z.string()).optional(),
  instructorProfileIds: z.array(z.string()).optional(),
  staffProfileIds: z.array(z.string()).optional(),
  processedBy: z.string().min(1).optional(),
})

export const addAllowanceSchema = z.object({
  periodId: z.string(),
  teacherId: z.string().optional(),
  instructorProfileId: z.string().optional(),
  staffProfileId: z.string().optional(),
  amount: z
    .number()
    .positive('Allowance amount must be positive')
    .max(100_000_000, 'Allowance exceeds maximum (100M VND)'),
  description: z.string().min(1).max(500),
})

export const approvePeriodSchema = z.object({
  periodId: z.string(),
})

export const createPayConfigSchema = z.object({
  teacherId: z.string().optional(),
  instructorProfileId: z.string().optional(),
  staffProfileId: z.string().optional(),
  baseSalary: z.number().nonnegative().max(100_000_000).optional(),
  ratePerSession: z.number().nonnegative().max(10_000_000).optional(),
  currency: z.string().length(3).optional(),

  effectiveFrom: z.date().optional(),
  note: z.string().max(500).optional(),
}).refine(
  (data) => data.baseSalary != null || data.ratePerSession != null,
  { message: 'At least one of baseSalary or ratePerSession must be provided' },
).refine(
  (data) => data.instructorProfileId != null || data.teacherId != null || data.staffProfileId != null,
  { message: 'At least one of instructorProfileId, teacherId, or staffProfileId must be provided' },
)

// Inferred types
export type CalculatePeriodInput = z.infer<typeof calculatePeriodSchema>
export type AddAllowanceInput = z.infer<typeof addAllowanceSchema>
export type ApprovePeriodInput = z.infer<typeof approvePeriodSchema>
export type CreatePayConfigInput = z.infer<typeof createPayConfigSchema>
