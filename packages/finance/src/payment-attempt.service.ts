import { Prisma, prisma, PaymentDomain } from '@stuvin/db'
import { Money } from './money.ts'
import { buildPaymentAttemptKey } from './idempotency.ts'

export class CrossDomainReferenceError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CrossDomainReferenceError'
  }
}

export class CrossDomainSettlementError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CrossDomainSettlementError'
  }
}

export interface CreatePaymentAttemptInput {
  domain?: PaymentDomain
  organizationId?: string
  invoiceId?: string
  platformInvoiceId?: string
  provider: string
  amount: Money
  attemptNumber: number
  metadata?: Prisma.InputJsonValue
}

export interface TransitionAttemptStatusInput {
  attemptId: string
  status: 'PROCESSING' | 'SUCCEEDED' | 'FAILED' | 'CANCELED' | 'UNKNOWN'
  externalAttemptId?: string
  errorCode?: string
  errorMessage?: string
  metadata?: Prisma.InputJsonValue
}

export class PaymentAttemptService {
  constructor(private readonly db: typeof prisma = prisma) {}

  /**
   * Initializes a new payment attempt with deterministic idempotency and strict domain ownership.
   */
  async createAttempt(input: CreatePaymentAttemptInput) {
    // 1. Cross-Domain Reference Invariant Guard (R1-16, R1-17, R1-18)
    if (input.invoiceId && input.platformInvoiceId) {
      throw new CrossDomainReferenceError(
        'Payment attempt cannot simultaneously reference both Member Invoice and Platform Invoice',
      )
    }

    const domain: PaymentDomain = input.domain ?? (input.platformInvoiceId ? 'PLATFORM_BILLING' : 'MEMBER_COMMERCE')

    if (domain === 'MEMBER_COMMERCE' && input.platformInvoiceId) {
      throw new CrossDomainReferenceError(
        'Member Commerce payment attempt cannot reference Platform Invoice',
      )
    }

    if (domain === 'PLATFORM_BILLING' && input.invoiceId) {
      throw new CrossDomainReferenceError(
        'Platform Billing payment attempt cannot reference Member Invoice',
      )
    }

    const targetInvoiceId = input.invoiceId ?? input.platformInvoiceId
    if (!targetInvoiceId) {
      throw new Error('Either invoiceId or platformInvoiceId must be specified')
    }

    // Tenant Isolation Check: Studio A attempt cannot reference Studio B invoice (R4A-4)
    if (input.organizationId && input.invoiceId) {
      const invoice = await this.db.invoice.findUnique({
        where: { id: input.invoiceId },
        select: { organizationId: true },
      })
      if (invoice && invoice.organizationId !== input.organizationId) {
        throw new CrossDomainReferenceError(
          `Tenant isolation violation: Studio ${input.organizationId} attempt cannot reference invoice of Studio ${invoice.organizationId}`,
        )
      }
    }

    const idempotencyKey = buildPaymentAttemptKey(targetInvoiceId, input.attemptNumber)

    const existing = await this.db.paymentAttempt.findUnique({
      where: { idempotencyKey },
    })
    if (existing) {
      return { attempt: existing, isDuplicate: true }
    }

    const attempt = await this.db.paymentAttempt.create({
      data: {
        domain,
        provider: input.provider,
        amount: input.amount.amount,
        currency: input.amount.currency,
        status: 'PENDING',
        idempotencyKey,
        ...(input.organizationId ? { organizationId: input.organizationId } : {}),
        ...(input.invoiceId ? { invoiceId: input.invoiceId } : {}),
        ...(input.platformInvoiceId ? { platformInvoiceId: input.platformInvoiceId } : {}),
        ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
      },
    })

    return { attempt, isDuplicate: false }
  }

  /**
   * Convenience constructor for Member Commerce attempts.
   */
  async createMemberAttempt(input: Omit<CreatePaymentAttemptInput, 'domain' | 'platformInvoiceId'> & { invoiceId: string; organizationId: string }) {
    return this.createAttempt({
      ...input,
      domain: 'MEMBER_COMMERCE',
    })
  }

  /**
   * Convenience constructor for Platform Billing attempts.
   */
  async createPlatformAttempt(input: Omit<CreatePaymentAttemptInput, 'domain' | 'invoiceId'> & { platformInvoiceId: string }) {
    return this.createAttempt({
      ...input,
      domain: 'PLATFORM_BILLING',
    })
  }

  /**
   * Proves R1/R4A Invariant: Member Commerce attempt cannot settle a PlatformInvoice,
   * and Platform attempt cannot settle a Member Invoice.
   * Also verifies attempt is in SUCCEEDED status (FAILED or UNKNOWN cannot settle).
   */
  async assertCanSettleInvoice(attemptId: string, invoiceId: string) {
    const attempt = await this.db.paymentAttempt.findUnique({ where: { id: attemptId } })
    if (!attempt) throw new Error(`Payment attempt '${attemptId}' not found`)

    if (attempt.status === 'FAILED') {
      throw new CrossDomainSettlementError('FAILED payment attempt cannot settle invoice')
    }

    if (attempt.status === 'UNKNOWN') {
      throw new CrossDomainSettlementError('UNKNOWN payment attempt cannot settle invoice until reconciled')
    }

    if (attempt.status !== 'SUCCEEDED') {
      throw new CrossDomainSettlementError(`Payment attempt in status '${attempt.status}' cannot settle invoice`)
    }

    if (attempt.domain !== 'MEMBER_COMMERCE') {
      throw new CrossDomainSettlementError(
        `Cross-domain violation: Attempt belongs to domain '${attempt.domain}' and cannot settle Member Invoice`,
      )
    }

    if (attempt.invoiceId !== invoiceId) {
      throw new CrossDomainSettlementError(
        `Invoice mismatch: Attempt is bound to invoice '${attempt.invoiceId}', cannot settle '${invoiceId}'`,
      )
    }

    return true
  }

  async assertCanSettlePlatformInvoice(attemptId: string, platformInvoiceId: string) {
    const attempt = await this.db.paymentAttempt.findUnique({ where: { id: attemptId } })
    if (!attempt) throw new Error(`Payment attempt '${attemptId}' not found`)

    if (attempt.status === 'FAILED') {
      throw new CrossDomainSettlementError('FAILED payment attempt cannot settle platform invoice')
    }

    if (attempt.status === 'UNKNOWN') {
      throw new CrossDomainSettlementError('UNKNOWN payment attempt cannot settle platform invoice')
    }

    if (attempt.domain !== 'PLATFORM_BILLING') {
      throw new CrossDomainSettlementError(
        `Cross-domain violation: Attempt belongs to domain '${attempt.domain}' and cannot settle Platform Invoice`,
      )
    }

    if (attempt.platformInvoiceId !== platformInvoiceId) {
      throw new CrossDomainSettlementError(
        `Platform invoice mismatch: Attempt is bound to platform invoice '${attempt.platformInvoiceId}', cannot settle '${platformInvoiceId}'`,
      )
    }

    return true
  }

  /**
   * Asserts attempt for Subscription A cannot settle Subscription B.
   */
  async assertCanSettleSubscription(attemptId: string, memberSubscriptionId: string) {
    const attempt = await this.db.paymentAttempt.findUnique({
      where: { id: attemptId },
      include: {
        invoice: {
          include: {
            memberSubscriptionPeriod: true,
          },
        },
      },
    })
    if (!attempt) throw new Error(`Payment attempt '${attemptId}' not found`)

    await this.assertCanSettleInvoice(attemptId, attempt.invoiceId!)

    const actualSubId = attempt.invoice?.memberSubscriptionPeriod?.memberSubscriptionId
    if (actualSubId && actualSubId !== memberSubscriptionId) {
      throw new CrossDomainSettlementError(
        `Subscription mismatch: Attempt is for subscription '${actualSubId}', cannot settle subscription '${memberSubscriptionId}'`,
      )
    }

    return true
  }

  /**
   * Asserts attempt for Period A cannot settle Period B.
   */
  async assertCanSettlePeriod(attemptId: string, periodId: string) {
    const attempt = await this.db.paymentAttempt.findUnique({
      where: { id: attemptId },
      include: {
        invoice: {
          include: {
            memberSubscriptionPeriod: true,
          },
        },
      },
    })
    if (!attempt) throw new Error(`Payment attempt '${attemptId}' not found`)

    await this.assertCanSettleInvoice(attemptId, attempt.invoiceId!)

    const actualPeriodId = attempt.invoice?.memberSubscriptionPeriod?.id
    if (actualPeriodId && actualPeriodId !== periodId) {
      throw new CrossDomainSettlementError(
        `Period mismatch: Attempt is for period '${actualPeriodId}', cannot settle period '${periodId}'`,
      )
    }

    return true
  }

  /**
   * Updates status of an in-flight payment attempt.
   * Special Rule (R1-5): If provider times out or network disconnects,
   * caller must specify status: 'UNKNOWN' (NOT 'FAILED').
   */
  async transitionStatus(input: TransitionAttemptStatusInput) {
    const updated = await this.db.paymentAttempt.update({
      where: { id: input.attemptId },
      data: {
        status: input.status,
        ...(input.externalAttemptId !== undefined ? { externalAttemptId: input.externalAttemptId } : {}),
        ...(input.errorCode !== undefined ? { errorCode: input.errorCode } : {}),
        ...(input.errorMessage !== undefined ? { errorMessage: input.errorMessage } : {}),
        ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
      },
    })

    return updated
  }

  /**
   * Helper that captures gateway execution with timeout protection.
   * If the execution throws a timeout or network disconnect error,
   * the attempt is safely recorded as UNKNOWN instead of FAILED.
   */
  async executeWithAttempt<T>(
    attemptId: string,
    executeFn: () => Promise<{ externalAttemptId: string; result: T }>,
  ): Promise<{ status: 'SUCCEEDED' | 'FAILED' | 'UNKNOWN'; result?: T; error?: string }> {
    // Transition to PROCESSING
    await this.transitionStatus({ attemptId, status: 'PROCESSING' })

    try {
      const { externalAttemptId, result } = await executeFn()
      await this.transitionStatus({
        attemptId,
        status: 'SUCCEEDED',
        externalAttemptId,
      })
      return { status: 'SUCCEEDED', result }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      const isTimeoutOrNetwork =
        /timeout|timed out|econnreset|enotfound|eai_again|socket hang up|network error/i.test(message)

      if (isTimeoutOrNetwork) {
        // Critical R1 invariant: TIMEOUT -> UNKNOWN, NOT FAILED
        await this.transitionStatus({
          attemptId,
          status: 'UNKNOWN',
          errorCode: 'GATEWAY_TIMEOUT',
          errorMessage: `Gateway call timed out or disconnected. Status is UNKNOWN and must be reconciled: ${message}`,
        })
        return { status: 'UNKNOWN', error: message }
      }

      // Explicit business failure (e.g. card declined)
      await this.transitionStatus({
        attemptId,
        status: 'FAILED',
        errorCode: 'GATEWAY_DECLINED',
        errorMessage: message,
      })
      return { status: 'FAILED', error: message }
    }
  }
}
