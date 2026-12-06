import {
  withTenantContext,
  type TenantPrismaClient,
  type Prisma,
  type MarketingCampaign,
  type CampaignStatus,
  type RecipientDeliveryStatus,
} from '@stuvin/db'
import crypto from 'node:crypto'
import {
  type TenantContext,
  type CreateCampaignDTO,
  type UpdateCampaignDTO,
  type ScheduleCampaignDTO,
  type CancelCampaignDTO,
  CreateCampaignSchema,
  UpdateCampaignSchema,
  ScheduleCampaignSchema,
  CancelCampaignSchema,
  CampaignNotFoundError,
  TemplateNotFoundError,
  SegmentNotFoundError,
  InvalidCampaignStateError,
  CampaignImmutableError,
  MarketingConcurrencyError,
  IdempotencyConflictError,
} from './types.ts'
import { assertCanReadMarketing, assertCanWriteMarketing, assertCanSendMarketing } from './policies.ts'
import { MarketingSegmentService } from './marketing-segment.service.ts'

export interface ScheduleCampaignResult {
  campaign: MarketingCampaign
  recipientCount: number
}

export class MarketingCampaignService {
  private segmentService: MarketingSegmentService

  constructor(_tenantDb?: TenantPrismaClient) {
    void _tenantDb
    this.segmentService = new MarketingSegmentService()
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

  async getCampaigns(
    ctx: TenantContext,
    options?: { status?: string; page?: number; limit?: number },
  ) {
    assertCanReadMarketing(ctx)
    const page = Math.max(1, options?.page ?? 1)
    const limit = Math.min(100, Math.max(1, options?.limit ?? 50))
    const skip = (page - 1) * limit

    const where: Prisma.MarketingCampaignWhereInput = {
      organizationId: ctx.organizationId,
      deletedAt: null,
    }
    if (options?.status) {
      where.status = options.status as CampaignStatus
    }

    const [total, items] = await Promise.all([
      withTenantContext(ctx.organizationId, (db) => db.marketingCampaign.count({ where })),
      withTenantContext(ctx.organizationId, (db) => db.marketingCampaign.findMany({
        where,
        include: {
          segment: { select: { id: true, name: true, subjectType: true } },
          template: { select: { id: true, name: true, subject: true, format: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      })),
    ])

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    }
  }

  async getCampaignById(ctx: TenantContext, id: string): Promise<MarketingCampaign> {
    assertCanReadMarketing(ctx)
    const campaign = await withTenantContext(ctx.organizationId, (db) => db.marketingCampaign.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
      include: {
        segment: true,
        template: true,
      },
    }))
    if (!campaign) {
      throw new CampaignNotFoundError(`Marketing campaign ${id} not found`)
    }
    return campaign
  }

  async getCampaignRecipients(
    ctx: TenantContext,
    campaignId: string,
    options?: { status?: string; page?: number; limit?: number },
  ) {
    assertCanReadMarketing(ctx)
    await this.getCampaignById(ctx, campaignId)

    const page = Math.max(1, options?.page ?? 1)
    const limit = Math.min(100, Math.max(1, options?.limit ?? 50))
    const skip = (page - 1) * limit

    const where: Prisma.CampaignRecipientWhereInput = {
      organizationId: ctx.organizationId,
      campaignId,
    }
    if (options?.status) {
      where.status = options.status as RecipientDeliveryStatus
    }

    const [total, items] = await Promise.all([
      withTenantContext(ctx.organizationId, (db) => db.campaignRecipient.count({ where })),
      withTenantContext(ctx.organizationId, (db) => db.campaignRecipient.findMany({
        where,
        include: {
          attempts: {
            orderBy: { attemptedAt: 'desc' },
          },
        },
        orderBy: { createdAt: 'asc' },
        skip,
        take: limit,
      })),
    ])

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    }
  }

  async createCampaign(ctx: TenantContext, dto: CreateCampaignDTO): Promise<MarketingCampaign> {
    assertCanWriteMarketing(ctx)
    const parsed = CreateCampaignSchema.parse(dto)
    const { segmentId, templateId } = parsed

    if (segmentId) {
      const segment = await withTenantContext(ctx.organizationId, (db) => db.marketingSegment.findFirst({
        where: { id: segmentId, organizationId: ctx.organizationId, deletedAt: null },
      }))
      if (!segment) throw new SegmentNotFoundError('Segment not found')
    }

    if (templateId) {
      const template = await withTenantContext(ctx.organizationId, (db) => db.marketingTemplate.findFirst({
        where: { id: templateId, organizationId: ctx.organizationId, deletedAt: null },
      }))
      if (!template) throw new TemplateNotFoundError('Template not found')
    }

    const campaign = await withTenantContext(ctx.organizationId, (db) => db.marketingCampaign.create({
      data: {
        organizationId: ctx.organizationId,
        name: parsed.name,
        channel: parsed.channel ?? 'EMAIL',
        segmentId: parsed.segmentId ?? null,
        templateId: parsed.templateId ?? null,
        scheduleAt: parsed.scheduleAt ? new Date(parsed.scheduleAt) : null,
        timezone: parsed.timezone ?? 'UTC',
        status: 'DRAFT',
        version: 1,
      },
    }))
    return campaign
  }

  async updateCampaign(ctx: TenantContext, id: string, dto: UpdateCampaignDTO): Promise<MarketingCampaign> {
    assertCanWriteMarketing(ctx)
    const parsed = UpdateCampaignSchema.parse(dto)
    const { segmentId, templateId } = parsed

    const existing = await this.getCampaignById(ctx, id)

    // Scheduled/active campaigns are IMMUTABLE
    if (existing.status !== 'DRAFT') {
      throw new CampaignImmutableError(
        `Campaign in status ${existing.status} cannot be modified. Cancel and clone to edit.`,
      )
    }

    if (parsed.expectedVersion !== undefined && existing.version !== parsed.expectedVersion) {
      throw new MarketingConcurrencyError('Campaign has been modified concurrently')
    }

    if (segmentId) {
      const segment = await withTenantContext(ctx.organizationId, (db) => db.marketingSegment.findFirst({
        where: { id: segmentId, organizationId: ctx.organizationId, deletedAt: null },
      }))
      if (!segment) throw new SegmentNotFoundError('Segment not found')
    }

    if (templateId) {
      const template = await withTenantContext(ctx.organizationId, (db) => db.marketingTemplate.findFirst({
        where: { id: templateId, organizationId: ctx.organizationId, deletedAt: null },
      }))
      if (!template) throw new TemplateNotFoundError('Template not found')
    }

    const updated = await withTenantContext(ctx.organizationId, (db) => db.marketingCampaign.update({
      where: { id: existing.id },
      data: {
        name: parsed.name ?? existing.name,
        segmentId: parsed.segmentId !== undefined ? (parsed.segmentId ?? null) : existing.segmentId,
        templateId: parsed.templateId !== undefined ? (parsed.templateId ?? null) : existing.templateId,
        scheduleAt: parsed.scheduleAt !== undefined
          ? (parsed.scheduleAt ? new Date(parsed.scheduleAt) : null)
          : existing.scheduleAt,
        timezone: parsed.timezone ?? existing.timezone,
        version: { increment: 1 },
      },
    }))
    return updated
  }

  /**
   * Schedules a campaign, taking immutable snapshots of audience, template, and segment.
   */
  async scheduleCampaign(ctx: TenantContext, dto: ScheduleCampaignDTO): Promise<ScheduleCampaignResult> {
    assertCanSendMarketing(ctx)
    const parsed = ScheduleCampaignSchema.parse(dto)
    const payloadHash = this.hashPayload({
      campaignId: parsed.campaignId,
      scheduleAt: parsed.scheduleAt,
      timezone: parsed.timezone,
    })

    return await withTenantContext(ctx.organizationId, async (tx: Prisma.TransactionClient) => {
      // 1. Acquire advisory lock on campaign
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:campaign:${parsed.campaignId}`)

      // 2. Check Idempotency via Outbox
      const existingOutbox = await tx.outboxEvent.findFirst({
        where: {
          organizationId: ctx.organizationId,
          eventType: 'MARKETING_CAMPAIGN_SCHEDULED',
          idempotencyKey: parsed.idempotencyKey,
        },
      })

      if (existingOutbox) {
        const stored = existingOutbox.payload as { payloadHash?: string; result?: unknown }
        if (stored?.payloadHash !== payloadHash) {
          throw new IdempotencyConflictError('Idempotency key reused with different payload')
        }
        return stored.result as ScheduleCampaignResult
      }

      // 3. Find campaign
      const campaign = await tx.marketingCampaign.findFirst({
        where: { id: parsed.campaignId, organizationId: ctx.organizationId, deletedAt: null },
      })
      if (!campaign) {
        throw new CampaignNotFoundError('Campaign not found')
      }

      if (campaign.status !== 'DRAFT') {
        throw new InvalidCampaignStateError(`Only DRAFT campaigns can be scheduled. Current: ${campaign.status}`)
      }

      if (campaign.version !== parsed.expectedVersion) {
        throw new MarketingConcurrencyError('Campaign has been modified concurrently')
      }

      if (!campaign.segmentId) {
        throw new InvalidCampaignStateError('Cannot schedule campaign without an audience segment')
      }
      if (!campaign.templateId) {
        throw new InvalidCampaignStateError('Cannot schedule campaign without a template')
      }

      // 4. Fetch linked template and segment
      const [template, segment] = await Promise.all([
        tx.marketingTemplate.findFirst({
          where: { id: campaign.templateId, organizationId: ctx.organizationId, deletedAt: null },
        }),
        tx.marketingSegment.findFirst({
          where: { id: campaign.segmentId, organizationId: ctx.organizationId, deletedAt: null },
        }),
      ])

      if (!template) throw new TemplateNotFoundError('Template not found')
      if (!segment) throw new SegmentNotFoundError('Segment not found')

      // 5. Resolve audience members
      const { items: audienceSubjects } = await this.segmentService.resolveAudience(ctx, segment.id, { limit: 5000 })

      // Filter subjects with valid email addresses and deduplicate by email hash
      const seenEmailHashes = new Set<string>()
      const validRecipients: Array<{
        subjectType: 'LEAD' | 'CUSTOMER'
        subjectId: string
        destination: string
        destinationHash: string
        consentSnapshot: Prisma.InputJsonValue
      }> = []

      for (const sub of audienceSubjects) {
        if (!sub.email || !sub.email.includes('@')) continue
        const normEmail = sub.email.trim().toLowerCase()
        const destHash = this.hashDestination(normEmail)
        if (seenEmailHashes.has(destHash)) continue
        seenEmailHashes.add(destHash)

        // Snapshot latest consent
        const latestConsent = await tx.marketingConsentRecord.findFirst({
          where: {
            organizationId: ctx.organizationId,
            subjectType: sub.subjectType,
            subjectId: sub.subjectId,
            channel: 'EMAIL',
          },
          orderBy: { occurredAt: 'desc' },
        })

        validRecipients.push({
          subjectType: sub.subjectType,
          subjectId: sub.subjectId,
          destination: normEmail,
          destinationHash: destHash,
          consentSnapshot: (latestConsent
            ? { status: latestConsent.status, occurredAt: latestConsent.occurredAt.toISOString(), source: latestConsent.source }
            : { status: 'NONE' }) as Prisma.InputJsonValue,
        })
      }

      // 6. Create immutable snapshot of template and segment
      const templateSnapshot = {
        id: template.id,
        name: template.name,
        subject: template.subject,
        content: template.content,
        format: template.format,
      }

      const segmentSnapshot = {
        id: segment.id,
        name: segment.name,
        subjectType: segment.subjectType,
        filterDefinition: segment.filterDefinition,
      }

      const scheduleDate = parsed.scheduleAt ? new Date(parsed.scheduleAt) : new Date()

      // 7. Update Campaign to SCHEDULED
      const updatedCampaign = await tx.marketingCampaign.update({
        where: { id: campaign.id },
        data: {
          status: 'SCHEDULED',
          scheduleAt: scheduleDate,
          timezone: parsed.timezone ?? campaign.timezone,
          templateSnapshot: templateSnapshot as Prisma.InputJsonValue,
          segmentSnapshot: segmentSnapshot as Prisma.InputJsonValue,
          expectedRecipientCount: validRecipients.length,
          version: { increment: 1 },
        },
      })

      // 8. Bulk insert CampaignRecipient records
      if (validRecipients.length > 0) {
        await tx.campaignRecipient.createMany({
          data: validRecipients.map((r) => ({
            organizationId: ctx.organizationId,
            campaignId: campaign.id,
            subjectType: r.subjectType,
            subjectId: r.subjectId,
            destination: r.destination,
            destinationHash: r.destinationHash,
            consentSnapshot: r.consentSnapshot,
            status: 'PENDING',
          })),
          skipDuplicates: true,
        })
      }

      const result: ScheduleCampaignResult = {
        campaign: updatedCampaign,
        recipientCount: validRecipients.length,
      }

      // 9. Save Outbox Event
      await tx.outboxEvent.create({
        data: {
          organizationId: ctx.organizationId,
          eventType: 'MARKETING_CAMPAIGN_SCHEDULED',
          idempotencyKey: parsed.idempotencyKey,
          payload: {
            payloadHash,
            result: JSON.parse(JSON.stringify(result)),
          },
        },
      })

      return result
    })
  }

  async cancelCampaign(ctx: TenantContext, dto: CancelCampaignDTO): Promise<MarketingCampaign> {
    assertCanSendMarketing(ctx)
    const parsed = CancelCampaignSchema.parse(dto)

    return await withTenantContext(ctx.organizationId, async (tx: Prisma.TransactionClient) => {
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:campaign:${parsed.campaignId}`)

      const campaign = await tx.marketingCampaign.findFirst({
        where: { id: parsed.campaignId, organizationId: ctx.organizationId, deletedAt: null },
      })
      if (!campaign) {
        throw new CampaignNotFoundError('Campaign not found')
      }

      if (campaign.status === 'SENT' || campaign.status === 'CANCELLED') {
        throw new InvalidCampaignStateError(`Campaign in ${campaign.status} cannot be cancelled`)
      }

      if (parsed.expectedVersion !== undefined && campaign.version !== parsed.expectedVersion) {
        throw new MarketingConcurrencyError('Campaign has been modified concurrently')
      }

      // Cancel only unsent recipients (PENDING, QUEUED)
      await tx.campaignRecipient.updateMany({
        where: {
          campaignId: campaign.id,
          organizationId: ctx.organizationId,
          status: { in: ['PENDING', 'QUEUED'] },
        },
        data: {
          status: 'CANCELLED',
        },
      })

      const updated = await tx.marketingCampaign.update({
        where: { id: campaign.id },
        data: {
          status: 'CANCELLED',
          version: { increment: 1 },
        },
      })

      return updated
    })
  }
}
