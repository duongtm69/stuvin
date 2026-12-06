/**
 * student.validator.ts — Zod schemas for the Student domain
 *
 * Rule: ALL inputs to service methods must pass through Zod validation.
 * Do NOT add business logic here — only shape/format validation.
 */

import { z } from 'zod'

const genderEnum = z.enum(['MALE', 'FEMALE', 'OTHER'])
const statusEnum = z.enum(['ACTIVE', 'INACTIVE', 'GRADUATED', 'SUSPENDED'])

// ----------------------------------------------------------------
// Reusable field schemas for CREATE (empty string/null/undefined -> undefined)
// ----------------------------------------------------------------
const createPhoneSchema = z
  .union([
    z.string().regex(/^[0-9+\-\s()]+$/, 'Invalid phone number format').min(9).max(20),
    z.literal(''),
    z.null(),
    z.undefined(),
  ])
  .transform((val) => (val === '' || val === null ? undefined : val))

const createEmailSchema = z
  .union([
    z.string().email('Invalid email address'),
    z.literal(''),
    z.null(),
    z.undefined(),
  ])
  .transform((val) => (val === '' || val === null ? undefined : val))

const createDateOfBirthSchema = z
  .union([
    z.coerce.date().refine((d) => !isNaN(d.getTime()) && d <= new Date(), 'Ngày sinh không thể ở tương lai'),
    z.literal(''),
    z.null(),
    z.undefined(),
  ])
  .transform((val) => (val === '' || val === null ? undefined : val))

const createGenderSchema = z
  .union([genderEnum, z.literal(''), z.null(), z.undefined()])
  .transform((val) => (val === '' || val === null ? undefined : val))

const createNotesSchema = z
  .union([z.string().max(1000), z.literal(''), z.null(), z.undefined()])
  .transform((val) => (val === '' || val === null ? undefined : val))

// ----------------------------------------------------------------
// Reusable field schemas for UPDATE (undefined -> undefined [leave unchanged], empty string/null -> null [explicitly clear])
// ----------------------------------------------------------------
const updatePhoneSchema = z
  .union([
    z.string().regex(/^[0-9+\-\s()]+$/, 'Invalid phone number format').min(9).max(20),
    z.literal(''),
    z.null(),
    z.undefined(),
  ])
  .transform((val) => (val === '' || val === null ? null : val))

const updateEmailSchema = z
  .union([
    z.string().email('Invalid email address'),
    z.literal(''),
    z.null(),
    z.undefined(),
  ])
  .transform((val) => (val === '' || val === null ? null : val))

const updateDateOfBirthSchema = z
  .union([
    z.coerce.date().refine((d) => !isNaN(d.getTime()) && d <= new Date(), 'Ngày sinh không thể ở tương lai'),
    z.literal(''),
    z.null(),
    z.undefined(),
  ])
  .transform((val) => (val === '' || val === null ? null : val))

const updateGenderSchema = z
  .union([genderEnum, z.literal(''), z.null(), z.undefined()])
  .transform((val) => (val === '' || val === null ? null : val))

const updateNotesSchema = z
  .union([z.string().max(1000), z.literal(''), z.null(), z.undefined()])
  .transform((val) => (val === '' || val === null ? null : val))

// ----------------------------------------------------------------
// Create student
// ----------------------------------------------------------------
export const createStudentSchema = z.object({
  fullName: z.string().min(1, 'Full name is required').max(100),
  dateOfBirth: createDateOfBirthSchema,
  gender: createGenderSchema,
  phone: createPhoneSchema,
  email: createEmailSchema,
  guardianName: z.string().max(100).optional(),
  guardianPhone: createPhoneSchema,
  guardianEmail: createEmailSchema,
  notes: createNotesSchema,
})

export type CreateStudentSchema = z.infer<typeof createStudentSchema>

// ----------------------------------------------------------------
// Update student
// ----------------------------------------------------------------
export const updateStudentSchema = z.object({
  fullName: z.string().min(1).max(100).optional(),
  dateOfBirth: updateDateOfBirthSchema,
  gender: updateGenderSchema,
  phone: updatePhoneSchema,
  email: updateEmailSchema,
  guardianName: z.string().max(100).optional(),
  guardianPhone: updatePhoneSchema,
  guardianEmail: updateEmailSchema,
  status: statusEnum.optional(),
  notes: updateNotesSchema,
})

export type UpdateStudentSchema = z.infer<typeof updateStudentSchema>

// ----------------------------------------------------------------
// List/filter students
// ----------------------------------------------------------------
export const listStudentsSchema = z.object({
  status: statusEnum.optional(),
  search: z.string().max(100).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
})

export type ListStudentsSchema = z.infer<typeof listStudentsSchema>
