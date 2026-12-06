import {
  withTenantContext,
  type TenantPrismaClient,
  type Prisma,
  type MarketingSuppression,
} from '@stuvin/db'
import crypto from 'node:crypto'
import {
  type TenantContext,
  type CreateSuppressionDTO,
  CreateSuppressionSchema,
} from './types.ts'
import { assertCanReadMarketing, assertCanWriteMarketing } from './policies.ts'
import type { MarketingDeliveryProviderPort } from './delivery/marketing-delivery.port.ts'
import { ResendMarketingDeliveryProvider } from './delivery/resend-marketing-delivery.provider.ts'
import { MarketingDeliveryWebhookService } from './delivery/marketing-webhook.service.ts'

export class MarketingSuppressionService {
  constructor(
    _tenantDb?: TenantPrismaClient,
    private readonly provider: MarketingDeliveryProviderPort = new ResendMarketingDeliveryProvider(),
  ) {
    void _tenantDb
  }

  private hashDestination(destination: string): string {
    return crypto.createHash('sha256').update(destination.trim().toLowerCase()).digest('hex')
  }

  async getSuppressions(
    ctx: TenantContext,
    options?: { channel?: 'EMAIL' | 'SMS' | 'PHONE' | 'ZALO'; page?: number; limit?: number },
  ) {
    assertCanReadMarketing(ctx)
    const page = Math.max(1, options?.page ?? 1)
    const limit = Math.min(100, Math.max(1, options?.limit ?? 50))
    const skip = (page - 1) * limit

    const where: Prisma.MarketingSuppressionWhereInput = {
      organizationId: ctx.organizationId,
    }
    if (options?.channel) {
      where.channel = options.channel
    }

    const [total, items] = await Promise.all([
      withTenantContext(ctx.organizationId, (db) => db.marketingSuppression.count({ where })),
      withTenantContext(ctx.organizationId, (db) => db.marketingSuppression.findMany({
        where,
        orderBy: { effectiveFrom: 'desc' },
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

  async createSuppression(ctx: TenantContext, dto: CreateSuppressionDTO): Promise<MarketingSuppression> {
    assertCanWriteMarketing(ctx)
    const parsed = CreateSuppressionSchema.parse(dto)
    const hash = this.hashDestination(parsed.destination)

    const suppression = await withTenantContext(ctx.organizationId, (db) => db.marketingSuppression.upsert({
      where: {
        organizationId_channel_normalizedDestinationHash: {
          organizationId: ctx.organizationId,
          channel: parsed.channel,
          normalizedDestinationHash: hash,
        },
      },
      update: {
        reason: parsed.reason,
        destination: parsed.destination,
        effectiveFrom: new Date(),
      },
      create: {
        organizationId: ctx.organizationId,
        channel: parsed.channel,
        normalizedDestinationHash: hash,
        destination: parsed.destination,
        reason: parsed.reason,
        effectiveFrom: new Date(),
      },
    }))
    return suppression
  }

  async handleDeliveryWebhook(organizationId: string, rawBody: string, signature: string, timestamp: string, eventId = '') {
    return new MarketingDeliveryWebhookService(this.provider).handle(rawBody, { id: eventId, signature, timestamp }, organizationId)
  }
}
