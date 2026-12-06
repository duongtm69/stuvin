/**
 * services/worker/src/standalone-worker-process.ts
 *
 * Dedicated standalone OS worker process for multi-process concurrency
 * and SIGKILL crash recovery certification.
 */

import fs from 'node:fs'
import path from 'node:path'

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

import { platformPrisma, claimOutboxEvents, renewEventLease } from '@stuvin/db'

const workerName = process.argv[2] || `worker_${process.pid}`
const action = process.argv[3] || 'poll'
const orgId = process.argv[4]

async function run() {
  const pid = process.pid
  console.log(`[WORKER_OS_PROC] ${workerName} started with PID ${pid}, mode: ${process.env.NODE_ENV || 'production'}`)

  if (process.send) {
    process.send({ type: 'STARTED', pid, workerName })
  }

  if (action === 'claim-batch') {
    // Atomically claim batch
    const claimed = await claimOutboxEvents({
      workerId: `${workerName}_pid_${pid}`,
      batchSize: 10,
      leaseDurationSeconds: 60,
      organizationId: orgId,
      db: platformPrisma,
    })

    console.log(`[WORKER_OS_PROC] ${workerName} (PID ${pid}) claimed ${claimed.length} events: ${claimed.map((c) => c.id).join(', ')}`)
    if (process.send) {
      process.send({
        type: 'CLAIMED',
        pid,
        workerName,
        eventIds: claimed.map((c) => c.id),
      })
    }
  } else if (action === 'claim-and-hold') {
    // Claim event, notify parent, then hold active execution indefinitely until SIGKILL
    const claimed = await claimOutboxEvents({
      workerId: `${workerName}_pid_${pid}`,
      batchSize: 1,
      leaseDurationSeconds: 60,
      organizationId: orgId,
      db: platformPrisma,
    })

    if (claimed.length > 0 && claimed[0]) {
      const event = claimed[0]
      console.log(`[WORKER_OS_PROC] ${workerName} (PID ${pid}) actively processing event ${event.id}`)
      if (process.send) {
        process.send({
          type: 'ACTIVELY_PROCESSING',
          pid,
          workerName,
          eventId: event.id,
          lockedAt: event.lockedAt,
          lockedBy: event.lockedBy,
        })
      }
      // Hold loop while actively executing (parent will SIGKILL us)
      await new Promise((resolve) => setTimeout(resolve, 120000))
    }
  } else if (action === 'heartbeat-and-hold') {
    const leaseSec = parseInt(process.argv[5] || '5', 10)
    const renewalMs = parseInt(process.argv[6] || '1500', 10)

    const claimed = await claimOutboxEvents({
      workerId: `${workerName}_pid_${pid}`,
      batchSize: 1,
      leaseDurationSeconds: leaseSec,
      organizationId: orgId,
      db: platformPrisma,
    })

    if (claimed.length > 0 && claimed[0]) {
      const event = claimed[0]
      console.log(`[WORKER_OS_PROC] ${workerName} (PID ${pid}) claimed event ${event.id} with lease ${leaseSec}s, heartbeating every ${renewalMs}ms`)
      if (process.send) {
        process.send({
          type: 'ACTIVELY_PROCESSING',
          pid,
          workerName,
          eventId: event.id,
          lockedAt: event.lockedAt,
          lockedBy: event.lockedBy,
        })
      }

      setInterval(async () => {
        try {
          const renewed = await renewEventLease(event.id, `${workerName}_pid_${pid}`, platformPrisma)
          if (renewed && process.send) {
            process.send({ type: 'HEARTBEAT_RENEWED', eventId: event.id, pid })
          }
        } catch (err) {
          console.error(`[WORKER_OS_PROC] Heartbeat error:`, err)
        }
      }, renewalMs)

      await new Promise(() => {})
    }
  } else if (action === 'poll-and-process') {
    // Claim/heartbeat probes only need the DB lease primitives. Loading every
    // business consumer during their startup consumes the lease observation
    // window before the first heartbeat can be issued.
    const { pollAndProcessOutboxEvents } = await import('./outbox-poller.worker.ts')
    const leaseSec = parseInt(process.argv[5] || '60', 10)
    const stats = await pollAndProcessOutboxEvents(
      `${workerName}_pid_${pid}`,
      50,
      leaseSec,
      platformPrisma,
      orgId,
    )
    console.log(`[WORKER_OS_PROC] ${workerName} (PID ${pid}) processed stats:`, stats)
    if (process.send) {
      process.send({
        type: 'PROCESSED',
        pid,
        workerName,
        stats,
      })
    }
  }
}

run().catch((err) => {
  console.error(`[WORKER_OS_PROC] ${workerName} error:`, err)
  process.exit(1)
})
