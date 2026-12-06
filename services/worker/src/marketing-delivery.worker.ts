import { Queue, Worker, type ConnectionOptions } from 'bullmq'
import { platformPrisma, withTenantContext, Prisma, type PrismaClient } from '@stuvin/db'
import { AutomationExecutionService, CampaignExecutionService, ResendMarketingDeliveryProvider, marketingAutomationOutboxDueWhere, type MarketingDeliveryProviderPort } from '@stuvin/marketing'
import { QUEUE_NAMES, QUEUE_SPECIFICATIONS, CRON_JOB_IDS, CRON_PATTERNS } from './queue-registry'

export interface MarketingDeliveryPayload { organizationId?: string; batchSize?: number }

export async function processMarketingDeliveryJob(payload: MarketingDeliveryPayload = {}, options: {
  db?: PrismaClient; provider?: MarketingDeliveryProviderPort
} = {}) {
  const db = options.db ?? platformPrisma, limit = payload.batchSize ?? 20
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Marketing batch size must be from 1 to 100')
  const now = new Date()
  // Global lookup obtains only tenant and entity IDs; each service rechecks under tenant RLS.
  const campaignWhere: Prisma.MarketingCampaignWhereInput = {
    ...(payload.organizationId ? { organizationId: payload.organizationId } : {}), deletedAt: null,
    OR: [
      { status: { in: ['SCHEDULED', 'SENDING'] }, OR: [{ scheduleAt: null }, { scheduleAt: { lte: now } }] },
      { recipients: { some: { status: 'PROCESSING', OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] } } },
      { status: 'NEEDS_RECONCILIATION', recipients: { some: { status: { in: ['PENDING', 'QUEUED'] } } } },
    ],
  }
  const [campaigns, outboxes, scheduled] = await Promise.all([
    db.marketingCampaign.findMany({ where: campaignWhere, select: { organizationId: true, id: true }, orderBy: { updatedAt: 'asc' }, take: limit }),
    db.outboxEvent.findMany({ where: { ...marketingAutomationOutboxDueWhere(now), ...(payload.organizationId ? { organizationId: payload.organizationId } : {}) }, select: { id: true, organizationId: true }, orderBy: { updatedAt: 'asc' }, take: limit }),
    db.automationStepExecution.findMany({ where: { ...(payload.organizationId ? { organizationId: payload.organizationId } : {}), status: 'SCHEDULED', scheduledFor: { lte: now }, enrollment: { status: 'WAITING', journey: { status: 'PUBLISHED', deletedAt: null } } }, select: { enrollmentId: true, organizationId: true }, orderBy: { scheduledFor: 'asc' }, take: limit }),
  ])
  const provider = options.provider ?? new ResendMarketingDeliveryProvider()
  let processed = 0, failures = 0
  const ctx = (organizationId: string) => ({ organizationId, userId: 'system:marketing-delivery', permissions: ['marketing.send', 'marketing.read', 'automation.execute'] })
  for (const campaign of campaigns) {
    try { const result = await new CampaignExecutionService(undefined, provider).executeCampaignDispatch(ctx(campaign.organizationId), campaign.id, limit); processed += result.totalProcessed }
    catch { failures++ }
  }
  const execution = new AutomationExecutionService(undefined, provider)
  for (const outbox of outboxes) {
    try { if (await execution.dispatchOutboxEvent(ctx(outbox.organizationId), outbox.id)) processed++ }
    catch { failures++ }
  }
  // Select the current runnable step before applying LIMIT. An older failed/running enrollment
  // must not occupy the entire sweep budget and starve newly eligible work.
  // This privileged query returns IDs only; every action below is rechecked through tenant RLS.
  const active = await db.$queryRaw<Array<{ id: string; organizationId: string }>>(Prisma.sql`
    SELECT e.id, e."organizationId"
    FROM automation_enrollments e
    JOIN automation_journeys j ON j.id=e."journeyId" AND j."organizationId"=e."organizationId"
    LEFT JOIN automation_step_executions s ON s."enrollmentId"=e.id
      AND s."organizationId"=e."organizationId" AND s."stepIndex"=e."currentStepIndex"
    WHERE e.status='ACTIVE' AND j.status='PUBLISHED' AND j."deletedAt" IS NULL
      AND (s.id IS NULL OR s.status IN ('PENDING','SUCCEEDED','SKIPPED'))
      ${payload.organizationId ? Prisma.sql`AND e."organizationId"=${payload.organizationId}` : Prisma.empty}
    ORDER BY e."updatedAt" ASC, e.id ASC LIMIT ${limit}
  `)
  const enrollments = new Map([...scheduled.map(row => ({ organizationId: row.organizationId, id: row.enrollmentId })), ...active].map(row => [`${row.organizationId}:${row.id}`, row]))
  for (const enrollment of enrollments.values()) {
    try {
      const runnable = await withTenantContext(enrollment.organizationId, async tx => {
        const row = await tx.automationEnrollment.findFirst({ where: { id: enrollment.id, organizationId: enrollment.organizationId, status: { in: ['ACTIVE', 'WAITING'] } } })
        if (!row) return false
        const step = await tx.automationStepExecution.findUnique({ where: { enrollmentId_stepIndex: { enrollmentId: row.id, stepIndex: row.currentStepIndex } } })
        if (step && (step.status === 'FAILED' || step.status === 'RUNNING' || step.status === 'CANCELLED' || (step.scheduledFor && step.scheduledFor > now))) return false
        return true
      })
      if (runnable) { await execution.executeEnrollmentStep(ctx(enrollment.organizationId), enrollment.id); processed++ }
    } catch { failures++ }
  }
  if (failures) throw new Error(`Marketing delivery sweep failed for ${failures} items`)
  return { scanned: campaigns.length + outboxes.length + enrollments.size, processed }
}

export function createMarketingDeliveryWorker(db: PrismaClient, connection: ConnectionOptions, prefix?: string, provider?: MarketingDeliveryProviderPort) {
  const spec = QUEUE_SPECIFICATIONS[QUEUE_NAMES.MARKETING_DELIVERY]
  return new Worker<MarketingDeliveryPayload>(QUEUE_NAMES.MARKETING_DELIVERY, async job => {
    const startedAt = Date.now()
    const record = async (status: 'OK' | 'FAILED', processed: number) => {
      const now = new Date(), observation = { lastRunAt: now, nextExpectedRunAt: new Date(now.getTime() + 30_000), durationMs: Date.now() - startedAt, status, lastError: status === 'FAILED' ? 'Marketing delivery execution failed' : null, ...(status === 'OK' ? { lastSuccessAt: now } : {}) }
      await db.platformScheduledJob.upsert({ where: { key: CRON_JOB_IDS.MARKETING_DELIVERY }, create: { key: CRON_JOB_IDS.MARKETING_DELIVERY, name: 'Gửi chiến dịch và automation Marketing', subsystem: 'MARKETING', schedule: CRON_PATTERNS.MARKETING_DELIVERY, ...observation, processedCount: processed, failureCount: status === 'FAILED' ? 1 : 0 }, update: { ...observation, processedCount: { increment: processed }, failureCount: { increment: status === 'FAILED' ? 1 : 0 } } })
    }
    try { const result = await processMarketingDeliveryJob(job.data, { db, ...(provider ? { provider } : {}) }); await record('OK', result.processed); return result }
    catch (error) { await record('FAILED', 0); throw error }
  }, { connection, concurrency: spec.concurrency, lockDuration: spec.lockDurationMs, ...(prefix ? { prefix } : {}) })
}

export async function scheduleMarketingDeliveryCron(queue: Queue) {
  const spec = QUEUE_SPECIFICATIONS[QUEUE_NAMES.MARKETING_DELIVERY]
  await queue.add(spec.jobName, {}, { jobId: CRON_JOB_IDS.MARKETING_DELIVERY, repeat: { pattern: CRON_PATTERNS.MARKETING_DELIVERY }, attempts: spec.maxAttempts, backoff: { type: spec.backoffType, delay: spec.backoffDelayMs }, removeOnComplete: true, removeOnFail: { age: 604800, count: 1000 } })
}
