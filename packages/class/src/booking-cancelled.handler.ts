/** Promote the next eligible waitlisted customer after a confirmed class seat is cancelled. */
import { prisma } from '@stuvin/db'
import { CreditService } from '@stuvin/credit'
import { selectBestEntitlementFEFO } from '@stuvin/entitlement'
import type { EventBus, BookingCancelledEvent } from '@stuvin/events'
import { CLASS_EVENTS } from './class.events.ts'
import { acquireSessionLock } from './canonical-booking.ts'

export interface WaitlistPromotionResult {
  promoted: boolean
  enrollmentId?: string | undefined
  studentId?: string | undefined
  studentName?: string | undefined
  className?: string | undefined
  classTime?: Date | undefined
  entitlementId?: string | undefined
  reason?: string | undefined
}

export class BookingCancelledHandler {
  constructor(
    private readonly eventBus: EventBus,
    private readonly db = prisma,
  ) {}

  async handleBookingCancelled(event: BookingCancelledEvent): Promise<WaitlistPromotionResult> {
    const { organizationId, classScheduleId, classSessionId, enrollmentId } = event.payload
    const idempotencyKey = `waitlist:cancel:${organizationId}:${enrollmentId}`

    const result: WaitlistPromotionResult = await this.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", organizationId)
      await acquireSessionLock(tx, organizationId, classSessionId || classScheduleId)

      if (await tx.outboxEvent.findUnique({ where: { idempotencyKey } })) {
        return { promoted: false, reason: 'ALREADY_PROCESSED' }
      }

      const cancelled = await tx.enrollment.findFirst({
        where: { id: enrollmentId, organizationId, classScheduleId, classSessionId: classSessionId || null },
      })
      if (!cancelled || !['CANCELLED', 'CANCELLED_EARLY', 'CANCELLED_LATE'].includes(cancelled.status)) {
        return { promoted: false, reason: 'CANCELLATION_NOT_CONFIRMED' }
      }
      if (cancelled.waitlistPosition !== null) {
        return { promoted: false, reason: 'NO_CONFIRMED_SEAT_FREED' }
      }

      const schedule = await tx.classSchedule.findFirst({
        where: { id: classScheduleId, organizationId, deletedAt: null },
      })
      if (!schedule) return { promoted: false, reason: 'CLASS_SCHEDULE_NOT_FOUND' }
      if (!schedule.enableWaitlist) return { promoted: false, reason: 'WAITLIST_DISABLED' }
      if (schedule.status === 'CANCELLED') return { promoted: false, reason: 'CLASS_CANCELLED' }
      if (!Number.isInteger(schedule.maxCapacity) || !schedule.maxCapacity || schedule.maxCapacity < 1) {
        return { promoted: false, reason: 'CAPACITY_NOT_CONFIGURED' }
      }

      const classSession = classSessionId
        ? await tx.classSession.findFirst({
            where: { id: classSessionId, organizationId, classScheduleId, deletedAt: null },
          })
        : null
      if (classSessionId && !classSession) return { promoted: false, reason: 'CLASS_SESSION_NOT_FOUND' }
      if (classSession && classSession.status !== 'SCHEDULED') {
        return { promoted: false, reason: 'CLASS_SESSION_NOT_BOOKABLE' }
      }
      const classStartAt = classSession?.startsAt ?? schedule.startAt
      const classEndAt = classSession?.endsAt ?? schedule.endAt
      if (classStartAt.getTime() <= Date.now()) return { promoted: false, reason: 'CLASS_ALREADY_STARTED' }

      const occurrence = { organizationId, classScheduleId, classSessionId: classSessionId || null }
      const [confirmed, holds] = await Promise.all([
        tx.enrollment.count({
          where: { ...occurrence, status: { in: ['ACTIVE', 'BOOKED', 'ATTENDED'] }, deletedAt: null },
        }),
        tx.onlineCheckoutSession.count({
          where: { ...occurrence, status: 'HELD', holdExpiresAt: { gt: new Date() } },
        }),
      ])
      if (confirmed + holds >= schedule.maxCapacity) return { promoted: false, reason: 'CLASS_FULL' }

      const candidate = await tx.enrollment.findFirst({
        where: { ...occurrence, status: 'WAITLISTED', deletedAt: null },
        orderBy: [{ waitlistPosition: 'asc' }, { createdAt: 'asc' }],
      })
      if (!candidate) return { promoted: false, reason: 'NO_WAITLIST_CANDIDATE' }

      const customer = await tx.customerProfile.findFirst({
        where: { id: candidate.customerProfileId, organizationId, deletedAt: null },
        select: { id: true, fullName: true },
      })
      if (!customer) return { promoted: false, reason: 'CUSTOMER_NOT_FOUND' }

      const guardians = await tx.customerRelationship.findMany({
        where: {
          organizationId,
          relatedCustomerId: customer.id,
          relationshipType: { in: ['PARENT', 'GUARDIAN'] },
          status: 'ACTIVE',
          deletedAt: null,
        },
        select: { customerId: true },
      })
      const entitlements = await tx.entitlement.findMany({
        where: {
          organizationId,
          customerId: { in: [customer.id, ...guardians.map((guardian) => guardian.customerId)] },
          status: 'ACTIVE',
        },
      })
      const entitlement = selectBestEntitlementFEFO(entitlements, classStartAt, classEndAt, {
        offeringId: schedule.offeringId,
      })
      if (!entitlement) return { promoted: false, reason: 'NO_VALID_CREDIT' }

      await CreditService.consumeCreditForBooking(tx, {
        organizationId,
        customerId: entitlement.customerId,
        bookingId: candidate.id,
        entitlementId: entitlement.id,
        idempotencyKey: `cle_waitlist_promoted_${candidate.id}`,
        sessionStartTime: classStartAt,
        sessionEndTime: classEndAt,
        scope: { offeringId: schedule.offeringId },
      })

      const promotedAt = new Date()
      await tx.enrollment.update({
        where: { id: candidate.id },
        data: { status: 'BOOKED', waitlistPosition: null, entitlementId: entitlement.id, activatedAt: promotedAt },
      })

      const remaining = await tx.enrollment.findMany({
        where: { ...occurrence, status: 'WAITLISTED', deletedAt: null },
        orderBy: [{ waitlistPosition: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, waitlistPosition: true },
      })
      for (let index = 0; index < remaining.length; index++) {
        const waiting = remaining[index]
        if (waiting && waiting.waitlistPosition !== index + 1) {
          await tx.enrollment.update({ where: { id: waiting.id }, data: { waitlistPosition: index + 1 } })
        }
      }

      await tx.outboxEvent.create({
        data: {
          organizationId,
          eventType: CLASS_EVENTS.WAITLIST_PROMOTED,
          aggregateType: 'ENROLLMENT',
          aggregateId: candidate.id,
          idempotencyKey,
          payload: {
            enrollmentId: candidate.id,
            classScheduleId,
            classSessionId: classSessionId || null,
            customerProfileId: customer.id,
            studentName: customer.fullName,
            className: schedule.name,
            classTime: classStartAt.toISOString(),
            entitlementId: entitlement.id,
            promotedAt: promotedAt.toISOString(),
          },
        },
      })

      return {
        promoted: true,
        enrollmentId: candidate.id,
        studentId: customer.id,
        studentName: customer.fullName,
        className: schedule.name,
        classTime: classStartAt,
        entitlementId: entitlement.id,
      }
    })

    if (result.promoted) {
      try {
        await this.eventBus.publish({
          type: CLASS_EVENTS.WAITLIST_PROMOTED,
          organizationId,
          actorId: result.studentId || '',
          timestamp: new Date(),
          payload: {
            enrollmentId: result.enrollmentId,
            classScheduleId,
            classSessionId: classSessionId || undefined,
            studentId: result.studentId,
            customerProfileId: result.studentId,
            studentName: result.studentName,
            className: result.className,
            classTime: result.classTime,
            entitlementId: result.entitlementId,
            organizationId,
          },
        } as unknown as Parameters<typeof this.eventBus.publish>[0])
      } catch (error) {
        console.warn('[BookingCancelledHandler] Live event dispatch failed; outbox delivery remains pending:', error)
      }
    }
    return result
  }

  register() {
    this.eventBus.subscribe(CLASS_EVENTS.BOOKING_CANCELLED, async (event) => {
      try {
        await this.handleBookingCancelled(event as BookingCancelledEvent)
      } catch (error) {
        console.error('[BookingCancelledHandler] Error executing waitlist promotion:', error)
      }
    })
  }
}
