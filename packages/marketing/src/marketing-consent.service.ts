import { createHash } from 'node:crypto'
import {
  withTenantContext,
  type TenantPrismaClient,
  type Prisma,
  type MarketingConsentRecord,
  type MarketingChannel,
  type MarketingConsentStatus,
  type MarketingSubjectType,
} from '@stuvin/db'
import {
  type TenantContext,
  type RecordMarketingConsentDTO,
  ConsentDomainError,
  IdempotencyConflictError,
  LeadNotFoundError,
} from './types.ts'
import { assertCanReadMarketing, assertCanManageConsent } from './policies.ts'

export class MarketingConsentService {
  constructor(_tenantDb?: TenantPrismaClient) {
    void _tenantDb
  }

  private computePayloadHash(dto: {
    subjectType: MarketingSubjectType
    subjectId: string
    channel: MarketingChannel
    status: MarketingConsentStatus
    source: string
    policyVersion?: string | undefined
  }): string {
    const raw = JSON.stringify({
      subjectType: dto.subjectType,
      subjectId: dto.subjectId,
      channel: dto.channel,
      status: dto.status,
      source: dto.source,
      policyVersion: dto.policyVersion || '1.0',
    })
    return createHash('sha256').update(raw).digest('hex')
  }

  /**
   * Record an append-only marketing consent entry.
   */
  async recordConsent(
    ctx: TenantContext,
    dto: RecordMarketingConsentDTO,
  ): Promise<MarketingConsentRecord> {
    assertCanManageConsent(ctx)

    // Check Idempotency
    const idempotencyKey = dto.idempotencyKey
    if (idempotencyKey) {
      const existing = await withTenantContext(ctx.organizationId, (db) => db.marketingConsentRecord.findFirst({
        where: {
          organizationId: ctx.organizationId,
          idempotencyKey,
        },
      }))
      if (existing) {
        // Verify payload consistency
        const expectedHash = this.computePayloadHash(dto)
        const existingHash = this.computePayloadHash({
          subjectType: existing.subjectType,
          subjectId: existing.subjectId,
          channel: existing.channel,
          status: existing.status,
          source: existing.source,
          policyVersion: existing.policyVersion,
        })
        if (expectedHash !== existingHash) {
          throw new IdempotencyConflictError('Idempotency conflict for consent recording')
        }
        return existing
      }
    }

    return await withTenantContext(ctx.organizationId, async (tx) => {
      // Validate subject existence in tenant
      if (dto.subjectType === 'LEAD') {
        const lead = await tx.lead.findFirst({
          where: { id: dto.subjectId, organizationId: ctx.organizationId, deletedAt: null },
        })
        if (!lead) {
          throw new LeadNotFoundError('Lead not found')
        }
      } else if (dto.subjectType === 'CUSTOMER') {
        const customer = await tx.customerProfile.findFirst({
          where: { id: dto.subjectId, organizationId: ctx.organizationId, deletedAt: null },
        })
        if (!customer) {
          throw new ConsentDomainError('Customer profile not found')
        }
      }

      // Create append-only consent record
      const record = await tx.marketingConsentRecord.create({
        data: {
          organizationId: ctx.organizationId,
          subjectType: dto.subjectType,
          subjectId: dto.subjectId,
          channel: dto.channel,
          status: dto.status,
          source: dto.source,
          policyVersion: dto.policyVersion || '1.0',
          evidence: (dto.evidence || {}) as Prisma.InputJsonObject,
          idempotencyKey: dto.idempotencyKey || null,
        },
      })

      // If subject is Lead, append CONSENT_CHANGED Activity
      if (dto.subjectType === 'LEAD') {
        await tx.leadActivity.create({
          data: {
            organizationId: ctx.organizationId,
            leadId: dto.subjectId,
            type: 'CONSENT_CHANGED',
            actorId: ctx.userId,
            payload: {
              channel: dto.channel,
              status: dto.status,
              source: dto.source,
              policyVersion: dto.policyVersion || '1.0',
            },
          },
        })
      }

      return record
    })
  }

  /**
   * Get full append-only consent history for a subject.
   */
  async getConsentHistory(
    ctx: TenantContext,
    subjectType: MarketingSubjectType,
    subjectId: string,
  ): Promise<MarketingConsentRecord[]> {
    assertCanReadMarketing(ctx)

    // Verify subject in tenant
    if (subjectType === 'LEAD') {
      const lead = await withTenantContext(ctx.organizationId, (db) => db.lead.findFirst({
        where: { id: subjectId, organizationId: ctx.organizationId, deletedAt: null },
      }))
      if (!lead) {
        throw new LeadNotFoundError('Lead not found')
      }
    } else if (subjectType === 'CUSTOMER') {
      const customer = await withTenantContext(ctx.organizationId, (db) => db.customerProfile.findFirst({
        where: { id: subjectId, organizationId: ctx.organizationId, deletedAt: null },
      }))
      if (!customer) {
        throw new ConsentDomainError('Customer profile not found')
      }
    }

    return await withTenantContext(ctx.organizationId, (db) => db.marketingConsentRecord.findMany({
      where: {
        organizationId: ctx.organizationId,
        subjectType,
        subjectId,
      },
      orderBy: { occurredAt: 'desc' },
    }))
  }

  /**
   * Derive current effective consent per channel for a subject.
   * Derives from latest record per channel. Defaults to WITHDRAWN.
   */
  async getEffectiveConsent(
    ctx: TenantContext,
    subjectType: MarketingSubjectType,
    subjectId: string,
  ): Promise<Record<MarketingChannel, { status: MarketingConsentStatus; updatedAt: Date | null }>> {
    assertCanReadMarketing(ctx)

    const history = await this.getConsentHistory(ctx, subjectType, subjectId)

    const channels: MarketingChannel[] = ['EMAIL', 'SMS', 'PHONE', 'ZALO']
    const result: Record<MarketingChannel, { status: MarketingConsentStatus; updatedAt: Date | null }> = {
      EMAIL: { status: 'WITHDRAWN', updatedAt: null },
      SMS: { status: 'WITHDRAWN', updatedAt: null },
      PHONE: { status: 'WITHDRAWN', updatedAt: null },
      ZALO: { status: 'WITHDRAWN', updatedAt: null },
    }

    for (const ch of channels) {
      const latestRecord = history.find((r) => r.channel === ch)
      if (latestRecord) {
        result[ch] = {
          status: latestRecord.status,
          updatedAt: latestRecord.occurredAt,
        }
      }
    }

    return result
  }

  /**
   * Check if a subject is eligible for marketing communications on a specific channel.
   */
  async isEligibleForMarketing(
    ctx: TenantContext,
    subjectType: MarketingSubjectType,
    subjectId: string,
    channel: MarketingChannel,
  ): Promise<boolean> {
    assertCanReadMarketing(ctx)

    const latest = await withTenantContext(ctx.organizationId, (db) => db.marketingConsentRecord.findFirst({
      where: {
        organizationId: ctx.organizationId,
        subjectType,
        subjectId,
        channel,
      },
      orderBy: { occurredAt: 'desc' },
    }))

    return latest?.status === 'GRANTED'
  }
}
