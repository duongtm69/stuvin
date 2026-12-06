/**
 * student.types.ts — Type definitions for the Student domain
 *
 * Rule: Types live here. No business logic.
 * All IDs are strings (cuid). All dates are Date objects (not strings).
 */

import type { Gender } from '@stuvin/db'

// ----------------------------------------------------------------
// Context passed to every service method
// Injected by Next.js Middleware via AsyncLocalStorage
// ----------------------------------------------------------------
export interface TenantContext {
  organizationId: string
  userId: string
  role: string
  permissions: string[] // list of permissionKey strings
}

// ----------------------------------------------------------------
// Backward-compatible domain entity
// ----------------------------------------------------------------
export type StudentStatus = 'ACTIVE' | 'INACTIVE' | 'GRADUATED' | 'SUSPENDED'

export interface Student {
  id: string
  organizationId: string
  customerProfileId?: string | null
  fullName: string
  dateOfBirth: Date | null
  gender: Gender | null
  avatarUrl: string | null
  phone: string | null
  email: string | null
  guardianName: string | null
  guardianPhone: string | null
  guardianEmail: string | null
  status: StudentStatus
  isProspect: boolean
  notes: string | null
  createdAt: Date
  updatedAt: Date
  deletedAt: Date | null
  deletedBy: string | null
}

// ----------------------------------------------------------------
// Input types — validated by Zod schemas in student.validator.ts
// ----------------------------------------------------------------
export interface CreateStudentInput {
  fullName: string
  dateOfBirth?: Date
  gender?: Gender
  phone?: string
  email?: string
  guardianName?: string
  guardianPhone?: string
  guardianEmail?: string
  notes?: string
}

export interface UpdateStudentInput {
  fullName?: string
  dateOfBirth?: Date
  gender?: Gender
  phone?: string
  email?: string
  guardianName?: string
  guardianPhone?: string
  guardianEmail?: string
  status?: StudentStatus
  notes?: string
}

export interface ListStudentsInput {
  status?: StudentStatus
  search?: string
  page?: number
  pageSize?: number
}

export interface PaginatedResult<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
  hasNextPage: boolean
}
