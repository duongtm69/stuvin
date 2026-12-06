import {
  withTenantContext,
  type TenantPrismaClient,
  type Prisma,
  type AutomationEnrollment,
  type MarketingChannel,
} from '@stuvin/db'
import crypto from 'node:crypto'
import {
  type TenantContext,
  type IngestEventDTO,
  IngestEventSchema,
  RecursionDetectedError,
} from './types.ts'
import { assertCanReadAutomation } from '../policies.ts'
import { AutomationExecutionService } from './automation-execution.service.ts'

export class AutomationTriggerService {
  private executionService: AutomationExecutionService

  constructor(
    _tenantDb?: TenantPrismaClient,
    executionService?: AutomationExecutionService,
  ) {
    void _tenantDb
    this.executionService = executionService ?? new AutomationExecutionService()
  }

  private async acquireAdvisoryLock(tx: Prisma.TransactionClient, keyStr: string): Promise<void> {
    const hash = crypto.createHash('sha256').update(keyStr).digest()
    const lockKey = hash.readBigInt64BE(0)
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`
  }

  /**
   * Evaluates entry filter definition against the subject.
   */
  private async evaluateEntryFilter(
    tx: Prisma.TransactionClient,
    organizationId: string,
    subjectType: 'LEAD' | 'CUSTOMER',
    subjectId: string,
    filterDef: Record<string, unknown> | null,
  ): Promise<boolean> {
    if (!filterDef || Object.keys(filterDef).length === 0) {
      return true
    }

    if (subjectType === 'LEAD') {
      const lead = await tx.lead.findFirst({
        where: { id: subjectId, organizationId, deletedAt: null },
      })
      if (!lead) return false

      const lifecycleStatus = filterDef.lifecycleStatus as string[] | undefined
      if (lifecycleStatus && lifecycleStatus.length > 0) {
        if (!lifecycleStatus.includes(lead.lifecycleStatus)) return false
      }
      const pipelineStageIds = filterDef.pipelineStageIds as string[] | undefined
      if (pipelineStageIds && pipelineStageIds.length > 0) {
        if (!lead.pipelineStageId || !pipelineStageIds.includes(lead.pipelineStageId)) return false
      }
      const sources = filterDef.sources as string[] | undefined
      if (sources && sources.length > 0) {
        if (!lead.source || !sources.includes(lead.source)) return false
      }
      if (filterDef.createdAfter && typeof filterDef.createdAfter === 'string' && new Date(lead.createdAt) < new Date(filterDef.createdAfter)) {
        return false
      }
      if (filterDef.createdBefore && typeof filterDef.createdBefore === 'string' && new Date(lead.createdAt) > new Date(filterDef.createdBefore)) {
        return false
      }
      if (filterDef.hasConsentChannel && typeof filterDef.hasConsentChannel === 'string') {
        const latestConsent = await tx.marketingConsentRecord.findFirst({
          where: {
            organizationId,
            subjectType: 'LEAD',
            subjectId: lead.id,
            channel: filterDef.hasConsentChannel as MarketingChannel,
          },
          orderBy: { occurredAt: 'desc' },
        })
        if (latestConsent?.status !== 'GRANTED') return false
      }
    } else {
      const cust = await tx.customerProfile.findFirst({
        where: { id: subjectId, organizationId, deletedAt: null, status: 'ACTIVE' },
        include: { tagAssignments: { select: { tagId: true } } },
      })
      if (!cust) return false

      const tags = filterDef.tags as string[] | undefined
      if (tags && tags.length > 0) {
        const assignedTagIds = cust.tagAssignments.map((t) => t.tagId)
        const hasTag = tags.some((t: string) => assignedTagIds.includes(t))
        if (!hasTag) return false
      }
      if (filterDef.createdAfter && typeof filterDef.createdAfter === 'string' && new Date(cust.createdAt) < new Date(filterDef.createdAfter)) {
        return false
      }
      if (filterDef.createdBefore && typeof filterDef.createdBefore === 'string' && new Date(cust.createdAt) > new Date(filterDef.createdBefore)) {
        return false
      }
      if (filterDef.hasConsentChannel && typeof filterDef.hasConsentChannel === 'string') {
        const latestConsent = await tx.marketingConsentRecord.findFirst({
          where: {
            organizationId,
            subjectType: 'CUSTOMER',
            subjectId: cust.id,
            channel: filterDef.hasConsentChannel as MarketingChannel,
          },
          orderBy: { occurredAt: 'desc' },
        })
        if (latestConsent?.status !== 'GRANTED') return false
      }
    }

    return true
  }

  /**
   * Ingests a domain event, evaluates matching active journeys, and creates enrollments idempotently.
   */
  async ingestDomainEvent(
    ctx: TenantContext,
    dto: IngestEventDTO,
  ): Promise<AutomationEnrollment[]> {
    assertCanReadAutomation(ctx)
    const parsed = IngestEventSchema.parse(dto)

    // 1. Verify subject exists in tenant scope
    if (parsed.subjectType === 'LEAD') {
      const lead = await withTenantContext(ctx.organizationId, (db) => db.lead.findFirst({
        where: { id: parsed.subjectId, organizationId: ctx.organizationId, deletedAt: null },
      }))
      if (!lead) {
        return []
      }
    } else {
      const cust = await withTenantContext(ctx.organizationId, (db) => db.customerProfile.findFirst({
        where: { id: parsed.subjectId, organizationId: ctx.organizationId, deletedAt: null },
      }))
      if (!cust) {
        return []
      }
    }

    // 2. Find all active PUBLISHED journeys matching subjectType
    const journeys = await withTenantContext(ctx.organizationId, (db) => db.automationJourney.findMany({
      where: {
        organizationId: ctx.organizationId,
        subjectType: parsed.subjectType,
        status: 'PUBLISHED',
        activeVersionId: { not: null },
        deletedAt: null,
      },
      include: {
        versions: {
          where: { status: 'PUBLISHED' },
          orderBy: { versionNumber: 'desc' },
          take: 1,
        },
      },
    }))

    // Extract visited journey IDs and causation path
    const rawVisited: string[] = [
      ...(parsed.visitedJourneyIds ?? []),
      ...(parsed.causationPath ?? []),
      ...((parsed.payload?.visitedJourneyIds as string[] | undefined) ?? []),
      ...((parsed.payload?.causationPath as string[] | undefined) ?? []),
    ]
    const visitedJourneyIds: string[] = Array.from(new Set(rawVisited))

    // Failsafe for malformed / oversized causation chains
    const MAX_RECURSION_DEPTH = 10
    if (visitedJourneyIds.length > MAX_RECURSION_DEPTH) {
      throw new RecursionDetectedError(
        `Malformed/oversized causation chain rejected: depth ${visitedJourneyIds.length} exceeds limit ${MAX_RECURSION_DEPTH}`,
      )
    }

    const createdEnrollments: AutomationEnrollment[] = []

    for (const journey of journeys) {
      const activeVersion = journey.versions[0]
      if (!activeVersion) continue

      // Check trigger type
      const triggerDef = activeVersion.triggerDefinition as { type?: string; conditions?: Record<string, unknown> }
      if (triggerDef.type !== parsed.eventType) {
        continue
      }

      // Check conditions (e.g. stageId matching)
      if (triggerDef.conditions && Object.keys(triggerDef.conditions).length > 0) {
        let conditionMatched = true
        for (const [key, value] of Object.entries(triggerDef.conditions)) {
          if (parsed.payload[key] !== value) {
            conditionMatched = false
            break
          }
        }
        if (!conditionMatched) continue
      }

      // P0-1: Immediate self-trigger and cycle recursion rejection BEFORE creating any DB enrollment
      const originId = parsed.originJourneyId ?? (parsed.payload?.originJourneyId as string | undefined)
      if (originId && originId === journey.id) {
        throw new RecursionDetectedError(
          `Self-trigger recursion detected: event originated from journey ${journey.id}`,
        )
      }

      if (visitedJourneyIds.includes(journey.id)) {
        throw new RecursionDetectedError(
          `Cross-journey recursion cycle detected: journey ${journey.id} already visited in causation path [${visitedJourneyIds.join(' -> ')}]`,
        )
      }

      // Origin journey run check
      const originJourneyRunId = parsed.originJourneyRunId
      if (originJourneyRunId) {
        const originatingEnrollment = await withTenantContext(ctx.organizationId, (db) => db.automationEnrollment.findFirst({
          where: { id: originJourneyRunId, organizationId: ctx.organizationId },
        }))
        if (originatingEnrollment) {
          if (originatingEnrollment.journeyId === journey.id) {
            throw new RecursionDetectedError(
              `Self-trigger recursion detected: event originated from enrollment in journey ${journey.id}`,
            )
          }
          const originMeta = (originatingEnrollment.metadata as Record<string, unknown>) ?? {}
          const originVisited = (originMeta.visitedJourneyIds as string[] | undefined) ?? []
          if (originVisited.includes(journey.id)) {
            throw new RecursionDetectedError(
              `Cross-journey recursion cycle detected: journey ${journey.id} already in causation path of origin run`,
            )
          }
        }
      }

      // 3. Create enrollment inside transaction with advisory lock
      const enrollment = await withTenantContext(ctx.organizationId, async (tx: Prisma.TransactionClient) => {
        await this.acquireAdvisoryLock(
          tx,
          `org:${ctx.organizationId}:journey_version:${activeVersion.id}:event:${parsed.eventId}:subj:${parsed.subjectId}`,
        )

        // Check if enrollment already exists for this event + subject + version
        const existing = await tx.automationEnrollment.findUnique({
          where: {
            journeyVersionId_sourceEventId_subjectId: {
              journeyVersionId: activeVersion.id,
              sourceEventId: parsed.eventId,
              subjectId: parsed.subjectId,
            },
          },
        })
        if (existing) {
          return existing
        }

        // Evaluate entry filters
        const passedFilter = await this.evaluateEntryFilter(
          tx,
          ctx.organizationId,
          parsed.subjectType,
          parsed.subjectId,
          activeVersion.entryFilterDefinition as Record<string, unknown> | null,
        )
        if (!passedFilter) {
          return null
        }

        const updatedVisitedJourneyIds = [...visitedJourneyIds, journey.id]
        const enrollmentMetadata = {
          ...((parsed.payload as Record<string, unknown>) ?? {}),
          visitedJourneyIds: updatedVisitedJourneyIds,
          causationPath: updatedVisitedJourneyIds,
          originJourneyId: originId ?? journey.id,
        }

        // Create new enrollment
        const created = await tx.automationEnrollment.create({
          data: {
            organizationId: ctx.organizationId,
            journeyId: journey.id,
            journeyVersionId: activeVersion.id,
            subjectType: parsed.subjectType,
            subjectId: parsed.subjectId,
            sourceEventId: parsed.eventId,
            sourceEventType: parsed.eventType,
            status: 'ACTIVE',
            currentStepIndex: 0,
            correlationId: parsed.correlationId ?? parsed.eventId,
            causationId: parsed.causationId ?? parsed.eventId,
            originJourneyRunId: parsed.originJourneyRunId ?? null,
            metadata: enrollmentMetadata as Prisma.InputJsonValue,
          },
        })

        return created
      })

      if (enrollment) {
        if (enrollment.status === 'ACTIVE') {
          const executed = await this.executionService.executeEnrollmentStep(ctx, enrollment.id)
          createdEnrollments.push(executed)
        } else {
          createdEnrollments.push(enrollment)
        }
      }
    }

    return createdEnrollments
  }
}
