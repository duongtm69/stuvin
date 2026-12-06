import { withTenantContext, type TenantPrismaClient, type Prisma, type CampaignStatus } from '@stuvin/db'
import { createHash, randomUUID } from 'node:crypto'
import { type TenantContext, type DeliveryResult, CampaignNotFoundError, InvalidCampaignStateError, MarketingDomainError, ProductionProviderError } from './types.ts'
import { assertCanSendMarketing } from './policies.ts'
import type { MarketingDeliveryProviderPort } from './delivery/marketing-delivery.port.ts'
import { ResendMarketingDeliveryProvider, marketingDeliveryKey } from './delivery/resend-marketing-delivery.provider.ts'
import { marketingRecipientBlocked } from './delivery/marketing-recipient-policy.ts'

export interface ExecutionReport {
  campaignId: string
  totalProcessed: number
  sentCount: number
  suppressedCount: number
  failedCount: number
  unknownCount: number
  finalStatus: string
}

export async function lockMarketingCampaign(tx: Prisma.TransactionClient, organizationId: string, campaignId: string) {
  const key = createHash('sha256').update(`org:${organizationId}:campaign:${campaignId}`).digest().readBigInt64BE(0)
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(${key})::text AS lock`
}

// Caller holds the campaign lock. Counters come from durable recipient outcomes, never local increments.
export async function summarizeMarketingCampaign(tx: Prisma.TransactionClient, organizationId: string, campaignId: string): Promise<CampaignStatus> {
  const campaign = await tx.marketingCampaign.findFirstOrThrow({ where: { id: campaignId, organizationId } })
  const counts = await tx.campaignRecipient.groupBy({ by: ['status'], where: { organizationId, campaignId }, _count: { _all: true } })
  const count = (status: string) => counts.find(row => row.status === status)?._count._all ?? 0
  const sentCount = count('SENT'), failedCount = count('FAILED'), suppressedCount = count('SUPPRESSED'), unknownCount = count('UNKNOWN_RECONCILIATION_REQUIRED')
  const active = count('PENDING') + count('QUEUED') + count('PROCESSING')
  let status = campaign.status
  if (status !== 'CANCELLED' && status !== 'DRAFT') {
    status = unknownCount ? 'NEEDS_RECONCILIATION' : active ? (campaign.scheduleAt && campaign.scheduleAt > new Date() ? 'SCHEDULED' : 'SENDING') : failedCount ? (sentCount ? 'PARTIALLY_FAILED' : 'FAILED') : 'SENT'
  }
  await tx.marketingCampaign.update({ where: { id: campaignId }, data: { sentCount, failedCount, suppressedCount, unknownCount, status } })
  return status
}

export class CampaignExecutionService {
  constructor(_tenantDb?: TenantPrismaClient, private readonly provider: MarketingDeliveryProviderPort = new ResendMarketingDeliveryProvider()) { void _tenantDb }

  async executeCampaignDispatch(ctx: TenantContext, campaignId: string, batchSize = 100): Promise<ExecutionReport> {
    assertCanSendMarketing(ctx)
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 200) throw new MarketingDomainError('Batch size must be an integer from 1 to 200')
    const report: ExecutionReport = { campaignId, totalProcessed: 0, sentCount: 0, suppressedCount: 0, failedCount: 0, unknownCount: 0, finalStatus: 'SENDING' }
    const campaign = await withTenantContext(ctx.organizationId, tx => tx.marketingCampaign.findFirst({ where: { id: campaignId, organizationId: ctx.organizationId, deletedAt: null } }))
    if (!campaign) throw new CampaignNotFoundError()
    if (campaign.channel !== 'EMAIL') throw new InvalidCampaignStateError('This delivery runtime supports email campaigns only')
    if (['SENT', 'CANCELLED', 'PARTIALLY_FAILED', 'FAILED'].includes(campaign.status)) return { ...report, finalStatus: campaign.status }
    if (!['SCHEDULED', 'SENDING', 'NEEDS_RECONCILIATION'].includes(campaign.status)) throw new InvalidCampaignStateError(`Campaign in ${campaign.status} cannot be executed`)
    if (campaign.scheduleAt && campaign.scheduleAt > new Date()) return { ...report, finalStatus: campaign.status }
    // Fail before claims or provider calls when configuration is absent. Read-only Marketing remains available.
    await this.recoverExpired(ctx, campaignId)
    const pending = await withTenantContext(ctx.organizationId, tx => tx.campaignRecipient.findMany({ where: { organizationId: ctx.organizationId, campaignId, status: { in: ['PENDING', 'QUEUED'] } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: batchSize }))
    if (pending.length) this.provider.assertConfigured?.()
    for (const candidate of pending) {
      const claim = await withTenantContext(ctx.organizationId, async tx => {
        await lockMarketingCampaign(tx, ctx.organizationId, campaignId)
        const freshCampaign = await tx.marketingCampaign.findFirst({ where: { id: campaignId, organizationId: ctx.organizationId, deletedAt: null } })
        if (!freshCampaign || !['SCHEDULED', 'SENDING', 'NEEDS_RECONCILIATION'].includes(freshCampaign.status) || (freshCampaign.scheduleAt && freshCampaign.scheduleAt > new Date())) return null
        const recipient = await tx.campaignRecipient.findFirst({ where: { id: candidate.id, organizationId: ctx.organizationId, campaignId, status: { in: ['PENDING', 'QUEUED'] } } })
        if (!recipient) return null
        const blocked = await marketingRecipientBlocked(tx, ctx.organizationId, recipient.subjectType, recipient.subjectId, recipient.destination)
        if (blocked) {
          await tx.campaignRecipient.update({ where: { id: recipient.id }, data: { status: 'SUPPRESSED', lastError: blocked } })
          return { kind: 'SUPPRESSED' as const }
        }
        const template = freshCampaign.templateSnapshot as { subject?: string; content?: string; format?: string } | null
        if (!template?.subject || !template.content || !['HTML', 'TEXT'].includes(template.format ?? '')) throw new InvalidCampaignStateError('Campaign template snapshot is incomplete')
        const token = randomUUID(), deliveryId = `campaign:${recipient.id}`, key = marketingDeliveryKey(ctx.organizationId, deliveryId)
        const attemptNumber = recipient.attemptCount + 1
        await tx.campaignRecipient.update({ where: { id: recipient.id }, data: { status: 'PROCESSING', lockedBy: token, lockedUntil: new Date(Date.now() + 30_000), sendStartedAt: new Date(), deliveryKey: key, attemptCount: attemptNumber } })
        const attempt = await tx.campaignDeliveryAttempt.create({ data: { organizationId: ctx.organizationId, campaignRecipientId: recipient.id, attemptNumber, provider: this.provider.providerName, status: 'PROCESSING' } })
        await tx.marketingCampaign.update({ where: { id: campaignId }, data: { status: 'SENDING' } })
        return { kind: 'CLAIMED' as const, recipient, token, attempt, input: { recipientId: recipient.id, organizationId: ctx.organizationId, campaignId, deliveryId, idempotencyKey: key, to: recipient.destination, subject: template.subject, content: template.content, format: template.format as 'HTML' | 'TEXT' } }
      })
      if (!claim) continue
      report.totalProcessed++
      if (claim.kind === 'SUPPRESSED') { report.suppressedCount++; continue }
      let result: DeliveryResult
      try { result = await this.provider.sendEmail(claim.input) }
      catch (error) { result = { success: false, provider: this.provider.providerName, errorCode: error instanceof ProductionProviderError ? 'PROVIDER_NOT_CONFIGURED' : 'PROVIDER_EXCEPTION', errorCategory: error instanceof ProductionProviderError ? 'PERMANENT' : 'UNCERTAIN', deliveryState: error instanceof ProductionProviderError ? 'FAILED' : 'UNKNOWN_RECONCILIATION_REQUIRED' } }
      if (result.success && !result.providerMessageId?.trim()) result = { ...result, success: false, errorCode: 'PROVIDER_ACCEPTANCE_ID_MISSING', errorCategory: 'UNCERTAIN', deliveryState: 'UNKNOWN_RECONCILIATION_REQUIRED' }
      await withTenantContext(ctx.organizationId, async tx => {
        await lockMarketingCampaign(tx, ctx.organizationId, campaignId)
        const current = await tx.campaignRecipient.findFirst({ where: { id: claim.recipient.id, organizationId: ctx.organizationId } })
        const owned = current?.status === 'PROCESSING' && current.lockedBy === claim.token && !!current.lockedUntil && current.lockedUntil > new Date()
        if (!owned) {
          if (current?.status === 'SENT') return // A verified webhook may have committed first.
          if (current?.status === 'PROCESSING' && current.lockedBy === claim.token) await tx.campaignRecipient.update({ where: { id: current.id }, data: { status: 'UNKNOWN_RECONCILIATION_REQUIRED', lockedBy: null, lockedUntil: null, lastError: 'DELIVERY_LEASE_EXPIRED' } })
          await tx.campaignDeliveryAttempt.updateMany({ where: { id: claim.attempt.id, organizationId: ctx.organizationId, status: { in: ['PROCESSING', 'UNKNOWN'] } }, data: { status: 'UNKNOWN', providerMessageId: result.providerMessageId ?? null, errorCategory: 'UNCERTAIN', errorCode: 'DELIVERY_LEASE_LOST', providerMetadata: { lateOutcome: true, accepted: result.success } } })
          report.unknownCount++
          return
        }
        const uncertain = result.errorCategory === 'UNCERTAIN' || result.deliveryState === 'UNKNOWN_RECONCILIATION_REQUIRED'
        const status = result.success ? 'SENT' : uncertain ? 'UNKNOWN_RECONCILIATION_REQUIRED' : 'FAILED'
        await tx.campaignRecipient.update({ where: { id: current.id }, data: { status, lockedBy: null, lockedUntil: null, providerMessageId: result.providerMessageId ?? null, deliveryStatus: result.success ? 'ACCEPTED' : null, lastError: result.errorCode ?? null } })
        await tx.campaignDeliveryAttempt.update({ where: { id: claim.attempt.id }, data: { status: result.success ? 'SUCCESS' : uncertain ? 'UNKNOWN' : 'FAILED', providerMessageId: result.providerMessageId ?? null, errorCode: result.errorCode ?? null, errorCategory: result.errorCategory ?? null, providerMetadata: (result.metadata ?? {}) as Prisma.InputJsonValue } })
        if (result.success) report.sentCount++
        else if (uncertain) report.unknownCount++
        else report.failedCount++
      })
    }
    report.finalStatus = await withTenantContext(ctx.organizationId, async tx => { await lockMarketingCampaign(tx, ctx.organizationId, campaignId); return summarizeMarketingCampaign(tx, ctx.organizationId, campaignId) })
    return report
  }

  private async recoverExpired(ctx: TenantContext, campaignId: string) {
    await withTenantContext(ctx.organizationId, async tx => {
      await lockMarketingCampaign(tx, ctx.organizationId, campaignId)
      const expired = await tx.campaignRecipient.findMany({ where: { organizationId: ctx.organizationId, campaignId, status: 'PROCESSING', OR: [{ lockedUntil: null }, { lockedUntil: { lte: new Date() } }] }, select: { id: true } })
      if (!expired.length) return
      const ids = expired.map(row => row.id)
      await tx.campaignRecipient.updateMany({ where: { id: { in: ids } }, data: { status: 'UNKNOWN_RECONCILIATION_REQUIRED', lockedBy: null, lockedUntil: null, lastError: 'DELIVERY_LEASE_EXPIRED' } })
      await tx.campaignDeliveryAttempt.updateMany({ where: { campaignRecipientId: { in: ids }, status: 'PROCESSING' }, data: { status: 'UNKNOWN', errorCode: 'DELIVERY_LEASE_EXPIRED', errorCategory: 'UNCERTAIN' } })
    })
  }
}
