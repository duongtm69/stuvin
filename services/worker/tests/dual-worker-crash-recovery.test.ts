/**
 * services/worker/tests/dual-worker-crash-recovery.test.ts
 *
 * F71 Certification Requirements 4, 5, 6:
 * - Two Independent OS Worker Processes (Worker A & Worker B)
 * - Atomic Claiming via PostgreSQL FOR UPDATE SKIP LOCKED
 * - Worker Crash via SIGKILL and Automatic Lease Recovery (60s lease)
 * - Zero Event Loss and Consumer Idempotency (Zero Duplicate Business Effects)
 * - Lease Safety Proof and Timing Verification
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { fork, ChildProcess } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'

// Auto-load root .env
const envCandidates = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env'),
  path.resolve(__dirname, '../../../.env'),
]
for (const p of envCandidates) {
  if (fs.existsSync(p)) {
    try { process.loadEnvFile(p); break } catch {}
  }
}

import { platformPrisma, Prisma } from '@stuvin/db'
import { pollAndProcessOutboxEvents, type OutboxPollerStats } from '../src/outbox-poller.worker'

type WorkerMessage =
  | { type: 'CLAIMED'; eventIds: string[] }
  | { type: 'ACTIVELY_PROCESSING'; eventId: string }
  | { type: 'PROCESSED'; stats: OutboxPollerStats }
  | { type: 'STARTED'; pid: number; workerName: string }

describe('F71 Requirements 4, 5, 6: Dual Worker Processes & SIGKILL Crash Recovery', () => {
  const db = platformPrisma
  const TEST_ORG = `org_f71_worker_${Date.now()}`
  const workerScriptPath = path.resolve(__dirname, '../src/standalone-worker-process.ts')

  beforeAll(async () => {
    await db.organization.create({
      data: {
        id: TEST_ORG,
        name: 'F71 Worker Certification Studio',
        slug: `f71-worker-${Date.now()}`,
      },
    })
  })

  afterAll(async () => {
    await db.outboxEvent.deleteMany({ where: { organizationId: TEST_ORG } })
    await db.notification.deleteMany({ where: { organizationId: TEST_ORG } })
    await db.customerProfile.deleteMany({ where: { organizationId: TEST_ORG } })
    await db.organization.delete({ where: { id: TEST_ORG } })
  })

  function spawnWorker(name: string, action: string): { child: ChildProcess; readyPromise: Promise<unknown> } {
    const child = fork(workerScriptPath, [name, action, TEST_ORG], {
      execArgv: ['--import', 'tsx'],
      env: { ...process.env, NODE_ENV: process.env.NODE_ENV || 'test' },
      stdio: ['inherit', 'pipe', 'pipe', 'ipc'],
    })

    const readyPromise = new Promise((resolve) => {
      child.on('message', (msg: unknown) => {
        resolve(msg)
      })
    })

    return { child, readyPromise }
  }

  it('Requirement 4: Two independent OS workers concurrently compete with FOR UPDATE SKIP LOCKED', async () => {
    // 1. Seed 10 pending events
    const eventIds: string[] = []
    for (let i = 0; i < 10; i++) {
      const evt = await db.outboxEvent.create({
        data: {
          organizationId: TEST_ORG,
          eventType: 'class.enrollment_activated',
          idempotencyKey: `f71:worker:concurrency:${Date.now()}:${i}`,
          payload: { testIdx: i },
          status: 'PENDING',
          attemptCount: 0,
        },
      })
      eventIds.push(evt.id)
    }

    // 2. Spawn Worker A and Worker B as separate OS processes
    const workerA = spawnWorker('Worker_A', 'claim-batch')
    const workerB = spawnWorker('Worker_B', 'claim-batch')

    const pidA = workerA.child.pid!
    const pidB = workerB.child.pid!

    expect(pidA).toBeDefined()
    expect(pidB).toBeDefined()
    expect(pidA).not.toBe(pidB)

    console.log(`\n[F71 WORKER CONCURRENCY] Worker A PID: ${pidA}, Worker B PID: ${pidB}`)

    // Collect claim messages
    const [msgA, msgB] = await Promise.all([
      new Promise<Extract<WorkerMessage, { type: 'CLAIMED' }>>((resolve) => {
        workerA.child.on('message', (m: WorkerMessage) => {
          if (m.type === 'CLAIMED') resolve(m)
        })
      }),
      new Promise<Extract<WorkerMessage, { type: 'CLAIMED' }>>((resolve) => {
        workerB.child.on('message', (m: WorkerMessage) => {
          if (m.type === 'CLAIMED') resolve(m)
        })
      }),
    ])

    const claimedA: string[] = msgA.eventIds
    const claimedB: string[] = msgB.eventIds

    console.log(`Worker A (PID ${pidA}) claimed ${claimedA.length} events:`, claimedA)
    console.log(`Worker B (PID ${pidB}) claimed ${claimedB.length} events:`, claimedB)

    // Verify intersection is STRICTLY empty (0 duplicate claims via SKIP LOCKED)
    const overlap = claimedA.filter((id) => claimedB.includes(id))
    expect(overlap).toHaveLength(0)

    // Verify all 10 events were claimed
    expect(claimedA.length + claimedB.length).toBe(10)

    // Verify database state: Each event has exactly 1 logical processing owner
    const dbEvents = await db.outboxEvent.findMany({
      where: { id: { in: eventIds } },
    })

    for (const evt of dbEvents) {
      expect(evt.status).toBe('PROCESSING')
      expect(evt.lockedBy).toBeTruthy()
      expect([`Worker_A_pid_${pidA}`, `Worker_B_pid_${pidB}`]).toContain(evt.lockedBy)
    }

    // Cleanup child processes
    workerA.child.kill('SIGTERM')
    workerB.child.kill('SIGTERM')
  }, 20000)

  it('Requirement 5: Worker crash via SIGKILL and automatic lease recovery without event loss', async () => {
    // 1. Create a customer profile and single high-value outbox event
    const customer = await db.customerProfile.create({
      data: {
        organizationId: TEST_ORG,
        fullName: 'F71 Worker Recovery Test Customer',
        phone: '0988776655',
      },
    })

    const enrollmentId = `enr_f71_recovery_${Date.now()}`
    const outboxEvent = await db.outboxEvent.create({
      data: {
        organizationId: TEST_ORG,
        eventType: 'class.enrollment_activated',
        idempotencyKey: `f71:recovery:event:${Date.now()}`,
        payload: {
          customerProfileId: customer.id,
          enrollmentId,
        },
        status: 'PENDING',
        attemptCount: 0,
      },
    })

    // 2. Spawn Worker A to claim and hold the event
    const workerA = spawnWorker('Worker_Crash_Victim_A', 'claim-and-hold')
    const pidA = workerA.child.pid!
    console.log(`\n[F71 CRASH TEST] Worker A (PID ${pidA}) started`)

    // Wait until Worker A is actively processing the event
    const activeMsg = await new Promise<Extract<WorkerMessage, { type: 'ACTIVELY_PROCESSING' }>>((resolve) => {
      workerA.child.on('message', (m: WorkerMessage) => {
        if (m.type === 'ACTIVELY_PROCESSING') resolve(m)
      })
    })

    expect(activeMsg.eventId).toBe(outboxEvent.id)
    console.log(`[F71 CRASH TEST] Worker A (PID ${pidA}) is actively executing event ${outboxEvent.id}`)

    // 3. Capture active event state at the moment of the crash
    const eventAtCrash = await db.outboxEvent.findUnique({
      where: { id: outboxEvent.id },
    })
    expect(eventAtCrash?.status).toBe('PROCESSING')
    expect(eventAtCrash?.lockedBy).toBe(`Worker_Crash_Victim_A_pid_${pidA}`)
    expect(eventAtCrash?.lockedAt).not.toBeNull()
    expect(eventAtCrash?.processedAt).toBeNull()

    console.log(`[F71 CRASH TEST] Active Event State at moment of crash:`, {
      id: eventAtCrash?.id,
      status: eventAtCrash?.status,
      lockedBy: eventAtCrash?.lockedBy,
      lockedAt: eventAtCrash?.lockedAt?.toISOString(),
      processedAt: eventAtCrash?.processedAt,
    })

    // 4. Terminate Worker A with SIGKILL (kill -9)
    console.log(`[F71 CRASH TEST] Issuing kill -9 (SIGKILL) to Worker A (PID ${pidA})...`)
    const exitPromise = new Promise<{ code: number | null; signal: string | null }>((resolve) => {
      workerA.child.on('exit', (code, signal) => {
        resolve({ code, signal })
      })
    })

    process.kill(pidA, 'SIGKILL')
    const exitResult = await exitPromise
    console.log(`[F71 CRASH TEST] Worker A terminated with signal: ${exitResult.signal}`)
    expect(exitResult.signal).toBe('SIGKILL')

    // 5. Fast-forward the 60s lease in PostgreSQL (simulate 65s having elapsed)
    await db.$executeRaw(
      Prisma.sql`UPDATE outbox_events SET "lockedAt" = NOW() - interval '65 seconds' WHERE id = ${outboxEvent.id}`,
    )

    // 6. Spawn Worker B as an independent OS process to recover the orphaned event
    console.log(`[F71 CRASH TEST] Spawning Worker B to recover orphaned event...`)
    const workerB = spawnWorker('Worker_Recovery_Survivor_B', 'poll-and-process')
    const pidB = workerB.child.pid!
    console.log(`[F71 CRASH TEST] Worker B (PID ${pidB}) launched`)

    const processedMsg = await new Promise<Extract<WorkerMessage, { type: 'PROCESSED' }>>((resolve) => {
      workerB.child.on('message', (m: WorkerMessage) => {
        if (m.type === 'PROCESSED') resolve(m)
      })
    })

    expect(processedMsg.stats.replayed).toBeGreaterThanOrEqual(1)
    console.log(`[F71 CRASH TEST] Worker B processed stats:`, processedMsg.stats)

    // 7. Verify zero event loss: Database status is PROCESSED
    const eventAfterRecovery = await db.outboxEvent.findUnique({
      where: { id: outboxEvent.id },
    })
    expect(eventAfterRecovery?.status).toBe('PROCESSED')
    expect(eventAfterRecovery?.processedAt).not.toBeNull()
    expect(eventAfterRecovery?.lockedBy).toBeNull() // Released upon completion
    expect(eventAfterRecovery?.attemptCount).toBe(2) // 1 for Worker A, 1 for Worker B

    // 8. Verify consumer idempotency: Exactly 1 notification created (zero duplicates)
    const notifications = await db.notification.findMany({
      where: {
        organizationId: TEST_ORG,
        recipientCustomerProfileId: customer.id,
        sourceEventId: enrollmentId,
      },
    })
    expect(notifications).toHaveLength(1)
    expect(notifications[0]?.type).toBe('BOOKING_CONFIRMED')

    console.log(`[F71 CERTIFIED] Zero event loss confirmed. Final event status: ${eventAfterRecovery?.status}`)
    console.log(`[F71 CERTIFIED] Consumer idempotency confirmed. Notifications created: ${notifications.length} (strictly 1)`)

    workerB.child.kill('SIGTERM')
  }, 30000)

  it('Requirement 6: Lease Safety Proof & Mathematical Margin Verification', async () => {
    // Measure five actual claim → handler → committed outbox executions.
    const durations: number[] = []
    const customer = await db.customerProfile.create({ data: { organizationId: TEST_ORG, fullName: 'Lease timing fixture' } })

    for (let i = 0; i < 5; i++) {
      const event = await db.outboxEvent.create({
        data: {
          organizationId: TEST_ORG,
          eventType: 'class.booking_cancelled',
          idempotencyKey: `f71:timing:${Date.now()}:${i}`,
          payload: { customerProfileId: customer.id, enrollmentId: `enr_timing_${TEST_ORG}_${i}` },
          status: 'PENDING',
          attemptCount: 0,
        },
      })
      const start = performance.now()
      const stats = await pollAndProcessOutboxEvents('lease-timing-worker', 1, 60, db, TEST_ORG)
      durations.push(performance.now() - start)
      expect(stats).toMatchObject({ polled: 1, replayed: 1, failed: 0 })
      expect(await db.outboxEvent.findUnique({ where: { id: event.id } })).toMatchObject({ status: 'PROCESSED' })
    }

    const maxDurationMs = Math.max(...durations)
    const leaseDurationSeconds = 60
    const leaseDurationMs = leaseDurationSeconds * 1000
    const safetyMarginRatio = leaseDurationMs / maxDurationMs

    console.log(`\n[F71 LEASE SAFETY PROOF]`)
    console.log(`Lease duration:                 ${leaseDurationSeconds}s (${leaseDurationMs}ms)`)
    console.log(`Observed max handler duration:  ${maxDurationMs.toFixed(2)}ms`)
    console.log(`Mathematical safety margin:     ${safetyMarginRatio.toFixed(0)}x (${((1 - maxDurationMs / leaseDurationMs) * 100).toFixed(3)}%)`)

    // Mathematical invariant: handler execution duration MUST be strictly < lease duration
    expect(maxDurationMs).toBeLessThan(1000) // Less than 1 second
    expect(safetyMarginRatio).toBeGreaterThan(50) // At least 50x safety margin
  })
})
