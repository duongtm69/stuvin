import { createHash } from 'node:crypto'
import { z } from 'zod'
import { platformPrisma, withTenantContext, type Prisma } from '@stuvin/db'
import { MarketingDomainError, WebhookSignatureError } from '../types.ts'
import { lockMarketingCampaign, summarizeMarketingCampaign } from '../campaign-execution.service.ts'
import type { MarketingDeliveryProviderPort } from './marketing-delivery.port.ts'
import { ResendMarketingDeliveryProvider } from './resend-marketing-delivery.provider.ts'

const schema = z.object({
  type: z.string().max(100), created_at: z.string().datetime(),
  data: z.object({ email_id: z.string().min(1).max(255), to: z.array(z.string().email()).min(1).max(50), tags: z.record(z.string()).optional(), bounce: z.object({ type: z.string(), message: z.string().optional() }).passthrough().optional() }).passthrough(),
}).passthrough()
type Event = z.infer<typeof schema>
export interface MarketingWebhookHeaders { id: string; signature: string; timestamp: string }
type Target = { organizationId: string; kind: 'CAMPAIGN' | 'AUTOMATION'; id: string; campaignId?: string }

export class MarketingDeliveryWebhookService {
  constructor(private readonly provider: MarketingDeliveryProviderPort = new ResendMarketingDeliveryProvider()) {}

  async handle(rawBody: string, headers: MarketingWebhookHeaders, tenantId?: string) {
    if (Buffer.byteLength(rawBody) > 262_144) throw new MarketingDomainError('Webhook body is too large', 'INVALID_WEBHOOK', 413)
    if (!headers.id || !this.provider.verifyWebhookSignature(rawBody, headers.signature, headers.timestamp, headers.id)) throw new WebhookSignatureError()
    let event: Event
    try { event = schema.parse(JSON.parse(rawBody)) } catch { throw new MarketingDomainError('Invalid marketing webhook payload', 'INVALID_WEBHOOK', 400) }
    if (!['email.sent', 'email.delivered', 'email.bounced', 'email.complained', 'email.failed'].includes(event.type)) return { status: 'IGNORED' }
    const key = event.data.tags?.stuvin_delivery
    // Privileged lookup returns only target identity. Content and mutation are re-authorized under tenant RLS.
    const [campaigns, automations] = await Promise.all([
      platformPrisma.campaignRecipient.findMany({ where: { ...(tenantId ? { organizationId: tenantId } : {}), OR: [{ providerMessageId: event.data.email_id }, ...(key ? [{ deliveryKey: key }] : [])] }, select: { id: true, organizationId: true, campaignId: true }, take: 2 }),
      platformPrisma.outboxEvent.findMany({ where: { ...(tenantId ? { organizationId: tenantId } : {}), eventType: 'marketing.automation.send_email', OR: [{ payload: { path: ['providerMessageId'], equals: event.data.email_id } }, ...(key ? [{ payload: { path: ['deliveryKey'], equals: key } }] : [])] }, select: { id: true, organizationId: true }, take: 2 }),
    ])
    const targets: Target[] = [...campaigns.map(row => ({ ...row, kind: 'CAMPAIGN' as const })), ...automations.map(row => ({ ...row, kind: 'AUTOMATION' as const }))]
    if (!targets.length) throw new MarketingDomainError('Marketing delivery is not registered yet', 'MARKETING_DELIVERY_NOT_REGISTERED', 503)
    if (targets.length !== 1) throw new MarketingDomainError('Ambiguous marketing delivery', 'MARKETING_DELIVERY_CONFLICT', 409)
    const target = targets[0]!
    const payloadHash = createHash('sha256').update(rawBody).digest('hex')
    return withTenantContext(target.organizationId, async tx => {
      if (target.kind === 'CAMPAIGN') await lockMarketingCampaign(tx, target.organizationId, target.campaignId!)
      else {
        const lockKey = createHash('sha256').update(`org:${target.organizationId}:outbox:${target.id}`).digest().readBigInt64BE(0)
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(${lockKey})::text AS lock`
      }
      const identity = { organizationId: target.organizationId, provider: this.provider.providerName, providerEventId: headers.id }
      // Serialize webhook replays even when they claim different targets.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify(identity)},0))::text AS lock`
      const previous = await tx.marketingDeliveryWebhookEvent.findUnique({ where: { organizationId_provider_providerEventId: identity } })
      if (previous) {
        if (previous.payloadHash !== payloadHash) throw new MarketingDomainError('Webhook event payload conflict', 'MARKETING_WEBHOOK_CONFLICT', 409)
        return { status: 'DUPLICATE' }
      }
      let destination: string
      if (target.kind === 'CAMPAIGN') destination = await this.applyCampaign(tx, target, event)
      else destination = await this.applyAutomation(tx, target, event)
      const hardBounce = event.type === 'email.bounced' && event.data.bounce?.type.toLowerCase() === 'permanent'
      if (hardBounce || event.type === 'email.complained') {
        const normalizedDestinationHash = createHash('sha256').update(destination.trim().toLowerCase()).digest('hex')
        const reason = hardBounce ? 'HARD_BOUNCE' as const : 'COMPLAINT' as const
        await tx.marketingSuppression.upsert({ where: { organizationId_channel_normalizedDestinationHash: { organizationId: target.organizationId, channel: 'EMAIL', normalizedDestinationHash } }, create: { organizationId: target.organizationId, channel: 'EMAIL', normalizedDestinationHash, destination, reason }, update: { reason } })
      }
      await tx.marketingDeliveryWebhookEvent.create({ data: { ...identity, providerMessageId: event.data.email_id, payloadHash, eventType: event.type, occurredAt: new Date(event.created_at) } })
      return { status: hardBounce || event.type === 'email.complained' ? 'SUPPRESSED' : 'PROCESSED' }
    })
  }

  private validateDestination(destination: string, event: Event) {
    if (!event.data.to.some(to => to.trim().toLowerCase() === destination.trim().toLowerCase())) throw new MarketingDomainError('Webhook recipient does not match the registered delivery', 'MARKETING_DELIVERY_CONFLICT', 409)
  }
  private deliveryStatus(event: Event) {
    return event.type === 'email.complained' ? 'COMPLAINED' : event.type === 'email.bounced' ? (event.data.bounce?.type.toLowerCase() === 'permanent' ? 'BOUNCED' : 'SOFT_BOUNCE') : event.type === 'email.delivered' ? 'DELIVERED' : event.type === 'email.failed' ? 'FAILED' : 'ACCEPTED'
  }
  private async applyCampaign(tx: Prisma.TransactionClient, target: Target, event: Event) {
    const recipient = await tx.campaignRecipient.findFirst({ where: { id: target.id, organizationId: target.organizationId, campaignId: target.campaignId! } })
    if (!recipient || (recipient.providerMessageId && recipient.providerMessageId !== event.data.email_id)) throw new MarketingDomainError('Delivery does not match', 'MARKETING_DELIVERY_CONFLICT', 409)
    this.validateDestination(recipient.destination, event)
    const attempt = await tx.campaignDeliveryAttempt.findFirst({ where: { organizationId: target.organizationId, campaignRecipientId: recipient.id, provider: this.provider.providerName }, orderBy: { attemptNumber: 'desc' } })
    if (!attempt) throw new MarketingDomainError('Delivery attempt not registered yet', 'MARKETING_DELIVERY_NOT_REGISTERED', 503)
    const incoming = this.deliveryStatus(event)
    const terminal = ['COMPLAINED', 'BOUNCED', 'FAILED'].includes(recipient.deliveryStatus ?? '')
    const newest = !recipient.deliveryEventAt || new Date(event.created_at) >= recipient.deliveryEventAt
    const apply = incoming === 'COMPLAINED' || (!terminal && (incoming === 'BOUNCED' || newest))
    const failed = (apply ? incoming : recipient.deliveryStatus) === 'FAILED'
    await tx.campaignRecipient.update({ where: { id: recipient.id }, data: { status: failed ? 'FAILED' : 'SENT', providerMessageId: event.data.email_id, lockedBy: null, lockedUntil: null, lastError: failed ? 'PROVIDER_DELIVERY_FAILED' : null, ...(apply ? { deliveryStatus: incoming, deliveryEventAt: new Date(event.created_at) } : {}) } })
    await tx.campaignDeliveryAttempt.updateMany({ where: { id: attempt.id, ...(failed ? {} : { status: { in: ['PROCESSING', 'UNKNOWN', 'FAILED'] } }) }, data: { status: failed ? 'FAILED' : 'SUCCESS', providerMessageId: event.data.email_id, errorCode: failed ? 'PROVIDER_DELIVERY_FAILED' : null, errorCategory: failed ? 'PERMANENT' : null, providerMetadata: { confirmedByWebhook: true, eventId: event.type } } })
    await summarizeMarketingCampaign(tx, target.organizationId, target.campaignId!)
    return recipient.destination
  }

  private async applyAutomation(tx: Prisma.TransactionClient, target: Target, event: Event) {
    const outbox = await tx.outboxEvent.findFirst({ where: { id: target.id, organizationId: target.organizationId, eventType: 'marketing.automation.send_email' } })
    const payload = outbox?.payload as Record<string, Prisma.JsonValue> | null
    if (!outbox || !payload || typeof payload.recipientEmail !== 'string' || typeof payload.stepExecutionId !== 'string' || (payload.providerMessageId && payload.providerMessageId !== event.data.email_id)) throw new MarketingDomainError('Delivery does not match', 'MARKETING_DELIVERY_CONFLICT', 409)
    this.validateDestination(payload.recipientEmail, event)
    const step = await tx.automationStepExecution.findFirst({ where: { id: payload.stepExecutionId, organizationId: target.organizationId } })
    if (!step) throw new MarketingDomainError('Delivery step does not match', 'MARKETING_DELIVERY_CONFLICT', 409)
    const incoming = this.deliveryStatus(event)
    const terminal = ['COMPLAINED', 'BOUNCED', 'FAILED'].includes(String(payload.deliveryStatus ?? ''))
    const newest = typeof payload.deliveryEventAt !== 'string' || new Date(event.created_at) >= new Date(payload.deliveryEventAt)
    const apply = incoming === 'COMPLAINED' || (!terminal && (incoming === 'BOUNCED' || newest))
    const failed = (apply ? incoming : payload.deliveryStatus) === 'FAILED'
    if (failed) {
      await tx.outboxEvent.update({ where: { id: outbox.id }, data: { status: 'DEAD_LETTER', lockedAt: null, lockedBy: null, processedAt: outbox.processedAt ?? new Date(), lastError: 'PROVIDER_DELIVERY_FAILED', payload: { ...payload, deliveryState: 'FAILED', providerMessageId: event.data.email_id, deliveryStatus: 'FAILED', deliveryEventAt: apply ? event.created_at : payload.deliveryEventAt, lockedBy: null, lockedUntil: null, webhookConfirmed: true, lastError: 'PROVIDER_DELIVERY_FAILED' } as Prisma.InputJsonValue } })
      if (step.status !== 'SUCCEEDED' && step.status !== 'SKIPPED' && step.status !== 'CANCELLED' && payload.deliveryStatus !== 'FAILED') {
        await tx.automationStepExecution.update({ where: { id: step.id }, data: { status: 'FAILED', lastError: 'PROVIDER_DELIVERY_FAILED', attemptCount: { increment: 1 } } })
        await tx.automationExecutionAttempt.create({ data: { organizationId: target.organizationId, stepExecutionId: step.id, attemptNumber: step.attemptCount + 1, status: 'FAILURE', errorCategory: 'PERMANENT', errorCode: 'PROVIDER_DELIVERY_FAILED', metadata: { provider: this.provider.providerName, providerMessageId: event.data.email_id, webhookConfirmed: true } } })
        await tx.automationEnrollment.updateMany({ where: { id: step.enrollmentId, organizationId: target.organizationId, currentStepIndex: step.stepIndex, status: { in: ['ACTIVE', 'WAITING'] } }, data: { status: 'FAILED', failedAt: new Date(), failureReason: 'PROVIDER_DELIVERY_FAILED' } })
      }
      return payload.recipientEmail
    }
    await tx.outboxEvent.update({ where: { id: outbox.id }, data: { status: 'PROCESSED', lockedAt: null, lockedBy: null, processedAt: outbox.processedAt ?? new Date(), lastError: null, payload: { ...payload, deliveryState: 'SENT', providerMessageId: event.data.email_id, ...(apply ? { deliveryStatus: incoming, deliveryEventAt: event.created_at } : {}), lockedBy: null, lockedUntil: null, webhookConfirmed: true } as Prisma.InputJsonValue } })
    if (payload.deliveryState !== 'SENT') {
      await tx.automationStepExecution.update({ where: { id: step.id }, data: { status: 'SUCCEEDED', completedAt: new Date(), attemptCount: { increment: 1 }, lastError: null } })
      await tx.automationExecutionAttempt.create({ data: { organizationId: target.organizationId, stepExecutionId: step.id, attemptNumber: step.attemptCount + 1, status: 'SUCCESS', metadata: { provider: this.provider.providerName, providerMessageId: event.data.email_id, webhookConfirmed: true } } })
      await tx.automationEnrollment.updateMany({ where: { id: step.enrollmentId, organizationId: target.organizationId, currentStepIndex: step.stepIndex, status: { in: ['ACTIVE', 'WAITING'] } }, data: { currentStepIndex: { increment: 1 }, status: 'ACTIVE' } })
    }
    return payload.recipientEmail
  }
}
