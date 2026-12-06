/**
 * services/worker/src/queue-registry.ts — Canonical Queue Registry & Connection Factory
 *
 * Implements:
 * 1. Single canonical Redis connection options factory.
 * 2. Unified queue names, repeatable cron job IDs, and cron cadence patterns.
 * 3. Standardized retry, backoff, timeout, and concurrency specifications.
 * 4. Eliminates duplicate or ad-hoc BullMQ configurations.
 */

import type { RedisOptions } from 'bullmq'
import { isIP } from 'node:net'

export const QUEUE_NAMES = {
  OUTBOX_POLLER: 'outbox-poller',
  NOTIFICATION_DELIVERY: 'notification-delivery',
  NOTIFICATION_RECOVERY: 'notification-recovery',
  EMAIL_JOURNAL: 'email-journal',
  MARKETING_DELIVERY: 'marketing-delivery',
  PRIVACY_EXPORT_RETENTION: 'privacy-export-retention',
  RECONCILIATION: 'finance-reconciliation',
  ANALYTICS: 'analytics-daily-snapshot',
  MEMBERSHIP_UNFREEZE: 'membership-unfreeze',
  INBOX_DELIVERY_POLLER: 'inbox-delivery-poller',
  STRIPE_WEBHOOK: 'stripe-webhook',
  MEMBER_RENEWAL: 'member-renewal',
} as const

export const CRON_JOB_IDS = {
  OUTBOX_POLLER: 'outbox-poller-cron',
  RECONCILIATION: 'finance-reconciliation-cron',
  ANALYTICS: 'analytics-daily-snapshot-cron',
  MEMBERSHIP_UNFREEZE: 'membership-unfreeze-daily-cron',
  INBOX_DELIVERY_POLLER: 'inbox-delivery-poller-cron',
  MEMBER_RENEWAL: 'member-renewal-cron',
  NOTIFICATION_RECOVERY: 'notification-recovery-cron',
  EMAIL_JOURNAL: 'email-journal-cron',
  MARKETING_DELIVERY: 'marketing-delivery-cron',
  PRIVACY_EXPORT_RETENTION: 'privacy-export-retention-cron',
} as const

export const CRON_PATTERNS = {
  OUTBOX_POLLER: '*/30 * * * * *', // Every 30 seconds
  RECONCILIATION: '*/5 * * * *',    // Every 5 minutes
  ANALYTICS: '0 1 * * *',           // Daily at 01:00 AM
  MEMBERSHIP_UNFREEZE: '30 1 * * *',// Daily at 01:30 AM
  INBOX_DELIVERY_POLLER: '*/30 * * * * *', // Every 30 seconds
  MEMBER_RENEWAL: '*/5 * * * *',    // Every 5 minutes
  NOTIFICATION_RECOVERY: '*/30 * * * * *',
  EMAIL_JOURNAL: '*/30 * * * * *', // Every 30 seconds
  MARKETING_DELIVERY: '*/30 * * * * *',
  PRIVACY_EXPORT_RETENTION: '0 * * * *',
} as const

export interface QueueSpecification {
  queueName: string
  jobName: string
  cronJobId?: string
  cronPattern?: string
  concurrency: number
  maxAttempts: number
  backoffDelayMs: number
  backoffType: 'exponential' | 'fixed'
  lockDurationMs: number
  description: string
}

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES]

export const QUEUE_SPECIFICATIONS: Record<QueueName, QueueSpecification> = {
  [QUEUE_NAMES.EMAIL_JOURNAL]: {
    queueName: QUEUE_NAMES.EMAIL_JOURNAL, jobName: 'sweep-email-journal',
    cronJobId: CRON_JOB_IDS.EMAIL_JOURNAL, cronPattern: CRON_PATTERNS.EMAIL_JOURNAL,
    concurrency: 1, maxAttempts: 3, backoffDelayMs: 5000, backoffType: 'exponential', lockDurationMs: 120000,
    description: 'Drains committed email commands under app-role authority, quarantines expired leases and purges expired ciphertext',
  },
  [QUEUE_NAMES.PRIVACY_EXPORT_RETENTION]: {
    queueName: QUEUE_NAMES.PRIVACY_EXPORT_RETENTION, jobName: 'purge-expired-privacy-exports',
    cronJobId: CRON_JOB_IDS.PRIVACY_EXPORT_RETENTION, cronPattern: CRON_PATTERNS.PRIVACY_EXPORT_RETENTION,
    concurrency: 1, maxAttempts: 3, backoffDelayMs: 5000, backoffType: 'exponential', lockDurationMs: 60000,
    description: 'Purges expired encrypted privacy export artifacts with atomic audit and PostgreSQL locks',
  },
  [QUEUE_NAMES.MARKETING_DELIVERY]: {
    queueName: QUEUE_NAMES.MARKETING_DELIVERY,
    jobName: 'process-due-marketing-deliveries',
    cronJobId: CRON_JOB_IDS.MARKETING_DELIVERY,
    cronPattern: CRON_PATTERNS.MARKETING_DELIVERY,
    concurrency: 1,
    maxAttempts: 3,
    backoffDelayMs: 5000,
    backoffType: 'exponential',
    lockDurationMs: 120000,
    description: 'Dispatches due campaigns and automation emails with PostgreSQL claims and uncertain-outcome quarantine',
  },
  [QUEUE_NAMES.OUTBOX_POLLER]: {
    queueName: QUEUE_NAMES.OUTBOX_POLLER,
    jobName: 'poll-and-replay-outbox-events',
    cronJobId: CRON_JOB_IDS.OUTBOX_POLLER,
    cronPattern: CRON_PATTERNS.OUTBOX_POLLER,
    concurrency: 1, // Single claim loop per instance to prevent lock churn
    maxAttempts: 3,
    backoffDelayMs: 2000,
    backoffType: 'exponential',
    lockDurationMs: 60000,
    description: 'Polls and re-dispatches durable transactional outbox events with atomic SKIP LOCKED',
  },
  [QUEUE_NAMES.NOTIFICATION_DELIVERY]: {
    queueName: QUEUE_NAMES.NOTIFICATION_DELIVERY,
    jobName: 'dispatch-notification-delivery',
    concurrency: 5, // Concurrent multi-channel dispatch
    maxAttempts: 4,
    backoffDelayMs: 3000,
    backoffType: 'exponential',
    lockDurationMs: 30000,
    description: 'Outbound multi-channel delivery (Email, Zalo ZNS, Push) with atomic DB claims',
  },
  [QUEUE_NAMES.NOTIFICATION_RECOVERY]: {
    queueName: QUEUE_NAMES.NOTIFICATION_RECOVERY,
    jobName: 'recover-notification-deliveries',
    cronJobId: CRON_JOB_IDS.NOTIFICATION_RECOVERY,
    cronPattern: CRON_PATTERNS.NOTIFICATION_RECOVERY,
    concurrency: 1,
    maxAttempts: 3,
    backoffDelayMs: 2000,
    backoffType: 'exponential',
    lockDurationMs: 60000,
    description: 'Recovers committed pending notifications and quarantines expired external claims',
  },
  [QUEUE_NAMES.RECONCILIATION]: {
    queueName: QUEUE_NAMES.RECONCILIATION,
    jobName: 'reconcile-unmatched-enrollments',
    cronJobId: CRON_JOB_IDS.RECONCILIATION,
    cronPattern: CRON_PATTERNS.RECONCILIATION,
    concurrency: 1,
    maxAttempts: 3,
    backoffDelayMs: 5000,
    backoffType: 'exponential',
    lockDurationMs: 120000,
    description: 'Periodic tuition reconciliation and invoice settlement verification',
  },
  [QUEUE_NAMES.ANALYTICS]: {
    queueName: QUEUE_NAMES.ANALYTICS,
    jobName: 'compute-daily-snapshot',
    cronJobId: CRON_JOB_IDS.ANALYTICS,
    cronPattern: CRON_PATTERNS.ANALYTICS,
    concurrency: 1,
    maxAttempts: 3,
    backoffDelayMs: 5000,
    backoffType: 'exponential',
    lockDurationMs: 300000,
    description: 'Nightly rollups of studio KPIs, attendance metrics, and revenue analytics',
  },
  [QUEUE_NAMES.MEMBERSHIP_UNFREEZE]: {
    queueName: QUEUE_NAMES.MEMBERSHIP_UNFREEZE,
    jobName: 'auto-unfreeze-expired-memberships',
    cronJobId: CRON_JOB_IDS.MEMBERSHIP_UNFREEZE,
    cronPattern: CRON_PATTERNS.MEMBERSHIP_UNFREEZE,
    concurrency: 1,
    maxAttempts: 3,
    backoffDelayMs: 10000,
    backoffType: 'exponential',
    lockDurationMs: 120000,
    description: 'Daily automated unfreezing of expired membership pauses with exact validUntil math',
  },
  [QUEUE_NAMES.INBOX_DELIVERY_POLLER]: {
    queueName: QUEUE_NAMES.INBOX_DELIVERY_POLLER,
    jobName: 'poll-pending-inbox-deliveries',
    cronJobId: CRON_JOB_IDS.INBOX_DELIVERY_POLLER,
    cronPattern: CRON_PATTERNS.INBOX_DELIVERY_POLLER,
    concurrency: 1, // Single claim loop per instance to prevent lock churn
    maxAttempts: 3,
    backoffDelayMs: 2000,
    backoffType: 'exponential',
    lockDurationMs: 60000,
    description: 'Polls and sweeps orphaned PENDING and expired PROCESSING inbox message deliveries across organizations',
  },
  [QUEUE_NAMES.STRIPE_WEBHOOK]: {
    queueName: QUEUE_NAMES.STRIPE_WEBHOOK,
    jobName: 'process-stripe-webhook-event',
    concurrency: 5,
    maxAttempts: 5,
    backoffDelayMs: 2000,
    backoffType: 'exponential',
    lockDurationMs: 60000,
    description: 'Processes incoming Stripe webhook events with authoritative state retrieval and safe financial settlement',
  },
  [QUEUE_NAMES.MEMBER_RENEWAL]: {
    queueName: QUEUE_NAMES.MEMBER_RENEWAL,
    jobName: 'process-due-member-renewals',
    cronJobId: CRON_JOB_IDS.MEMBER_RENEWAL,
    cronPattern: CRON_PATTERNS.MEMBER_RENEWAL,
    concurrency: 1, // Single claim loop to prevent lock churn
    maxAttempts: 3,
    backoffDelayMs: 5000,
    backoffType: 'exponential',
    lockDurationMs: 120000,
    description: 'Polls and processes due Domain A manual member renewals (creates periods, invoices, payment codes)',
  },
}

/**
 * Parses and returns validated BullMQ Redis connection options.
 */
export function getRedisConnectionOptions(redisUrl?: string): RedisOptions {
  const configuredUrl = redisUrl ?? process.env.REDIS_URL
  if (configuredUrl === undefined && process.env.NODE_ENV === 'production') {
    throw new Error('REDIS_URL is missing')
  }
  const urlStr = configuredUrl ?? 'redis://localhost:6379'

  try {
    const parsed = new URL(urlStr)
    const host = parsed.hostname.replace(/^\[|\]$/g, '')
    const port = parsed.port ? Number(parsed.port) : 6379
    const database = parsed.pathname === '' || parsed.pathname === '/' ? '0' : parsed.pathname.slice(1)
    if (!['redis:', 'rediss:'].includes(parsed.protocol) || !host || parsed.search || parsed.hash
      || !Number.isInteger(port) || port < 1 || port > 65535
      || !/^(0|[1-9]\d*)$/.test(database) || Number(database) > 2147483647) {
      throw new Error('Invalid Redis connection')
    }
    return {
      host,
      port,
      db: Number(database),
      password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
      username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
      ...(isIP(host) === 6 ? { family: 6 } : {}),
      ...(parsed.protocol === 'rediss:' ? {
        tls: { rejectUnauthorized: true, ...(isIP(host) ? {} : { servername: host }) },
      } : {}),
      maxRetriesPerRequest: null, // Required by BullMQ v5
      enableReadyCheck: false,
    }
  } catch {
    // Never include the URL or parser error: both can contain credentials.
    throw new Error('REDIS_URL is invalid')
  }
}
