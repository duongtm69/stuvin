/**
 * class.validator.ts — Zod schemas for the Class domain
 *
 * Rule: ALL inputs to service methods must pass through Zod validation.
 * Do NOT add business logic here — only shape/format validation.
 */

import { z } from 'zod'

const classScheduleStatusEnum = z.enum(['SCHEDULED', 'ONGOING', 'COMPLETED', 'CANCELLED'])
const enrollmentStatusEnum = z.enum(['ACTIVE', 'WAITLISTED', 'CANCELLED', 'COMPLETED'])

// ----------------------------------------------------------------
// ClassSchedule schemas
// ----------------------------------------------------------------

export const createClassScheduleSchema = z.object({
  instructorProfileId: z.string().min(1).optional(),
  teacherId: z.string().min(1).optional(),
  name: z.string().min(1, 'Name is required').max(200),
  description: z.string().max(1000).optional(),
  startAt: z.coerce.date(),
  endAt: z.coerce.date(),
  /**
   * RRULE string (RFC 5545). VD: "FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261231T170000Z"
   * Không validate nội dung RRULE ở đây — parse/validate bằng rrule library khi cần tính ngày.
   */
  recurringRule: z.string().max(500).optional(),
  capacity: z.number().int().nonnegative().optional(),
  maxCapacity: z.number().int().nonnegative().optional(),
  locationId: z.string().optional(),
  roomId: z.string().optional(),
  enrollmentFeeAmount: z.string().regex(/^\d+(\.\d+)?$/).optional(),
  enrollmentFeeCurrency: z.string().length(3).optional(),
  // STUVIN Parity Fields
  classType: z.enum(['CLASS', 'WORKSHOP', 'PRIVATE_CLASS', 'COURSE', 'SEMESTER']).optional(),
  scheduleType: z.enum(['ONE_OFF', 'RECURRING', 'SINGLE']).optional(),
  isPrivate: z.boolean().optional(),
  enableWaitlist: z.boolean().optional(),
  allowPayLater: z.boolean().optional(),
  priceType: z.string().optional(),
  payRateAmount: z.string().regex(/^\d+(\.\d+)?$/).optional(),
  bannerImageUrl: z.string().optional(),
  photoOfHostUrl: z.string().optional(),
  deliveryMode: z.enum(['IN_PERSON', 'ONLINE']).optional(),
  onlineMeetingUrl: z.string().optional(),
  manuallySendLocation: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
  bookingWindowDays: z.number().int().nonnegative().optional(),
  cancellationCutoffHours: z.number().int().nonnegative().optional(),
  skillLevel: z.string().optional(),
  ageRestriction: z.string().optional(),
  specialInstructions: z.string().max(2000).optional(),
  additionalInstructors: z.array(z.object({
    instructorId: z.string().optional(),
    payRate: z.string().optional(),
  })).optional(),
  occurrences: z.array(z.object({
    startAt: z.coerce.date(),
    endAt: z.coerce.date(),
  })).optional(),
}).refine(
  (data) => Boolean(data.instructorProfileId || data.teacherId),
  { message: 'instructorProfileId is required', path: ['instructorProfileId'] },
).refine(
  (data) => data.endAt > data.startAt,
  { message: 'endAt must be after startAt', path: ['endAt'] },
).refine(
  (data) => (data.classType !== 'PRIVATE_CLASS' && data.isPrivate !== true) || (data.maxCapacity ?? data.capacity ?? 0) >= 1,
  { message: 'Private class capacity must be at least 1', path: ['maxCapacity'] },
)

export type CreateClassScheduleSchema = z.infer<typeof createClassScheduleSchema>

export const updateClassScheduleSchema = z.object({
  instructorProfileId: z.string().min(1).optional(),
  teacherId: z.string().min(1).optional(),
  name: z.string().min(1).max(200).optional(),
  description: z.string().max(1000).optional(),
  startAt: z.coerce.date().optional(),
  endAt: z.coerce.date().optional(),
  recurringRule: z.string().max(500).optional(),
  capacity: z.number().int().nonnegative().optional(),
  maxCapacity: z.number().int().nonnegative().optional(),
  status: classScheduleStatusEnum.optional(),
  locationId: z.string().optional(),
  roomId: z.string().optional(),
  enrollmentFeeAmount: z.string().regex(/^\d+(\.\d+)?$/).nullable().optional(),
  enrollmentFeeCurrency: z.string().length(3).nullable().optional(),
  classType: z.enum(['CLASS', 'WORKSHOP', 'PRIVATE_CLASS', 'COURSE', 'SEMESTER']).optional(),
  scheduleType: z.enum(['ONE_OFF', 'RECURRING', 'SINGLE']).optional(),
  isPrivate: z.boolean().optional(),
  enableWaitlist: z.boolean().optional(),
  allowPayLater: z.boolean().optional(),
  priceType: z.string().optional(),
  payRateAmount: z.string().regex(/^\d+(\.\d+)?$/).nullable().optional(),
  bannerImageUrl: z.string().nullable().optional(),
  photoOfHostUrl: z.string().nullable().optional(),
  deliveryMode: z.enum(['IN_PERSON', 'ONLINE']).optional(),
  onlineMeetingUrl: z.string().nullable().optional(),
  manuallySendLocation: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
  bookingWindowDays: z.number().int().nonnegative().optional(),
  cancellationCutoffHours: z.number().int().nonnegative().optional(),
  skillLevel: z.string().optional(),
  ageRestriction: z.string().optional(),
  specialInstructions: z.string().max(2000).nullable().optional(),
  additionalInstructors: z.array(z.object({
    instructorId: z.string().optional(),
    payRate: z.string().optional(),
  })).optional(),
})


export type UpdateClassScheduleSchema = z.infer<typeof updateClassScheduleSchema>

export const listClassSchedulesSchema = z.object({
  status: classScheduleStatusEnum.optional(),
  instructorProfileId: z.string().optional(),
  teacherId: z.string().optional(),
  search: z.string().max(100).optional(),
  dateFrom: z.coerce.date().optional(),
  dateTo: z.coerce.date().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
})


export type ListClassSchedulesSchema = z.infer<typeof listClassSchedulesSchema>

// ----------------------------------------------------------------
// Enrollment schemas
// ----------------------------------------------------------------

export const createEnrollmentSchema = z.object({
  customerProfileId: z.string().optional(),
  studentId: z.string().optional(),
  classScheduleId: z.string().min(1, 'classScheduleId is required'),
  classSessionId: z.string().optional(),
  entitlementId: z.string().optional(),
  notes: z.string().max(500).optional(),
}).refine(
  (data) => Boolean(data.customerProfileId || data.studentId),
  { message: 'Either customerProfileId or studentId must be provided', path: ['customerProfileId'] },
)

export type CreateEnrollmentSchema = z.infer<typeof createEnrollmentSchema>

// ----------------------------------------------------------------
// ClassSession schemas
// ----------------------------------------------------------------
const classSessionStatusEnum = z.enum(['SCHEDULED', 'ONGOING', 'COMPLETED', 'CANCELLED'])

export const createClassSessionSchema = z.object({
  classScheduleId: z.string().min(1, 'classScheduleId is required'),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
  overrideInstructorProfileId: z.string().optional(),
  overrideTeacherId: z.string().optional(),
  overrideRoomId: z.string().optional(),
  overrideNote: z.string().max(500).optional(),
}).refine(
  (data) => data.endsAt > data.startsAt,
  { message: 'endsAt must be after startsAt', path: ['endsAt'] },
)

export type CreateClassSessionSchema = z.infer<typeof createClassSessionSchema>

export const updateClassSessionSchema = z.object({
  startsAt: z.coerce.date().optional(),
  endsAt: z.coerce.date().optional(),
  status: classSessionStatusEnum.optional(),
  overrideInstructorProfileId: z.string().optional(),
  overrideTeacherId: z.string().optional(),
  overrideRoomId: z.string().optional(),
  overrideNote: z.string().max(500).optional(),
  expectedVersion: z.number().int().positive().optional(),
  version: z.number().int().positive().optional(),
})

export type UpdateClassSessionSchema = z.infer<typeof updateClassSessionSchema>

export { classScheduleStatusEnum, enrollmentStatusEnum, classSessionStatusEnum }

// ----------------------------------------------------------------
// ClassSession range query schema (for /api/class-sessions)
// ----------------------------------------------------------------

export const listSessionsByDateRangeSchema = z.object({
  from: z.coerce.date(),
  to: z.coerce.date(),
  instructorProfileId: z.string().optional(),
  teacherId: z.string().optional(),
  status: z.enum(['SCHEDULED', 'ONGOING', 'COMPLETED', 'CANCELLED']).optional(),
  locationId: z.string().optional(),
}).refine(
  (data) => data.to >= data.from,
  { message: 'to must be >= from', path: ['to'] },
)

export type ListSessionsByDateRangeSchema = z.infer<typeof listSessionsByDateRangeSchema>
