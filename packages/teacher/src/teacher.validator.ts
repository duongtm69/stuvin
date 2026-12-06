/**
 * teacher.validator.ts — Zod schemas for the Teacher domain
 *
 * Rule: ALL inputs to service methods must pass through Zod validation.
 * Do NOT add business logic here — only shape/format validation.
 */

import { z } from 'zod'

const teacherStatusEnum = z.enum(['ACTIVE', 'INACTIVE', 'ON_LEAVE'])

// ----------------------------------------------------------------
// Reusable field schemas
// ----------------------------------------------------------------
const phoneSchema = z
  .string()
  .regex(/^[0-9+\-\s()]+$/, 'Invalid phone number format')
  .min(9)
  .max(20)
  .optional()

const emailSchema = z.string().email('Invalid email address').optional()

// ----------------------------------------------------------------
// Create teacher
// ----------------------------------------------------------------
export const createTeacherSchema = z.object({
  fullName: z.string().min(1, 'Full name is required').max(100),
  userId: z.string().cuid('Invalid userId format').optional(),
  phone: phoneSchema,
  email: emailSchema,
  avatarUrl: z.string().url('Invalid URL format').optional(),
  bio: z.string().max(500).optional(),
  specialties: z.array(z.string().max(100)).max(20).optional().default([]),
  hourlyRate: z.number().int().nonnegative('Hourly rate must be >= 0').optional(),
  notes: z.string().max(1000).optional(),
})

export type CreateTeacherSchema = z.infer<typeof createTeacherSchema>

// ----------------------------------------------------------------
// Update teacher
// ----------------------------------------------------------------
export const updateTeacherSchema = z.object({
  fullName: z.string().min(1).max(100).optional(),
  userId: z.string().cuid('Invalid userId format').optional(),
  phone: phoneSchema,
  email: emailSchema,
  avatarUrl: z.string().url('Invalid URL format').optional(),
  bio: z.string().max(500).optional(),
  specialties: z.array(z.string().max(100)).max(20).optional(),
  hourlyRate: z.number().int().nonnegative().optional(),
  status: teacherStatusEnum.optional(),
  notes: z.string().max(1000).optional(),
})

export type UpdateTeacherSchema = z.infer<typeof updateTeacherSchema>

// ----------------------------------------------------------------
// List/filter teachers
// ----------------------------------------------------------------
export const listTeachersSchema = z.object({
  status: teacherStatusEnum.optional(),
  search: z.string().max(100).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
})


export type ListTeachersSchema = z.infer<typeof listTeachersSchema>
