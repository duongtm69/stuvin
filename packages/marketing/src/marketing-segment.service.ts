import {
  withTenantContext,
  type TenantPrismaClient,
  type Prisma,
  type Lead,
  type CustomerProfile,
  type MarketingSegment,
} from '@stuvin/db'
import {
  type TenantContext,
  type CreateSegmentDTO,
  type UpdateSegmentDTO,
  CreateSegmentSchema,
  UpdateSegmentSchema,
  LeadFilterDslSchema,
  CustomerFilterDslSchema,
  SegmentNotFoundError,
  MarketingConcurrencyError,
  InvalidFilterDslError,
} from './types.ts'
import { assertCanReadMarketing, assertCanWriteMarketing } from './policies.ts'

export interface ResolvedAudienceSubject {
  subjectType: 'LEAD' | 'CUSTOMER'
  subjectId: string
  displayName: string
  email: string | null
  phone: string | null
}

export class MarketingSegmentService {
  constructor(_tenantDb?: TenantPrismaClient) {
    void _tenantDb
  }

  async getSegments(
    ctx: TenantContext,
    options?: { status?: 'ACTIVE' | 'ARCHIVED'; page?: number; limit?: number },
  ) {
    assertCanReadMarketing(ctx)
    const page = Math.max(1, options?.page ?? 1)
    const limit = Math.min(100, Math.max(1, options?.limit ?? 50))
    const skip = (page - 1) * limit

    const where: Prisma.MarketingSegmentWhereInput = {
      organizationId: ctx.organizationId,
      deletedAt: null,
    }
    if (options?.status) {
      where.status = options.status
    }

    const [total, items] = await Promise.all([
      withTenantContext(ctx.organizationId, (db) => db.marketingSegment.count({ where })),
      withTenantContext(ctx.organizationId, (db) => db.marketingSegment.findMany({
        where,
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

  async getSegmentById(ctx: TenantContext, id: string): Promise<MarketingSegment> {
    assertCanReadMarketing(ctx)
    const segment = await withTenantContext(ctx.organizationId, (db) => db.marketingSegment.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
    }))
    if (!segment) {
      throw new SegmentNotFoundError(`Marketing segment ${id} not found`)
    }
    return segment
  }

  async createSegment(ctx: TenantContext, dto: CreateSegmentDTO): Promise<MarketingSegment> {
    assertCanWriteMarketing(ctx)
    const parsed = CreateSegmentSchema.parse(dto)

    // Validate typed filter DSL
    this.validateFilterDefinition(parsed.subjectType, parsed.filterDefinition)

    const segment = await withTenantContext(ctx.organizationId, (db) => db.marketingSegment.create({
      data: {
        organizationId: ctx.organizationId,
        name: parsed.name,
        subjectType: parsed.subjectType,
        filterDefinition: parsed.filterDefinition as Prisma.InputJsonValue,
        createdBy: ctx.userId,
        status: 'ACTIVE',
        version: 1,
      },
    }))
    return segment
  }

  async updateSegment(ctx: TenantContext, id: string, dto: UpdateSegmentDTO): Promise<MarketingSegment> {
    assertCanWriteMarketing(ctx)
    const parsed = UpdateSegmentSchema.parse(dto)

    const existing = await this.getSegmentById(ctx, id)

    if (parsed.expectedVersion !== undefined && existing.version !== parsed.expectedVersion) {
      throw new MarketingConcurrencyError('Segment has been modified concurrently')
    }

    if (parsed.filterDefinition) {
      this.validateFilterDefinition(existing.subjectType, parsed.filterDefinition)
    }

    const updated = await withTenantContext(ctx.organizationId, (db) => db.marketingSegment.update({
      where: { id: existing.id },
      data: {
        name: parsed.name ?? existing.name,
        filterDefinition: (parsed.filterDefinition as Prisma.InputJsonValue) ?? (existing.filterDefinition as Prisma.InputJsonValue),
        status: parsed.status ?? existing.status,
        version: { increment: 1 },
        updatedBy: ctx.userId,
      },
    }))
    return updated
  }

  async archiveSegment(ctx: TenantContext, id: string): Promise<MarketingSegment> {
    assertCanWriteMarketing(ctx)
    const existing = await this.getSegmentById(ctx, id)
    return await withTenantContext(ctx.organizationId, (db) => db.marketingSegment.update({
      where: { id: existing.id },
      data: {
        status: 'ARCHIVED',
        version: { increment: 1 },
        updatedBy: ctx.userId,
      },
    }))
  }

  validateFilterDefinition(
    subjectType: 'LEAD' | 'CUSTOMER',
    filterDefinition: Record<string, unknown>,
  ): void {
    try {
      if (subjectType === 'LEAD') {
        LeadFilterDslSchema.parse(filterDefinition)
      } else {
        CustomerFilterDslSchema.parse(filterDefinition)
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Validation failed'
      throw new InvalidFilterDslError(
        `Invalid filter definition for ${subjectType}: ${message}`,
      )
    }
  }

  /**
   * Resolves the subjects belonging to a segment definition.
   * Deterministically sorted by subjectId and deduplicated.
   */
  async resolveAudience(
    ctx: TenantContext,
    segmentId: string,
    options?: { page?: number; limit?: number },
  ): Promise<{ items: ResolvedAudienceSubject[]; total: number }> {
    assertCanReadMarketing(ctx)
    const segment = await this.getSegmentById(ctx, segmentId)
    const page = Math.max(1, options?.page ?? 1)
    const limit = Math.min(500, Math.max(1, options?.limit ?? 100))

    if (segment.subjectType === 'LEAD') {
      const filters = LeadFilterDslSchema.parse(segment.filterDefinition)
      const leadWhere: Prisma.LeadWhereInput = {
        organizationId: ctx.organizationId,
        deletedAt: null,
      }

      if (filters.lifecycleStatus && filters.lifecycleStatus.length > 0) {
        leadWhere.lifecycleStatus = { in: filters.lifecycleStatus }
      }
      if (filters.pipelineStageIds && filters.pipelineStageIds.length > 0) {
        leadWhere.pipelineStageId = { in: filters.pipelineStageIds }
      }
      if (filters.sources && filters.sources.length > 0) {
        leadWhere.source = { in: filters.sources }
      }
      if (filters.createdAfter || filters.createdBefore) {
        leadWhere.createdAt = {}
        if (filters.createdAfter) leadWhere.createdAt.gte = new Date(filters.createdAfter)
        if (filters.createdBefore) leadWhere.createdAt.lte = new Date(filters.createdBefore)
      }

      const rawLeads = await withTenantContext(ctx.organizationId, (db) => db.lead.findMany({
        where: leadWhere,
        orderBy: { id: 'asc' }, // Deterministic ordering
      }))

      // Consent channel filter check if specified
      let candidateLeads = rawLeads
      const hasConsentChannel = filters.hasConsentChannel
      if (hasConsentChannel) {
        const eligibleLeadIds = new Set<string>()
        for (const lead of rawLeads) {
          const latestConsent = await withTenantContext(ctx.organizationId, (db) => db.marketingConsentRecord.findFirst({
            where: {
              organizationId: ctx.organizationId,
              subjectType: 'LEAD',
              subjectId: lead.id,
              channel: hasConsentChannel,
            },
            orderBy: { occurredAt: 'desc' },
          }))
          if (latestConsent?.status === 'GRANTED') {
            eligibleLeadIds.add(lead.id)
          }
        }
        candidateLeads = rawLeads.filter((l: Lead) => eligibleLeadIds.has(l.id))
      }

      const total = candidateLeads.length
      const paginated = candidateLeads.slice((page - 1) * limit, page * limit)

      const items: ResolvedAudienceSubject[] = paginated.map((l: Lead) => ({
        subjectType: 'LEAD',
        subjectId: l.id,
        displayName: l.displayName,
        email: l.email,
        phone: l.phone,
      }))

      return { items, total }
    } else {
      // CUSTOMER Segment
      const filters = CustomerFilterDslSchema.parse(segment.filterDefinition)
      const custWhere: Prisma.CustomerProfileWhereInput = {
        organizationId: ctx.organizationId,
        deletedAt: null,
        status: 'ACTIVE',
      }

      if (filters.createdAfter || filters.createdBefore) {
        custWhere.createdAt = {}
        if (filters.createdAfter) custWhere.createdAt.gte = new Date(filters.createdAfter)
        if (filters.createdBefore) custWhere.createdAt.lte = new Date(filters.createdBefore)
      }

      const rawCustomers = await withTenantContext(ctx.organizationId, (db) => db.customerProfile.findMany({
        where: custWhere,
        orderBy: { id: 'asc' }, // Deterministic ordering
      }))

      let candidateCustomers = rawCustomers
      const hasConsentChannel = filters.hasConsentChannel
      if (hasConsentChannel) {
        const eligibleCustIds = new Set<string>()
        for (const c of rawCustomers) {
          const latestConsent = await withTenantContext(ctx.organizationId, (db) => db.marketingConsentRecord.findFirst({
            where: {
              organizationId: ctx.organizationId,
              subjectType: 'CUSTOMER',
              subjectId: c.id,
              channel: hasConsentChannel,
            },
            orderBy: { occurredAt: 'desc' },
          }))
          if (latestConsent?.status === 'GRANTED') {
            eligibleCustIds.add(c.id)
          }
        }
        candidateCustomers = rawCustomers.filter((c: CustomerProfile) => eligibleCustIds.has(c.id))
      }

      const total = candidateCustomers.length
      const paginated = candidateCustomers.slice((page - 1) * limit, page * limit)

      const items: ResolvedAudienceSubject[] = paginated.map((c: CustomerProfile) => ({
        subjectType: 'CUSTOMER',
        subjectId: c.id,
        displayName: c.fullName,
        email: c.email,
        phone: c.phone,
      }))

      return { items, total }
    }
  }
}
