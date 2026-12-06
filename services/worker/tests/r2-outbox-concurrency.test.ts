/**
 * services/worker/tests/r2-outbox-concurrency.test.ts
 *
 * STUVIN FORENSIC REMEDIATION R2: OUTBOX CONCURRENCY & DURABILITY SUITE (GAP-010)
 *
 * Tests:
 * 1. Two concurrent workers claim same batch: FOR UPDATE SKIP LOCKED ensures zero duplicate claims.
 * 2. Lease recovery: Stale PROCESSING events (> 60s) are automatically recovered and claimed.
 * 3. Exponential backoff: Transient failure marks RETRY with nextAttemptAt in the future.
 * 4. Dead-letter queue: After max attempts (5), marks DEAD_LETTER without deleting record.
 * 5. Crash-after-side-effect: Retrying an event does not produce duplicate business side effects.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import {
  PrismaClient,
  platformPrisma,
  claimOutboxEvents,
  markEventProcessed,
  markEventFailed,
} from '@stuvin/db'
import { pollAndProcessOutboxEvents } from '../src/outbox-poller.worker'

describe('R2 Outbox Concurrency, Claiming & Durability Suite (GAP-010)', () => {
  const db = platformPrisma
  const TEST_ORG = `org_r2_outbox_${Date.now()}`

  beforeAll(async () => {
    await db.organization.create({
      data: {
        id: TEST_ORG,
        name: 'R2 Outbox Concurrency Studio',
        slug: `r2-outbox-${Date.now()}`,
      },
    })
  })

  afterAll(async () => {
    await db.outboxEvent.deleteMany({
      where: { organizationId: TEST_ORG },
    }).catch(() => {})
    await db.notification.deleteMany({
      where: { organizationId: TEST_ORG },
    }).catch(() => {})
    await db.organization.delete({
      where: { id: TEST_ORG },
    }).catch(() => {})
  })

  it('TEST 1: Atomic FOR UPDATE SKIP LOCKED prevents 2 concurrent workers from claiming the same event', async () => {
    // Create 10 pending events
    const eventIds: string[] = []
    for (let i = 0; i < 10; i++) {
      const evt = await db.outboxEvent.create({
        data: {
          organizationId: TEST_ORG,
          eventType: 'class.enrollment_activated',
          idempotencyKey: `outbox:test1:${Date.now()}:${i}`,
          payload: { testIndex: i },
          status: 'PENDING',
          attemptCount: 0,
        },
      })
      eventIds.push(evt.id)
    }

    // Launch two concurrent worker claims simultaneously
    const [claimA, claimB] = await Promise.all([
      claimOutboxEvents({
        workerId: 'worker_instance_A',
        batchSize: 10,
        leaseDurationSeconds: 60,
        organizationId: TEST_ORG,
        db,
      }),
      claimOutboxEvents({
        workerId: 'worker_instance_B',
        batchSize: 10,
        leaseDurationSeconds: 60,
        organizationId: TEST_ORG,
        db,
      }),
    ])

    const idsA = claimA.map((e) => e.id)
    const idsB = claimB.map((e) => e.id)

    // Verify disjoint sets: intersection must be strictly 0
    const intersection = idsA.filter((id) => idsB.includes(id))
    expect(intersection).toHaveLength(0)

    // All 10 events were claimed across Worker A and Worker B
    const totalClaimed = idsA.length + idsB.length
    expect(totalClaimed).toBeGreaterThanOrEqual(10)

    // Verify DB state: all claimed events have status PROCESSING
    const dbEvents = await db.outboxEvent.findMany({
      where: { id: { in: eventIds } },
    })

    expect(dbEvents).toHaveLength(10)
    for (const evt of dbEvents) {
      expect(evt.status).toBe('PROCESSING')
      expect(evt.attemptCount).toBe(1)
      expect(['worker_instance_A', 'worker_instance_B']).toContain(evt.lockedBy)
      expect(evt.lockedAt).not.toBeNull()
    }

    // Clean up test 1 events
    for (const id of eventIds) {
      await markEventProcessed(id, db)
    }
  })

  it('TEST 2: Lease recovery safely reclaims events abandoned by crashed workers', async () => {
    // Simulate an event left in PROCESSING by a crashed worker 90 seconds ago
    const staleTime = new Date(Date.now() - 90 * 1000)
    const crashedEvent = await db.outboxEvent.create({
      data: {
        organizationId: TEST_ORG,
        eventType: 'class.enrollment_activated',
        idempotencyKey: `outbox:crash:${Date.now()}`,
        payload: { studentId: 'stu_crashed', enrollmentId: 'enr_crashed' },
        status: 'PROCESSING',
        lockedAt: staleTime,
        lockedBy: 'worker_crashed_pid_9999',
        attemptCount: 1,
        attempts: 1,
      },
    })

    // New worker claims with leaseDuration 60s -> stale event must be recovered
    const recoveredClaims = await claimOutboxEvents({
      workerId: 'worker_recovery_hero',
      batchSize: 10,
      leaseDurationSeconds: 60,
      organizationId: TEST_ORG,
      db,
    })

    const found = recoveredClaims.find((e) => e.id === crashedEvent.id)
    expect(found).toBeDefined()
    expect(found!.lockedBy).toBe('worker_recovery_hero')
    expect(found!.attemptCount).toBe(2) // Incremented to 2

    // Mark processed
    await markEventProcessed(crashedEvent.id, db)

    const finalEvt = await db.outboxEvent.findUnique({
      where: { id: crashedEvent.id },
    })
    expect(finalEvt?.status).toBe('PROCESSED')
    expect(finalEvt?.processedAt).not.toBeNull()
    expect(finalEvt?.lockedAt).toBeNull()
    expect(finalEvt?.lockedBy).toBeNull()
  })

  it('TEST 3: Bounded exponential backoff with jitter on transient failures', async () => {
    const retryEvent = await db.outboxEvent.create({
      data: {
        organizationId: TEST_ORG,
        eventType: 'class.enrollment_activated',
        idempotencyKey: `outbox:retry:${Date.now()}`,
        payload: { attempt: 1 },
        status: 'PROCESSING',
        attemptCount: 1,
        attempts: 1,
      },
    })

    const beforeFailure = Date.now()
    const result = await markEventFailed({
      eventId: retryEvent.id,
      error: 'Transient network timeout: ETIMEDOUT',
      maxAttempts: 5,
      baseDelayMs: 2000,
      maxDelayMs: 30000,
      db,
    })

    expect(result.status).toBe('RETRY')
    expect(result.attemptCount).toBe(1)
    expect(result.nextAttemptAt).not.toBeNull()
    // Earliest retry should be at least baseDelayMs in the future
    expect(result.nextAttemptAt!.getTime()).toBeGreaterThan(beforeFailure + 1500)

    const dbEvt = await db.outboxEvent.findUnique({
      where: { id: retryEvent.id },
    })
    expect(dbEvt?.status).toBe('RETRY')
    expect(dbEvt?.lastError).toContain('ETIMEDOUT')
    expect(dbEvt?.lockedAt).toBeNull()
    expect(dbEvt?.lockedBy).toBeNull()
  })

  it('TEST 4: Transition to DEAD_LETTER after max attempts without deleting record', async () => {
    const deadEvent = await db.outboxEvent.create({
      data: {
        organizationId: TEST_ORG,
        eventType: 'class.enrollment_activated',
        idempotencyKey: `outbox:dead:${Date.now()}`,
        payload: { corrupt: true },
        status: 'PROCESSING',
        attemptCount: 5, // Already at max attempts
        attempts: 5,
      },
    })

    const result = await markEventFailed({
      eventId: deadEvent.id,
      error: 'Unrecoverable schema corruption',
      maxAttempts: 5,
      db,
    })

    expect(result.status).toBe('DEAD_LETTER')
    expect(result.nextAttemptAt).toBeNull()

    const dbEvt = await db.outboxEvent.findUnique({
      where: { id: deadEvent.id },
    })
    expect(dbEvt).not.toBeNull()
    expect(dbEvt?.status).toBe('DEAD_LETTER')
    expect(dbEvt?.lastError).toContain('Unrecoverable schema corruption')
    expect(dbEvt?.attemptCount).toBe(5)
  })

  it('TEST 5: Crash-after-side-effect: retrying event does not duplicate business effects', async () => {
    const studentId = `stu_idemp_${Date.now()}`
    const enrollmentId = `enr_idemp_${Date.now()}`

    // 1. Create outbox event
    const event = await db.outboxEvent.create({
      data: {
        organizationId: TEST_ORG,
        eventType: 'class.enrollment_activated',
        idempotencyKey: `outbox:crash_side_effect:${Date.now()}`,
        payload: {
          studentId,
          enrollmentId,
        },
        status: 'PENDING',
      },
    })

    // 2. Worker 1 claims and processes the event successfully
    const stats1 = await pollAndProcessOutboxEvents('worker_attempt_1', 10, 60, db, TEST_ORG)
    expect(stats1.replayed).toBeGreaterThanOrEqual(1)

    // Verify 1 notification created
    const notifCount1 = await db.notification.count({
      where: {
        organizationId: TEST_ORG,
        recipientCustomerProfileId: studentId,
        sourceEventId: enrollmentId,
      },
    })
    expect(notifCount1).toBe(1)

    // 3. Simulate crash before outbox ack: reset status back to PENDING as if ack was lost
    await db.outboxEvent.update({
      where: { id: event.id },
      data: {
        status: 'PENDING',
        lockedAt: null,
        lockedBy: null,
        processedAt: null,
      },
    })

    // 4. Worker 2 claims and retries the event
    const stats2 = await pollAndProcessOutboxEvents('worker_attempt_2', 10, 60, db, TEST_ORG)
    expect(stats2.replayed).toBeGreaterThanOrEqual(1)

    // Invariant: Notification count MUST remain exactly 1 (zero duplication!)
    const notifCount2 = await db.notification.count({
      where: {
        organizationId: TEST_ORG,
        recipientCustomerProfileId: studentId,
        sourceEventId: enrollmentId,
      },
    })
    expect(notifCount2).toBe(1)
  })
})
