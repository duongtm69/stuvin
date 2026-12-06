import { createHash } from 'node:crypto'
import {
  withTenantContext,
  type TenantPrismaClient,
  type Prisma,
  type Lead,
  type LeadActivity,
  type LeadPipelineStage,
  type CustomerProfile,
  type LeadLifecycleStatus,
} from '@stuvin/db'
import {
  type TenantContext,
  type CreateLeadDTO,
  type UpdateLeadDTO,
  type TransitionLeadStageDTO,
  type AssignLeadDTO,
  type AddLeadActivityDTO,
  LeadNotFoundError,
  StageNotFoundError,
  MarketingConcurrencyError,
  InvalidStageTransitionError,
  LeadAlreadyConvertedError,
  IdempotencyConflictError,
  MarketingDomainError,
} from './types.ts'
import { assertCanReadMarketing, assertCanWriteMarketing } from './policies.ts'
import { LeadPipelineService } from './lead-pipeline.service.ts'

export class LeadService {
  private pipelineService: LeadPipelineService

  constructor(_tenantDb?: TenantPrismaClient) {
    void _tenantDb
    this.pipelineService = new LeadPipelineService(_tenantDb)
  }

  private async acquireAdvisoryLock(tx: Prisma.TransactionClient, key: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`
  }

  private computePayloadHash(payload: Record<string, unknown>): string {
    const raw = JSON.stringify(payload)
    return createHash('sha256').update(raw).digest('hex')
  }

  /**
   * Search / filter leads with pagination.
   */
  async getLeads(
    ctx: TenantContext,
    filters: {
      pipelineId?: string | undefined
      stageId?: string | undefined
      lifecycleStatus?: LeadLifecycleStatus | undefined
      assigneeStaffProfileId?: string | undefined
      search?: string | undefined
      page?: number | undefined
      limit?: number | undefined
    } = {},
  ): Promise<{
    items: (Lead & {
      pipelineStage: LeadPipelineStage
      convertedCustomerProfile: CustomerProfile | null
      _count: { activities: number }
    })[]
    total: number
    page: number
    limit: number
  }> {
    assertCanReadMarketing(ctx)

    const page = Math.max(1, filters.page || 1)
    const limit = Math.min(100, Math.max(1, filters.limit || 50))
    const skip = (page - 1) * limit

    const where: Prisma.LeadWhereInput = {
      organizationId: ctx.organizationId,
      deletedAt: null,
    }

    if (filters.stageId) {
      where.pipelineStageId = filters.stageId
    }

    if (filters.pipelineId) {
      where.pipelineStage = {
        pipelineId: filters.pipelineId,
      }
    }

    if (filters.lifecycleStatus) {
      where.lifecycleStatus = filters.lifecycleStatus
    }

    if (filters.assigneeStaffProfileId !== undefined) {
      where.assigneeStaffProfileId = filters.assigneeStaffProfileId
    }

    if (filters.search && filters.search.trim().length > 0) {
      const s = filters.search.trim()
      where.OR = [
        { displayName: { contains: s, mode: 'insensitive' } },
        { email: { contains: s, mode: 'insensitive' } },
        { phone: { contains: s, mode: 'insensitive' } },
      ]
    }

    const [items, total] = await Promise.all([
      withTenantContext(ctx.organizationId, (db) => db.lead.findMany({
        where,
        include: {
          pipelineStage: true,
          convertedCustomerProfile: true,
          _count: {
            select: { activities: true },
          },
        },
        orderBy: [{ updatedAt: 'desc' }],
        skip,
        take: limit,
      })),
      withTenantContext(ctx.organizationId, (db) => db.lead.count({ where })),
    ])

    return {
      items,
      total,
      page,
      limit,
    }
  }

  /**
   * Get single lead by ID with details, stage, and activities.
   */
  async getLeadById(
    ctx: TenantContext,
    leadId: string,
  ): Promise<
    Lead & {
      pipelineStage: LeadPipelineStage
      convertedCustomerProfile: CustomerProfile | null
      activities: LeadActivity[]
    }
  > {
    assertCanReadMarketing(ctx)

    const lead = await withTenantContext(ctx.organizationId, (db) => db.lead.findFirst({
      where: {
        id: leadId,
        organizationId: ctx.organizationId,
        deletedAt: null,
      },
      include: {
        pipelineStage: true,
        convertedCustomerProfile: true,
        activities: {
          orderBy: { occurredAt: 'desc' },
        },
      },
    }))

    if (!lead) {
      throw new LeadNotFoundError('Lead not found')
    }

    return lead
  }

  /**
   * Create a new Lead with optional stage assignment and initial note.
   */
  async createLead(
    ctx: TenantContext,
    dto: CreateLeadDTO,
  ): Promise<Lead & { pipelineStage: LeadPipelineStage }> {
    assertCanWriteMarketing(ctx)

    // Check Idempotency if key is provided
    const idempotencyKey = dto.idempotencyKey
    if (idempotencyKey) {
      const existingOutbox = await withTenantContext(ctx.organizationId, (db) => db.outboxEvent.findFirst({
        where: {
          organizationId: ctx.organizationId,
          idempotencyKey,
        },
      }))
      if (existingOutbox) {
        const payload = existingOutbox.payload as Record<string, unknown> | null
        const expectedHash = this.computePayloadHash(dto as Record<string, unknown>)
        if (payload?.payloadHash && payload.payloadHash !== expectedHash) {
          throw new IdempotencyConflictError('Idempotency conflict for lead creation')
        }
        return payload?.lead as Lead & { pipelineStage: LeadPipelineStage }
      }
    }

    return await withTenantContext(ctx.organizationId, async (tx) => {
      // 1. Resolve pipeline stage
      let stageId = dto.pipelineStageId
      if (!stageId) {
        const defaultPipeline = await this.pipelineService.getOrCreateDefaultPipeline(ctx)
        const firstStage = defaultPipeline.stages.find((s) => !s.archivedAt && s.terminalType === 'NONE')
        if (!firstStage) {
          throw new StageNotFoundError('No active stage available in default pipeline')
        }
        stageId = firstStage.id
      } else {
        const stage = await tx.leadPipelineStage.findFirst({
          where: { id: stageId, organizationId: ctx.organizationId, deletedAt: null },
        })
        if (!stage) {
          throw new StageNotFoundError('Pipeline stage not found')
        }
        if (stage.archivedAt) {
          throw new MarketingDomainError('Cannot assign lead to an archived stage', 'STAGE_ARCHIVED', 400)
        }
      }

      // 2. Create Lead
      const lead = await tx.lead.create({
        data: {
          organizationId: ctx.organizationId,
          source: dto.source || 'DIRECT',
          sourceKey: dto.sourceKey || null,
          displayName: dto.displayName.trim(),
          email: dto.email ? dto.email.trim().toLowerCase() : null,
          phone: dto.phone ? dto.phone.trim() : null,
          pipelineStageId: stageId,
          assigneeStaffProfileId: dto.assigneeStaffProfileId || null,
          lifecycleStatus: 'OPEN',
        },
        include: {
          pipelineStage: true,
        },
      })

      // 3. Append initial activity if note provided
      if (dto.initialNote && dto.initialNote.trim().length > 0) {
        await tx.leadActivity.create({
          data: {
            organizationId: ctx.organizationId,
            leadId: lead.id,
            type: 'NOTE',
            actorId: ctx.userId,
            payload: { content: dto.initialNote.trim(), isInitial: true },
          },
        })
      }

      // 4. Emit outbox event for idempotency replay
      if (dto.idempotencyKey) {
        const payloadHash = this.computePayloadHash(dto as Record<string, unknown>)
        await tx.outboxEvent.create({
          data: {
            organizationId: ctx.organizationId,
            eventType: 'marketing.lead_created',
            idempotencyKey: dto.idempotencyKey,
            payload: {
              lead,
              payloadHash,
            },
          },
        })
      }

      return lead
    })
  }

  /**
   * Update lead profile details with OCC protection.
   */
  async updateLead(
    ctx: TenantContext,
    leadId: string,
    dto: UpdateLeadDTO,
  ): Promise<Lead & { pipelineStage: LeadPipelineStage }> {
    assertCanWriteMarketing(ctx)

    return await withTenantContext(ctx.organizationId, async (tx) => {
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:lead:${leadId}`)

      const lead = await tx.lead.findFirst({
        where: { id: leadId, organizationId: ctx.organizationId, deletedAt: null },
      })

      if (!lead) {
        throw new LeadNotFoundError('Lead not found')
      }

      if (lead.lifecycleStatus === 'CONVERTED') {
        throw new LeadAlreadyConvertedError('Cannot modify a converted lead')
      }

      if (lead.version !== dto.expectedVersion) {
        throw new MarketingConcurrencyError('Lead has been modified concurrently')
      }

      const updateData: Prisma.LeadUpdateInput = {
        version: { increment: 1 },
      }
      if (dto.source !== undefined) updateData.source = dto.source
      if (dto.sourceKey !== undefined) updateData.sourceKey = dto.sourceKey
      if (dto.displayName !== undefined) updateData.displayName = dto.displayName.trim()
      if (dto.email !== undefined) updateData.email = dto.email ? dto.email.trim().toLowerCase() : null
      if (dto.phone !== undefined) updateData.phone = dto.phone ? dto.phone.trim() : null

      const updated = await tx.lead.update({
        where: { id: lead.id },
        data: updateData,
        include: {
          pipelineStage: true,
        },
      })

      return updated
    })
  }

  /**
   * Transition Lead Stage with OCC and automatic activity logging.
   */
  async transitionStage(
    ctx: TenantContext,
    leadId: string,
    dto: TransitionLeadStageDTO,
  ): Promise<Lead & { pipelineStage: LeadPipelineStage }> {
    assertCanWriteMarketing(ctx)

    return await withTenantContext(ctx.organizationId, async (tx) => {
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:lead:${leadId}`)

      const lead = await tx.lead.findFirst({
        where: { id: leadId, organizationId: ctx.organizationId, deletedAt: null },
        include: { pipelineStage: true },
      })

      if (!lead) {
        throw new LeadNotFoundError('Lead not found')
      }

      if (lead.lifecycleStatus === 'CONVERTED') {
        throw new LeadAlreadyConvertedError('Converted lead cannot be transitioned')
      }

      if (lead.version !== dto.expectedVersion) {
        throw new MarketingConcurrencyError('Lead has been modified concurrently')
      }

      // Check target stage
      const targetStage = await tx.leadPipelineStage.findFirst({
        where: { id: dto.stageId, organizationId: ctx.organizationId, deletedAt: null },
      })

      if (!targetStage) {
        throw new StageNotFoundError('Target pipeline stage not found')
      }

      if (targetStage.archivedAt) {
        throw new InvalidStageTransitionError('Cannot transition lead to an archived stage')
      }

      // Determine lifecycle status update
      let newLifecycleStatus: LeadLifecycleStatus = lead.lifecycleStatus
      if (targetStage.terminalType === 'LOST') {
        newLifecycleStatus = 'LOST'
      } else if (targetStage.terminalType === 'WON') {
        // WON stage does not automatically mark CONVERTED (conversion is an explicit action creating a CustomerProfile)
        newLifecycleStatus = 'OPEN'
      } else if (lead.lifecycleStatus === 'LOST') {
        // Reopen from lost
        newLifecycleStatus = 'OPEN'
      }

      const updated = await tx.lead.update({
        where: { id: lead.id },
        data: {
          pipelineStageId: targetStage.id,
          lifecycleStatus: newLifecycleStatus,
          version: { increment: 1 },
        },
        include: {
          pipelineStage: true,
        },
      })

      // Append STAGE_CHANGED Activity
      await tx.leadActivity.create({
        data: {
          organizationId: ctx.organizationId,
          leadId: lead.id,
          type: 'STAGE_CHANGED',
          actorId: ctx.userId,
          payload: {
            fromStageId: lead.pipelineStageId,
            fromStageName: lead.pipelineStage.name,
            toStageId: targetStage.id,
            toStageName: targetStage.name,
            reason: dto.reason || null,
          },
          idempotencyKey: dto.idempotencyKey || null,
        },
      })

      return updated
    })
  }

  /**
   * Assign or reassign lead to a staff profile.
   */
  async assignLead(
    ctx: TenantContext,
    leadId: string,
    dto: AssignLeadDTO,
  ): Promise<Lead & { pipelineStage: LeadPipelineStage }> {
    assertCanWriteMarketing(ctx)

    return await withTenantContext(ctx.organizationId, async (tx) => {
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:lead:${leadId}`)

      const lead = await tx.lead.findFirst({
        where: { id: leadId, organizationId: ctx.organizationId, deletedAt: null },
        include: { pipelineStage: true },
      })

      if (!lead) {
        throw new LeadNotFoundError('Lead not found')
      }

      if (lead.lifecycleStatus === 'CONVERTED') {
        throw new LeadAlreadyConvertedError('Converted lead cannot be reassigned')
      }

      if (lead.version !== dto.expectedVersion) {
        throw new MarketingConcurrencyError('Lead has been modified concurrently')
      }

      const previousAssignee = lead.assigneeStaffProfileId

      const updated = await tx.lead.update({
        where: { id: lead.id },
        data: {
          assigneeStaffProfileId: dto.assigneeStaffProfileId,
          version: { increment: 1 },
        },
        include: {
          pipelineStage: true,
        },
      })

      // Append ASSIGNEE_CHANGED Activity
      await tx.leadActivity.create({
        data: {
          organizationId: ctx.organizationId,
          leadId: lead.id,
          type: 'ASSIGNEE_CHANGED',
          actorId: ctx.userId,
          payload: {
            previousAssigneeStaffProfileId: previousAssignee,
            newAssigneeStaffProfileId: dto.assigneeStaffProfileId,
            reason: dto.reason || null,
          },
          idempotencyKey: dto.idempotencyKey || null,
        },
      })

      return updated
    })
  }

  /**
   * Append an activity (note, call, meeting, email) to a lead.
   */
  async addActivity(
    ctx: TenantContext,
    leadId: string,
    dto: AddLeadActivityDTO,
  ): Promise<LeadActivity> {
    assertCanWriteMarketing(ctx)

    // Check Idempotency if provided
    const idempotencyKey = dto.idempotencyKey
    if (idempotencyKey) {
      const existingActivity = await withTenantContext(ctx.organizationId, (db) => db.leadActivity.findFirst({
        where: {
          organizationId: ctx.organizationId,
          idempotencyKey,
        },
      }))
      if (existingActivity) {
        return existingActivity
      }
    }

    const lead = await withTenantContext(ctx.organizationId, (db) => db.lead.findFirst({
      where: { id: leadId, organizationId: ctx.organizationId, deletedAt: null },
    }))

    if (!lead) {
      throw new LeadNotFoundError('Lead not found')
    }

    const payloadHash = this.computePayloadHash(dto.payload)

    const activity = await withTenantContext(ctx.organizationId, (db) => db.leadActivity.create({
      data: {
        organizationId: ctx.organizationId,
        leadId: lead.id,
        type: dto.type,
        actorId: ctx.userId,
        payload: dto.payload as Prisma.InputJsonObject,
        idempotencyKey: dto.idempotencyKey || null,
        payloadHash,
      },
    }))

    return activity
  }

  /**
   * Get all activities for a lead (append-only timeline).
   */
  async getActivities(ctx: TenantContext, leadId: string): Promise<LeadActivity[]> {
    assertCanReadMarketing(ctx)

    const lead = await withTenantContext(ctx.organizationId, (db) => db.lead.findFirst({
      where: { id: leadId, organizationId: ctx.organizationId, deletedAt: null },
    }))

    if (!lead) {
      throw new LeadNotFoundError('Lead not found')
    }

    return await withTenantContext(ctx.organizationId, (db) => db.leadActivity.findMany({
      where: {
        leadId: lead.id,
        organizationId: ctx.organizationId,
      },
      orderBy: { occurredAt: 'desc' },
    }))
  }

  /**
   * Duplicate detection suggestions (read-only suggestions, never auto-merges).
   */
  async getDuplicateSuggestions(
    ctx: TenantContext,
    params: {
      email?: string | undefined
      phone?: string | undefined
      excludeLeadId?: string | undefined
    },
  ): Promise<{
    duplicateLeads: Lead[]
    duplicateCustomers: CustomerProfile[]
  }> {
    assertCanReadMarketing(ctx)

    const orConditions: Prisma.LeadWhereInput[] = []
    const customerOrConditions: Prisma.CustomerProfileWhereInput[] = []

    if (params.email && params.email.trim().length > 0) {
      const email = params.email.trim().toLowerCase()
      orConditions.push({ email })
      customerOrConditions.push({ email })
    }

    if (params.phone && params.phone.trim().length > 0) {
      const phone = params.phone.trim()
      orConditions.push({ phone })
      customerOrConditions.push({ phone })
    }

    if (orConditions.length === 0) {
      return { duplicateLeads: [], duplicateCustomers: [] }
    }

    const leadWhere: Prisma.LeadWhereInput = {
      organizationId: ctx.organizationId,
      deletedAt: null,
      OR: orConditions,
    }
    if (params.excludeLeadId) {
      leadWhere.id = { not: params.excludeLeadId }
    }

    const [duplicateLeads, duplicateCustomers] = await Promise.all([
      withTenantContext(ctx.organizationId, (db) => db.lead.findMany({
        where: leadWhere,
      })),
      withTenantContext(ctx.organizationId, (db) => db.customerProfile.findMany({
        where: {
          organizationId: ctx.organizationId,
          deletedAt: null,
          OR: customerOrConditions,
        },
      })),
    ])

    return {
      duplicateLeads,
      duplicateCustomers,
    }
  }
}
