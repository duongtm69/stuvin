import { createHash } from 'node:crypto'
import type Stripe from 'stripe'
import {
  Prisma,
  prisma,
  platformPrisma,
  withTenantContext,
  type MemberProviderWebhookEvent,
} from '@stuvin/db'
import {
  getStripeClient,
  validateStripeWebhookSecret,
  validateStripeSecretKey,
} from '../stripe/stripe-client.ts'
import { MemberSubscriptionDomainError } from './member-subscription.types.ts'
import { assertDomainAMerchantBoundary } from './provider-capabilities.ts'
import { MemberProviderSubscriptionService } from './member-provider-subscription.service.ts'
import { fromGatewayMinorUnits } from '../money.ts'
import { MemberStripeCommands } from './member-stripe-commands.service.ts'
import { recordStripeRefundReturn } from './member-refund-return.ts'

export const MEMBER_PROVIDER_WEBHOOK_EVENT = 'member.stripe_webhook'
export const MEMBER_PROVIDER_WEBHOOK_BODY_LIMIT = 256 * 1024
const lifecycleTypes = new Set([
  'invoice.paid',
  'invoice.payment_failed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'customer.subscription.pending_update_applied',
  'customer.subscription.pending_update_expired',
])
const refundTypes = new Set([
  'refund.created',
  'refund.updated',
  'refund.failed',
])
const reference = (value: unknown): string | null =>
  typeof value === 'string'
    ? value
    : value &&
        typeof value === 'object' &&
        'id' in value &&
        typeof value.id === 'string'
      ? value.id
      : null
const fail = (message: string, code: string, status = 409): never => {
  throw new MemberSubscriptionDomainError(message, code, status)
}
type DiscoveryDb = typeof platformPrisma

export class MemberProviderWebhookService {
  constructor(
    private readonly discovery: DiscoveryDb = platformPrisma,
    private readonly tenant = prisma,
    private readonly stripeFactory: () => Stripe = getStripeClient,
  ) {}

  /** Verification always precedes any privileged discovery query. No raw payload or PII is stored. */
  async receive(
    raw: string,
    signature: string | null,
    env: NodeJS.ProcessEnv = process.env,
  ) {
    if (Buffer.byteLength(raw) > MEMBER_PROVIDER_WEBHOOK_BODY_LIMIT)
      return fail('Webhook payload is too large', 'WEBHOOK_BODY_TOO_LARGE', 413)
    let secret: string, previous: string | undefined, live: boolean
    try {
      secret = validateStripeWebhookSecret(env.STRIPE_MEMBER_WEBHOOK_SECRET)
      previous = env.STRIPE_MEMBER_WEBHOOK_PREVIOUS_SECRET
        ? validateStripeWebhookSecret(env.STRIPE_MEMBER_WEBHOOK_PREVIOUS_SECRET)
        : undefined
      if (
        env.STRIPE_MEMBER_WEBHOOK_MODE !== 'live' &&
        env.STRIPE_MEMBER_WEBHOOK_MODE !== 'test'
      )
        throw new Error('Mode is required')
      live = env.STRIPE_MEMBER_WEBHOOK_MODE === 'live'
      if (validateStripeSecretKey(env.STRIPE_SECRET_KEY).isLiveMode !== live)
        throw new Error('Mode mismatch')
    } catch {
      return fail(
        'Member Stripe webhook configuration is unavailable',
        'MEMBER_WEBHOOK_NOT_CONFIGURED',
        503,
      )
    }
    if (!signature || signature.length > 4096)
      return fail(
        'Invalid Stripe webhook signature',
        'WEBHOOK_SIGNATURE_INVALID',
        400,
      )
    let event: Stripe.Event | undefined
    const stripe = this.stripeFactory()
    for (const candidate of [secret, previous]) {
      if (!candidate) continue
      try {
        event = stripe.webhooks.constructEvent(raw, signature, candidate, 300)
        break
      } catch {
        /* Rotation tries only explicitly configured signing secrets. */
      }
    }
    if (!event)
      return fail(
        'Invalid Stripe webhook signature',
        'WEBHOOK_SIGNATURE_INVALID',
        400,
      )
    if (event.livemode !== live)
      return fail(
        'Webhook mode does not match this endpoint',
        'WEBHOOK_MODE_MISMATCH',
        400,
      )
    if (!event.account || !/^acct_[A-Za-z0-9]+$/.test(event.account))
      return fail(
        'A connected-account event is required',
        'CONNECT_ACCOUNT_REQUIRED',
        400,
      )
    assertDomainAMerchantBoundary({
      merchantDomain: 'MEMBER_COMMERCE',
      stripeAccountId: event.account,
    })
    if (
      !/^evt_[A-Za-z0-9_]+$/.test(event.id) ||
      event.id.length > 255 ||
      !event.type ||
      event.type.length > 120 ||
      !Number.isSafeInteger(event.created) ||
      event.created <= 0 ||
      (event.api_version?.length ?? 0) > 80
    )
      return fail(
        'Invalid provider event envelope',
        'WEBHOOK_ENVELOPE_INVALID',
        400,
      )
    if (
      !event.data?.object ||
      typeof event.data.object !== 'object' ||
      Array.isArray(event.data.object) ||
      !Number.isFinite(new Date(event.created * 1000).getTime())
    )
      return fail(
        'Invalid provider object envelope',
        'WEBHOOK_ENVELOPE_INVALID',
        400,
      )
    const object = event.data.object as unknown as Record<string, unknown>
    const objectId = reference(object)
    if (!objectId || objectId.length > 255)
      return fail(
        'Provider object is required',
        'WEBHOOK_ENVELOPE_INVALID',
        400,
      )
    const subscriptionId =
      reference(object.subscription) ??
      (object.object === 'subscription' ? objectId : null)
    const paymentIntentId = reference(object.payment_intent)
    if (
      (subscriptionId?.length ?? 0) > 255 ||
      (paymentIntentId?.length ?? 0) > 255
    )
      return fail(
        'Provider reference exceeds its limit',
        'WEBHOOK_ENVELOPE_INVALID',
        400,
      )
    const supported =
      lifecycleTypes.has(event.type) || refundTypes.has(event.type)
    const compatible = event.api_version === '2025-02-24.acacia'
    const envelope = {
      providerAccountId: event.account,
      providerEventId: event.id,
      eventType: event.type,
      apiVersion: event.api_version ?? null,
      livemode: event.livemode,
      providerCreatedAt: new Date(event.created * 1000),
      providerObjectId: objectId,
      externalSubscriptionId: subscriptionId,
      paymentIntentId,
    }
    const payloadHash = createHash('sha256')
      .update(JSON.stringify(envelope))
      .digest('hex')
    return this.discovery.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`member-webhook:${event.account}:${event.id}`}))`
        const existing = await tx.memberProviderWebhookEvent.findUnique({
          where: {
            providerAccountId_providerEventId: {
              providerAccountId: event.account!,
              providerEventId: event.id,
            },
          },
        })
        if (existing) {
          if (existing.payloadHash !== payloadHash)
            return fail(
              'Provider event envelope conflicts with its saved identity',
              'PROVIDER_EVENT_CONFLICT',
            )
          return {
            eventId: existing.id,
            status: existing.processingStatus,
            duplicate: true,
          }
        }
        const owner =
          supported && compatible ? await this.owner(tx, envelope) : null
        const record = await tx.memberProviderWebhookEvent.create({
          data: {
            ...envelope,
            payloadHash,
            organizationId: owner,
            processingStatus: supported
              ? !compatible
                ? 'DEAD_LETTER'
                : owner
                  ? 'RECEIVED'
                  : 'WAITING_MAPPING'
              : 'IGNORED',
            ...(supported && !compatible
              ? { lastErrorCode: 'PROVIDER_API_VERSION_UNSUPPORTED' }
              : {}),
            ...(!supported
              ? { outcome: 'UNSUPPORTED_EVENT', processedAt: new Date() }
              : {}),
          },
        })
        if (owner) await this.enqueue(tx, record.id, owner)
        await tx.auditLogBusiness.create({
          data: {
            organizationId: owner ?? 'platform',
            entity: 'MemberProviderWebhookEvent',
            entityId: record.id,
            action: 'member_provider_webhook_received',
            actorId: 'system:stripe-member-webhook',
            metadata: {
              providerAccountId: event.account!,
              providerEventId: event.id,
              eventType: event.type,
              mappingResolved: Boolean(owner),
            },
          },
        })
        return {
          eventId: record.id,
          status: record.processingStatus,
          duplicate: false,
        }
      },
      { timeout: 20_000 },
    )
  }

  private async owner(
    tx: Prisma.TransactionClient,
    event: Pick<
      MemberProviderWebhookEvent,
      'providerAccountId' | 'externalSubscriptionId' | 'paymentIntentId'
    >,
  ) {
    if (event.externalSubscriptionId) {
      const mapping = await tx.memberProviderSubscriptionMapping.findUnique({
        where: {
          provider_externalSubscriptionId: {
            provider: 'STRIPE',
            externalSubscriptionId: event.externalSubscriptionId,
          },
        },
        include: {
          memberSubscription: {
            select: { organizationId: true, billingExecutionMode: true },
          },
        },
      })
      if (
        !mapping ||
        !mapping.isAuthoritative ||
        mapping.memberSubscription.organizationId !== mapping.organizationId ||
        mapping.memberSubscription.billingExecutionMode !==
          'PROVIDER_MANAGED' ||
        (mapping.metadata as Prisma.JsonObject | null)?.stripeAccountId !==
          event.providerAccountId
      )
        return null
      return mapping.organizationId
    }
    if (event.paymentIntentId) {
      const payment = await tx.payment.findUnique({
        where: {
          provider_externalTransactionId: {
            provider: 'STRIPE',
            externalTransactionId: `${event.providerAccountId}:${event.paymentIntentId}`,
          },
        },
        include: { invoice: true },
      })
      if (
        payment?.invoice?.organizationId !== payment?.organizationId ||
        payment?.invoice?.sourceType !== 'MEMBER_SUBSCRIPTION' ||
        (payment?.metadata as Prisma.JsonObject | null)?.stripeAccountId !==
          event.providerAccountId
      )
        return null
      return payment!.organizationId
    }
    return null
  }

  private enqueue(
    tx: Prisma.TransactionClient,
    eventId: string,
    organizationId: string,
  ) {
    return tx.outboxEvent.upsert({
      where: { idempotencyKey: `member-stripe:${eventId}` },
      create: {
        organizationId,
        eventType: MEMBER_PROVIDER_WEBHOOK_EVENT,
        aggregateType: 'MEMBER_PROVIDER_WEBHOOK_EVENT',
        aggregateId: eventId,
        payload: { memberProviderWebhookEventId: eventId },
        idempotencyKey: `member-stripe:${eventId}`,
      },
      update: {},
    })
  }

  /** Called by the durable outbox poller. A mapping arriving after a webhook must wake that event. */
  async recoverWaiting(limit = 50) {
    const candidates = await this.discovery.memberProviderWebhookEvent.findMany(
      {
        where: { processingStatus: 'WAITING_MAPPING' },
        orderBy: { updatedAt: 'asc' },
        take: Math.max(1, Math.min(limit, 200)),
        select: { id: true },
      },
    )
    let recovered = 0
    for (const candidate of candidates) {
      recovered += await this.discovery.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM member_provider_webhook_events WHERE id = ${candidate.id} AND "processingStatus" = 'WAITING_MAPPING' FOR UPDATE SKIP LOCKED`
        if (!locked.length) return 0
        const event = await tx.memberProviderWebhookEvent.findUniqueOrThrow({
          where: { id: candidate.id },
        })
        const owner = await this.owner(tx, event)
        if (owner) {
          await tx.memberProviderWebhookEvent.update({
            where: { id: event.id },
            data: {
              organizationId: owner,
              processingStatus: 'RECEIVED',
              lastErrorCode: null,
            },
          })
          await this.enqueue(tx, event.id, owner)
          await tx.auditLogBusiness.create({
            data: {
              organizationId: owner,
              entity: 'MemberProviderWebhookEvent',
              entityId: event.id,
              action: 'member_provider_webhook_mapping_resolved',
              actorId: 'system:member-webhook-recovery',
              metadata: { providerEventId: event.providerEventId },
            },
          })
          return 1
        }
        const tooOld =
          Date.now() - event.providerCreatedAt.getTime() > 29 * 86400_000
        await tx.memberProviderWebhookEvent.update({
          where: { id: event.id },
          data: {
            processingStatus: tooOld ? 'DEAD_LETTER' : 'WAITING_MAPPING',
            lastErrorCode: tooOld
              ? 'PROVIDER_EVENT_RETRIEVAL_WINDOW_EXPIRED'
              : 'PROVIDER_MAPPING_NOT_FOUND',
          },
        })
        return 0
      })
    }
    return { scanned: candidates.length, recovered }
  }

  async process(organizationId: string, eventId: string) {
    const event = await withTenantContext(
      organizationId,
      (tx) =>
        tx.memberProviderWebhookEvent.findFirst({
          where: { id: eventId, organizationId },
        }),
      this.tenant,
    )
    if (!event)
      return fail(
        'Member webhook event not found in this studio',
        'MEMBER_WEBHOOK_NOT_FOUND',
        404,
      )
    if (
      event.processingStatus === 'PROCESSED' ||
      event.processingStatus === 'IGNORED'
    )
      return { outcome: 'DUPLICATE_IGNORED' }
    if (event.processingStatus === 'DEAD_LETTER')
      return fail(
        'Event requires an authorized replay',
        'MEMBER_WEBHOOK_DEAD_LETTER',
      )
    try {
      const service = new MemberProviderSubscriptionService(
        this.tenant,
        this.stripeFactory,
      )
      let outcome: string
      if (lifecycleTypes.has(event.eventType) && event.externalSubscriptionId) {
        const result = await service.handleProviderWebhook({
          organizationId,
          id: event.providerEventId,
          type: event.eventType,
          providerAccountId: event.providerAccountId,
          externalSubscriptionId: event.externalSubscriptionId,
          expectedLivemode: event.livemode,
        })
        outcome = result.outcome
      } else if (refundTypes.has(event.eventType) && event.paymentIntentId) {
        await new MemberStripeCommands(this.tenant, this.stripeFactory).merchant(organizationId, event.providerAccountId, false)
        const stripe = this.stripeFactory()
        const options: Stripe.RequestOptions = {
          stripeAccount: event.providerAccountId,
          timeout: 6000,
          maxNetworkRetries: 0,
        }
        const verified = await stripe.events.retrieve(
          event.providerEventId,
          options,
        )
        if (
          verified.id !== event.providerEventId ||
          verified.type !== event.eventType ||
          verified.account !== event.providerAccountId ||
          verified.livemode !== event.livemode ||
          (verified.data.object as Stripe.Refund).id !== event.providerObjectId
        )
          return fail(
            'Refund event does not match its stored identity',
            'PROVIDER_EVENT_INVALID',
            403,
          )
        const refund = await stripe.refunds.retrieve(
          event.providerObjectId,
          options,
        )
        if (refund.id !== event.providerObjectId || reference(refund.payment_intent) !== event.paymentIntentId)
          return fail(
            'Refund belongs to another provider payment',
            'PROVIDER_REFUND_INVALID',
          )
        if (refund.status === 'failed') {
          const result = await recordStripeRefundReturn({ organizationId, event, refund, stripe, tenant: this.tenant })
          outcome = result.outcome
        } else if (refund.status !== 'succeeded') outcome = 'REFUND_NOT_SETTLED'
        else {
          const payment = await withTenantContext(
            organizationId,
            (tx) =>
              tx.payment.findFirst({
                where: {
                  organizationId,
                  provider: 'STRIPE',
                  externalTransactionId: `${event.providerAccountId}:${event.paymentIntentId}`,
                },
              }),
            this.tenant,
          )
          if (!payment)
            return fail(
              'Original payment needs reconciliation',
              'PROVIDER_PAYMENT_REQUIRED',
            )
          await service.handleProviderRefund({
            organizationId,
            paymentId: payment.id,
            amount: fromGatewayMinorUnits(
              refund.amount,
              refund.currency,
            ).toNumber(),
            currency: refund.currency,
            providerRefundId: refund.id,
            idempotencyKey: `member-refund:${event.providerAccountId}:${refund.id}`,
          })
          outcome = 'REFUND_RECORDED'
        }
      } else
        return fail(
          'Stored event requires provider reference reconciliation',
          'MEMBER_WEBHOOK_REFERENCE_REQUIRED',
        )
      await withTenantContext(
        organizationId,
        async (tx) => {
          const updated = await tx.memberProviderWebhookEvent.updateMany({
            where: {
              id: eventId,
              organizationId,
              processingStatus: { notIn: ['PROCESSED', 'IGNORED'] },
            },
            data: {
              processingStatus: 'PROCESSED',
              processedAt: new Date(),
              outcome,
              lastErrorCode: null,
            },
          })
          if (updated.count)
            await tx.auditLogBusiness.create({
              data: {
                organizationId,
                entity: 'MemberProviderWebhookEvent',
                entityId: event.id,
                action: 'member_provider_webhook_processed',
                actorId: 'system:member-webhook-worker',
                metadata: { outcome, providerEventId: event.providerEventId },
              },
            })
        },
        this.tenant,
      )
      return { outcome }
    } catch (error) {
      const code =
        error instanceof MemberSubscriptionDomainError
          ? error.code
          : 'PROVIDER_PROCESSING_FAILED'
      await withTenantContext(
        organizationId,
        (tx) =>
          tx.memberProviderWebhookEvent.updateMany({
            where: {
              id: eventId,
              processingStatus: { notIn: ['PROCESSED', 'IGNORED'] },
            },
            data: {
              processingStatus: 'RETRY',
              lastErrorCode: code.slice(0, 100),
            },
          }),
        this.tenant,
      )
      throw new MemberSubscriptionDomainError(
        'Member provider webhook processing requires retry or reconciliation',
        code,
        503,
      )
    }
  }

  async markDeadLetter(organizationId: string, eventId: string) {
    return withTenantContext(
      organizationId,
      (tx) =>
        tx.memberProviderWebhookEvent.updateMany({
          where: { id: eventId, organizationId, processingStatus: 'RETRY' },
          data: { processingStatus: 'DEAD_LETTER' },
        }),
      this.tenant,
    )
  }

  async replay(
    organizationId: string,
    eventId: string,
    actorId: string,
    reason: string,
  ) {
    if (!actorId || !reason.trim() || reason.length > 500)
      return fail(
        'A replay actor and reason are required',
        'REPLAY_REASON_REQUIRED',
        400,
      )
    return withTenantContext(
      organizationId,
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM member_provider_webhook_events WHERE id = ${eventId} AND "organizationId" = ${organizationId} FOR UPDATE`
        const event = await tx.memberProviderWebhookEvent.findFirst({
          where: { id: eventId, organizationId },
        })
        if (!event)
          return fail(
            'Member provider event not found in this studio',
            'MEMBER_WEBHOOK_NOT_FOUND',
            404,
          )
        if (!['RETRY', 'DEAD_LETTER'].includes(event.processingStatus))
          return fail(
            'Only failed events can be replayed',
            'MEMBER_WEBHOOK_REPLAY_NOT_ALLOWED',
          )
        const outbox = await tx.outboxEvent.findUnique({
          where: { idempotencyKey: `member-stripe:${event.id}` },
        })
        if (
          !outbox ||
          outbox.organizationId !== organizationId ||
          outbox.eventType !== MEMBER_PROVIDER_WEBHOOK_EVENT ||
          outbox.aggregateId !== event.id
        )
          return fail(
            'The dispatch record requires reconciliation',
            'MEMBER_WEBHOOK_DISPATCH_INVALID',
          )
        await tx.$queryRaw`SELECT id FROM outbox_events WHERE id = ${outbox.id} AND "organizationId" = ${organizationId} FOR UPDATE`
        const current = await tx.outboxEvent.findUniqueOrThrow({
          where: { id: outbox.id },
        })
        if (current.status === 'PROCESSING')
          return fail(
            'The event is currently being processed',
            'MEMBER_WEBHOOK_IN_PROGRESS',
          )
        await tx.memberProviderWebhookEvent.update({
          where: { id: event.id },
          data: { processingStatus: 'RECEIVED', lastErrorCode: null },
        })
        await tx.outboxEvent.update({
          where: { id: outbox.id },
          data: {
            status: 'PENDING',
            attempts: 0,
            attemptCount: 0,
            nextAttemptAt: null,
            lockedAt: null,
            lockedBy: null,
            processedAt: null,
            lastError: null,
          },
        })
        await tx.auditLogBusiness.create({
          data: {
            organizationId,
            entity: 'MemberProviderWebhookEvent',
            entityId: event.id,
            actorId,
            action: 'member_provider_webhook_replay_requested',
            metadata: {
              reason: reason.trim(),
              previousStatus: event.processingStatus,
              previousAttempts: current.attemptCount,
            },
          },
        })
        return { eventId: event.id, status: 'RECEIVED' }
      },
      this.tenant,
    )
  }
}
