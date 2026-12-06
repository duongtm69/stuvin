import {
  withTenantContext,
  type TenantPrismaClient,
  type Prisma,
  type AutomationEnrollment,
  type AutomationEnrollmentStatus,
  type StepActionType,
} from '@stuvin/db'
import crypto from 'node:crypto'
import {
  type TenantContext,
  type StepAction,
  type RetryStepDTO,
  EnrollmentNotFoundError,
  StepExecutionNotFoundError,
  AutomationIdempotencyConflictError,
} from './types.ts'
import {
  assertCanReadAutomation,
  assertCanExecuteAutomation,
} from '../policies.ts'
import type { DeliveryResult } from '../types.ts'
import { MarketingDomainError } from '../types.ts'
import type { MarketingDeliveryProviderPort } from '../delivery/marketing-delivery.port.ts'
import { ResendMarketingDeliveryProvider, marketingDeliveryKey } from '../delivery/resend-marketing-delivery.provider.ts'
import { marketingRecipientBlocked } from '../delivery/marketing-recipient-policy.ts'
import { nextAutomationLocalTime } from './local-time-schedule.ts'
import { marketingAutomationOutboxDueWhere } from './outbox-schedule.ts'
import {
  type StaffTaskAutomationPort,
  DefaultStaffTaskAutomationAdapter,
} from './staff-task-automation.port.ts'

export type OutboxDeliveryState =
  | 'PENDING'
  | 'PROCESSING'
  | 'SENT'
  | 'FAILED'
  | 'UNKNOWN_RECONCILIATION_REQUIRED'

export interface AutomationEmailOutboxPayload {
  deliveryId: string
  idempotencyKey: string
  deliveryState: OutboxDeliveryState
  lockedUntil: string | null
  lockedBy: string | null
  leaseDurationMs: number
  stepExecutionId: string
  enrollmentId: string
  journeyId: string
  recipientEmail: string
  recipientName?: string | undefined
  subject: string
  content: string
  format: 'HTML' | 'TEXT'
  payloadHash: string
  providerMessageId?: string | undefined
  skipReason?: string | undefined
  lastError?: string | undefined
  reconciliationNote?: string | undefined
  deliveryKey?: string
  leaseToken?: string
  firstSendAt?: string
}

export class AutomationExecutionService {
  private staffTaskPort: StaffTaskAutomationPort

  constructor(
    _tenantDb?: TenantPrismaClient,
    private readonly provider: MarketingDeliveryProviderPort = new ResendMarketingDeliveryProvider(),
    staffTaskPort?: StaffTaskAutomationPort,
  ) {
    void _tenantDb
    this.staffTaskPort = staffTaskPort || new DefaultStaffTaskAutomationAdapter()
  }

  private hashPayload(payload: unknown): string {
    return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex')
  }

  private hashDestination(destination: string): string {
    return crypto.createHash('sha256').update(destination.trim().toLowerCase()).digest('hex')
  }

  private async acquireAdvisoryLock(tx: Prisma.TransactionClient, keyStr: string): Promise<void> {
    const hash = crypto.createHash('sha256').update(keyStr).digest()
    const lockKey = hash.readBigInt64BE(0)
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`
  }

  /**
   * Dispatches an enrolled email Outbox event post-commit with durable lease locks.
   * State Machine: PENDING -> PROCESSING -> SENT / FAILED / UNKNOWN_RECONCILIATION_REQUIRED
   */
  async dispatchOutboxEvent(
    ctx: TenantContext,
    outboxEventId: string,
    options?: {
      workerId?: string
      leaseDurationMs?: number
      isReconciliation?: boolean
    },
  ): Promise<boolean> {
    assertCanExecuteAutomation(ctx)

    const leaseMs = options?.leaseDurationMs ?? 30000
    const workerId = options?.workerId ?? `worker_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`

    // Phase 1: Claim lease and evaluate pre-send safety within atomic transaction
    const claimResult = await withTenantContext(ctx.organizationId, async (tx: Prisma.TransactionClient) => {
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:outbox:${outboxEventId}`)

      const outbox = await tx.outboxEvent.findFirst({
        where: { id: outboxEventId, organizationId: ctx.organizationId, eventType: 'marketing.automation.send_email' },
      })
      if (!outbox) {
        return { status: 'NOT_FOUND' as const }
      }

      const payload = (outbox.payload as unknown as AutomationEmailOutboxPayload) || {}
      const currentState = payload.deliveryState ?? (outbox.processedAt ? 'SENT' : 'PENDING')

      if (currentState === 'SENT') {
        return { status: 'ALREADY_SENT' as const, outbox, payload }
      }
      if (outbox.processedAt !== null) return { status: 'TERMINAL' as const }

      if (currentState === 'PROCESSING') {
        const lockedUntil = payload.lockedUntil ? new Date(payload.lockedUntil) : null
        if (lockedUntil && lockedUntil.getTime() > Date.now()) {
          // Active lease held by another worker
          return { status: 'LEASE_ACTIVE' as const, outbox, payload }
        }
        await tx.outboxEvent.update({ where: { id: outbox.id }, data: { status: 'DEAD_LETTER', lockedAt: null, lockedBy: null, payload: { ...payload, deliveryState: 'UNKNOWN_RECONCILIATION_REQUIRED', lockedBy: null, lockedUntil: null, lastError: 'DELIVERY_LEASE_EXPIRED' } as Prisma.InputJsonValue, lastError: 'DELIVERY_LEASE_EXPIRED' } })
        return { status: 'UNKNOWN_RECONCILIATION_REQUIRED' as const }
      }

      if (currentState === 'FAILED' || currentState === 'UNKNOWN_RECONCILIATION_REQUIRED') {
        return { status: 'UNKNOWN_RECONCILIATION_REQUIRED' as const, outbox, payload }
      }
      if (outbox.nextAttemptAt && outbox.nextAttemptAt > new Date()) return { status: 'RETRY_NOT_DUE' as const }
      if (payload.reconciliationNote && payload.firstSendAt && Date.now() - new Date(payload.firstSendAt).getTime() >= 23 * 60 * 60_000) {
        await tx.outboxEvent.update({ where: { id: outbox.id }, data: { status: 'DEAD_LETTER', lockedAt: null, lockedBy: null, lastError: 'PROVIDER_IDEMPOTENCY_WINDOW_EXPIRED', payload: { ...payload, deliveryState: 'UNKNOWN_RECONCILIATION_REQUIRED', lockedBy: null, lockedUntil: null, lastError: 'PROVIDER_IDEMPOTENCY_WINDOW_EXPIRED' } as unknown as Prisma.InputJsonValue } })
        return { status: 'UNKNOWN_RECONCILIATION_REQUIRED' as const }
      }

      const enrollment = await tx.automationEnrollment.findFirst({
        where: { id: payload.enrollmentId, organizationId: ctx.organizationId },
      })
      if (!enrollment || enrollment.status === 'CANCELLED') {
        await tx.outboxEvent.update({
          where: { id: outbox.id },
          data: {
            status: 'PROCESSED', lockedAt: null, lockedBy: null,
            processedAt: new Date(),
            payload: {
              ...payload,
              deliveryState: 'FAILED',
              skipReason: 'ENROLLMENT_CANCELLED_OR_NOT_FOUND',
            } as Prisma.InputJsonValue,
          },
        })
        return { status: 'CANCELLED' as const }
      }
      const journey = await tx.automationJourney.findFirst({ where: { id: enrollment.journeyId, organizationId: ctx.organizationId, deletedAt: null } })
      if (!journey || journey.status !== 'PUBLISHED') return { status: 'JOURNEY_INACTIVE' as const }

      const stepExec = await tx.automationStepExecution.findUnique({
        where: { id: payload.stepExecutionId },
      })
      if (!stepExec) {
        return { status: 'STEP_EXEC_NOT_FOUND' as const }
      }
      if (stepExec.organizationId !== ctx.organizationId || stepExec.enrollmentId !== enrollment.id || stepExec.actionType !== 'SEND_EMAIL') return { status: 'STEP_EXEC_NOT_FOUND' as const }
      const blocked = await marketingRecipientBlocked(tx, ctx.organizationId, enrollment.subjectType, enrollment.subjectId, payload.recipientEmail)

      // Dynamic pre-send verification immediately before dispatching to provider
      const latestConsent = await tx.marketingConsentRecord.findFirst({
        where: {
          organizationId: ctx.organizationId,
          subjectType: enrollment.subjectType,
          subjectId: enrollment.subjectId,
          channel: 'EMAIL',
        },
        orderBy: { occurredAt: 'desc' },
      })

      if (!latestConsent || latestConsent.status !== 'GRANTED' || blocked) {
        await tx.outboxEvent.update({
          where: { id: outbox.id },
          data: {
            status: 'PROCESSED', lockedAt: null, lockedBy: null,
            processedAt: new Date(),
            payload: {
              ...payload,
              deliveryState: 'FAILED',
              skipReason: 'SKIPPED_CONSENT',
            } as Prisma.InputJsonValue,
          },
        })
        await tx.automationStepExecution.update({
          where: { id: stepExec.id },
          data: { status: 'SKIPPED', completedAt: new Date() },
        })
        await tx.automationExecutionAttempt.create({
          data: {
            organizationId: ctx.organizationId,
            stepExecutionId: stepExec.id,
            attemptNumber: stepExec.attemptCount + 1,
            status: 'SKIPPED_CONSENT',
            metadata: { reason: 'Consent was withdrawn prior to dispatch', deliveryState: 'FAILED' } as Prisma.InputJsonValue,
          },
        })
        await tx.automationEnrollment.update({
          where: { id: enrollment.id },
          data: { currentStepIndex: enrollment.currentStepIndex + 1, status: 'ACTIVE' },
        })
        return { status: 'SKIPPED_CONSENT' as const }
      }

      const destHash = this.hashDestination(payload.recipientEmail)
      const suppression = await tx.marketingSuppression.findFirst({
        where: {
          organizationId: ctx.organizationId,
          channel: 'EMAIL',
          normalizedDestinationHash: destHash,
        },
      })
      if (suppression) {
        await tx.outboxEvent.update({
          where: { id: outbox.id },
          data: {
            status: 'PROCESSED', lockedAt: null, lockedBy: null,
            processedAt: new Date(),
            payload: {
              ...payload,
              deliveryState: 'FAILED',
              skipReason: 'SKIPPED_POLICY',
            } as Prisma.InputJsonValue,
          },
        })
        await tx.automationStepExecution.update({
          where: { id: stepExec.id },
          data: { status: 'SKIPPED', completedAt: new Date() },
        })
        await tx.automationExecutionAttempt.create({
          data: {
            organizationId: ctx.organizationId,
            stepExecutionId: stepExec.id,
            attemptNumber: stepExec.attemptCount + 1,
            status: 'SKIPPED_POLICY',
            metadata: { reason: 'Destination email is suppressed', deliveryState: 'FAILED' } as Prisma.InputJsonValue,
          },
        })
        await tx.automationEnrollment.update({
          where: { id: enrollment.id },
          data: { currentStepIndex: enrollment.currentStepIndex + 1, status: 'ACTIVE' },
        })
        return { status: 'SKIPPED_POLICY' as const }
      }

      // Claim lease lock: transition state to PROCESSING
      const lockedUntil = new Date(Date.now() + leaseMs).toISOString()
      const updatedPayload: AutomationEmailOutboxPayload = {
        ...payload,
        deliveryId: payload.deliveryId ?? `automation:${stepExec.id}:send_email`,
        idempotencyKey: payload.idempotencyKey ?? outbox.idempotencyKey,
        deliveryState: 'PROCESSING',
        lockedUntil,
        lockedBy: workerId,
        leaseDurationMs: leaseMs,
        deliveryKey: marketingDeliveryKey(ctx.organizationId, payload.deliveryId ?? `automation:${stepExec.id}:send_email`),
        leaseToken: crypto.randomUUID(),
        firstSendAt: payload.firstSendAt ?? new Date().toISOString(),
      }

      this.provider.assertConfigured?.()
      await tx.outboxEvent.update({
        where: { id: outbox.id },
        data: {
          payload: updatedPayload as unknown as Prisma.InputJsonValue,
          status: 'PROCESSING', lockedAt: new Date(), lockedBy: workerId,
          nextAttemptAt: null,
          attempts: { increment: 1 },
        },
      })

      return {
        status: 'CLAIMED' as const,
        outbox,
        payload: updatedPayload,
        enrollment,
        stepExec,
      }
    })

    if (claimResult.status === 'ALREADY_SENT') return true
    if (claimResult.status !== 'CLAIMED') return false

    const { outbox, payload, enrollment, stepExec } = claimResult

    // Phase 2: Call external delivery provider OUTSIDE database write locks
    let result: DeliveryResult
    try {
      result = await this.provider.sendEmail({
        recipientId: enrollment.subjectId,
        to: payload.recipientEmail,
        subject: payload.subject,
        content: payload.content,
        format: payload.format,
        campaignId: payload.journeyId,
        organizationId: ctx.organizationId,
        deliveryId: payload.deliveryId,
        idempotencyKey: payload.idempotencyKey,
      })
    } catch (sendErr: unknown) {
      result = {
        success: false,
        provider: 'unknown',
        errorCode: 'PROVIDER_EXCEPTION',
        errorCategory: 'UNCERTAIN',
        deliveryState: 'UNKNOWN_RECONCILIATION_REQUIRED',
        metadata: { error: sendErr instanceof Error ? sendErr.message : String(sendErr) },
      }
    }
    if (result.success && !result.providerMessageId?.trim()) result = { ...result, success: false, errorCode: 'PROVIDER_ACCEPTANCE_ID_MISSING', errorCategory: 'UNCERTAIN', deliveryState: 'UNKNOWN_RECONCILIATION_REQUIRED' }

    // Phase 3: Post-Provider DB State Transition (Atomic Transaction)
    return await withTenantContext(ctx.organizationId, async (tx: Prisma.TransactionClient) => {
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:outbox:${outboxEventId}`)
      const current = await tx.outboxEvent.findFirst({ where: { id: outbox.id, organizationId: ctx.organizationId } })
      const currentPayload = current?.payload as unknown as AutomationEmailOutboxPayload | undefined
      if (currentPayload?.deliveryState === 'SENT') return true // A verified webhook may have committed first.
      if (!currentPayload || currentPayload.deliveryState !== 'PROCESSING' || currentPayload.leaseToken !== payload.leaseToken || !currentPayload.lockedUntil || new Date(currentPayload.lockedUntil) <= new Date()) {
        if (current && currentPayload?.deliveryState === 'PROCESSING' && currentPayload.leaseToken === payload.leaseToken) await tx.outboxEvent.update({ where: { id: current.id }, data: { status: 'DEAD_LETTER', lockedAt: null, lockedBy: null, lastError: 'DELIVERY_LEASE_EXPIRED', payload: { ...currentPayload, deliveryState: 'UNKNOWN_RECONCILIATION_REQUIRED', lockedBy: null, lockedUntil: null, ...(result.providerMessageId ? { providerMessageId: result.providerMessageId } : {}) } as unknown as Prisma.InputJsonValue } })
        return false
      }

      if (result.success) {
        // Provider confirmed success: transition to SENT
        const sentPayload: AutomationEmailOutboxPayload = {
          ...payload,
          deliveryState: 'SENT',
          lockedUntil: null,
          lockedBy: null,
          providerMessageId: result.providerMessageId,
        }

        await tx.outboxEvent.update({
          where: { id: outbox.id },
          data: {
            processedAt: new Date(),
            payload: sentPayload as unknown as Prisma.InputJsonValue,
            status: 'PROCESSED', lockedAt: null, lockedBy: null, lastError: null,
            nextAttemptAt: null,
          },
        })

        await tx.automationStepExecution.update({
          where: { id: stepExec.id },
          data: {
            status: 'SUCCEEDED',
            completedAt: new Date(),
            attemptCount: { increment: 1 },
          },
        })

        await tx.automationExecutionAttempt.create({
          data: {
            organizationId: ctx.organizationId,
            stepExecutionId: stepExec.id,
            attemptNumber: stepExec.attemptCount + 1,
            status: 'SUCCESS',
            metadata: {
              provider: result.provider,
              providerMessageId: result.providerMessageId,
              deliveryState: 'SENT',
              ...(result.metadata ?? {}),
            } as Prisma.InputJsonValue,
          },
        })

        await tx.automationEnrollment.updateMany({
          where: { id: enrollment.id, currentStepIndex: enrollment.currentStepIndex, status: { in: ['ACTIVE', 'WAITING'] } },
          data: { currentStepIndex: { increment: 1 }, status: 'ACTIVE' },
        })

        return true
      } else {
        // Provider returned failure or uncertain outcome
        const isUncertain =
          result.errorCategory === 'UNCERTAIN' ||
          result.deliveryState === 'UNKNOWN_RECONCILIATION_REQUIRED' ||
          result.errorCode === 'PROVIDER_UNCERTAIN_OUTCOME'

        if (isUncertain) {
          const uncertainPayload: AutomationEmailOutboxPayload = {
            ...payload,
            deliveryState: 'UNKNOWN_RECONCILIATION_REQUIRED',
            lockedUntil: null,
            lockedBy: null,
            lastError: result.errorCode ?? 'Uncertain delivery outcome',
          }

          await tx.outboxEvent.update({
            where: { id: outbox.id },
            data: {
              payload: uncertainPayload as unknown as Prisma.InputJsonValue,
              status: 'DEAD_LETTER', lockedAt: null, lockedBy: null,
              lastError: 'Delivery outcome uncertain: reconciliation required before retry',
            },
          })

          await tx.automationStepExecution.update({
            where: { id: stepExec.id },
            data: {
              status: 'FAILED',
              lastError: 'UNKNOWN_RECONCILIATION_REQUIRED',
              attemptCount: { increment: 1 },
            },
          })

          await tx.automationExecutionAttempt.create({
            data: {
              organizationId: ctx.organizationId,
              stepExecutionId: stepExec.id,
              attemptNumber: stepExec.attemptCount + 1,
              status: 'FAILURE',
              errorCode: result.errorCode ?? 'UNKNOWN_RECONCILIATION_REQUIRED',
              errorCategory: 'UNCERTAIN',
              metadata: {
                deliveryState: 'UNKNOWN_RECONCILIATION_REQUIRED',
                reason: 'Uncertain provider response: operational reconciliation required',
                ...(result.metadata ?? {}),
              } as Prisma.InputJsonValue,
            },
          })

          return false
        } else {
          // Deterministic failure
          const attemptCount = stepExec.attemptCount + 1
          const maxAttempts = 3

          if (result.errorCategory !== 'TRANSIENT' || attemptCount >= maxAttempts) {
            const failedPayload: AutomationEmailOutboxPayload = {
              ...payload,
              deliveryState: 'FAILED',
              lockedUntil: null,
              lockedBy: null,
              lastError: result.errorCode ?? 'Email delivery failed',
            }

            await tx.outboxEvent.update({
              where: { id: outbox.id },
              data: {
                processedAt: new Date(),
                payload: failedPayload as unknown as Prisma.InputJsonValue,
                status: 'DEAD_LETTER', lockedAt: null, lockedBy: null,
                nextAttemptAt: null,
                lastError: result.errorCode ?? 'Email delivery failed',
              },
            })

            await tx.automationStepExecution.update({
              where: { id: stepExec.id },
              data: {
                status: 'FAILED',
                lastError: result.errorCode ?? 'Email delivery failed',
                attemptCount,
              },
            })

            await tx.automationExecutionAttempt.create({
              data: {
                organizationId: ctx.organizationId,
                stepExecutionId: stepExec.id,
                attemptNumber: attemptCount,
                status: 'FAILURE',
                errorCode: result.errorCode ?? null,
                errorCategory: result.errorCategory ?? null,
                metadata: (result.metadata as Prisma.InputJsonValue) ?? {},
              },
            })

            await tx.automationEnrollment.update({
              where: { id: enrollment.id },
              data: {
                status: 'FAILED',
                failedAt: new Date(),
                failureReason: `Delivery failed: ${result.errorCode ?? 'error'}`,
              },
            })

            return false
          } else {
            // A durable timestamp gates every entry point, including manual retry.
            const providerDelay = Number.isFinite(result.retryAfterMs) && (result.retryAfterMs ?? -1) >= 0 ? result.retryAfterMs! : 0
            const nextAttemptAt = new Date(Date.now() + Math.max(Math.min(30_000 * 2 ** (attemptCount - 1), 15 * 60_000), providerDelay))
            const retryPayload: AutomationEmailOutboxPayload = {
              ...payload,
              deliveryState: 'PENDING',
              lockedUntil: null,
              lockedBy: null,
              lastError: result.errorCode ?? 'Delivery failed, will retry',
            }

            await tx.outboxEvent.update({
              where: { id: outbox.id },
              data: {
                payload: retryPayload as unknown as Prisma.InputJsonValue,
                status: 'RETRY', lockedAt: null, lockedBy: null,
                nextAttemptAt,
                lastError: result.errorCode ?? 'Delivery failed',
              },
            })

            await tx.automationStepExecution.update({
              where: { id: stepExec.id },
              data: {
                attemptCount,
                lastError: result.errorCode ?? 'Delivery failed, will retry',
              },
            })

            await tx.automationExecutionAttempt.create({
              data: {
                organizationId: ctx.organizationId,
                stepExecutionId: stepExec.id,
                attemptNumber: attemptCount,
                status: 'FAILURE',
                errorCode: result.errorCode ?? null,
                errorCategory: result.errorCategory ?? null,
                metadata: (result.metadata as Prisma.InputJsonValue) ?? {},
              },
            })

            return false
          }
        }
      }
    })
  }

  /**
   * Scans and processes all pending outbox deliveries for a tenant.
   */
  async processPendingOutboxDeliveries(
    ctx: TenantContext,
    batchSize = 50,
  ): Promise<number> {
    assertCanExecuteAutomation(ctx)

    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 200) throw new MarketingDomainError('Automation batch size must be from 1 to 200', 'INVALID_AUTOMATION_BATCH', 400)
    const pending = await withTenantContext(ctx.organizationId, (db) => db.outboxEvent.findMany({
      where: {
        ...marketingAutomationOutboxDueWhere(new Date()),
        organizationId: ctx.organizationId,
      },
      take: batchSize,
      orderBy: { createdAt: 'asc' },
    }))

    let processedCount = 0
    const errors: unknown[] = []
    for (const evt of pending) {
      const payload = (evt.payload as unknown as AutomationEmailOutboxPayload) || {}
      const state = payload.deliveryState ?? 'PENDING'

      if (state === 'UNKNOWN_RECONCILIATION_REQUIRED' || state === 'SENT' || state === 'FAILED') {
        continue
      }

      if (state === 'PROCESSING') {
        const lockedUntil = payload.lockedUntil ? new Date(payload.lockedUntil) : null
        if (lockedUntil && lockedUntil.getTime() > Date.now()) {
          // Still locked by active worker
          continue
        }
      }

      try {
        const ok = await this.dispatchOutboxEvent(ctx, evt.id)
        if (ok) processedCount++
      } catch (error) { errors.push(error) }
    }
    if (errors.length) throw new AggregateError(errors, `Automation outbox processing failed for ${errors.length} item(s)`)
    return processedCount
  }

  /**
   * Operational reconciliation path for deliveries marked UNKNOWN_RECONCILIATION_REQUIRED.
   */
  async reconcileUnknownDelivery(
    ctx: TenantContext,
    outboxEventId: string,
    resolution: 'MARK_SENT' | 'FORCE_RETRY' | 'MARK_FAILED',
    note?: string,
  ): Promise<boolean> {
    assertCanExecuteAutomation(ctx)

    return await withTenantContext(ctx.organizationId, async (tx: Prisma.TransactionClient) => {
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:outbox:${outboxEventId}`)

      const outbox = await tx.outboxEvent.findFirst({
        where: { id: outboxEventId, organizationId: ctx.organizationId },
      })
      if (!outbox) {
        throw new Error(`Outbox event ${outboxEventId} not found`)
      }

      const payload = (outbox.payload as unknown as AutomationEmailOutboxPayload) || {}

      if (resolution === 'MARK_SENT') {
        // A free-form operator note is not evidence of provider acceptance.
        if ((payload as unknown as { webhookConfirmed?: boolean }).webhookConfirmed && payload.deliveryState === 'SENT' && payload.providerMessageId) return true
        throw new MarketingDomainError('A verified provider event must confirm acceptance before marking a delivery sent', 'PROVIDER_EVIDENCE_REQUIRED', 409)
      } else if (resolution === 'FORCE_RETRY') {
        if (payload.deliveryState !== 'UNKNOWN_RECONCILIATION_REQUIRED' || !note?.trim() || this.provider.providerName !== 'RESEND' || !payload.firstSendAt || Date.now() - new Date(payload.firstSendAt).getTime() < 0 || Date.now() - new Date(payload.firstSendAt).getTime() >= 23 * 60 * 60_000 || !Number.isFinite(new Date(payload.firstSendAt).getTime())) {
          throw new MarketingDomainError('An uncertain delivery may only be retried within the provider idempotency window with an audit note', 'UNSAFE_DELIVERY_RETRY', 409)
        }
        const retryPayload = { ...payload, deliveryState: 'PENDING' as const, lockedBy: null, lockedUntil: null, reconciliationNote: note }
        await tx.outboxEvent.update({ where: { id: outbox.id }, data: { status: 'RETRY', lockedAt: null, lockedBy: null, processedAt: null, payload: retryPayload as unknown as Prisma.InputJsonValue } })
        const step = await tx.automationStepExecution.update({ where: { id: payload.stepExecutionId }, data: { attemptCount: { increment: 1 } } })
        await tx.automationExecutionAttempt.create({ data: { organizationId: ctx.organizationId, stepExecutionId: payload.stepExecutionId, attemptNumber: step.attemptCount, status: 'FAILURE', metadata: { reconciliation: true, resolution, actorId: ctx.userId, note } } })
        return true
      } else {
        if (!note?.trim() || payload.deliveryState !== 'UNKNOWN_RECONCILIATION_REQUIRED') throw new MarketingDomainError('Stopping an uncertain delivery requires its current state and an audit note', 'INVALID_DELIVERY_RECONCILIATION', 409)
        await tx.outboxEvent.update({ where: { id: outbox.id }, data: { status: 'DEAD_LETTER', lockedAt: null, lockedBy: null, processedAt: new Date(), payload: { ...payload, deliveryState: 'FAILED', reconciliationNote: note, lockedBy: null, lockedUntil: null, outcomeStillUncertain: true } as unknown as Prisma.InputJsonValue } })
        const step = await tx.automationStepExecution.update({ where: { id: payload.stepExecutionId }, data: { status: 'FAILED', lastError: 'Operator stopped an uncertain delivery', attemptCount: { increment: 1 } } })
        await tx.automationExecutionAttempt.create({ data: { organizationId: ctx.organizationId, stepExecutionId: payload.stepExecutionId, attemptNumber: step.attemptCount, status: 'FAILURE', metadata: { reconciliation: true, resolution, actorId: ctx.userId, note, outcomeStillUncertain: true } } })
        return true
      }
    })
  }

  /**
   * Executes the next linear steps of an enrollment until a WAIT or terminal state is reached.
   */
  async executeEnrollmentStep(
    ctx: TenantContext,
    enrollmentId: string,
  ): Promise<AutomationEnrollment> {
    assertCanExecuteAutomation(ctx)

    while (true) {
      let pendingOutboxId: string | null = null

      // 1. Fetch fresh enrollment inside transaction with advisory lock
      const stepOutcome = await withTenantContext(ctx.organizationId, async (tx: Prisma.TransactionClient) => {
        await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:enrollment:${enrollmentId}`)

        const enrollment = await tx.automationEnrollment.findFirst({
          where: { id: enrollmentId, organizationId: ctx.organizationId },
          include: {
            journey: true,
            journeyVersion: true,
          },
        })
        if (!enrollment) {
          throw new EnrollmentNotFoundError(`Enrollment ${enrollmentId} not found`)
        }

        // Terminal states
        if (
          enrollment.status === 'COMPLETED' ||
          enrollment.status === 'CANCELLED' ||
          enrollment.status === 'FAILED'
        ) {
          return { shouldContinue: false, enrollment }
        }

        // Parent journey paused
        if (enrollment.journey.status === 'PAUSED') {
          return { shouldContinue: false, enrollment }
        }

        const steps = enrollment.journeyVersion.stepDefinition as StepAction[]
        const currentIndex = enrollment.currentStepIndex

        // If reached end of steps, mark COMPLETED
        if (currentIndex >= steps.length) {
          const completed = await tx.automationEnrollment.update({
            where: { id: enrollment.id },
            data: {
              status: 'COMPLETED',
              completedAt: new Date(),
            },
            include: { journey: true, journeyVersion: true },
          })
          return { shouldContinue: false, enrollment: completed }
        }

        const currentStep = steps[currentIndex]
        if (!currentStep) {
          const completed = await tx.automationEnrollment.update({
            where: { id: enrollment.id },
            data: {
              status: 'COMPLETED',
              completedAt: new Date(),
            },
            include: { journey: true, journeyVersion: true },
          })
          return { shouldContinue: false, enrollment: completed }
        }

        const idempotencyKey = `org:${ctx.organizationId}:enrollment:${enrollment.id}:step:${currentIndex}`
        const payloadHash = this.hashPayload(currentStep)

        // Find or create AutomationStepExecution
        let stepExec = await tx.automationStepExecution.findUnique({
          where: {
            enrollmentId_stepIndex: {
              enrollmentId: enrollment.id,
              stepIndex: currentIndex,
            },
          },
        })

        if (!stepExec) {
          stepExec = await tx.automationStepExecution.create({
            data: {
              organizationId: ctx.organizationId,
              enrollmentId: enrollment.id,
              stepIndex: currentIndex,
              actionType: currentStep.actionType as StepActionType,
              status: 'PENDING',
              idempotencyKey,
              payloadHash,
            },
          })
        } else if (stepExec.payloadHash !== payloadHash) {
          throw new AutomationIdempotencyConflictError('Step payload conflict detected')
        }

        // If step already succeeded or skipped, advance to next step
        if (stepExec.status === 'SUCCEEDED' || stepExec.status === 'SKIPPED') {
          const advanced = await tx.automationEnrollment.update({
            where: { id: enrollment.id },
            data: {
              currentStepIndex: currentIndex + 1,
              status: 'ACTIVE',
            },
            include: { journey: true, journeyVersion: true },
          })
          return { shouldContinue: true, enrollment: advanced }
        }

        // Handle WAIT steps
        if (currentStep.actionType === 'WAIT_DURATION' || currentStep.actionType === 'WAIT_UNTIL_LOCAL_TIME') {
          if (stepExec.status === 'PENDING') {
            let scheduledFor: Date
            if (currentStep.actionType === 'WAIT_DURATION') {
              scheduledFor = new Date(Date.now() + currentStep.durationMinutes * 60 * 1000)
            } else {
              const studio = await tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { timezone: true } })
              scheduledFor = await nextAutomationLocalTime(tx, currentStep.timeOfDay, currentStep.timezone ?? studio.timezone)
            }

            await tx.automationStepExecution.update({
              where: { id: stepExec.id },
              data: {
                status: 'SCHEDULED',
                scheduledFor,
                startedAt: new Date(),
              },
            })

            const waitingEnrollment = await tx.automationEnrollment.update({
              where: { id: enrollment.id },
              data: { status: 'WAITING' },
              include: { journey: true, journeyVersion: true },
            })

            // Record execution attempt
            await tx.automationExecutionAttempt.create({
              data: {
                organizationId: ctx.organizationId,
                stepExecutionId: stepExec.id,
                attemptNumber: stepExec.attemptCount + 1,
                status: 'SUCCESS',
                metadata: { scheduledFor: scheduledFor.toISOString() } as Prisma.InputJsonValue,
              },
            })

            return { shouldContinue: false, enrollment: waitingEnrollment }
          } else if (stepExec.status === 'SCHEDULED') {
            const now = new Date()
            if (stepExec.scheduledFor && stepExec.scheduledFor > now) {
              // Wait duration not yet reached
              return { shouldContinue: false, enrollment }
            }

            // Wait elapsed -> mark SUCCEEDED and advance
            await tx.automationStepExecution.update({
              where: { id: stepExec.id },
              data: {
                status: 'SUCCEEDED',
                completedAt: new Date(),
              },
            })

            const advanced = await tx.automationEnrollment.update({
              where: { id: enrollment.id },
              data: {
                currentStepIndex: currentIndex + 1,
                status: 'ACTIVE',
              },
              include: { journey: true, journeyVersion: true },
            })
            return { shouldContinue: true, enrollment: advanced }
          }
        }

        // Handle SEND_EMAIL (Transactional Outbox Pattern)
        if (currentStep.actionType === 'SEND_EMAIL') {
          // 1. Consent check
          const latestConsent = await tx.marketingConsentRecord.findFirst({
            where: {
              organizationId: ctx.organizationId,
              subjectType: enrollment.subjectType,
              subjectId: enrollment.subjectId,
              channel: 'EMAIL',
            },
            orderBy: { occurredAt: 'desc' },
          })

          if (!latestConsent || latestConsent.status !== 'GRANTED') {
            // Consent withdrawn or missing -> skip immediately with 0 outbox events and 0 sends
            await tx.automationStepExecution.update({
              where: { id: stepExec.id },
              data: { status: 'SKIPPED', completedAt: new Date() },
            })

            await tx.automationExecutionAttempt.create({
              data: {
                organizationId: ctx.organizationId,
                stepExecutionId: stepExec.id,
                attemptNumber: stepExec.attemptCount + 1,
                status: 'SKIPPED_CONSENT',
                metadata: { reason: 'No active GRANTED consent found' } as Prisma.InputJsonValue,
              },
            })

            const advanced = await tx.automationEnrollment.update({
              where: { id: enrollment.id },
              data: { currentStepIndex: currentIndex + 1, status: 'ACTIVE' },
              include: { journey: true, journeyVersion: true },
            })
            return { shouldContinue: true, enrollment: advanced }
          }

          // 2. Resolve recipient
          let recipientEmail = ''
          let recipientName: string | undefined

          if (enrollment.subjectType === 'LEAD') {
            const lead = await tx.lead.findFirst({
              where: { id: enrollment.subjectId, organizationId: ctx.organizationId, deletedAt: null },
            })
            if (!lead?.email) {
              await tx.automationStepExecution.update({
                where: { id: stepExec.id },
                data: { status: 'SKIPPED', completedAt: new Date() },
              })
              const advanced = await tx.automationEnrollment.update({
                where: { id: enrollment.id },
                data: { currentStepIndex: currentIndex + 1, status: 'ACTIVE' },
                include: { journey: true, journeyVersion: true },
              })
              return { shouldContinue: true, enrollment: advanced }
            }
            recipientEmail = lead.email
            recipientName = lead.displayName
          } else {
            const cust = await tx.customerProfile.findFirst({
              where: { id: enrollment.subjectId, organizationId: ctx.organizationId, deletedAt: null },
            })
            if (!cust?.email) {
              await tx.automationStepExecution.update({
                where: { id: stepExec.id },
                data: { status: 'SKIPPED', completedAt: new Date() },
              })
              const advanced = await tx.automationEnrollment.update({
                where: { id: enrollment.id },
                data: { currentStepIndex: currentIndex + 1, status: 'ACTIVE' },
                include: { journey: true, journeyVersion: true },
              })
              return { shouldContinue: true, enrollment: advanced }
            }
            recipientEmail = cust.email
            recipientName = cust.fullName
          }

          // 3. Suppression check
          const destHash = this.hashDestination(recipientEmail)
          const suppression = await tx.marketingSuppression.findFirst({
            where: {
              organizationId: ctx.organizationId,
              channel: 'EMAIL',
              normalizedDestinationHash: destHash,
            },
          })

          if (suppression) {
            await tx.automationStepExecution.update({
              where: { id: stepExec.id },
              data: { status: 'SKIPPED', completedAt: new Date() },
            })

            await tx.automationExecutionAttempt.create({
              data: {
                organizationId: ctx.organizationId,
                stepExecutionId: stepExec.id,
                attemptNumber: stepExec.attemptCount + 1,
                status: 'SKIPPED_POLICY',
                metadata: { reason: 'Recipient address is suppressed' } as Prisma.InputJsonValue,
              },
            })

            const advanced = await tx.automationEnrollment.update({
              where: { id: enrollment.id },
              data: { currentStepIndex: currentIndex + 1, status: 'ACTIVE' },
              include: { journey: true, journeyVersion: true },
            })
            return { shouldContinue: true, enrollment: advanced }
          }

          // 4. Resolve Template Content
          let emailSubject = currentStep.subject || 'Notification'
          let emailContent = currentStep.content || ''
          const emailFormat = currentStep.format || 'HTML'

          if (currentStep.templateId) {
            const template = await tx.marketingTemplate.findFirst({
              where: { id: currentStep.templateId, organizationId: ctx.organizationId, deletedAt: null },
            })
            if (template) {
              emailSubject = template.subject
              emailContent = template.content
            }
          }

          const outboxPayload: AutomationEmailOutboxPayload = {
            deliveryId: `automation:${stepExec.id}:send_email`,
            idempotencyKey: stepExec.idempotencyKey,
            deliveryState: 'PENDING',
            lockedUntil: null,
            lockedBy: null,
            leaseDurationMs: 30000,
            stepExecutionId: stepExec.id,
            enrollmentId: enrollment.id,
            journeyId: enrollment.journeyId,
            recipientEmail,
            recipientName,
            subject: emailSubject,
            content: emailContent,
            format: emailFormat,
            payloadHash: stepExec.payloadHash,
          }

          // 5. Create Transactional Outbox Event (Atomic write with step execution)
          const outbox = await tx.outboxEvent.upsert({
            where: { idempotencyKey: `automation:${stepExec.id}:send_email` },
            update: {},
            create: {
              organizationId: ctx.organizationId,
              eventType: 'marketing.automation.send_email',
              payload: outboxPayload as unknown as Prisma.InputJsonValue,
              idempotencyKey: `automation:${stepExec.id}:send_email`,
            },
          })

          await tx.automationStepExecution.update({
            where: { id: stepExec.id },
            data: { status: 'RUNNING', startedAt: new Date() },
          })

          return {
            shouldContinue: false,
            pendingOutboxId: outbox.id,
            enrollment,
          }
        }

        // Handle ADD_CUSTOMER_TAG
        if (currentStep.actionType === 'ADD_CUSTOMER_TAG') {
          if (enrollment.subjectType === 'CUSTOMER') {
            // Find or create customer tag definition
            let tagDef = await tx.customerTagDefinition.findFirst({
              where: { name: currentStep.tag, organizationId: ctx.organizationId, deletedAt: null },
            })
            if (!tagDef) {
              tagDef = await tx.customerTagDefinition.create({
                data: {
                  organizationId: ctx.organizationId,
                  name: currentStep.tag,
                  status: 'ACTIVE',
                },
              })
            }

            // Assign tag idempotently
            await tx.customerTagAssignment.upsert({
              where: {
                organizationId_customerId_tagId: {
                  organizationId: ctx.organizationId,
                  customerId: enrollment.subjectId,
                  tagId: tagDef.id,
                },
              },
              update: {},
              create: {
                organizationId: ctx.organizationId,
                customerId: enrollment.subjectId,
                tagId: tagDef.id,
              },
            })
          }

          await tx.automationStepExecution.update({
            where: { id: stepExec.id },
            data: { status: 'SUCCEEDED', completedAt: new Date() },
          })
          await tx.automationExecutionAttempt.create({
            data: {
              organizationId: ctx.organizationId,
              stepExecutionId: stepExec.id,
              attemptNumber: stepExec.attemptCount + 1,
              status: 'SUCCESS',
              metadata: { tag: currentStep.tag } as Prisma.InputJsonValue,
            },
          })
          const advanced = await tx.automationEnrollment.update({
            where: { id: enrollment.id },
            data: { currentStepIndex: currentIndex + 1, status: 'ACTIVE' },
            include: { journey: true, journeyVersion: true },
          })
          return { shouldContinue: true, enrollment: advanced }
        }

        // Handle REMOVE_CUSTOMER_TAG
        if (currentStep.actionType === 'REMOVE_CUSTOMER_TAG') {
          if (enrollment.subjectType === 'CUSTOMER') {
            const tagDef = await tx.customerTagDefinition.findFirst({
              where: { name: currentStep.tag, organizationId: ctx.organizationId, deletedAt: null },
            })
            if (tagDef) {
              await tx.customerTagAssignment.deleteMany({
                where: {
                  organizationId: ctx.organizationId,
                  customerId: enrollment.subjectId,
                  tagId: tagDef.id,
                },
              })
            }
          }

          await tx.automationStepExecution.update({
            where: { id: stepExec.id },
            data: { status: 'SUCCEEDED', completedAt: new Date() },
          })
          await tx.automationExecutionAttempt.create({
            data: {
              organizationId: ctx.organizationId,
              stepExecutionId: stepExec.id,
              attemptNumber: stepExec.attemptCount + 1,
              status: 'SUCCESS',
              metadata: { tag: currentStep.tag } as Prisma.InputJsonValue,
            },
          })
          const advanced = await tx.automationEnrollment.update({
            where: { id: enrollment.id },
            data: { currentStepIndex: currentIndex + 1, status: 'ACTIVE' },
            include: { journey: true, journeyVersion: true },
          })
          return { shouldContinue: true, enrollment: advanced }
        }

        // Handle CREATE_STAFF_TASK (Explicit Team domain contract)
        if (currentStep.actionType === 'CREATE_STAFF_TASK') {
          const task = await this.staffTaskPort.createTask(tx, {
            organizationId: ctx.organizationId,
            title: currentStep.title,
            description: currentStep.description,
            assigneeStaffProfileId: currentStep.assigneeStaffProfileId,
            sourceJourneyId: enrollment.journeyId,
            sourceEnrollmentId: enrollment.id,
            sourceStepExecutionId: stepExec.id,
            idempotencyKey: stepExec.idempotencyKey,
            payloadHash: stepExec.payloadHash,
          })

          await tx.automationStepExecution.update({
            where: { id: stepExec.id },
            data: {
              status: 'SUCCEEDED',
              completedAt: new Date(),
            },
          })
          await tx.automationExecutionAttempt.create({
            data: {
              organizationId: ctx.organizationId,
              stepExecutionId: stepExec.id,
              attemptNumber: stepExec.attemptCount + 1,
              status: 'SUCCESS',
              metadata: { taskId: task.id, title: task.title } as Prisma.InputJsonValue,
            },
          })
          const advanced = await tx.automationEnrollment.update({
            where: { id: enrollment.id },
            data: { currentStepIndex: currentIndex + 1, status: 'ACTIVE' },
            include: { journey: true, journeyVersion: true },
          })
          return { shouldContinue: true, enrollment: advanced }
        }

        return { shouldContinue: false, enrollment }
      })

      // If an outbox event was created in the transaction, dispatch it post-commit
      if (stepOutcome.pendingOutboxId) {
        pendingOutboxId = stepOutcome.pendingOutboxId
      }

      if (pendingOutboxId) {
        const ok = await this.dispatchOutboxEvent(ctx, pendingOutboxId)
        if (!ok) {
          const finalEnrollment = await withTenantContext(ctx.organizationId, (db) => db.automationEnrollment.findUnique({
            where: { id: enrollmentId },
            include: { journey: true, journeyVersion: true },
          }))
          return finalEnrollment || stepOutcome.enrollment
        }
      }

      if (!stepOutcome.shouldContinue && !pendingOutboxId) {
        return stepOutcome.enrollment
      }

      // Re-fetch enrollment state to determine if loop should continue
      const currentStatus = await withTenantContext(ctx.organizationId, (db) => db.automationEnrollment.findUnique({
        where: { id: enrollmentId },
        include: { journey: true, journeyVersion: true },
      }))
      if (!currentStatus || currentStatus.status !== 'ACTIVE') {
        return currentStatus || stepOutcome.enrollment
      }
    }
  }

  /**
   * Worker scan: Process scheduled WAIT steps that are now due.
   */
  async processDueStepExecutions(
    ctx: TenantContext,
    batchSize = 50,
  ): Promise<number> {
    assertCanExecuteAutomation(ctx)
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 200) throw new MarketingDomainError('Automation batch size must be from 1 to 200', 'INVALID_AUTOMATION_BATCH', 400)

    const now = new Date()
    const dueSteps = await withTenantContext(ctx.organizationId, (db) => db.automationStepExecution.findMany({
      where: {
        organizationId: ctx.organizationId,
        status: 'SCHEDULED',
        scheduledFor: { lte: now },
        enrollment: { status: 'WAITING', journey: { status: 'PUBLISHED', deletedAt: null } },
      },
      take: batchSize,
      orderBy: { scheduledFor: 'asc' },
    }))

    let processedCount = 0
    const errors: unknown[] = []
    for (const step of dueSteps) {
      try {
        await this.executeEnrollmentStep(ctx, step.enrollmentId)
        processedCount++
      } catch (err) { errors.push(err) }
    }

    // Also process any pending outbox deliveries
    try { await this.processPendingOutboxDeliveries(ctx, batchSize) }
    catch (error) { errors.push(error) }

    if (errors.length) throw new AggregateError(errors, `Automation due processing failed for ${errors.length} item(s)`)

    return processedCount
  }

  /**
   * Retries a failed step execution with exponential backoff.
   */
  async retryStepExecution(
    ctx: TenantContext,
    stepExecutionId: string,
    dto?: RetryStepDTO,
  ): Promise<AutomationEnrollment> {
    assertCanExecuteAutomation(ctx)

    const located = await withTenantContext(ctx.organizationId, tx => tx.automationStepExecution.findFirst({ where: { id: stepExecutionId, organizationId: ctx.organizationId } }))
    if (!located) throw new StepExecutionNotFoundError()
    const enrollment = await withTenantContext(ctx.organizationId, async tx => {
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:enrollment:${located.enrollmentId}`)
      const queued = await tx.outboxEvent.findFirst({ where: { organizationId: ctx.organizationId, eventType: 'marketing.automation.send_email', payload: { path: ['stepExecutionId'], equals: located.id } } })
      if (queued) await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:outbox:${queued.id}`)
      const step = await tx.automationStepExecution.findFirstOrThrow({ where: { id: located.id, organizationId: ctx.organizationId } })
      const parent = await tx.automationEnrollment.findFirstOrThrow({ where: { id: step.enrollmentId, organizationId: ctx.organizationId } })
      if (['SUCCEEDED', 'SKIPPED', 'CANCELLED', 'SCHEDULED'].includes(step.status) || ['CANCELLED', 'COMPLETED'].includes(parent.status) || parent.currentStepIndex !== step.stepIndex) throw new MarketingDomainError('This step cannot be retried in its current state', 'UNSAFE_DELIVERY_RETRY', 409)
      if (queued) {
        const outbox = await tx.outboxEvent.findUniqueOrThrow({ where: { id: queued.id } })
        if (outbox.nextAttemptAt && outbox.nextAttemptAt > new Date()) throw new MarketingDomainError('The provider retry time has not been reached', 'DELIVERY_RETRY_NOT_DUE', 409)
        const payload = outbox.payload as unknown as AutomationEmailOutboxPayload & { outcomeStillUncertain?: boolean }
        if (!['PENDING', 'FAILED'].includes(payload.deliveryState) || payload.outcomeStillUncertain || payload.lastError?.includes('UNCERTAIN') || payload.skipReason || step.lastError?.includes('UNKNOWN')) throw new MarketingDomainError('Reconcile the delivery before retrying this step', 'UNSAFE_DELIVERY_RETRY', 409)
        await tx.outboxEvent.update({ where: { id: outbox.id }, data: { status: 'RETRY', lockedAt: null, lockedBy: null, processedAt: null, lastError: null, payload: { ...payload, deliveryState: 'PENDING', lockedUntil: null, lockedBy: null, lastError: null } as unknown as Prisma.InputJsonValue } })
      }
      await tx.automationStepExecution.update({ where: { id: step.id }, data: { status: 'PENDING', lastError: null, scheduledFor: null, completedAt: null } })
      return tx.automationEnrollment.update({ where: { id: parent.id }, data: { status: 'ACTIVE', failureReason: null, failedAt: null } })
    })

    if (dto?.runImmediately !== false) {
      return this.executeEnrollmentStep(ctx, enrollment.id)
    }

    return enrollment
  }

  /**
   * Cancels an active or waiting enrollment.
   */
  async cancelEnrollment(
    ctx: TenantContext,
    enrollmentId: string,
  ): Promise<AutomationEnrollment> {
    assertCanExecuteAutomation(ctx)

    return withTenantContext(ctx.organizationId, async (tx: Prisma.TransactionClient) => {
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:enrollment:${enrollmentId}`)

      const enrollment = await tx.automationEnrollment.findFirst({
        where: { id: enrollmentId, organizationId: ctx.organizationId },
      })
      if (!enrollment) {
        throw new EnrollmentNotFoundError(`Enrollment ${enrollmentId} not found`)
      }

      if (enrollment.status === 'COMPLETED' || enrollment.status === 'CANCELLED') {
        return enrollment
      }

      const updated = await tx.automationEnrollment.update({
        where: { id: enrollment.id },
        data: {
          status: 'CANCELLED',
          completedAt: new Date(),
        },
        include: { journey: true, journeyVersion: true },
      })

      // Cancel all PENDING and SCHEDULED step executions
      await tx.automationStepExecution.updateMany({
        where: {
          enrollmentId: enrollment.id,
          status: { in: ['PENDING', 'SCHEDULED'] },
        },
        data: {
          status: 'CANCELLED',
        },
      })

      return updated
    })
  }

  /**
   * Lists enrollments with filters and pagination.
   */
  async getEnrollments(
    ctx: TenantContext,
    options?: {
      journeyId?: string
      status?: string
      page?: number
      limit?: number
    },
  ): Promise<{ items: AutomationEnrollment[]; total: number; page: number; totalPages: number }> {
    assertCanReadAutomation(ctx)

    const page = Math.max(1, options?.page ?? 1)
    const limit = Math.min(100, Math.max(1, options?.limit ?? 50))
    const skip = (page - 1) * limit

    const where: Prisma.AutomationEnrollmentWhereInput = {
      organizationId: ctx.organizationId,
    }
    if (options?.journeyId) where.journeyId = options.journeyId
    if (options?.status) where.status = options.status as AutomationEnrollmentStatus

    const [total, items] = await Promise.all([
      withTenantContext(ctx.organizationId, (db) => db.automationEnrollment.count({ where })),
      withTenantContext(ctx.organizationId, (db) => db.automationEnrollment.findMany({
        where,
        include: {
          journey: { select: { id: true, name: true } },
          journeyVersion: { select: { versionNumber: true } },
          stepExecutions: {
            include: { attempts: { orderBy: { occurredAt: 'desc' } } },
            orderBy: { stepIndex: 'asc' },
          },
        },
        orderBy: { startedAt: 'desc' },
        skip,
        take: limit,
      })),
    ])

    return {
      items,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    }
  }
}
