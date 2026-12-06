/**
 * teacher.types.ts — Type definitions for the Teacher domain
 *
 * Rule: Types live here. No business logic.
 * All IDs are strings (cuid). All dates are Date objects (not strings).
 */

export type TeacherStatus = 'ACTIVE' | 'INACTIVE' | 'ON_LEAVE'

// ----------------------------------------------------------------
// Context passed to every service method
// ----------------------------------------------------------------
export interface TenantContext {
  organizationId: string
  userId: string
  role: string
  permissions: string[]
}

// ----------------------------------------------------------------
// Domain entity (Compatibility Shim for R3-B)
// ----------------------------------------------------------------
export interface Teacher {
  id: string
  organizationId: string
  userId: string | null
  fullName: string
  phone: string | null
  email: string | null
  avatarUrl: string | null
  bio: string | null
  specialties: string[]
  hourlyRate: number | null
  status: TeacherStatus
  notes: string | null
  createdAt: Date
  updatedAt: Date
  deletedAt: Date | null
  deletedBy: string | null
}

// ----------------------------------------------------------------
// Input types — validated by Zod schemas in teacher.validator.ts
// ----------------------------------------------------------------
export interface CreateTeacherInput {
  fullName: string
  userId?: string
  phone?: string
  email?: string
  avatarUrl?: string
  bio?: string
  specialties?: string[]
  hourlyRate?: number
  notes?: string
}

export interface UpdateTeacherInput {
  fullName?: string
  userId?: string
  phone?: string
  email?: string
  avatarUrl?: string
  bio?: string
  specialties?: string[]
  hourlyRate?: number
  status?: TeacherStatus
  notes?: string
}

export interface ListTeachersInput {
  status?: TeacherStatus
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

// ----------------------------------------------------------------
// Cross-domain public contract
// ----------------------------------------------------------------

/**
 * TeacherAssignability — kiểu trả về của isTeacherAssignable().
 *
 * Discriminated union: caller dùng assignable để phân nhánh,
 * reason code để hiển thị thông báo phù hợp:
 *   NOT_FOUND → "Giáo viên không tồn tại trong tổ chức này"
 *   INACTIVE  → "Giáo viên đã ngừng hợp tác — không thể xếp lịch mới"
 *   ON_LEAVE  → "Giáo viên đang nghỉ phép — khi quay lại mới có thể xếp lớp"
 *
 * Quan trọng: reason là mã lỗi (not string message) để UI có thể i18n
 * và class/ không phụ thuộc vào format chuỗi cụ thể của teacher domain.
 */
export type TeacherAssignability =
  | { assignable: true }
  | { assignable: false; reason: 'NOT_FOUND' | 'INACTIVE' | 'ON_LEAVE' }
