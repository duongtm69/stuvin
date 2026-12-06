/**
 * packages/db/src/outbox.ts — Transactional Outbox Concurrency, Claiming & Durability Layer
 *
 * Implements:
 * 1. Atomic claiming via PostgreSQL `FOR UPDATE SKIP LOCKED`.
 * 2. Automatic lease recovery for orphaned/crashed worker leases.
 * 3. Bounded exponential backoff with jitter on transient failures.
 * 4. Automatic dead-letter transition after max configured attempts.
 * 5. Role separation: Claiming uses `platformPrisma` (stuvin_platform_admin, BYPASSRLS).
 */

import { PrismaClient, Prisma, OutboxEvent, OutboxEventStatus } from '@prisma/client'
import { platformPrisma } from './tenant-client'

export interface ClaimedOutboxEvent {
  id: string
  organizationId: string
  eventType: string
  aggregateType: string | null
  aggregateId: string | null
  payload: unknown
  status: OutboxEventStatus
  idempotencyKey: string
  attempts: number
  attemptCount: number
  nextAttemptAt: Date | null
  lockedAt: Date | null
  lockedBy: string | null
  processedAt: Date | null
  lastError: string | null
  createdAt: Date
  updatedAt: Date
}

export interface ClaimOptions {
  batchSize?: number
  workerId: string
  leaseDurationSeconds?: number
  organizationId?: string | string[]
  excludedEventTypes?: string[]
  db?: PrismaClient
}

export interface FailureOptions {
  eventId: string
  error: string | Error
  maxAttempts?: number
  baseDelayMs?: number
  maxDelayMs?: number
  nonRetryable?: boolean
  db?: PrismaClient
}

/**
 * Claim eligible pending or retryable outbox events atomically using FOR UPDATE SKIP LOCKED.
 * Also recovers stale leases from crashed workers (lockedAt older than leaseDurationSeconds).
 */
export async function claimOutboxEvents(options: ClaimOptions): Promise<ClaimedOutboxEvent[]> {
  const {
    batchSize = 50,
    workerId,
    leaseDurationSeconds = 60,
    organizationId,
    db = platformPrisma,
  } = options

  if (!workerId || typeof workerId !== 'string') {
    throw new Error('[outbox] workerId is required for atomic claiming')
  }

  let orgFilter = Prisma.empty
  if (Array.isArray(organizationId) && organizationId.length > 0) {
    orgFilter = Prisma.sql`AND "organizationId" IN (${Prisma.join(organizationId)})`
  } else if (typeof organizationId === 'string') {
    orgFilter = Prisma.sql`AND "organizationId" = ${organizationId}`
  }

  // CTE: Select eligible rows with SKIP LOCKED, then update status to PROCESSING atomically
  const query = Prisma.sql`
    WITH eligible AS (
      SELECT id
      FROM outbox_events
      WHERE (
        (status IN ('PENDING', 'RETRY') AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= NOW()))
        OR
        (status = 'PROCESSING' AND "lockedAt" < NOW() - make_interval(secs => ${leaseDurationSeconds}) AND "processedAt" IS NULL)
      )
      ${orgFilter}
      ${options.excludedEventTypes?.length ? Prisma.sql`AND "eventType" NOT IN (${Prisma.join(options.excludedEventTypes)})` : Prisma.empty}
      ORDER BY "createdAt" ASC
      LIMIT ${batchSize}
      FOR UPDATE SKIP LOCKED
    )
    UPDATE outbox_events e
    SET status = 'PROCESSING',
        "lockedAt" = NOW(),
        "lockedBy" = ${workerId},
        "attemptCount" = e."attemptCount" + 1,
        attempts = e.attempts + 1,
        "updatedAt" = NOW()
    FROM eligible
    WHERE e.id = eligible.id
    RETURNING 
      e.id,
      e."organizationId",
      e."eventType",
      e."aggregateType",
      e."aggregateId",
      e.payload,
      e.status,
      e."idempotencyKey",
      e.attempts,
      e."attemptCount",
      e."nextAttemptAt",
      e."lockedAt",
      e."lockedBy",
      e."processedAt",
      e."lastError",
      e."createdAt",
      e."updatedAt";
  `

  const rows = await db.$queryRaw<ClaimedOutboxEvent[]>(query)
  return rows
}

/**
 * Mark a successfully processed outbox event as PROCESSED.
 */
export async function markEventProcessed(
  eventId: string,
  db: PrismaClient = platformPrisma,
): Promise<void> {
  await db.$executeRaw(Prisma.sql`
    UPDATE outbox_events
    SET status = 'PROCESSED',
        "processedAt" = NOW(),
        "lockedAt" = NULL,
        "lockedBy" = NULL,
        "lastError" = NULL,
        "updatedAt" = NOW()
    WHERE id = ${eventId};
  `)
}

/**
 * Atomically renew lease for an actively processing outbox event (Heartbeat Model B).
 * Returns true if the lease was successfully renewed, or false if the event is no longer owned.
 */
export async function renewEventLease(
  eventId: string,
  workerId: string,
  db: PrismaClient = platformPrisma,
): Promise<boolean> {
  const count = await db.$executeRaw(Prisma.sql`
    UPDATE outbox_events
    SET "lockedAt" = NOW(),
        "updatedAt" = NOW()
    WHERE id = ${eventId}
      AND status = 'PROCESSING'
      AND "lockedBy" = ${workerId}
      AND "processedAt" IS NULL;
  `)
  return count > 0
}

/**
 * Record a processing failure, applying bounded exponential backoff with jitter or moving to DEAD_LETTER.
 */
export async function markEventFailed(
  options: FailureOptions,
): Promise<{ status: OutboxEventStatus; nextAttemptAt: Date | null; attemptCount: number }> {
  const {
    eventId,
    error,
    maxAttempts = 5,
    baseDelayMs = 2000,
    maxDelayMs = 60000,
    nonRetryable = false,
    db = platformPrisma,
  } = options

  const errorMessage = typeof error === 'string' ? error : (error?.message || String(error))
  const cleanError = errorMessage.slice(0, 1990)

  // Fetch current attempt count
  const current = await db.outboxEvent.findUnique({
    where: { id: eventId },
    select: { attemptCount: true, attempts: true },
  })

  const currentAttempts = (current?.attemptCount ?? current?.attempts ?? 0)
  const isExhausted = currentAttempts >= maxAttempts || nonRetryable

  if (isExhausted) {
    // Transition to DEAD_LETTER
    await db.$executeRaw(Prisma.sql`
      UPDATE outbox_events
      SET status = 'DEAD_LETTER',
          "nextAttemptAt" = NULL,
          "lockedAt" = NULL,
          "lockedBy" = NULL,
          "lastError" = ${cleanError},
          "updatedAt" = NOW()
      WHERE id = ${eventId};
    `)

    return {
      status: 'DEAD_LETTER',
      nextAttemptAt: null,
      attemptCount: currentAttempts,
    }
  }

  // Calculate exponential backoff with full jitter
  // delay = min(maxDelay, baseDelay * 2^(attempt-1)) + jitter
  const expDelay = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, Math.max(0, currentAttempts - 1)))
  const jitter = Math.floor(Math.random() * Math.min(1000, expDelay * 0.2))
  const totalDelayMs = expDelay + jitter
  const nextAttemptAt = new Date(Date.now() + totalDelayMs)

  await db.$executeRaw(Prisma.sql`
    UPDATE outbox_events
    SET status = 'RETRY',
        "nextAttemptAt" = ${nextAttemptAt},
        "lockedAt" = NULL,
        "lockedBy" = NULL,
        "lastError" = ${cleanError},
        "updatedAt" = NOW()
    WHERE id = ${eventId};
  `)

  return {
    status: 'RETRY',
    nextAttemptAt,
    attemptCount: currentAttempts,
  }
}

/**
 * Helper to record an OutboxEvent inside an existing domain transaction atomically.
 */
export async function createTransactionalOutboxEvent(
  tx: Prisma.TransactionClient,
  data: {
    organizationId: string
    eventType: string
    payload: unknown
    idempotencyKey: string
    aggregateType?: string
    aggregateId?: string
  },
): Promise<OutboxEvent> {
  return tx.outboxEvent.create({
    data: {
      organizationId: data.organizationId,
      eventType: data.eventType,
      payload: data.payload as never,
      idempotencyKey: data.idempotencyKey,
      aggregateType: data.aggregateType ?? null,
      aggregateId: data.aggregateId ?? null,
      status: 'PENDING',
      attemptCount: 0,
      attempts: 0,
    },
  })
}
