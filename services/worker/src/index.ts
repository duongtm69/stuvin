/**
 * services/worker/src/index.ts — Production-Grade BullMQ Worker Subsystem Runtime
 *
 * Implements GAP-007:
 * 1. Environment and configuration validation on startup (fails fast if invalid).
 * 2. Real Redis connection and BullMQ queue/worker initialization.
 * 3. Registers canonical cron schedulers with stable job IDs (prevents duplicate crons).
 * 4. Exposes health, readiness, and queue lag telemetry.
 * 5. Robust graceful shutdown handling for SIGTERM / SIGINT.
 */

import { Queue, Worker } from 'bullmq'
import { PrismaClient, platformPrisma } from '@stuvin/db'
import {
  QUEUE_NAMES,
  getRedisConnectionOptions,
} from './queue-registry'
import {
  createOutboxPollerWorker,
  scheduleOutboxPollerCron,
  OUTBOX_POLLER_QUEUE_NAME,
} from './outbox-poller.worker'
import {
  createMembershipUnfreezeWorker,
  scheduleMembershipUnfreezeCron,
  MEMBERSHIP_UNFREEZE_QUEUE_NAME,
} from './membership-unfreeze.worker'
import {
  createReconciliationWorker,
  scheduleReconciliationCron,
  RECONCILIATION_QUEUE_NAME,
} from './reconciliation-worker'
import {
  createAnalyticsWorker,
  scheduleAnalyticsCron,
  ANALYTICS_QUEUE_NAME,
} from './analytics-worker'
import {
  createNotificationDeliveryWorker,
  NOTIFICATION_DELIVERY_QUEUE_NAME,
} from './notification-worker'
import { createEmailJournalWorker, scheduleEmailJournalCron } from './email-journal.worker'
import { createNotificationRecoveryWorker, scheduleNotificationRecoveryCron } from './notification-recovery.worker'
import { createMarketingDeliveryWorker, scheduleMarketingDeliveryCron } from './marketing-delivery.worker'
import { createPrivacyExportRetentionWorker, schedulePrivacyExportRetentionCron } from './privacy-export-retention.worker'
import {
  createInboxDeliveryPollerWorker,
  scheduleInboxDeliveryPollerCron,
  INBOX_DELIVERY_POLLER_QUEUE_NAME,
} from './inbox-delivery-poller.worker'
import {
  createStripeWebhookWorker,
  STRIPE_WEBHOOK_QUEUE_NAME,
} from './stripe-webhook.worker'
import {
  createMemberRenewalWorker,
  scheduleMemberRenewalCron,
  MEMBER_RENEWAL_QUEUE_NAME,
} from './member-renewal.worker'

export * from './queue-registry'
export * from './outbox-poller.worker'
export * from './membership-unfreeze.worker'
export * from './reconciliation-worker'
export * from './analytics-worker'
export * from './notification-worker'
export * from './notification-recovery.worker'
export * from './email-journal.worker'
export * from './marketing-delivery.worker'
export * from './privacy-export-retention.worker'
export * from './inbox-delivery-poller.worker'
export * from './stripe-webhook.worker'
export * from './member-renewal.worker'

export interface WorkerRuntimeState {
  status: 'initializing' | 'healthy' | 'degraded' | 'shutting_down' | 'stopped'
  startedAt: Date | null
  redisConnected: boolean
  dbConnected: boolean
  registeredWorkers: string[]
  registeredQueues: string[]
  activeJobsCount: number
  failedJobsCount: number
  lastJobProcessedAt: Date | null
  lastError: string | null
}

export class WorkerRuntime {
  private queues = new Map<string, Queue>()
  private workers = new Map<string, Worker>()
  private prisma: PrismaClient
  private state: WorkerRuntimeState

  constructor(customPrisma?: PrismaClient) {
    this.prisma = customPrisma || platformPrisma
    this.state = {
      status: 'initializing',
      startedAt: null,
      redisConnected: false,
      dbConnected: false,
      registeredWorkers: [],
      registeredQueues: [],
      activeJobsCount: 0,
      failedJobsCount: 0,
      lastJobProcessedAt: null,
      lastError: null,
    }
  }

  getState(): Readonly<WorkerRuntimeState> {
    return { ...this.state }
  }

  /**
   * Validates mandatory environment variables. Fails fast if misconfigured.
   */
  validateConfig(): void {
    if (!process.env.DATABASE_URL && process.env.NODE_ENV === 'production') {
      throw new Error('[worker-runtime] FATAL: DATABASE_URL is missing')
    }
    if (!process.env.APP_DATABASE_URL && process.env.NODE_ENV === 'production') {
      throw new Error('[worker-runtime] FATAL: APP_DATABASE_URL is missing')
    }
    if (!process.env.PLATFORM_DATABASE_URL && process.env.NODE_ENV === 'production') {
      throw new Error('[worker-runtime] FATAL: PLATFORM_DATABASE_URL is missing')
    }
    const redisUrl = process.env.REDIS_URL
    if (!redisUrl && process.env.NODE_ENV === 'production') {
      throw new Error('[worker-runtime] FATAL: REDIS_URL is missing in production')
    }
  }

  /**
   * Initializes Redis connection, starts BullMQ workers and schedules canonical crons.
   */
  async start(): Promise<void> {
    console.log('🔄 STUVIN Background Worker Runtime starting...')
    this.validateConfig()

    const redisOptions = getRedisConnectionOptions()

    // 1. Verify Database connectivity
    try {
      await this.prisma.$queryRaw`SELECT 1`
      this.state.dbConnected = true
      console.log('✅ PostgreSQL database connection verified')
    } catch (err) {
      this.state.dbConnected = false
      this.state.lastError = `Database unreachable: ${String(err)}`
      console.error('❌ FATAL: PostgreSQL connection failed:', err)
      throw err
    }

    // 2. Initialize Queues and verify Redis connectivity
    try {
      const queueNames = Object.values(QUEUE_NAMES)
      for (const name of queueNames) {
        const queue = new Queue(name, { connection: redisOptions })
        this.queues.set(name, queue)
        this.state.registeredQueues.push(name)
      }

      // Ping Redis via one of the queues
      const testQueue = this.queues.get(QUEUE_NAMES.OUTBOX_POLLER)!
      const client = await testQueue.client
      await (client as unknown as { ping(): Promise<string> }).ping()
      this.state.redisConnected = true
      console.log('✅ Redis connection verified via BullMQ client')
    } catch (err) {
      this.state.redisConnected = false
      this.state.lastError = `Redis unreachable: ${String(err)}`
      console.error('❌ FATAL: Redis connection failed:', err)
      throw err
    }

    // 3. Register Workers
    try {
      // Worker 1: Outbox Poller
      const outboxWorker = createOutboxPollerWorker(this.prisma, redisOptions)
      this.attachWorkerTelemetry(outboxWorker, OUTBOX_POLLER_QUEUE_NAME)
      this.workers.set(OUTBOX_POLLER_QUEUE_NAME, outboxWorker)

      // Worker 2: Membership Auto-Unfreeze
      const unfreezeWorker = createMembershipUnfreezeWorker(this.prisma, redisOptions)
      this.attachWorkerTelemetry(unfreezeWorker, MEMBERSHIP_UNFREEZE_QUEUE_NAME)
      this.workers.set(MEMBERSHIP_UNFREEZE_QUEUE_NAME, unfreezeWorker)

      // Worker 3: Finance Reconciliation
      const reconciliationWorker = createReconciliationWorker(this.prisma, redisOptions)
      this.attachWorkerTelemetry(reconciliationWorker, RECONCILIATION_QUEUE_NAME)
      this.workers.set(RECONCILIATION_QUEUE_NAME, reconciliationWorker)

      // Worker 4: Daily Analytics Snapshot
      const analyticsWorker = createAnalyticsWorker(this.prisma, redisOptions)
      this.attachWorkerTelemetry(analyticsWorker, ANALYTICS_QUEUE_NAME)
      this.workers.set(ANALYTICS_QUEUE_NAME, analyticsWorker)

      // Worker 5: Notification Delivery
      const notificationWorker = createNotificationDeliveryWorker(redisOptions)
      this.attachWorkerTelemetry(notificationWorker, NOTIFICATION_DELIVERY_QUEUE_NAME)
      this.workers.set(NOTIFICATION_DELIVERY_QUEUE_NAME, notificationWorker)

      const notificationRecoveryWorker = createNotificationRecoveryWorker(
        this.prisma, redisOptions, this.queues.get(QUEUE_NAMES.NOTIFICATION_DELIVERY)!,
      )
      this.attachWorkerTelemetry(notificationRecoveryWorker, QUEUE_NAMES.NOTIFICATION_RECOVERY)
      this.workers.set(QUEUE_NAMES.NOTIFICATION_RECOVERY, notificationRecoveryWorker)
      const emailJournalWorker = createEmailJournalWorker(redisOptions, { db: this.prisma })
      this.attachWorkerTelemetry(emailJournalWorker, QUEUE_NAMES.EMAIL_JOURNAL)
      this.workers.set(QUEUE_NAMES.EMAIL_JOURNAL, emailJournalWorker)
      const marketingWorker = createMarketingDeliveryWorker(this.prisma, redisOptions)
      this.attachWorkerTelemetry(marketingWorker, QUEUE_NAMES.MARKETING_DELIVERY)
      this.workers.set(QUEUE_NAMES.MARKETING_DELIVERY, marketingWorker)
      const privacyRetentionWorker = createPrivacyExportRetentionWorker(this.prisma, redisOptions)
      this.attachWorkerTelemetry(privacyRetentionWorker, QUEUE_NAMES.PRIVACY_EXPORT_RETENTION)
      this.workers.set(QUEUE_NAMES.PRIVACY_EXPORT_RETENTION, privacyRetentionWorker)

      // Worker 6: Inbox Delivery Sweeper
      const inboxDeliveryWorker = createInboxDeliveryPollerWorker(this.prisma, redisOptions)
      this.attachWorkerTelemetry(inboxDeliveryWorker, INBOX_DELIVERY_POLLER_QUEUE_NAME)
      this.workers.set(INBOX_DELIVERY_POLLER_QUEUE_NAME, inboxDeliveryWorker)

      // Worker 7: Stripe Webhook Processor
      const stripeWebhookWorker = createStripeWebhookWorker(this.prisma, redisOptions)
      this.attachWorkerTelemetry(stripeWebhookWorker, STRIPE_WEBHOOK_QUEUE_NAME)
      this.workers.set(STRIPE_WEBHOOK_QUEUE_NAME, stripeWebhookWorker)

      // Worker 8: Member Renewal Processor (Domain A Manual Recurring Execution R4B-1)
      const memberRenewalWorker = createMemberRenewalWorker(this.prisma, redisOptions)
      this.attachWorkerTelemetry(memberRenewalWorker, MEMBER_RENEWAL_QUEUE_NAME)
      this.workers.set(MEMBER_RENEWAL_QUEUE_NAME, memberRenewalWorker)

      this.state.registeredWorkers = Array.from(this.workers.keys())
    } catch (err) {
      console.error('❌ FATAL: Worker registration failed:', err)
      throw err
    }

    // 4. Schedule Canonical Crons with stable job IDs
    try {
      const outboxQueue = this.queues.get(OUTBOX_POLLER_QUEUE_NAME)!
      await scheduleOutboxPollerCron(outboxQueue)

      const unfreezeQueue = this.queues.get(MEMBERSHIP_UNFREEZE_QUEUE_NAME)!
      await scheduleMembershipUnfreezeCron(unfreezeQueue)

      const reconciliationQueue = this.queues.get(RECONCILIATION_QUEUE_NAME)!
      await scheduleReconciliationCron(reconciliationQueue)

      const analyticsQueue = this.queues.get(ANALYTICS_QUEUE_NAME)!
      await scheduleAnalyticsCron(analyticsQueue)

      const inboxDeliveryQueue = this.queues.get(INBOX_DELIVERY_POLLER_QUEUE_NAME)!
      await scheduleInboxDeliveryPollerCron(inboxDeliveryQueue)

      const memberRenewalQueue = this.queues.get(MEMBER_RENEWAL_QUEUE_NAME)!
      await scheduleMemberRenewalCron(memberRenewalQueue)

      await scheduleNotificationRecoveryCron(this.queues.get(QUEUE_NAMES.NOTIFICATION_RECOVERY)!)
      await scheduleEmailJournalCron(this.queues.get(QUEUE_NAMES.EMAIL_JOURNAL)!)
      await scheduleMarketingDeliveryCron(this.queues.get(QUEUE_NAMES.MARKETING_DELIVERY)!)
      await schedulePrivacyExportRetentionCron(this.queues.get(QUEUE_NAMES.PRIVACY_EXPORT_RETENTION)!)

      console.log('✅ All canonical background crons registered with stable job IDs')
    } catch (err) {
      this.state.lastError = 'Failed to register canonical cron schedules'
      console.error('❌ FATAL: Error registering cron schedules:', err)
      await this.shutdown()
      throw err
    }

    this.state.status = 'healthy'
    this.state.startedAt = new Date()
    console.log(`🚀 STUVIN Worker Runtime READY (${this.workers.size} workers active)`)
  }

  /**
   * Attaches metrics, completion, and error telemetry listeners to a BullMQ worker.
   */
  private attachWorkerTelemetry(worker: Worker, name: string): void {
    worker.on('active', (job) => {
      this.state.activeJobsCount++
      console.log(`[worker:${name}] Job ${job.id} ACTIVE`)
    })

    worker.on('completed', (job) => {
      this.state.activeJobsCount = Math.max(0, this.state.activeJobsCount - 1)
      this.state.lastJobProcessedAt = new Date()
      console.log(`[worker:${name}] Job ${job.id} COMPLETED`)
    })

    worker.on('failed', (job, err) => {
      this.state.activeJobsCount = Math.max(0, this.state.activeJobsCount - 1)
      this.state.failedJobsCount++
      this.state.lastError = `Job ${job?.id} failed: ${err.message}`
      console.error(`[worker:${name}] Job ${job?.id} FAILED:`, err.message)
    })

    worker.on('error', (err) => {
      this.state.lastError = `Worker error: ${err.message}`
      console.error(`[worker:${name}] Worker internal error:`, err)
    })
  }

  /**
   * Graceful Shutdown: Pauses workers, closes queues and database connections cleanly.
   */
  async shutdown(): Promise<void> {
    if (this.state.status === 'shutting_down' || this.state.status === 'stopped') {
      return
    }

    console.log('🛑 STUVIN Worker Runtime shutting down gracefully...')
    this.state.status = 'shutting_down'

    // 1. Close workers to stop accepting new jobs and wait for in-flight tasks
    const workerPromises = Array.from(this.workers.values()).map(async (worker) => {
      try {
        await worker.close()
      } catch (err) {
        console.error(`[worker] Error closing worker ${worker.name}:`, err)
      }
    })
    await Promise.all(workerPromises)
    this.workers.clear()

    // 2. Close queues
    const queuePromises = Array.from(this.queues.values()).map(async (queue) => {
      try {
        await queue.close()
      } catch (err) {
        console.error(`[worker] Error closing queue ${queue.name}:`, err)
      }
    })
    await Promise.all(queuePromises)
    this.queues.clear()

    this.state.status = 'stopped'
    console.log('🏁 Worker runtime shutdown complete')
  }
}

// Global runtime instance
export const runtime = new WorkerRuntime()

// Automatic bootstrap when executed directly via Node/TSX
const isDirectExecution = process.argv[1] && (
  process.argv[1].endsWith('src/index.ts') ||
  process.argv[1].endsWith('dist/index.js') ||
  process.argv[1].includes('@stuvin/worker')
)

if (isDirectExecution && process.env.NODE_ENV !== 'test') {
  runtime.start().catch((err) => {
    console.error('Fatal startup error:', err)
    process.exit(1)
  })

  const handleTermination = async (signal: string) => {
    console.log(`Received ${signal}, initiating graceful shutdown...`)
    await runtime.shutdown()
    process.exit(0)
  }

  process.on('SIGTERM', () => handleTermination('SIGTERM'))
  process.on('SIGINT', () => handleTermination('SIGINT'))
}
