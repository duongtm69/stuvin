import { Queue, Worker, Job } from 'bullmq'
import { PrismaClient } from '@prisma/client'
import { AnalyticsService } from '@stuvin/analytics'

export const ANALYTICS_QUEUE_NAME = 'analytics-daily-snapshot'
export const ANALYTICS_CRON_JOB_ID = 'analytics-daily-snapshot-cron'
export const ANALYTICS_CRON_PATTERN = '0 1 * * *' // Run at 1 AM every day

export interface AnalyticsJobPayload {
  organizationId?: string
  targetDateStr?: string // ISO format date string, defaults to yesterday
}

export async function scheduleAnalyticsCron(queue: Queue<AnalyticsJobPayload>) {
  console.log(`[analytics-scheduler] Registering cron job "${ANALYTICS_CRON_JOB_ID}" (${ANALYTICS_CRON_PATTERN})...`)
  
  await queue.add(
    'compute-daily-snapshot',
    {},
    {
      jobId: ANALYTICS_CRON_JOB_ID,
      repeat: {
        pattern: ANALYTICS_CRON_PATTERN,
      },
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 5000,
      },
    },
  )
}

export async function processAnalyticsJob(
  job: Job<AnalyticsJobPayload>,
  prisma: PrismaClient,
): Promise<{ processed: number; errors: number }> {
  const { organizationId, targetDateStr } = job.data
  console.log(`[analytics-worker] Starting job ${job.id} (org: ${organizationId ?? 'ALL'})`)

  const analyticsService = new AnalyticsService()
  
  // Preserve calendar labels; the service applies offsets in each studio's timezone.
  const targetDate = targetDateStr && /^\d{4}-\d{2}-\d{2}$/.test(targetDateStr)
    ? targetDateStr : targetDateStr ? new Date(targetDateStr) : new Date()

  let processed = 0
  let errors = 0

  try {
    if (organizationId) {
      await analyticsService.computeDailySnapshot(organizationId, targetDate, targetDateStr ? 0 : -1)
      processed = 1
    } else {
      // Find all organizations that are not deleted
      const orgs = await prisma.organization.findMany({
        where: { deletedAt: null },
        select: { id: true }
      })
      
      for (const org of orgs) {
        try {
          await analyticsService.computeDailySnapshot(org.id, targetDate, targetDateStr ? 0 : -1)
          processed++
        } catch (e) {
          console.error(`[analytics-worker] Error computing snapshot for org ${org.id}:`, e)
          errors++
        }
      }
    }
  } catch (error) {
    console.error(`[analytics-worker] Fatal error in job ${job.id}:`, error)
    throw error
  }

  console.log(
    `[analytics-worker] Finished job ${job.id}: Processed=${processed}, Errors=${errors}`,
  )

  if (errors > 0) {
    throw new Error(`Analytics snapshot computation completed with ${errors} errors`)
  }

  return { processed, errors }
}

export function createAnalyticsWorker(
  prisma: PrismaClient,
  redisConnectionOptions: unknown,
) {
  return new Worker<AnalyticsJobPayload>(
    ANALYTICS_QUEUE_NAME,
    async (job) => {
      return processAnalyticsJob(job, prisma)
    },
    {
      connection: redisConnectionOptions as never,
      concurrency: 1, // Single worker thread to avoid DB overload
    },
  )
}
