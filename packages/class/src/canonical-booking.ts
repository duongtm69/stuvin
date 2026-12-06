import { Prisma, type Enrollment, type ClassSession, type ClassSchedule } from '@stuvin/db'

export const CAPACITY_CONSUMING_BOOKING_STATES = ['BOOKED', 'ACTIVE', 'ATTENDED'] as const
export type CapacityConsumingBookingState = (typeof CAPACITY_CONSUMING_BOOKING_STATES)[number]

export const CANONICAL_INITIAL_BOOKING_STATE = 'ACTIVE' as const

/**
 * Acquire canonical advisory lock for a class session occurrence.
 * Pattern: org:<organizationId>:session:<classSessionId>
 */
export async function acquireSessionLock(
  tx: Prisma.TransactionClient,
  organizationId: string,
  classSessionId: string,
): Promise<void> {
  const lockKey = `org:${organizationId}:session:${classSessionId}`
  if (typeof tx.$executeRaw === 'function') {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`
  }
}

export interface OccurrenceCapacityInfo {
  session: ClassSession
  schedule: ClassSchedule
  confirmedCount: number
  activeHoldsCount: number
  totalOccupied: number
  maxCapacity: number | null
  availableCapacity: number
  isCapacityFull: boolean
}

/**
 * Validates ClassSession occurrence and ClassSchedule bookability authorities.
 */
export function validateSessionBookability(
  session: ClassSession,
  schedule: ClassSchedule,
  options: { allowOngoing?: boolean } = {},
): void {
  if (session.status === 'CANCELLED') {
    throw new Error('BOOKING_SESSION_CANCELLED: Buổi học này đã bị hủy, không thể đặt chỗ.')
  }
  if (session.status === 'COMPLETED') {
    throw new Error('BOOKING_SESSION_COMPLETED: Buổi học này đã kết thúc, không thể đặt chỗ.')
  }
  if (schedule.status === 'CANCELLED') {
    throw new Error('BOOKING_SCHEDULE_CANCELLED: Lịch học này đã bị hủy, không thể đặt chỗ.')
  }
  if (schedule.status === 'COMPLETED') {
    throw new Error('BOOKING_SCHEDULE_COMPLETED: Lịch học này đã kết thúc, không thể đặt chỗ.')
  }

  const now = new Date()
  if (!options.allowOngoing && session.endsAt < now) {
    throw new Error('BOOKING_SESSION_PAST: Buổi học đã diễn ra trong quá khứ, không thể đặt chỗ.')
  }
}

/**
 * Compute canonical occupancy and available capacity for a specific ClassSession occurrence.
 * Must be called within a transaction under acquireSessionLock.
 */
export async function getOccurrenceOccupancyAndCapacity(
  tx: Prisma.TransactionClient,
  organizationId: string,
  classSessionId: string,
  classScheduleId?: string,
): Promise<OccurrenceCapacityInfo> {
  // 1. Fetch ClassSession with organization boundary check
  const session = await tx.classSession.findFirst({
    where: {
      id: classSessionId,
      organizationId,
      deletedAt: null,
    },
  })

  if (!session) {
    throw new Error(`CLASS_SESSION_NOT_FOUND: Buổi học không tồn tại hoặc không thuộc về studio này (${classSessionId})`)
  }

  // 2. Fetch ClassSchedule with organization boundary check
  const schedule = await tx.classSchedule.findFirst({
    where: {
      id: session.classScheduleId,
      organizationId,
      deletedAt: null,
    },
  })

  if (!schedule) {
    throw new Error(`CLASS_SCHEDULE_NOT_FOUND: Lịch học gốc không tồn tại (${session.classScheduleId})`)
  }

  // 3. Verify session-schedule consistency if scheduleId provided
  if (classScheduleId && session.classScheduleId !== classScheduleId) {
    throw new Error(`BOOKING_SESSION_SERIES_MISMATCH: Buổi học ${classSessionId} không thuộc về lịch học ${classScheduleId}`)
  }

  // 4. Validate bookability
  validateSessionBookability(session, schedule)

  // 5. Count confirmed active/booked/attended enrollments for this occurrence
  const confirmedCount = await tx.enrollment.count({
    where: {
      organizationId,
      classSessionId: session.id,
      status: { in: [...CAPACITY_CONSUMING_BOOKING_STATES] },
      deletedAt: null,
    },
  })

  // 6. Count active unexpired seat holds for this occurrence
  const now = new Date()
  const activeHoldsCount = await tx.onlineCheckoutSession.count({
    where: {
      organizationId,
      classSessionId: session.id,
      status: 'HELD',
      holdExpiresAt: { gt: now },
    },
  })

  const totalOccupied = confirmedCount + activeHoldsCount
  const maxCapacity = schedule.maxCapacity
  const isCapacityFull = maxCapacity !== null && totalOccupied >= maxCapacity
  const availableCapacity = maxCapacity === null ? 999999 : Math.max(0, maxCapacity - totalOccupied)

  return {
    session,
    schedule,
    confirmedCount,
    activeHoldsCount,
    totalOccupied,
    maxCapacity,
    availableCapacity,
    isCapacityFull,
  }
}

/**
 * Check if a customer already has an active, booked, or waitlisted booking in this occurrence.
 */
export async function checkDuplicateBooking(
  tx: Prisma.TransactionClient,
  organizationId: string,
  classSessionId: string,
  customerProfileId: string,
): Promise<Enrollment | null> {
  return await tx.enrollment.findFirst({
    where: {
      organizationId,
      classSessionId,
      customerProfileId,
      status: { in: ['BOOKED', 'ACTIVE', 'WAITLISTED'] },
      deletedAt: null,
    },
  })
}

/**
 * Sweeps and transitions expired seat holds to EXPIRED status.
 */
export async function expireStaleSeatHolds(tx: Prisma.TransactionClient): Promise<number> {
  const result = await tx.onlineCheckoutSession.updateMany({
    where: {
      status: 'HELD',
      holdExpiresAt: { lte: new Date() },
    },
    data: {
      status: 'EXPIRED',
    },
  })
  return result.count
}

export interface FinalizeBookingResult {
  success: boolean
  enrollment?: Enrollment | undefined
  reason?: string | undefined
  overbookedPrevented?: boolean | undefined
}

/**
 * Canonical booking finalizer: converts a held OnlineCheckoutSession into a confirmed Enrollment.
 * Thread-safe via canonical occurrence session lock.
 */
export async function finalizeBookingPayment(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string
    checkoutSessionId: string
    providerReference?: string | undefined
  },
): Promise<FinalizeBookingResult> {
  const { organizationId, checkoutSessionId } = params

  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`org:${organizationId}:checkout:${checkoutSessionId}`}))`

  // 1. Fetch OnlineCheckoutSession
  const checkoutSession = await tx.onlineCheckoutSession.findFirst({
    where: {
      id: checkoutSessionId,
      organizationId,
    },
  })

  if (!checkoutSession) {
    throw new Error(`CHECKOUT_SESSION_NOT_FOUND: Phiên đặt chỗ ${checkoutSessionId} không tồn tại`)
  }

  // Idempotent replay: already completed
  if (checkoutSession.status === 'COMPLETED') {
    const existingEnrollment = await tx.enrollment.findFirst({
      where: {
        organizationId,
        customerProfileId: checkoutSession.customerProfileId,
        classSessionId: checkoutSession.classSessionId,
        status: { in: ['BOOKED', 'ACTIVE'] },
        deletedAt: null,
      },
    })
    return {
      success: true,
      ...(existingEnrollment ? { enrollment: existingEnrollment } : {}),
    }
  }

  if (checkoutSession.status === 'CANCELLED' || checkoutSession.status === 'FAILED') {
    throw new Error('CHECKOUT_SESSION_CANCELLED: Phiên đặt chỗ đã bị hủy')
  }

  if (!checkoutSession.classSessionId) {
    throw new Error('CHECKOUT_SESSION_MISSING_SESSION: Phiên đặt chỗ không có mã buổi học (classSessionId)')
  }

  // 2. Acquire canonical occurrence advisory lock
  await acquireSessionLock(tx, organizationId, checkoutSession.classSessionId)

  // 3. Re-read session under lock
  const freshCheckout = await tx.onlineCheckoutSession.findUnique({
    where: { id: checkoutSession.id },
  })
  if (!freshCheckout || ['CANCELLED', 'FAILED'].includes(freshCheckout.status)) throw new Error('CHECKOUT_SESSION_TERMINAL_STATE')
  if (freshCheckout.status === 'COMPLETED') {
    const existing = await tx.enrollment.findFirst({
      where: {
        organizationId,
        customerProfileId: checkoutSession.customerProfileId,
        classSessionId: checkoutSession.classSessionId,
        status: { in: ['BOOKED', 'ACTIVE'] },
        deletedAt: null,
      },
    })
    return {
      success: true,
      ...(existing ? { enrollment: existing } : {}),
    }
  }

  // 4. Check hold expiry
  const now = new Date()
  const isHoldExpired = checkoutSession.holdExpiresAt && checkoutSession.holdExpiresAt < now

  // Check capacity
  const capacityInfo = await getOccurrenceOccupancyAndCapacity(
    tx,
    organizationId,
    checkoutSession.classSessionId,
    checkoutSession.classScheduleId || undefined,
  )

  // If hold is expired and class is full: PREVENT OVERBOOKING
  if (isHoldExpired && capacityInfo.availableCapacity <= 0) {
    await tx.onlineCheckoutSession.update({
      where: { id: checkoutSession.id },
      data: {
        status: 'FAILED',
      },
    })
    return {
      success: false,
      reason: 'LATE_PAYMENT_CAPACITY_EXCEEDED: Lớp đã đầy sau khi thời gian giữ chỗ hết hạn. Đã ghi nhận thanh toán để hoàn tiền / xử lý thủ công.',
      overbookedPrevented: true,
    }
  }

  // 5. Create confirmed Enrollment
  const nowCommit = new Date()
  const schedule = capacityInfo.schedule

  const enrollment = await tx.enrollment.create({
    data: {
      organizationId,
      classScheduleId: schedule.id,
      classSessionId: checkoutSession.classSessionId,
      customerProfileId: checkoutSession.customerProfileId,
      status: CANONICAL_INITIAL_BOOKING_STATE,
      enrolledAt: nowCommit,
      activatedAt: nowCommit,
      enrollmentFeeAmountSnapshot: checkoutSession.totalAmount,
      enrollmentFeeCurrencySnapshot: checkoutSession.currency,
      pricingSourceType: 'CLASS_SCHEDULE',
      pricingSourceId: schedule.id,
    },
  })

  // 6. Mark OnlineCheckoutSession COMPLETED and bind Invoice sourceId to confirmed Enrollment
  await tx.onlineCheckoutSession.update({
    where: { id: checkoutSession.id },
    data: {
      status: 'COMPLETED',
      completedAt: nowCommit,
    },
  })

  if (checkoutSession.invoiceId) {
    await tx.invoice.update({
      where: { id: checkoutSession.invoiceId, organizationId },
      data: {
        sourceId: enrollment.id,
      },
    })
  }

  return { success: true, enrollment }
}
