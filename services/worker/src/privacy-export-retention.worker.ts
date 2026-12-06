import { Queue, Worker, type ConnectionOptions } from 'bullmq'
import { platformPrisma, type PrismaClient } from '@stuvin/db'
import { QUEUE_NAMES, QUEUE_SPECIFICATIONS, CRON_JOB_IDS, CRON_PATTERNS } from './queue-registry'

export interface PrivacyExportRetentionPayload { batchSize?: number }

/** Purge expired artifacts without loading their ciphertext into the worker process. */
export async function processPrivacyExportRetentionJob(payload: PrivacyExportRetentionPayload = {}, db: PrismaClient = platformPrisma) {
  const limit = payload.batchSize ?? 50
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Privacy retention batch size must be from 1 to 100')
  const now = new Date()
  return db.$transaction(async tx => {
    const rows = await tx.$queryRaw<Array<{ id: string; organizationId: string | null }>>`
      WITH expired AS (
        SELECT id FROM platform_privacy_requests
        WHERE "requestType"='EXPORT' AND status='COMPLETED'
          AND "exportExpiresAt" <= ${now} AND metadata ? 'exportArtifact'
        ORDER BY "exportExpiresAt", id LIMIT ${limit} FOR UPDATE SKIP LOCKED
      )
      UPDATE platform_privacy_requests AS request
      SET metadata=(request.metadata-'exportArtifact') || jsonb_build_object('artifactPurgedAt',${now}::timestamptz),
          "exportFileUrl"=NULL, "updatedAt"=${now}
      FROM expired WHERE request.id=expired.id
      RETURNING request.id, request."organizationId"
    `
    if (rows.length) await tx.adminAuditLog.createMany({ data: rows.map(row => ({
      actorId: 'system:privacy-export-retention', action: 'privacy.export_artifact_purged',
      targetType: 'PrivacyRequest', targetId: row.id, targetOrgId: row.organizationId,
      actingMode: 'DIRECT', metadata: { source: 'privacy-export-retention-worker' },
    })) })
    return { purged: rows.length }
  })
}

export function createPrivacyExportRetentionWorker(db: PrismaClient, connection: ConnectionOptions, prefix?: string) {
  const spec = QUEUE_SPECIFICATIONS[QUEUE_NAMES.PRIVACY_EXPORT_RETENTION]
  return new Worker<PrivacyExportRetentionPayload>(QUEUE_NAMES.PRIVACY_EXPORT_RETENTION, async job => {
    const started = Date.now()
    const record = async (status: 'OK' | 'FAILED', purged: number) => {
      const now = new Date()
      const observation = { lastRunAt: now, nextExpectedRunAt: new Date(now.getTime() + 3600000), durationMs: Date.now() - started, status, lastError: status === 'FAILED' ? 'Privacy export retention failed' : null, ...(status === 'OK' ? { lastSuccessAt: now } : {}) }
      await db.platformScheduledJob.upsert({ where: { key: CRON_JOB_IDS.PRIVACY_EXPORT_RETENTION },
        create: { key: CRON_JOB_IDS.PRIVACY_EXPORT_RETENTION, name: 'Dọn gói dữ liệu riêng tư hết hạn', schedule: CRON_PATTERNS.PRIVACY_EXPORT_RETENTION, subsystem: 'PRIVACY', ...observation, processedCount: purged, failureCount: status === 'FAILED' ? 1 : 0 },
        update: { ...observation, processedCount: { increment: purged }, failureCount: { increment: status === 'FAILED' ? 1 : 0 } },
      })
    }
    try { const result = await processPrivacyExportRetentionJob(job.data, db); await record('OK', result.purged); return result }
    catch (error) { await record('FAILED', 0); throw error }
  }, { connection, concurrency: spec.concurrency, lockDuration: spec.lockDurationMs, ...(prefix ? { prefix } : {}) })
}

export async function schedulePrivacyExportRetentionCron(queue: Queue) {
  const spec = QUEUE_SPECIFICATIONS[QUEUE_NAMES.PRIVACY_EXPORT_RETENTION]
  await queue.add(spec.jobName, {}, { jobId: CRON_JOB_IDS.PRIVACY_EXPORT_RETENTION, repeat: { pattern: CRON_PATTERNS.PRIVACY_EXPORT_RETENTION }, attempts: spec.maxAttempts, backoff: { type: spec.backoffType, delay: spec.backoffDelayMs }, removeOnComplete: true, removeOnFail: { age: 604800, count: 1000 } })
}
