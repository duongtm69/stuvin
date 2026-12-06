/**
 * Spotfiller identifies under-occupied sessions and records an in-app offer
 * for each eligible waitlisted customer in one tenant-scoped transaction.
 */

import { withTenantContext } from '@stuvin/db'

export interface SpotfillerConfig {
  ruleId?: string
  minHoursBefore?: number
  maxHoursBefore?: number
  occupancyThresholdPercent?: number
  discountPercent?: number
  discountCode?: string
  channels?: Array<'EMAIL' | 'SMS' | 'PUSH' | 'ZALO'>
  cooldownHours?: number
}

export interface SpotfillerEvaluationResult {
  triggered: boolean
  classSessionId: string
  className?: string
  occupancyPercent?: number
  availableSlots?: number
  reason?: string
  recipientsCount?: number
  recipientsNotified?: string[]
}

export class SpotfillerService {
  static generateIdempotencyKey(
    organizationId: string,
    sessionId: string,
    ruleId: string = 'default',
    startsAt: Date,
  ): string {
    const evaluationWindow = startsAt.toISOString().slice(0, 13)
    return `spotfiller:${organizationId}:${sessionId}:${ruleId}:${evaluationWindow}`
  }

  static async evaluateClassSession(
    organizationId: string,
    classSessionId: string,
    config: SpotfillerConfig = {},
    actorId: string = 'SPOTFILLER_WORKER',
  ): Promise<SpotfillerEvaluationResult> {
    const minHours = config.minHoursBefore ?? 2
    const maxHours = config.maxHoursBefore ?? 12
    const thresholdPercent = config.occupancyThresholdPercent ?? 60
    const ruleId = config.ruleId || 'default'
    const discountCode = config.discountCode?.trim()
    const now = new Date()

    if (!Number.isFinite(minHours) || !Number.isFinite(maxHours) || minHours < 0 || maxHours <= minHours) {
      return { triggered: false, classSessionId, reason: 'INVALID_TIME_WINDOW' }
    }
    if (!Number.isFinite(thresholdPercent) || thresholdPercent <= 0 || thresholdPercent > 100) {
      return { triggered: false, classSessionId, reason: 'INVALID_OCCUPANCY_THRESHOLD' }
    }
    if (config.channels?.length) {
      return { triggered: false, classSessionId, reason: 'EXTERNAL_CHANNEL_NOT_CONFIGURED' }
    }

    try {
      return await withTenantContext(organizationId, async (tx) => {
        const session = await tx.classSession.findFirst({
          where: { id: classSessionId, organizationId, deletedAt: null },
        })
        if (!session) return { triggered: false, classSessionId, reason: 'SESSION_NOT_FOUND' }

        const schedule = await tx.classSchedule.findFirst({
          where: { id: session.classScheduleId, organizationId, deletedAt: null },
        })
        const className = schedule?.name ?? 'Class'
        if (session.status === 'CANCELLED' || session.status === 'COMPLETED') {
          return { triggered: false, classSessionId, className, reason: `INVALID_SESSION_STATUS: ${session.status}` }
        }

        const hoursUntilStart = (session.startsAt.getTime() - now.getTime()) / 3_600_000
        if (hoursUntilStart < minHours || hoursUntilStart > maxHours) {
          return {
            triggered: false, classSessionId, className,
            reason: `TIME_WINDOW_MISMATCH: ${hoursUntilStart.toFixed(1)}h until start (Window: ${minHours}h - ${maxHours}h)`,
          }
        }
        if (!schedule?.maxCapacity || schedule.maxCapacity <= 0) {
          return { triggered: false, classSessionId, className, reason: 'CAPACITY_NOT_CONFIGURED' }
        }

        const capacity = schedule.maxCapacity
        const bookedCount = await tx.enrollment.count({ where: {
          organizationId,
          OR: [{ classSessionId: session.id }, { classScheduleId: session.classScheduleId, classSessionId: null }],
          status: { in: ['ACTIVE', 'BOOKED'] },
          deletedAt: null,
        } })
        const occupancyPercent = Math.min(100, Math.round((bookedCount / capacity) * 100))
        const availableSlots = Math.max(0, capacity - bookedCount)
        if (availableSlots <= 0) {
          return { triggered: false, classSessionId, className, occupancyPercent: 100, availableSlots: 0, reason: 'CLASS_FULL' }
        }
        if (occupancyPercent >= thresholdPercent) {
          return {
            triggered: false, classSessionId, className, occupancyPercent, availableSlots,
            reason: `OCCUPANCY_SUFFICIENT: ${occupancyPercent}% >= threshold ${thresholdPercent}%`,
          }
        }

        if (!discountCode) {
          return { triggered: false, classSessionId, className, occupancyPercent, availableSlots, reason: 'DISCOUNT_NOT_CONFIGURED' }
        }
        const discount = await tx.discount.findFirst({ where: {
          organizationId,
          code: discountCode,
          type: 'PERCENTAGE',
          isActive: true,
          deletedAt: null,
          OR: [{ validFrom: null }, { validFrom: { lte: now } }],
          AND: [{ OR: [{ validUntil: null }, { validUntil: { gt: session.startsAt } }] }],
        } })
        if (
          !discount ||
          discount.value.lte(0) ||
          discount.value.gt(90) ||
          (config.discountPercent !== undefined && !discount.value.eq(config.discountPercent)) ||
          (discount.maxUses !== null && discount.uses >= discount.maxUses) ||
          (discount.eligibleOfferingIds.length > 0 && (!schedule.offeringId || !discount.eligibleOfferingIds.includes(schedule.offeringId))) ||
          (discount.eligibleLocationIds.length > 0 && (!schedule.locationId || !discount.eligibleLocationIds.includes(schedule.locationId)))
        ) {
          return { triggered: false, classSessionId, className, occupancyPercent, availableSlots, reason: 'DISCOUNT_NOT_ELIGIBLE' }
        }

        const waitlist = await tx.enrollment.findMany({
          where: { organizationId, classScheduleId: session.classScheduleId, status: 'WAITLISTED', deletedAt: null },
          select: { customerProfileId: true },
          orderBy: { enrolledAt: 'asc' },
          take: 50,
        })
        const waitlistedIds = Array.from(new Set(waitlist.map((item) => item.customerProfileId)))
        const reachableProfiles = await tx.customerProfile.findMany({ where: {
          organizationId,
          id: { in: waitlistedIds },
          userId: { not: null },
          status: 'ACTIVE',
          deletedAt: null,
        }, select: { id: true } })
        const reachableIds = new Set(reachableProfiles.map((profile) => profile.id))
        const eligibleIds = discount.eligibleCustomerIds.length
          ? waitlistedIds.filter((id) => reachableIds.has(id) && discount.eligibleCustomerIds.includes(id))
          : waitlistedIds.filter((id) => reachableIds.has(id))
        const cooldownHours = config.cooldownHours ?? 24
        if (!Number.isFinite(cooldownHours) || cooldownHours < 0) {
          return { triggered: false, classSessionId, className, occupancyPercent, availableSlots, reason: 'INVALID_COOLDOWN' }
        }
        const recent = eligibleIds.length && cooldownHours > 0
          ? await tx.notification.findMany({ where: {
            organizationId,
            type: 'SPOTFILLER_OFFER',
            recipientCustomerProfileId: { in: eligibleIds },
            createdAt: { gte: new Date(now.getTime() - cooldownHours * 3_600_000) },
            deletedAt: null,
          }, select: { recipientCustomerProfileId: true } })
          : []
        const recentlyNotified = new Set(recent.map((item) => item.recipientCustomerProfileId))
        const recipientIds = eligibleIds.filter((id) => !recentlyNotified.has(id)).slice(0, availableSlots)
        if (!recipientIds.length) {
          return { triggered: false, classSessionId, className, occupancyPercent, availableSlots, reason: 'NO_ELIGIBLE_RECIPIENTS' }
        }

        const idempotencyKey = this.generateIdempotencyKey(organizationId, classSessionId, ruleId, session.startsAt)
        const offerBody = `Lớp ${className} còn ${availableSlots} chỗ. Mã ưu đãi ${discountCode} giảm ${discount.value.toString()}% có hiệu lực theo điều kiện của studio.`
        await tx.notification.create({ data: {
          organizationId,
          type: 'SPOTFILLER_CAMPAIGN_DISPATCH',
          title: `Spotfiller: ${className}`,
          body: `Đã tạo ${recipientIds.length} thông báo In-app cho lớp ${className}`,
          sourceEventId: classSessionId,
          sourceEventType: 'CLASS_SESSION',
          idempotencyKey,
          data: { classSessionId, ruleId, discountId: discount.id, discountCode, recipientIds },
        } })
        await tx.notification.createMany({ data: recipientIds.map((recipientCustomerProfileId) => ({
          organizationId,
          recipientCustomerProfileId,
          type: 'SPOTFILLER_OFFER',
          title: `Ưu đãi lớp ${className}`,
          body: offerBody,
          sourceEventId: classSessionId,
          sourceEventType: 'CLASS_SESSION',
          idempotencyKey: `${idempotencyKey}:${recipientCustomerProfileId}`,
          data: { classSessionId, discountId: discount.id, discountCode, discountPercent: discount.value.toString() },
        })) })
        await tx.auditLogBusiness.create({ data: {
          entity: 'ClassSession', entityId: classSessionId, action: 'spotfiller_dispatched',
          actorId, organizationId,
          metadata: { idempotencyKey, discountId: discount.id, recipientIds, availableSlots, occupancyPercent },
        } })
        return {
          triggered: true, classSessionId, className, occupancyPercent, availableSlots,
          recipientsCount: recipientIds.length, recipientsNotified: recipientIds,
        }
      })
    } catch (error: unknown) {
      if ((error as { code?: string })?.code === 'P2002') {
        return { triggered: false, classSessionId, reason: 'ALREADY_DISPATCHED_FOR_SESSION' }
      }
      throw error
    }
  }

  static async getUpcomingSessionsStatus(organizationId: string, hoursAhead: number = 48) {
    const now = new Date()
    const maxTime = new Date(now.getTime() + hoursAhead * 3_600_000)
    return withTenantContext(organizationId, async (tx) => {
      const sessions = await tx.classSession.findMany({
        where: { organizationId, startsAt: { gte: now, lte: maxTime }, status: { in: ['SCHEDULED', 'ONGOING'] }, deletedAt: null },
        orderBy: { startsAt: 'asc' }, take: 50,
      })
      const results = await Promise.all(sessions.map(async (session) => {
        const schedule = await tx.classSchedule.findFirst({
          where: { id: session.classScheduleId, organizationId, deletedAt: null },
          include: { instructorProfile: { select: { fullName: true } } },
        })
        if (!schedule?.maxCapacity || schedule.maxCapacity <= 0) return null
        const bookedCount = await tx.enrollment.count({ where: {
          organizationId,
          OR: [{ classSessionId: session.id }, { classScheduleId: session.classScheduleId, classSessionId: null }],
          status: { in: ['ACTIVE', 'BOOKED'] }, deletedAt: null,
        } })
        const capacity = schedule.maxCapacity
        const occupancyPercent = Math.min(100, Math.round((bookedCount / capacity) * 100))
        const availableSlots = Math.max(0, capacity - bookedCount)
        const hoursUntilStart = Math.max(0, (session.startsAt.getTime() - now.getTime()) / 3_600_000)
        return {
          id: session.id,
          classScheduleId: session.classScheduleId,
          className: schedule.name,
          instructorName: schedule.instructorProfile?.fullName ?? 'Giáo viên',
          startsAt: session.startsAt,
          endsAt: session.endsAt,
          hoursUntilStart: Number(hoursUntilStart.toFixed(1)),
          capacity, bookedCount, occupancyPercent, availableSlots,
          dropInPrice: schedule.enrollmentFeeAmount !== null && schedule.enrollmentFeeCurrency
            ? Number(schedule.enrollmentFeeAmount) : null,
          feeCurrency: schedule.enrollmentFeeCurrency,
          status: session.status,
        }
      }))
      return results.filter((item): item is NonNullable<typeof item> => item !== null)
    })
  }

  static async scanAndEvaluateUpcomingSessions(
    organizationId: string,
    config: SpotfillerConfig = {},
    actorId: string = 'SPOTFILLER_SCAN_JOB',
  ) {
    const hoursAhead = config.maxHoursBefore ?? 24
    const statusList = await this.getUpcomingSessionsStatus(organizationId, hoursAhead)
    const threshold = config.occupancyThresholdPercent ?? 40
    const evaluations: SpotfillerEvaluationResult[] = []
    for (const item of statusList) {
      if (item.occupancyPercent < threshold && item.availableSlots > 0) {
        evaluations.push(await this.evaluateClassSession(organizationId, item.id, config, actorId))
      }
    }
    return {
      scannedSessionsCount: statusList.length,
      underCapacitySessionsCount: evaluations.length,
      triggeredCount: evaluations.filter((item) => item.triggered).length,
      totalNotified: evaluations.reduce((sum, item) => sum + (item.recipientsCount ?? 0), 0),
      evaluations,
    }
  }
}
