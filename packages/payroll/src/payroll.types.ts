/**
 * packages/payroll/src/payroll.types.ts
 *
 * Domain types cho payroll/ — pattern tương tự attendance/ domain.
 * TenantContext và Prisma model types định nghĩa local.
 */

// Payroll Prisma model types — defined locally until prisma generate
// runs the new migration. After `prisma generate`, these should be
// replaced with: import type { TeacherPayConfig, ... } from '@stuvin/db'
export interface TeacherPayConfig {
  id: string
  organizationId: string
  teacherId?: string
  instructorProfileId?: string | null
  staffProfileId?: string | null
  baseSalary: unknown | null   // Decimal in DB
  ratePerSession: unknown | null  // Decimal in DB
  baseAmount?: unknown | null    // Decimal in DB (STUVIN session base pay)
  perStudentBonus?: unknown | null // Decimal in DB (Headcount bonus)
  currency: string
  effectiveFrom: Date
  effectiveTo: Date | null
  note: string | null
  createdAt: Date
  updatedAt: Date
}

export type StaffPayConfig = TeacherPayConfig
export type InstructorPayConfig = TeacherPayConfig

export interface TeacherPayRate {
  id?: string
  organizationId: string
  teacherId?: string
  instructorProfileId?: string | null
  staffProfileId?: string | null
  baseAmount: number | null
  perStudentBonus: number | null
  ratePerSession?: number | null
  currency: string
  effectiveFrom: Date
  effectiveTo?: Date | null
}

export interface SessionPayrollRecord {
  id: string
  organizationId: string
  classSessionId: string
  teacherId?: string
  instructorProfileId?: string | null
  staffProfileId?: string | null
  isSubstitute: boolean
  attendeeCount: number
  basePay: number | unknown
  bonusPay: number | unknown
  totalPay: number | unknown
  currency: string
  calculatedAt: Date
  calculatedBy: string | null
  createdAt: Date
  updatedAt: Date
}

export interface CalculateSessionPayrollResult {
  success: boolean
  record: SessionPayrollRecord
  teacherId?: string
  instructorProfileId?: string | null
  staffProfileId?: string | null
  isSubstitute: boolean
  attendeeCount: number
  basePay: number
  bonusPay: number
  totalPay: number
  currency: string
}

export interface SubstituteInstructorInput {
  substituteInstructorProfileId?: string | null
  substituteTeacherId?: string | null // null reverts to original scheduled teacher
  reason?: string | null | undefined
}

export interface SubstituteInstructorResult {
  success: boolean
  classSessionId: string
  originalTeacherId: string
  effectiveTeacherId: string
  originalInstructorProfileId?: string | null
  effectiveInstructorProfileId?: string | null
  isSubstitute: boolean
  payrollStatus: 'RECALCULATED' | 'PENDING_SESSION_COMPLETION' | 'LOCKED_PERIOD_WARNING'
  payrollAmount?: number
  currency?: string
  warning?: string
}

export interface PayrollPeriod {
  id: string
  organizationId: string
  period: string
  status: PayrollPeriodStatus
  processedBy: string | null
  processedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

export interface PayrollRecord {
  id: string
  organizationId: string
  periodId: string | null
  teacherId?: string
  instructorProfileId?: string | null
  staffProfileId?: string | null
  classSessionId?: string | null
  attendeeCount?: number | null
  basePay?: unknown | null
  bonusPay?: unknown | null
  totalPay?: unknown | null
  totalAmount: unknown   // Decimal in DB
  currency: string
  calculatedAt: Date | null
  calculatedBy: string | null
  components?: PayrollComponent[]
  createdAt: Date
  updatedAt: Date
}

export interface PayrollComponent {
  id: string
  organizationId: string
  recordId: string
  type: PayrollComponentType
  amount: unknown   // Decimal in DB
  sessionCount: number | null
  ratePerSession: unknown | null  // Decimal in DB
  description: string | null
  createdAt: Date
}

// ================================================================
// TenantContext — local definition (pattern của attendance/ domain)
// ================================================================

export interface TenantContext {
  organizationId: string
  userId: string
  role?: string
  permissions: string[]
  currency?: string
  timezone?: string
}


// ================================================================
// Enums — defined locally, không import từ @stuvin/db
// (Prisma enums chỉ có sau prisma generate — same pattern as attendance/)
// ================================================================

export const PayrollPeriodStatus = {
  DRAFT:      'DRAFT',
  PROCESSING: 'PROCESSING',
  PROCESSED:  'PROCESSED',
  LOCKED:     'LOCKED',
} as const
export type PayrollPeriodStatus = typeof PayrollPeriodStatus[keyof typeof PayrollPeriodStatus]

export const PayrollComponentType = {
  BASE_SALARY: 'BASE_SALARY',
  PER_SESSION: 'PER_SESSION',
  ALLOWANCE:   'ALLOWANCE',
} as const
export type PayrollComponentType = typeof PayrollComponentType[keyof typeof PayrollComponentType]

// ================================================================
// Period format helpers
// ================================================================

/**
 * PayrollPeriodString — format "YYYY-MM" (VD: "2026-08").
 * Dùng string thay DateTime để tránh timezone edge case khi so sánh tháng.
 */
export type PayrollPeriodString = string

/**
 * localTimeToUtc — Converts wall-clock time in a given timezone to UTC Date instance accurately.
 * Handles standard time and DST without fixed 24h day multipliers.
 */
export function localTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string,
): Date {
  let target = new Date(Date.UTC(year, month - 1, day, hour, minute, second))
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  })

  for (let i = 0; i < 3; i++) {
    const parts = formatter.formatToParts(target)
    const p: Record<string, string> = {}
    parts.forEach(({ type, value }) => { p[type] = value })
    let h = parseInt(p.hour || '0', 10)
    if (h === 24) h = 0
    const currentLocalUtc = Date.UTC(
      parseInt(p.year || '1970', 10),
      parseInt(p.month || '1', 10) - 1,
      parseInt(p.day || '1', 10),
      h,
      parseInt(p.minute || '0', 10),
      parseInt(p.second || '0', 10),
    )
    const desiredLocalUtc = Date.UTC(year, month - 1, day, hour, minute, second)
    const diff = desiredLocalUtc - currentLocalUtc
    if (diff === 0) break
    target = new Date(target.getTime() + diff)
  }
  return target
}

/**
 * parsePeriod — "YYYY-MM" + timezone → { year, month, periodStartUtc, nextPeriodStartUtc }
 * periodStartUtc = 00:00:00 local time converted to UTC
 * nextPeriodStartUtc = 00:00:00 local time on 1st of next month converted to UTC (EXCLUSIVE boundary)
 */
export function parsePeriod(
  period: PayrollPeriodString,
  timezone = 'Asia/Ho_Chi_Minh',
): {
  year: number
  month: number
  periodStartUtc: Date
  nextPeriodStartUtc: Date
} {
  const [yearStr, monthStr] = period.split('-')
  const year = parseInt(yearStr!, 10)
  const month = parseInt(monthStr!, 10)

  if (
    isNaN(year) || isNaN(month) ||
    month < 1 || month > 12 ||
    yearStr!.length !== 4
  ) {
    throw new Error(`Invalid period format: "${period}". Expected "YYYY-MM" (e.g. "2026-08").`)
  }

  const periodStartUtc = localTimeToUtc(year, month, 1, 0, 0, 0, timezone)
  const nextYear = month === 12 ? year + 1 : year
  const nextMonth = month === 12 ? 1 : month + 1
  const nextPeriodStartUtc = localTimeToUtc(nextYear, nextMonth, 1, 0, 0, 0, timezone)

  return { year, month, periodStartUtc, nextPeriodStartUtc }
}

// ================================================================
// Input types
// ================================================================

export interface CalculatePeriodInput {
  /** "2026-08" format */
  period: PayrollPeriodString
  /** undefined = tính toàn bộ giáo viên có config trong org */
  teacherIds?: string[]
  instructorProfileIds?: string[]
  staffProfileIds?: string[]
  /** userId hoặc 'system:payroll-worker' — ghi vào audit trail */
  processedBy: string
}

export interface AddAllowanceInput {
  periodId: string
  teacherId: string
  instructorProfileId?: string
  staffProfileId?: string
  amount: number
  description: string
}

export interface ApprovePeriodInput {
  periodId: string
}

export interface CreatePayConfigInput {
  teacherId?: string
  instructorProfileId?: string
  staffProfileId?: string
  baseSalary?: number
  ratePerSession?: number
  currency?: string
  effectiveFrom?: Date
  note?: string
}

// ================================================================
// Result types — discriminated unions (không throw, caller tự xử lý)
// ================================================================

export type PayrollWriteResult =
  | { success: true; periodId: string; recordCount: number }
  | { success: false; reason: 'PERIOD_LOCKED'; period: string }
  | { success: false; reason: 'ALREADY_PROCESSING'; period: string }

export type AllowanceResult =
  | { success: true; componentId: string; newTotal: number }
  | { success: false; reason: 'PERIOD_LOCKED'; periodId: string }
  | { success: false; reason: 'RECORD_NOT_FOUND'; teacherId: string }

export type ApproveResult =
  | { success: true; periodId: string }
  | { success: false; reason: 'NOT_PROCESSED'; currentStatus: string }
  | { success: false; reason: 'ALREADY_LOCKED' }

// ================================================================
// Calculator input/output types (pure — không phụ thuộc DB)
// ================================================================

export interface SessionForPayroll {
  id: string
  startsAt: Date
  overrideTeacherId?: string | null
  scheduleTeacherId?: string
  overrideInstructorProfileId?: string | null
  scheduleInstructorProfileId?: string
}

export interface PayConfigSnapshot {
  baseSalary: number | null
  ratePerSession: number | null
  currency: string
}

export interface ComponentDraft {
  type: 'BASE_SALARY' | 'PER_SESSION' | 'ALLOWANCE'
  amount: number
  sessionCount?: number
  ratePerSession?: number
  description: string
}
