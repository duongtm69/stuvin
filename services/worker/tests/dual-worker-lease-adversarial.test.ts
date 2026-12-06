/**
 * services/worker/tests/dual-worker-lease-adversarial.test.ts
 *
 * F71.1 Adversarial Lease Safety & Heartbeat Verification
 *
 * PROVES:
 * 1. Worker A (OS process 1) heartbeats every 1.5s under a 5s lease.
 * 2. Worker B (OS process 2) concurrently attempts to claim, but is BLOCKED (0 claims).
 * 3. Worker A is abruptly terminated via SIGKILL.
 * 4. After 5s lease expiry, Worker B recovers the orphaned event and processes it to PROCESSED.
 * 5. Exactly 1 final logical business effect created in PostgreSQL (zero duplicates).
 */

import { describe, expect, afterAll } from 'vitest'
import { fork, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { platformPrisma } from '@stuvin/db'
import { drainedTest } from './helpers/drained-test'
import { requireIsolatedWorkerDatabase } from './helpers/isolated-worker-db'

const standaloneWorkerPath = path.resolve(__dirname, '../src/standalone-worker-process.ts')
requireIsolatedWorkerDatabase()
const TEST_ORG_ID = `org_lease_adversarial_${randomUUID().replaceAll('-', '')}`

describe('F71.1 Model B: Dual-Worker Lease Adversarial Test', () => {
  const { it, drain } = drainedTest()
  const activeWorkers: ChildProcess[] = []

  afterAll(async () => {
    await drain()
    await Promise.all(activeWorkers.map(async worker => {
      if (worker.exitCode !== null || worker.signalCode !== null) return
      const exited = new Promise<void>(resolve => worker.once('exit', () => resolve()))
      worker.kill('SIGKILL')
      await exited
    }))
    // The processes have exited before deleting only this run's fixture graph.
    const where = { organizationId: TEST_ORG_ID }
    await platformPrisma.$transaction([
      platformPrisma.notification.deleteMany({ where }),
      platformPrisma.outboxEvent.deleteMany({ where }),
      platformPrisma.customerProfile.deleteMany({ where }),
      platformPrisma.organization.deleteMany({ where: { id: TEST_ORG_ID } }),
    ])
  })

  it('proves Worker B cannot claim while Worker A heartbeats, and recovers after Worker A SIGKILL', async () => {
    // 1. Ensure test org & customer profile exist
    await platformPrisma.organization.upsert({
      where: { id: TEST_ORG_ID },
      create: { id: TEST_ORG_ID, name: 'STUVIN lease verification', slug: TEST_ORG_ID },
      update: {},
    })

    const customer = await platformPrisma.customerProfile.upsert({
      where: { id: `${TEST_ORG_ID}_customer` },
      create: {
        id: `${TEST_ORG_ID}_customer`,
        organizationId: TEST_ORG_ID,
        fullName: 'Lease Adversarial Customer',
        email: 'lease.adv@test.com',
        phone: '0909998888',
      },
      update: {},
    })

    // 2. Create single pending outbox event
    const uniqueEnrollmentId = `enr_lease_${Date.now()}`
    const event = await platformPrisma.outboxEvent.create({
      data: {
        organizationId: TEST_ORG_ID,
        eventType: 'class.enrollment_activated',
        aggregateType: 'ENROLLMENT',
        aggregateId: uniqueEnrollmentId,
        idempotencyKey: `notif:enr:${uniqueEnrollmentId}`,
        status: 'PENDING',
        payload: {
          organizationId: TEST_ORG_ID,
          customerProfileId: customer.id,
          enrollmentId: uniqueEnrollmentId,
        },
      },
    })

    // 3. Spawn Worker A: lease = 5s, heartbeat renewal = 1500ms
    let workerAPid = 0
    let workerAStarted = false
    let workerAProcessing = false
    let workerAHeartbeats = 0
    let claimedEventId = ''

    const workerA = fork(standaloneWorkerPath, ['Worker_A', 'heartbeat-and-hold', TEST_ORG_ID, '5', '1500'], {
      execArgv: ['--import', 'tsx'],
      env: { ...process.env, NODE_ENV: process.env.NODE_ENV || 'test' },
    })
    activeWorkers.push(workerA)

    workerA.on('message', (msg: any) => {
      if (msg.type === 'STARTED') {
        workerAPid = msg.pid
        workerAStarted = true
      } else if (msg.type === 'ACTIVELY_PROCESSING') {
        workerAProcessing = true
        claimedEventId = msg.eventId
      } else if (msg.type === 'HEARTBEAT_RENEWED') {
        workerAHeartbeats++
      }
    })

    // Wait until Worker A is actively processing and has issued at least 2 heartbeats
    const startWait = Date.now()
    while ((!workerAProcessing || workerAHeartbeats < 2) && Date.now() - startWait < 15000) {
      await new Promise((r) => setTimeout(r, 200))
    }

    expect(workerAStarted).toBe(true)
    expect(workerAProcessing).toBe(true)
    expect(claimedEventId).toBe(event.id)
    expect(workerAHeartbeats).toBeGreaterThanOrEqual(2)
    console.log(`[TEST] Worker A (PID ${workerAPid}) actively heartbeating on event ${claimedEventId} (received ${workerAHeartbeats} heartbeats)`)

    // Verify DB lockedAt was bumped recently by heartbeat
    const eventDuringHeartbeats = await platformPrisma.outboxEvent.findUnique({
      where: { id: event.id },
    })
    expect(eventDuringHeartbeats?.status).toBe('PROCESSING')
    expect(eventDuringHeartbeats?.lockedBy).toBe(`Worker_A_pid_${workerAPid}`)
    const lockAgeMs = Date.now() - new Date(eventDuringHeartbeats!.lockedAt!).getTime()
    expect(lockAgeMs).toBeLessThan(3500) // Much fresher than 5s lease

    // 4. Concurrently spawn Worker B in separate OS process to attempt claim
    let workerBClaimedCount = -1
    const workerBAttempt1 = fork(standaloneWorkerPath, ['Worker_B_Attempt', 'claim-batch', TEST_ORG_ID, '5'], {
      execArgv: ['--import', 'tsx'],
      env: { ...process.env, NODE_ENV: process.env.NODE_ENV || 'test' },
    })
    activeWorkers.push(workerBAttempt1)

    workerBAttempt1.on('message', (msg: any) => {
      if (msg.type === 'CLAIMED') {
        workerBClaimedCount = msg.eventIds.length
      }
    })

    const attempt1Wait = Date.now()
    while (workerBClaimedCount === -1 && Date.now() - attempt1Wait < 10000) {
      await new Promise((r) => setTimeout(r, 100))
    }

    // Worker B CANNOT claim while Worker A heartbeats!
    expect(workerBClaimedCount).toBe(0)
    console.log('[TEST] PROVED: Worker B claimed 0 events while Worker A was actively heartbeating!')

    // 5. Abruptly KILL Worker A via SIGKILL
    console.log(`[TEST] Sending SIGKILL to Worker A (PID ${workerAPid})...`)
    process.kill(workerAPid, 'SIGKILL')
    await new Promise((r) => setTimeout(r, 500))

    // 6. Wait for the 5-second lease window to elapse
    console.log('[TEST] Waiting 6 seconds for 5s lease to expire without heartbeats...')
    await new Promise((r) => setTimeout(r, 6000))

    // 7. Spawn Worker B to poll and process
    let workerBProcessed = false
    const workerBRecovery = fork(standaloneWorkerPath, ['Worker_B_Recovery', 'poll-and-process', TEST_ORG_ID, '5'], {
      execArgv: ['--import', 'tsx'],
      env: { ...process.env, NODE_ENV: process.env.NODE_ENV || 'test' },
    })
    activeWorkers.push(workerBRecovery)

    workerBRecovery.on('message', (msg: any) => {
      if (msg.type === 'PROCESSED') {
        workerBProcessed = true
      }
    })

    const recoveryWait = Date.now()
    while (!workerBProcessed && Date.now() - recoveryWait < 15000) {
      await new Promise((r) => setTimeout(r, 200))
    }

    expect(workerBProcessed).toBe(true)

    // 8. Verify database state
    const finalEvent = await platformPrisma.outboxEvent.findUnique({
      where: { id: event.id },
    })
    expect(finalEvent?.status).toBe('PROCESSED')
    expect(finalEvent?.attemptCount).toBe(2)
    expect(finalEvent?.processedAt).not.toBeNull()

    // 9. Verify consumer idempotency: exactly 1 notification created
    const notifications = await platformPrisma.notification.findMany({
      where: { organizationId: TEST_ORG_ID, sourceEventId: uniqueEnrollmentId },
    })
    expect(notifications).toHaveLength(1)
    expect(notifications[0].type).toBe('BOOKING_CONFIRMED')
    console.log('[TEST] PROVED: Exactly 1 final logical business effect created; zero duplicates.')
  }, 45000)
})
