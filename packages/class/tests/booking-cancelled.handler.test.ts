import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CreditService } from '@stuvin/credit'
import type { BookingCancelledEvent } from '@stuvin/events'
import { BookingCancelledHandler } from '../src/booking-cancelled.handler.ts'

const classStart = new Date(Date.now() + 48 * 60 * 60 * 1000)
const classEnd = new Date(classStart.getTime() + 60 * 60 * 1000)

function cancellationEvent(): BookingCancelledEvent {
  return {
    type: 'class.booking_cancelled',
    organizationId: 'org_a',
    actorId: 'staff_a',
    timestamp: new Date(),
    payload: {
      bookingId: 'cancelled_a',
      enrollmentId: 'cancelled_a',
      classScheduleId: 'schedule_a',
      classSessionId: 'session_a',
      studentId: 'customer_cancelled',
      organizationId: 'org_a',
      cancellationType: 'CANCELLED_EARLY',
      hoursUntilClass: 48,
      creditRefunded: true,
      cancelledBy: 'staff_a',
    },
  }
}

describe('BookingCancelledHandler', () => {
  let db: any
  let eventBus: any
  let handler: BookingCancelledHandler

  beforeEach(() => {
    vi.restoreAllMocks()
    db = {
      $executeRawUnsafe: vi.fn(),
      $executeRaw: vi.fn(),
      $transaction: vi.fn(async (run) => run(db)),
      outboxEvent: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn() },
      enrollment: {
        findFirst: vi.fn()
          .mockResolvedValueOnce({
            id: 'cancelled_a',
            status: 'CANCELLED_EARLY',
            waitlistPosition: null,
          })
          .mockResolvedValueOnce({
            id: 'waitlisted_a',
            customerProfileId: 'customer_waiting',
            status: 'WAITLISTED',
            waitlistPosition: 1,
          }),
        count: vi.fn().mockResolvedValue(2),
        update: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      classSchedule: { findFirst: vi.fn().mockResolvedValue({
        id: 'schedule_a', name: 'Private Pilates', status: 'SCHEDULED', enableWaitlist: true,
        maxCapacity: 4, offeringId: null, startAt: classStart, endAt: classEnd,
      }) },
      classSession: { findFirst: vi.fn().mockResolvedValue({
        id: 'session_a', classScheduleId: 'schedule_a', status: 'SCHEDULED',
        startsAt: classStart, endsAt: classEnd,
      }) },
      onlineCheckoutSession: { count: vi.fn().mockResolvedValue(0) },
      customerProfile: { findFirst: vi.fn().mockResolvedValue({ id: 'customer_waiting', fullName: 'Lan' }) },
      customerRelationship: { findMany: vi.fn().mockResolvedValue([]) },
      entitlement: { findMany: vi.fn().mockResolvedValue([{
        id: 'credit_a', customerId: 'customer_waiting', status: 'ACTIVE',
        validFrom: null, validUntil: new Date(classEnd.getTime() + 24 * 60 * 60 * 1000),
        remainingCredits: 3, initialCredits: 5, offeringId: null, createdAt: new Date(),
      }]) },
    }
    eventBus = { publish: vi.fn(), subscribe: vi.fn() }
    handler = new BookingCancelledHandler(eventBus, db)
    vi.spyOn(CreditService, 'consumeCreditForBooking').mockResolvedValue({
      success: true, entitlementId: 'credit_a', amountConsumed: 1, isUnlimited: false,
    })
  })

  it('promotes one eligible customer with a credit debit and a durable outbox event', async () => {
    const result = await handler.handleBookingCancelled(cancellationEvent())

    expect(result).toMatchObject({ promoted: true, enrollmentId: 'waitlisted_a', entitlementId: 'credit_a' })
    expect(CreditService.consumeCreditForBooking).toHaveBeenCalledWith(db, expect.objectContaining({
      bookingId: 'waitlisted_a', entitlementId: 'credit_a', customerId: 'customer_waiting',
    }))
    expect(db.enrollment.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'waitlisted_a' },
      data: expect.objectContaining({ status: 'BOOKED', waitlistPosition: null, entitlementId: 'credit_a' }),
    }))
    expect(db.outboxEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        eventType: 'class.waitlist_promoted',
        idempotencyKey: 'waitlist:cancel:org_a:cancelled_a',
      }),
    }))
    expect(eventBus.publish).toHaveBeenCalledWith(expect.objectContaining({ type: 'class.waitlist_promoted' }))
  })

  it('does not confirm a free seat when the waitlisted customer has no valid credit', async () => {
    db.entitlement.findMany.mockResolvedValue([])

    expect(await handler.handleBookingCancelled(cancellationEvent())).toMatchObject({
      promoted: false, reason: 'NO_VALID_CREDIT',
    })
    expect(CreditService.consumeCreditForBooking).not.toHaveBeenCalled()
    expect(db.enrollment.update).not.toHaveBeenCalled()
    expect(db.outboxEvent.create).not.toHaveBeenCalled()
  })

  it('counts active checkout holds before promoting', async () => {
    db.enrollment.count.mockResolvedValue(3)
    db.onlineCheckoutSession.count.mockResolvedValue(1)

    expect(await handler.handleBookingCancelled(cancellationEvent())).toMatchObject({
      promoted: false, reason: 'CLASS_FULL',
    })
    expect(db.enrollment.update).not.toHaveBeenCalled()
  })

  it('ignores a repeated cancellation event after its promotion was recorded', async () => {
    db.outboxEvent.findUnique.mockResolvedValue({ id: 'outbox_a' })

    expect(await handler.handleBookingCancelled(cancellationEvent())).toMatchObject({
      promoted: false, reason: 'ALREADY_PROCESSED',
    })
    expect(db.enrollment.findFirst).not.toHaveBeenCalled()
    expect(db.outboxEvent.create).not.toHaveBeenCalled()
  })

  it('does not promote when a waitlisted cancellation freed no confirmed seat', async () => {
    db.enrollment.findFirst.mockReset().mockResolvedValue({
      id: 'cancelled_a', status: 'CANCELLED_EARLY', waitlistPosition: 1,
    })

    expect(await handler.handleBookingCancelled(cancellationEvent())).toMatchObject({
      promoted: false, reason: 'NO_CONFIRMED_SEAT_FREED',
    })
    expect(db.enrollment.update).not.toHaveBeenCalled()
  })
})
