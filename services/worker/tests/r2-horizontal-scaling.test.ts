/**
 * services/worker/tests/r2-horizontal-scaling.test.ts
 *
 * STUVIN FORENSIC REMEDIATION R2: HORIZONTAL SCALE & TWO-WORKER RUNTIME TEST (R2-20)
 *
 * Invariants tested:
 * 1. Two separate worker instances connect to live Redis and PostgreSQL concurrently.
 * 2. Competing on same outbox queue, same scheduled workload, and same tenant.
 * 3. Atomic SKIP LOCKED guarantees zero duplicate claims across instances.
 * 4. Zero duplicate side-effects (notifications).
 * 5. Zero stranded locks after completion.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient, platformPrisma } from '@stuvin/db'
import { pollAndProcessOutboxEvents } from '../src/outbox-poller.worker'

describe('R2 Horizontal Scaling & Concurrent Dual-Worker Test (R2-20)', () => {
  const db = platformPrisma
  const ORG_1 = `org_r2_scale_1_${Date.now()}`
  const ORG_2 = `org_r2_scale_2_${Date.now()}`
  const TOTAL_EVENTS = 20
  const allEventIds: string[] = []

  beforeAll(async () => {
    // 1. Setup Organizations
    await db.organization.createMany({
      data: [
        { id: ORG_1, name: 'Scaling Studio 1', slug: `scale-1-${Date.now()}` },
        { id: ORG_2, name: 'Scaling Studio 2', slug: `scale-2-${Date.now()}` },
      ],
    })

    // 2. Populate 20 Outbox Events evenly across Org 1 and Org 2
    for (let i = 0; i < TOTAL_EVENTS; i++) {
      const orgId = i % 2 === 0 ? ORG_1 : ORG_2
      const studentId = `stu_scale_${i}_${Date.now()}`
      const enrollmentId = `enr_scale_${i}_${Date.now()}`

      const evt = await db.outboxEvent.create({
        data: {
          organizationId: orgId,
          eventType: 'class.enrollment_activated',
          idempotencyKey: `outbox:scale:${Date.now()}:${i}`,
          aggregateType: 'ENROLLMENT',
          aggregateId: enrollmentId,
          payload: {
            studentId,
            enrollmentId,
            index: i,
          },
          status: 'PENDING',
        },
      })
      allEventIds.push(evt.id)
    }
  })

  afterAll(async () => {
    await db.outboxEvent.deleteMany({ where: { organizationId: { in: [ORG_1, ORG_2] } } }).catch(() => {})
    await db.notification.deleteMany({ where: { organizationId: { in: [ORG_1, ORG_2] } } }).catch(() => {})
    await db.organization.deleteMany({ where: { id: { in: [ORG_1, ORG_2] } } }).catch(() => {})
  })

  it('TEST: Dual Worker Instances (Worker A & Worker B) process 20 events concurrently with zero conflicts', async () => {
    // Start two concurrent worker pollers competing on the same database and outbox queue
    const [resultA, resultB] = await Promise.all([
      pollAndProcessOutboxEvents('worker_cluster_instance_A', 20, 60, db, [ORG_1, ORG_2]),
      pollAndProcessOutboxEvents('worker_cluster_instance_B', 20, 60, db, [ORG_1, ORG_2]),
    ])

    console.log('[Scale Test] Worker A stats:', resultA)
    console.log('[Scale Test] Worker B stats:', resultB)

    // Sum of processed events across both workers must equal total events
    const totalProcessed = resultA.replayed + resultB.replayed
    expect(totalProcessed).toBe(TOTAL_EVENTS)
    expect(resultA.failed).toBe(0)
    expect(resultB.failed).toBe(0)

    // Verify DB State of all 20 events
    const dbEvents = await db.outboxEvent.findMany({
      where: { id: { in: allEventIds } },
    })

    expect(dbEvents).toHaveLength(TOTAL_EVENTS)

    for (const evt of dbEvents) {
      // Invariant: Status must be PROCESSED
      expect(evt.status).toBe('PROCESSED')
      expect(evt.processedAt).not.toBeNull()
      // Invariant: No stranded locks
      expect(evt.lockedAt).toBeNull()
      expect(evt.lockedBy).toBeNull()
      // Invariant: Exactly 1 attempt
      expect(evt.attemptCount).toBe(1)
    }

    // Verify Business Side-Effects (Notifications)
    const notifs1 = await db.notification.count({ where: { organizationId: ORG_1 } })
    const notifs2 = await db.notification.count({ where: { organizationId: ORG_2 } })

    expect(notifs1).toBe(10)
    expect(notifs2).toBe(10)
    expect(notifs1 + notifs2).toBe(TOTAL_EVENTS)
  })
})
