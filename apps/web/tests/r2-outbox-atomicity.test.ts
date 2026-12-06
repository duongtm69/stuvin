/**
 * apps/web/tests/r2-outbox-atomicity.test.ts
 *
 * STUVIN FORENSIC REMEDIATION R2: ATOMIC OUTBOX PRODUCER SUITE (R2-5)
 *
 * Invariants tested:
 * 1. Transaction Commit: Business mutation + OutboxEvent committed in SAME tx -> BOTH exist.
 * 2. Transaction Rollback: Runtime failure injected before commit -> NEITHER exists (0 orphan rows).
 * 3. Idempotency Key Consistency: Outbox event carries deterministic idempotencyKey.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import {
  platformPrisma,
  createTransactionalOutboxEvent,
} from '@stuvin/db'

describe('R2 Atomic Outbox Producer Suite (R2-5)', () => {
  const db = platformPrisma
  const TEST_ORG = `org_r2_atomicity_${Date.now()}`
  let customerId: string
  let scheduleId: string

  beforeAll(async () => {
    // 1. Setup Organization
    await db.organization.create({
      data: {
        id: TEST_ORG,
        name: 'R2 Atomicity Studio',
        slug: `r2-atomicity-${Date.now()}`,
      },
    })

    // 2. Setup Location & Class
    const loc = await db.location.create({
      data: {
        organizationId: TEST_ORG,
        name: 'Main Studio',
        address: '123 Nguyen Hue',
        status: 'ACTIVE',
      },
    })

    const schedule = await db.classSchedule.create({
      data: {
        organizationId: TEST_ORG,
        locationId: loc.id,
        name: 'Morning Pilates',
        startAt: new Date('2026-09-10T09:00:00Z'),
        endAt: new Date('2026-09-10T10:00:00Z'),
        maxCapacity: 10,
        status: 'SCHEDULED',
      },
    })
    scheduleId = schedule.id

    // 3. Setup Customer
    const user = await db.user.create({
      data: {
        email: `atomicity_${Date.now()}@stuvin.vn`,
        name: 'Atomicity Customer',
      },
    })

    const customer = await db.customerProfile.create({
      data: {
        organizationId: TEST_ORG,
        userId: user.id,
        fullName: 'Atomicity Customer',
        email: user.email,
        status: 'ACTIVE',
      },
    })
    customerId = customer.id
  })

  afterAll(async () => {
    await db.outboxEvent.deleteMany({ where: { organizationId: TEST_ORG } }).catch(() => {})
    await db.enrollment.deleteMany({ where: { organizationId: TEST_ORG } }).catch(() => {})
    await db.classSchedule.deleteMany({ where: { organizationId: TEST_ORG } }).catch(() => {})
    await db.location.deleteMany({ where: { organizationId: TEST_ORG } }).catch(() => {})
    await db.customerProfile.deleteMany({ where: { organizationId: TEST_ORG } }).catch(() => {})
    await db.organization.delete({ where: { id: TEST_ORG } }).catch(() => {})
  })

  it('TEST 1: Successful transaction commits both business mutation and OutboxEvent atomically', async () => {
    const idempotencyKey = `booking:atomic:success:${Date.now()}`

    const result = await db.$transaction(async (tx) => {
      // 1. Business mutation: create enrollment
      const enrollment = await tx.enrollment.create({
        data: {
          organizationId: TEST_ORG,
          customerProfileId: customerId,
          classScheduleId: scheduleId,
          status: 'BOOKED',
          enrolledAt: new Date(),
        },
      })

      // 2. Outbox event produced in same transaction
      const outbox = await createTransactionalOutboxEvent(tx, {
        organizationId: TEST_ORG,
        eventType: 'class.enrollment_activated',
        aggregateType: 'ENROLLMENT',
        aggregateId: enrollment.id,
        idempotencyKey,
        payload: {
          enrollmentId: enrollment.id,
          customerProfileId: customerId,
          classScheduleId: scheduleId,
        },
      })

      return { enrollment, outbox }
    })

    // Both rows must exist in the database
    const dbEnrollment = await db.enrollment.findUnique({
      where: { id: result.enrollment.id },
    })
    expect(dbEnrollment).not.toBeNull()
    expect(dbEnrollment?.status).toBe('BOOKED')

    const dbOutbox = await db.outboxEvent.findUnique({
      where: { id: result.outbox.id },
    })
    expect(dbOutbox).not.toBeNull()
    expect(dbOutbox?.eventType).toBe('class.enrollment_activated')
    expect(dbOutbox?.status).toBe('PENDING')
    expect(dbOutbox?.idempotencyKey).toBe(idempotencyKey)
  })

  it('TEST 2: Injected failure rolls back both business mutation and OutboxEvent atomically (0 orphan rows)', async () => {
    const idempotencyKey = `booking:atomic:fail:${Date.now()}`

    const initialEnrollmentCount = await db.enrollment.count({
      where: { organizationId: TEST_ORG },
    })
    const initialOutboxCount = await db.outboxEvent.count({
      where: { organizationId: TEST_ORG },
    })

    await expect(
      db.$transaction(async (tx) => {
        // 1. Create enrollment
        const enrollment = await tx.enrollment.create({
          data: {
            organizationId: TEST_ORG,
            customerProfileId: customerId,
            classScheduleId: scheduleId,
            status: 'BOOKED',
            enrolledAt: new Date(),
          },
        })

        // 2. Create OutboxEvent
        await createTransactionalOutboxEvent(tx, {
          organizationId: TEST_ORG,
          eventType: 'class.enrollment_activated',
          aggregateType: 'ENROLLMENT',
          aggregateId: enrollment.id,
          idempotencyKey,
          payload: { enrollmentId: enrollment.id },
        })

        // 3. INJECT FAILURE BEFORE COMMIT
        throw new Error('INJECTED_POST_MUTATION_CRASH')
      }),
    ).rejects.toThrow('INJECTED_POST_MUTATION_CRASH')

    // Invariant: Counts must be unchanged (atomic rollback)
    const postEnrollmentCount = await db.enrollment.count({
      where: { organizationId: TEST_ORG },
    })
    const postOutboxCount = await db.outboxEvent.count({
      where: { organizationId: TEST_ORG },
    })

    expect(postEnrollmentCount).toBe(initialEnrollmentCount)
    expect(postOutboxCount).toBe(initialOutboxCount)

    // The failed idempotencyKey must not exist
    const orphanOutbox = await db.outboxEvent.findUnique({
      where: { idempotencyKey },
    })
    expect(orphanOutbox).toBeNull()
  })
})
