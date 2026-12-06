/**
 * attendance.validator.ts
 *
 * Zod schemas cho Attendance domain inputs.
 * Validate tại tầng service trước khi gọi repository.
 */

import { z } from 'zod'

// ----------------------------------------------------------------
// AttendanceStatus enum — mirror của Prisma enum
// ----------------------------------------------------------------
export const attendanceStatusEnum = z.enum([
  'PENDING',
  'PRESENT',
  'ABSENT',
  'LATE',
  'EXCUSED',
])

export type AttendanceStatusEnum = z.infer<typeof attendanceStatusEnum>

// ----------------------------------------------------------------
// recordAttendance schema
// ----------------------------------------------------------------
export const recordAttendanceSchema = z
  .object({
    classSessionId: z.string().min(1, 'classSessionId is required'),
    classScheduleId: z.string().min(1, 'classScheduleId is required'),
    studentId: z.string().min(1).optional(),
    customerProfileId: z.string().min(1).optional(),
    status: attendanceStatusEnum,
    note: z.string().max(500).optional(),
  })
  .refine((data) => !!(data.customerProfileId || data.studentId), {
    message: 'Either customerProfileId or studentId must be provided',
  })

export type RecordAttendanceSchema = z.infer<typeof recordAttendanceSchema>

// ----------------------------------------------------------------
// bulkPrepare schema — tạo PENDING records cho cả lớp
// (tùy chọn, không bắt buộc cho Phase 2)
// ----------------------------------------------------------------
export const bulkPrepareSchema = z
  .object({
    classSessionId: z.string().min(1, 'classSessionId is required'),
    classScheduleId: z.string().min(1, 'classScheduleId is required'),
    studentIds: z.array(z.string().min(1)).optional(),
    customerProfileIds: z.array(z.string().min(1)).optional(),
  })
  .refine((data) => !!((data.customerProfileIds && data.customerProfileIds.length > 0) || (data.studentIds && data.studentIds.length > 0)), {
    message: 'At least one participant ID required',
  })

export type BulkPrepareSchema = z.infer<typeof bulkPrepareSchema>

// ----------------------------------------------------------------
// lockSessionAttendance schema
// ----------------------------------------------------------------
export const lockSessionAttendanceSchema = z.object({
  classSessionId: z.string().min(1, 'classSessionId is required'),
  lockedBy: z.string().min(1, 'lockedBy is required'),
})

export type LockSessionAttendanceSchema = z.infer<typeof lockSessionAttendanceSchema>

export { attendanceStatusEnum as AttendanceStatusEnum }
