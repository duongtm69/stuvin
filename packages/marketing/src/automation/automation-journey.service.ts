import {
  withTenantContext,
  type TenantPrismaClient,
  type Prisma,
  type AutomationJourney,
  type AutomationJourneyVersion,
  type JourneyStatus,
} from '@stuvin/db'
import crypto from 'node:crypto'
import {
  type TenantContext,
  type CreateJourneyDTO,
  type UpdateJourneyDTO,
  type SetStepsDTO,
  type PublishJourneyDTO,
  CreateJourneySchema,
  UpdateJourneySchema,
  SetStepsSchema,
  PublishJourneySchema,
  StepDefinitionListSchema,
  JourneyNotFoundError,
  JourneyImmutableError,
  InvalidJourneyStateError,
  InvalidStepError,
  AutomationConcurrencyError,
} from './types.ts'
import {
  assertCanReadAutomation,
  assertCanManageAutomation,
  assertCanPublishAutomation,
} from '../policies.ts'

export class AutomationJourneyService {
  constructor(_tenantDb?: TenantPrismaClient) {
    void _tenantDb
  }

  private hashDefinition(definition: unknown): string {
    return crypto.createHash('sha256').update(JSON.stringify(definition)).digest('hex')
  }

  private async acquireAdvisoryLock(tx: Prisma.TransactionClient, keyStr: string): Promise<void> {
    const hash = crypto.createHash('sha256').update(keyStr).digest()
    const lockKey = hash.readBigInt64BE(0)
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`
  }

  async getJourneys(
    ctx: TenantContext,
    options?: { status?: string; page?: number; limit?: number },
  ) {
    assertCanReadAutomation(ctx)
    const page = Math.max(1, options?.page ?? 1)
    const limit = Math.min(100, Math.max(1, options?.limit ?? 50))
    const skip = (page - 1) * limit

    const where: Prisma.AutomationJourneyWhereInput = {
      organizationId: ctx.organizationId,
      deletedAt: null,
    }
    if (options?.status) {
      where.status = options.status as JourneyStatus
    }

    const [total, items] = await Promise.all([
      withTenantContext(ctx.organizationId, (db) => db.automationJourney.count({ where })),
      withTenantContext(ctx.organizationId, (db) => db.automationJourney.findMany({
        where,
        include: {
          versions: {
            orderBy: { versionNumber: 'desc' },
            take: 5,
          },
          _count: {
            select: { enrollments: true },
          },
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

  async getJourneyById(
    ctx: TenantContext,
    id: string,
  ): Promise<AutomationJourney & { versions: AutomationJourneyVersion[] }> {
    assertCanReadAutomation(ctx)
    const journey = await withTenantContext(ctx.organizationId, (db) => db.automationJourney.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
      include: {
        versions: {
          orderBy: { versionNumber: 'desc' },
        },
      },
    }))
    if (!journey) {
      throw new JourneyNotFoundError(`Automation journey ${id} not found`)
    }
    return journey
  }

  async createJourney(ctx: TenantContext, dto: CreateJourneyDTO): Promise<AutomationJourney> {
    assertCanManageAutomation(ctx)
    const parsed = CreateJourneySchema.parse(dto)

    const steps = parsed.steps ?? []
    const entryFilter = parsed.entryFilterDefinition ?? null

    const journey = await withTenantContext(ctx.organizationId, async (tx: Prisma.TransactionClient) => {
      const created = await tx.automationJourney.create({
        data: {
          organizationId: ctx.organizationId,
          name: parsed.name,
          subjectType: parsed.subjectType,
          status: 'DRAFT',
          version: 1,
          createdBy: ctx.userId,
        },
      })

      const version = await tx.automationJourneyVersion.create({
        data: {
          organizationId: ctx.organizationId,
          journeyId: created.id,
          versionNumber: 1,
          triggerDefinition: parsed.triggerDefinition as Prisma.InputJsonValue,
          entryFilterDefinition: (entryFilter as Prisma.InputJsonValue) ?? undefined,
          stepDefinition: steps as Prisma.InputJsonValue,
          status: 'DRAFT',
        },
      })

      return await tx.automationJourney.update({
        where: { id: created.id },
        data: { activeVersionId: version.id },
        include: { versions: true },
      })
    })

    return journey
  }

  async updateJourney(
    ctx: TenantContext,
    id: string,
    dto: UpdateJourneyDTO,
  ): Promise<AutomationJourney> {
    assertCanManageAutomation(ctx)
    const parsed = UpdateJourneySchema.parse(dto)

    const existing = await this.getJourneyById(ctx, id)

    if (parsed.expectedVersion !== undefined && existing.version !== parsed.expectedVersion) {
      throw new AutomationConcurrencyError('Journey was concurrently modified')
    }

    // Find latest draft version to update trigger/filter
    const draftVersion = existing.versions.find((v) => v.status === 'DRAFT')

    return await withTenantContext(ctx.organizationId, async (tx: Prisma.TransactionClient) => {
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:journey:${id}`)

      if (draftVersion && (parsed.triggerDefinition || parsed.entryFilterDefinition !== undefined)) {
        await tx.automationJourneyVersion.update({
          where: { id: draftVersion.id },
          data: {
            triggerDefinition: (parsed.triggerDefinition as Prisma.InputJsonValue) ?? (draftVersion.triggerDefinition as Prisma.InputJsonValue),
            entryFilterDefinition: parsed.entryFilterDefinition !== undefined
              ? (parsed.entryFilterDefinition as Prisma.InputJsonValue)
              : (draftVersion.entryFilterDefinition as Prisma.InputJsonValue),
          },
        })
      }

      const updated = await tx.automationJourney.update({
        where: { id: existing.id },
        data: {
          name: parsed.name ?? existing.name,
          version: { increment: 1 },
          updatedBy: ctx.userId,
        },
        include: { versions: true },
      })

      return updated
    })
  }

  async setJourneySteps(ctx: TenantContext, id: string, dto: SetStepsDTO): Promise<AutomationJourneyVersion> {
    assertCanManageAutomation(ctx)
    const parsed = SetStepsSchema.parse(dto)

    const journey = await this.getJourneyById(ctx, id)

    if (parsed.expectedVersion !== undefined && journey.version !== parsed.expectedVersion) {
      throw new AutomationConcurrencyError('Journey was concurrently modified')
    }

    // Find current draft version or throw immutable error
    const draftVersion = journey.versions.find((v) => v.status === 'DRAFT')
    if (!draftVersion) {
      throw new JourneyImmutableError(
        'Cannot update steps on a published journey version. Create a new draft version first.',
      )
    }

    const updatedVersion = await withTenantContext(ctx.organizationId, async (tx: Prisma.TransactionClient) => {
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:journey:${id}`)

      const uv = await tx.automationJourneyVersion.update({
        where: { id: draftVersion.id },
        data: {
          stepDefinition: parsed.steps as Prisma.InputJsonValue,
        },
      })

      await tx.automationJourney.update({
        where: { id: journey.id },
        data: {
          version: { increment: 1 },
          updatedBy: ctx.userId,
        },
      })

      return uv
    })

    return updatedVersion
  }

  async createDraftVersion(ctx: TenantContext, id: string): Promise<AutomationJourneyVersion> {
    assertCanManageAutomation(ctx)
    const journey = await this.getJourneyById(ctx, id)

    const existingDraft = journey.versions.find((v) => v.status === 'DRAFT')
    if (existingDraft) {
      return existingDraft
    }

    const latestVersion = journey.versions[0]
    const nextVersionNumber = (latestVersion?.versionNumber ?? 0) + 1

    return await withTenantContext(ctx.organizationId, async (tx: Prisma.TransactionClient) => {
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:journey:${id}`)

      const newDraft = await tx.automationJourneyVersion.create({
        data: {
          organizationId: ctx.organizationId,
          journeyId: journey.id,
          versionNumber: nextVersionNumber,
          triggerDefinition: latestVersion?.triggerDefinition ?? {},
          entryFilterDefinition: (latestVersion?.entryFilterDefinition as Prisma.InputJsonValue) ?? undefined,
          stepDefinition: latestVersion?.stepDefinition ?? [],
          status: 'DRAFT',
        },
      })

      await tx.automationJourney.update({
        where: { id: journey.id },
        data: {
          version: { increment: 1 },
          updatedBy: ctx.userId,
        },
      })

      return newDraft
    })
  }

  async publishJourney(
    ctx: TenantContext,
    id: string,
    dto: PublishJourneyDTO = {},
  ): Promise<{ journey: AutomationJourney; version: AutomationJourneyVersion }> {
    assertCanPublishAutomation(ctx)
    const parsed = PublishJourneySchema.parse(dto)

    return await withTenantContext(ctx.organizationId, async (tx: Prisma.TransactionClient) => {
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:journey:${id}`)

      const journey = await tx.automationJourney.findFirst({
        where: { id, organizationId: ctx.organizationId, deletedAt: null },
        include: { versions: { orderBy: { versionNumber: 'desc' } } },
      })
      if (!journey) {
        throw new JourneyNotFoundError(`Journey ${id} not found`)
      }

      if (parsed.expectedVersion !== undefined && journey.version !== parsed.expectedVersion) {
        throw new AutomationConcurrencyError('Journey was concurrently modified')
      }

      const draftVersion = journey.versions.find((v) => v.status === 'DRAFT')
      if (!draftVersion) {
        throw new InvalidJourneyStateError('No DRAFT version found to publish')
      }

      // Validate steps
      const steps = draftVersion.stepDefinition as unknown[]
      try {
        StepDefinitionListSchema.parse(steps)
      } catch (err: unknown) {
        throw new InvalidStepError(
          `Journey steps validation failed: ${err instanceof Error ? err.message : String(err)}`,
        )
      }

      const checksum = this.hashDefinition({
        trigger: draftVersion.triggerDefinition,
        entryFilter: draftVersion.entryFilterDefinition,
        steps: draftVersion.stepDefinition,
      })

      // Retire previously published versions
      await tx.automationJourneyVersion.updateMany({
        where: {
          journeyId: journey.id,
          organizationId: ctx.organizationId,
          status: 'PUBLISHED',
        },
        data: {
          status: 'RETIRED',
        },
      })

      // Publish draft version
      const publishedVersion = await tx.automationJourneyVersion.update({
        where: { id: draftVersion.id },
        data: {
          status: 'PUBLISHED',
          publishedAt: new Date(),
          publishedBy: ctx.userId,
          checksum,
        },
      })

      // Update journey status to PUBLISHED
      const updatedJourney = await tx.automationJourney.update({
        where: { id: journey.id },
        data: {
          status: 'PUBLISHED',
          activeVersionId: publishedVersion.id,
          version: { increment: 1 },
          updatedBy: ctx.userId,
        },
      })

      return { journey: updatedJourney, version: publishedVersion }
    })
  }

  async pauseJourney(ctx: TenantContext, id: string): Promise<AutomationJourney> {
    assertCanManageAutomation(ctx)
    const journey = await this.getJourneyById(ctx, id)

    if (journey.status !== 'PUBLISHED') {
      throw new InvalidJourneyStateError(`Only PUBLISHED journeys can be paused. Current status: ${journey.status}`)
    }

    return await withTenantContext(ctx.organizationId, (db) => db.automationJourney.update({
      where: { id: journey.id },
      data: {
        status: 'PAUSED',
        version: { increment: 1 },
        updatedBy: ctx.userId,
      },
    }))
  }

  async resumeJourney(ctx: TenantContext, id: string): Promise<AutomationJourney> {
    assertCanManageAutomation(ctx)
    const journey = await this.getJourneyById(ctx, id)

    if (journey.status !== 'PAUSED') {
      throw new InvalidJourneyStateError(`Only PAUSED journeys can be resumed. Current status: ${journey.status}`)
    }

    return await withTenantContext(ctx.organizationId, (db) => db.automationJourney.update({
      where: { id: journey.id },
      data: {
        status: 'PUBLISHED',
        version: { increment: 1 },
        updatedBy: ctx.userId,
      },
    }))
  }

  async archiveJourney(ctx: TenantContext, id: string): Promise<AutomationJourney> {
    assertCanManageAutomation(ctx)
    const journey = await this.getJourneyById(ctx, id)

    return await withTenantContext(ctx.organizationId, (db) => db.automationJourney.update({
      where: { id: journey.id },
      data: {
        status: 'ARCHIVED',
        version: { increment: 1 },
        updatedBy: ctx.userId,
      },
    }))
  }
}
