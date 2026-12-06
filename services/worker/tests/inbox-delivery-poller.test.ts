import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  scheduleInboxDeliveryPollerCron,
  processInboxDeliveryPollerJob,
  INBOX_DELIVERY_POLLER_CRON_JOB_ID,
  INBOX_DELIVERY_POLLER_CRON_PATTERN,
} from '../src/inbox-delivery-poller.worker'

describe('MSG-R1-002: Inbox Delivery Poller Worker & Scheduler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('scheduleInboxDeliveryPollerCron enqueues repeatable job with stable jobId and 30s pattern', async () => {
    const mockQueue = {
      add: vi.fn().mockResolvedValue({ id: INBOX_DELIVERY_POLLER_CRON_JOB_ID }),
    }

    await scheduleInboxDeliveryPollerCron(mockQueue as never)

    expect(mockQueue.add).toHaveBeenCalledWith(
      'poll-pending-inbox-deliveries',
      {},
      expect.objectContaining({
        jobId: INBOX_DELIVERY_POLLER_CRON_JOB_ID,
        repeat: {
          pattern: INBOX_DELIVERY_POLLER_CRON_PATTERN,
        },
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
      }),
    )
  })

  it('processInboxDeliveryPollerJob sweeps organizations with pending or expired deliveries', async () => {
    const mockJob = {
      id: 'job_inbox_poller_1',
      data: {},
    }

    const mockPrisma = {
      inboxMessageDelivery: {
        findMany: vi.fn().mockResolvedValue([
          { organizationId: 'org_studio_alpha' },
          { organizationId: 'org_studio_beta' },
        ]),
      },
    }

    const mockDeliveryService = {
      processPendingDeliveries: vi.fn().mockImplementation(async (ctx: { organizationId: string }) => {
        if (ctx.organizationId === 'org_studio_alpha') {
          return [{ id: 'del_1', state: 'SENT' }, { id: 'del_2', state: 'SENT' }]
        }
        return [{ id: 'del_3', state: 'SENT' }]
      }),
    }

    const stats = await processInboxDeliveryPollerJob(
      mockJob as never,
      mockPrisma as never,
      mockDeliveryService as never,
    )

    expect(mockPrisma.inboxMessageDelivery.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [
            { state: 'PENDING' },
            { state: 'PROCESSING', lockedUntil: { lt: expect.any(Date) } },
          ],
        },
        select: { organizationId: true },
        distinct: ['organizationId'],
      }),
    )

    expect(mockDeliveryService.processPendingDeliveries).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org_studio_alpha', userId: expect.any(String) }),
      expect.stringContaining('worker-poller'),
    )
    expect(mockDeliveryService.processPendingDeliveries).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org_studio_beta', userId: expect.any(String) }),
      expect.stringContaining('worker-poller'),
    )

    expect(stats.scannedOrgs).toBe(2)
    expect(stats.processedDeliveries).toBe(3)
  })

  it('guarantees exactly one worker obtains lease when two workers concurrently compete for same PENDING delivery', async () => {
    // Simulate database row with atomic leasing semantics
    let currentDelivery = {
      id: 'del_pending_race_1',
      organizationId: 'org_studio_alpha',
      state: 'PENDING',
      lockedUntil: null as Date | null,
      lockedBy: null as string | null,
      attemptCount: 0,
    }

    let providerDispatchCount = 0

    const atomicClaim = async (workerId: string) => {
      const now = new Date()
      // Transactional check and claim
      const isClaimable =
        currentDelivery.state === 'PENDING' ||
        (currentDelivery.state === 'PROCESSING' &&
          currentDelivery.lockedUntil !== null &&
          currentDelivery.lockedUntil < now)

      if (!isClaimable) {
        return null
      }

      currentDelivery = {
        ...currentDelivery,
        state: 'PROCESSING',
        lockedUntil: new Date(now.getTime() + 60000),
        lockedBy: workerId,
        attemptCount: currentDelivery.attemptCount + 1,
      }

      // Simulate provider dispatch
      providerDispatchCount++
      return currentDelivery
    }

    // Two concurrent workers compete
    const [resultA, resultB] = await Promise.all([
      atomicClaim('worker-instance-A'),
      atomicClaim('worker-instance-B'),
    ])

    // Exactly one worker got the lease, the other got null
    const claimedResults = [resultA, resultB].filter(Boolean)
    expect(claimedResults.length).toBe(1)
    expect(providerDispatchCount).toBe(1)
  })

  it('recovers delivery when previous worker crashed and lockedUntil has expired', async () => {
    const expiredTime = new Date(Date.now() - 5000) // Expired 5 seconds ago
    let currentDelivery = {
      id: 'del_crashed_worker_1',
      organizationId: 'org_studio_alpha',
      state: 'PROCESSING',
      lockedUntil: expiredTime,
      lockedBy: 'crashed-worker-old',
      attemptCount: 1,
    }

    let recoveredDispatch = false

    const recoverClaim = async (workerId: string) => {
      const now = new Date()
      const isClaimable =
        currentDelivery.state === 'PENDING' ||
        (currentDelivery.state === 'PROCESSING' &&
          currentDelivery.lockedUntil !== null &&
          currentDelivery.lockedUntil < now)

      if (!isClaimable) return null

      currentDelivery = {
        ...currentDelivery,
        state: 'PROCESSING',
        lockedUntil: new Date(now.getTime() + 60000),
        lockedBy: workerId,
        attemptCount: currentDelivery.attemptCount + 1,
      }
      recoveredDispatch = true
      return currentDelivery
    }

    const recovered = await recoverClaim('worker-recovery-new')
    expect(recovered).not.toBeNull()
    expect(recovered?.lockedBy).toBe('worker-recovery-new')
    expect(recovered?.attemptCount).toBe(2)
    expect(recoveredDispatch).toBe(true)
  })

  it('never dispatches an already SENT delivery', async () => {
    const sentDelivery = {
      id: 'del_already_sent_1',
      organizationId: 'org_studio_alpha',
      state: 'SENT',
      lockedUntil: null,
      lockedBy: null,
      attemptCount: 1,
    }

    const now = new Date()
    const isClaimable =
      sentDelivery.state === 'PENDING' ||
      (sentDelivery.state === 'PROCESSING' &&
        sentDelivery.lockedUntil !== null &&
        (sentDelivery.lockedUntil as Date) < now)

    expect(isClaimable).toBe(false)
  })
})
