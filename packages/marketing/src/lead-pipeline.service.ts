import { withTenantContext, type TenantPrismaClient, type Prisma, type LeadPipeline, type LeadPipelineStage } from '@stuvin/db'
import {
  type TenantContext,
  type CreatePipelineDTO,
  type UpdatePipelineDTO,
  type CreateStageDTO,
  type UpdateStageDTO,
  type ReorderStagesDTO,
  PipelineNotFoundError,
  StageNotFoundError,
  MarketingConcurrencyError,
  MarketingDomainError,
} from './types.ts'
import { assertCanReadMarketing, assertCanWriteMarketing } from './policies.ts'

export class LeadPipelineService {
  constructor(_tenantDb?: TenantPrismaClient) {
    void _tenantDb
  }

  private async acquireAdvisoryLock(tx: Prisma.TransactionClient, key: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`
  }

  /**
   * List all lead pipelines for the tenant.
   */
  async getPipelines(ctx: TenantContext): Promise<(LeadPipeline & { stages: LeadPipelineStage[] })[]> {
    assertCanReadMarketing(ctx)

    const pipelines = await withTenantContext(ctx.organizationId, (db) => db.leadPipeline.findMany({
      where: {
        organizationId: ctx.organizationId,
        deletedAt: null,
      },
      include: {
        stages: {
          where: { deletedAt: null },
          orderBy: { position: 'asc' },
        },
      },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    }))

    return pipelines
  }

  /**
   * Get single pipeline by ID with its stages.
   */
  async getPipelineById(
    ctx: TenantContext,
    pipelineId: string,
  ): Promise<LeadPipeline & { stages: LeadPipelineStage[] }> {
    assertCanReadMarketing(ctx)

    const pipeline = await withTenantContext(ctx.organizationId, (db) => db.leadPipeline.findFirst({
      where: {
        id: pipelineId,
        organizationId: ctx.organizationId,
        deletedAt: null,
      },
      include: {
        stages: {
          where: { deletedAt: null },
          orderBy: { position: 'asc' },
        },
      },
    }))

    if (!pipeline) {
      throw new PipelineNotFoundError('Pipeline not found')
    }

    return pipeline
  }

  /**
   * Get or automatically create the default sales pipeline for an organization.
   */
  async getOrCreateDefaultPipeline(
    ctx: TenantContext,
  ): Promise<LeadPipeline & { stages: LeadPipelineStage[] }> {
    assertCanReadMarketing(ctx)

    let defaultPipe = await withTenantContext(ctx.organizationId, (db) => db.leadPipeline.findFirst({
      where: {
        organizationId: ctx.organizationId,
        isDefault: true,
        deletedAt: null,
      },
      include: {
        stages: {
          where: { deletedAt: null },
          orderBy: { position: 'asc' },
        },
      },
    }))

    if (defaultPipe) {
      return defaultPipe
    }

    // Try finding any active pipeline
    defaultPipe = await withTenantContext(ctx.organizationId, (db) => db.leadPipeline.findFirst({
      where: {
        organizationId: ctx.organizationId,
        deletedAt: null,
      },
      include: {
        stages: {
          where: { deletedAt: null },
          orderBy: { position: 'asc' },
        },
      },
    }))

    if (defaultPipe) {
      return defaultPipe
    }

    // Auto-create default pipeline with standard 5 stages
    return await this.createPipeline(ctx, {
      name: 'Default Sales Pipeline',
      isDefault: true,
    })
  }

  /**
   * Create a new sales pipeline with standard initial stages.
   */
  async createPipeline(
    ctx: TenantContext,
    dto: CreatePipelineDTO,
  ): Promise<LeadPipeline & { stages: LeadPipelineStage[] }> {
    assertCanWriteMarketing(ctx)

    return await withTenantContext(ctx.organizationId, async (tx) => {
      // If marking as default, unset existing default
      if (dto.isDefault) {
        await tx.leadPipeline.updateMany({
          where: { organizationId: ctx.organizationId, isDefault: true },
          data: { isDefault: false },
        })
      }

      const pipeline = await tx.leadPipeline.create({
        data: {
          organizationId: ctx.organizationId,
          name: dto.name.trim(),
          isDefault: dto.isDefault ?? false,
          status: 'ACTIVE',
          stages: {
            create: [
              { name: 'New Lead', position: 1, terminalType: 'NONE' },
              { name: 'Contacted', position: 2, terminalType: 'NONE' },
              { name: 'Trial / Assessment', position: 3, terminalType: 'NONE' },
              { name: 'Won / Converted', position: 4, terminalType: 'WON' },
              { name: 'Lost', position: 5, terminalType: 'LOST' },
            ],
          },
        },
        include: {
          stages: {
            where: { deletedAt: null },
            orderBy: { position: 'asc' },
          },
        },
      })

      return pipeline
    })
  }

  /**
   * Update pipeline details with OCC version check.
   */
  async updatePipeline(
    ctx: TenantContext,
    pipelineId: string,
    dto: UpdatePipelineDTO,
  ): Promise<LeadPipeline & { stages: LeadPipelineStage[] }> {
    assertCanWriteMarketing(ctx)

    return await withTenantContext(ctx.organizationId, async (tx) => {
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:pipeline:${pipelineId}`)

      const pipeline = await tx.leadPipeline.findFirst({
        where: { id: pipelineId, organizationId: ctx.organizationId, deletedAt: null },
      })

      if (!pipeline) {
        throw new PipelineNotFoundError('Pipeline not found')
      }

      if (dto.expectedVersion !== undefined && pipeline.version !== dto.expectedVersion) {
        throw new MarketingConcurrencyError('Pipeline has been modified concurrently')
      }

      if (dto.isDefault) {
        await tx.leadPipeline.updateMany({
          where: { organizationId: ctx.organizationId, isDefault: true, id: { not: pipelineId } },
          data: { isDefault: false },
        })
      }

      const updateData: Prisma.LeadPipelineUpdateInput = {
        version: { increment: 1 },
      }
      if (dto.name !== undefined) updateData.name = dto.name.trim()
      if (dto.status !== undefined) updateData.status = dto.status
      if (dto.isDefault !== undefined) updateData.isDefault = dto.isDefault

      const updated = await tx.leadPipeline.update({
        where: { id: pipelineId },
        data: updateData,
        include: {
          stages: {
            where: { deletedAt: null },
            orderBy: { position: 'asc' },
          },
        },
      })

      return updated
    })
  }

  /**
   * Create a new custom stage in a pipeline.
   */
  async createStage(ctx: TenantContext, dto: CreateStageDTO): Promise<LeadPipelineStage> {
    assertCanWriteMarketing(ctx)

    return await withTenantContext(ctx.organizationId, async (tx) => {
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:pipeline:${dto.pipelineId}`)

      const pipeline = await tx.leadPipeline.findFirst({
        where: { id: dto.pipelineId, organizationId: ctx.organizationId, deletedAt: null },
      })

      if (!pipeline) {
        throw new PipelineNotFoundError('Pipeline not found')
      }

      // Determine position
      let position = dto.position
      if (!position) {
        const lastStage = await tx.leadPipelineStage.findFirst({
          where: { pipelineId: dto.pipelineId, organizationId: ctx.organizationId, deletedAt: null },
          orderBy: { position: 'desc' },
        })
        position = (lastStage?.position ?? 0) + 1
      }

      const stage = await tx.leadPipelineStage.create({
        data: {
          organizationId: ctx.organizationId,
          pipelineId: dto.pipelineId,
          name: dto.name.trim(),
          position,
          terminalType: dto.terminalType ?? 'NONE',
        },
      })

      // Increment pipeline version
      await tx.leadPipeline.update({
        where: { id: dto.pipelineId },
        data: { version: { increment: 1 } },
      })

      return stage
    })
  }

  /**
   * Update or archive a stage with OCC protection.
   */
  async updateStage(
    ctx: TenantContext,
    stageId: string,
    dto: UpdateStageDTO,
  ): Promise<LeadPipelineStage> {
    assertCanWriteMarketing(ctx)

    return await withTenantContext(ctx.organizationId, async (tx) => {
      const stage = await tx.leadPipelineStage.findFirst({
        where: { id: stageId, organizationId: ctx.organizationId, deletedAt: null },
      })

      if (!stage) {
        throw new StageNotFoundError('Stage not found')
      }

      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:pipeline:${stage.pipelineId}`)

      if (dto.expectedVersion !== undefined && stage.version !== dto.expectedVersion) {
        throw new MarketingConcurrencyError('Stage has been modified concurrently')
      }

      const updateData: Prisma.LeadPipelineStageUpdateInput = {
        version: { increment: 1 },
      }
      if (dto.name !== undefined) updateData.name = dto.name.trim()
      if (dto.position !== undefined) updateData.position = dto.position
      if (dto.terminalType !== undefined) updateData.terminalType = dto.terminalType
      const isArchived = dto.isArchived !== undefined ? dto.isArchived : dto.archived
      if (isArchived !== undefined) {
        updateData.archivedAt = isArchived ? new Date() : null
      }

      const updated = await tx.leadPipelineStage.update({
        where: { id: stageId },
        data: updateData,
      })

      return updated
    })
  }

  /**
   * Reorder stages deterministically and atomically with advisory lock.
   */
  async reorderStages(
    ctx: TenantContext,
    dto: ReorderStagesDTO,
  ): Promise<LeadPipelineStage[]> {
    assertCanWriteMarketing(ctx)

    return await withTenantContext(ctx.organizationId, async (tx) => {
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:pipeline:${dto.pipelineId}`)

      const pipeline = await tx.leadPipeline.findFirst({
        where: { id: dto.pipelineId, organizationId: ctx.organizationId, deletedAt: null },
        include: {
          stages: {
            where: { deletedAt: null },
          },
        },
      })

      if (!pipeline) {
        throw new PipelineNotFoundError('Pipeline not found')
      }

      if (
        dto.expectedPipelineVersion !== undefined &&
        pipeline.version !== dto.expectedPipelineVersion
      ) {
        throw new MarketingConcurrencyError('Pipeline has been modified concurrently')
      }

      const existingStageIds = new Set(pipeline.stages.map((s) => s.id))
      for (const id of dto.stageIds) {
        if (!existingStageIds.has(id)) {
          throw new MarketingDomainError(
            `Stage ${id} does not belong to pipeline ${dto.pipelineId}`,
            'INVALID_STAGE',
            400,
          )
        }
      }

      // Update positions sequentially
      const updatedStages: LeadPipelineStage[] = []
      let pos = 1
      for (const id of dto.stageIds) {
        const updated = await tx.leadPipelineStage.update({
          where: { id },
          data: {
            position: pos++,
            version: { increment: 1 },
          },
        })
        updatedStages.push(updated)
      }

      // Increment pipeline version
      await tx.leadPipeline.update({
        where: { id: dto.pipelineId },
        data: { version: { increment: 1 } },
      })

      return updatedStages
    })
  }
}
