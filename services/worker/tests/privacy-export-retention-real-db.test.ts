import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient, platformPrisma as db, prisma, Prisma } from '@stuvin/db'
import { Queue, QueueEvents } from 'bullmq'
import { createPrivacyExportRetentionWorker, processPrivacyExportRetentionJob, schedulePrivacyExportRetentionCron } from '../src/privacy-export-retention.worker'
import { QUEUE_NAMES, CRON_JOB_IDS, getRedisConnectionOptions } from '../src/queue-registry'
import { ScheduledJobRegistryService } from '../../../packages/auth/src/platform-operations'

const enabled = (() => {
  try {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? '')), redis = new URL(process.env.REDIS_URL ?? '')
    return process.env.TEST_USE_APP_ROLE === 'true' && urls[1]?.username === 'stuvin_app' && urls[2]?.username === 'stuvin_platform_admin' && urls.every(url => ['127.0.0.1', 'localhost'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]?.pathname) && redis.hostname === '127.0.0.1' && redis.port === '6388'
  } catch { return false }
})()

describe.skipIf(!enabled)('Privacy export retention through actual PostgreSQL and BullMQ', () => {
  const suffix = randomUUID().replaceAll('-', ''), userId = `privacy_retention_${suffix}`, prefix = `privacy_retention_${suffix}`, ids: string[] = []
  const faultName = `privacy_retention_fault_${suffix}`
  const owner = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  let capturedCronObservation = false
  let previousCronObservation: Awaited<ReturnType<typeof db.platformScheduledJob.findUnique>> = null
  const artifact = { encrypted: 'explicit-isolated-ciphertext-fixture', sha256: 'a'.repeat(64), sizeBytes: 1, schemaVersion: 1 }
  async function fixture(overrides: { requestType?: 'DELETE' | 'EXPORT'; status?: 'COMPLETED' | 'REQUESTED'; exportExpiresAt?: Date; metadata?: Prisma.InputJsonObject } = {}) {
    const item = await db.platformPrivacyRequest.create({ data: { subjectUserId: userId, requestedBy: userId, requestType: 'EXPORT', status: 'COMPLETED', completedAt: new Date(), exportExpiresAt: new Date(Date.now() - 3600000), exportFileUrl: '/api/privacy/export/isolated.json', metadata: { exportArtifact: artifact, preserveReason: 'STUVIN retained audit metadata' }, ...overrides } })
    ids.push(item.id); return item
  }
  beforeAll(async () => {
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    expect(await db.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_platform_admin' }])
    // Do not sweep pre-existing clone artifacts; preserve the isolated clone's cron observation.
    expect(await db.$queryRaw`SELECT count(*)::int AS count FROM platform_privacy_requests WHERE "requestType"='EXPORT' AND status='COMPLETED' AND "exportExpiresAt" <= NOW() AND metadata ? 'exportArtifact'`).toEqual([{ count: 0 }])
    previousCronObservation = await db.platformScheduledJob.findUnique({ where: { key: CRON_JOB_IDS.PRIVACY_EXPORT_RETENTION } })
    capturedCronObservation = true
    await db.user.create({ data: { id: userId, name: 'STUVIN Retention Fixture', email: `${userId}@example.invalid` } })
  })
  afterAll(async () => {
    await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${faultName} ON admin_audit_logs`)
    await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${faultName}()`)
    await db.adminAuditLog.deleteMany({ where: { targetId: { in: ids } } })
    await db.platformPrivacyRequest.deleteMany({ where: { subjectUserId: userId } })
    await db.user.deleteMany({ where: { id: userId } })
    if (capturedCronObservation) {
      if (previousCronObservation) await db.platformScheduledJob.update({
        where: { key: CRON_JOB_IDS.PRIVACY_EXPORT_RETENTION },
        data: { ...previousCronObservation, metadata: previousCronObservation.metadata ?? Prisma.JsonNull },
      })
      else await db.platformScheduledJob.deleteMany({ where: { key: CRON_JOB_IDS.PRIVACY_EXPORT_RETENTION } })
    }
    await owner.$disconnect()
  })
  it('purges only expired completed exports, preserves request/audit metadata and supports idempotent repeats', async () => {
    const expired = await fixture(), future = await fixture({ exportExpiresAt: new Date(Date.now() + 86400000) }), pending = await fixture({ status: 'REQUESTED' }), deletion = await fixture({ requestType: 'DELETE' })
    expect(await processPrivacyExportRetentionJob()).toEqual({ purged: 1 })
    const stored = await db.platformPrivacyRequest.findUniqueOrThrow({ where: { id: expired.id } })
    expect(stored).toMatchObject({ status: 'COMPLETED', exportFileUrl: null, completedAt: expired.completedAt, exportExpiresAt: expired.exportExpiresAt })
    expect(stored.metadata).toMatchObject({ preserveReason: 'STUVIN retained audit metadata', artifactPurgedAt: expect.any(String) })
    expect(stored.metadata).not.toHaveProperty('exportArtifact')
    for (const item of [future, pending, deletion]) expect((await db.platformPrivacyRequest.findUniqueOrThrow({ where: { id: item.id } })).metadata).toHaveProperty('exportArtifact')
    expect(await db.adminAuditLog.count({ where: { targetId: expired.id, action: 'privacy.export_artifact_purged' } })).toBe(1)
    expect(await processPrivacyExportRetentionJob()).toEqual({ purged: 0 })
  })
  it('claims separate rows under concurrent sweeps and never duplicates the purge audit', async () => {
    const rows = await Promise.all(Array.from({ length: 4 }, () => fixture()))
    const results = await Promise.all(Array.from({ length: 4 }, () => processPrivacyExportRetentionJob({ batchSize: 1 })))
    expect(results.reduce((sum, value) => sum + value.purged, 0)).toBe(4)
    expect(await db.adminAuditLog.count({ where: { targetId: { in: rows.map(row => row.id) }, action: 'privacy.export_artifact_purged' } })).toBe(4)
    expect(await processPrivacyExportRetentionJob()).toEqual({ purged: 0 })
  })
  it('rolls ciphertext removal and URL clearing back if the audit insert fails', async () => {
    const item = await fixture()
    await owner.$executeRawUnsafe(`CREATE FUNCTION ${faultName}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."targetId"='${item.id}' THEN RAISE EXCEPTION 'Isolated retention audit failure'; END IF; RETURN NEW; END $$`)
    await owner.$executeRawUnsafe(`CREATE TRIGGER ${faultName} BEFORE INSERT ON admin_audit_logs FOR EACH ROW EXECUTE FUNCTION ${faultName}()`)
    try {
      await expect(processPrivacyExportRetentionJob()).rejects.toThrow()
      const unchanged = await db.platformPrivacyRequest.findUniqueOrThrow({ where: { id: item.id } })
      expect(unchanged.metadata).toEqual(item.metadata); expect(unchanged.exportFileUrl).toBe(item.exportFileUrl)
      expect(await db.adminAuditLog.count({ where: { targetId: item.id } })).toBe(0)
    } finally {
      await owner.$executeRawUnsafe(`DROP TRIGGER ${faultName} ON admin_audit_logs`)
      await owner.$executeRawUnsafe(`DROP FUNCTION ${faultName}()`)
    }
    expect(await processPrivacyExportRetentionJob()).toEqual({ purged: 1 })
  })
  it('runs real Redis jobs, records success/failure and registers the hourly repeat schedule', async () => {
    const prior = await db.platformScheduledJob.findUnique({ where: { key: CRON_JOB_IDS.PRIVACY_EXPORT_RETENTION } })
    const failureCount = (prior?.failureCount ?? 0) + 1, processedCount = (prior?.processedCount ?? 0) + 1
    const connection = getRedisConnectionOptions()
    const queue = new Queue(QUEUE_NAMES.PRIVACY_EXPORT_RETENTION, { connection, prefix }), events = new QueueEvents(QUEUE_NAMES.PRIVACY_EXPORT_RETENTION, { connection, prefix })
    const worker = createPrivacyExportRetentionWorker(db, connection, prefix)
    try {
      await Promise.all([queue.waitUntilReady(), events.waitUntilReady(), worker.waitUntilReady()])
      const invalid = await queue.add('invalid-limit', { batchSize: 0 }, { attempts: 1 })
      await expect(invalid.waitUntilFinished(events, 15000)).rejects.toThrow(/batch size/)
      expect(await db.platformScheduledJob.findUnique({ where: { key: CRON_JOB_IDS.PRIVACY_EXPORT_RETENTION } })).toMatchObject({ status: 'FAILED', failureCount })
      expect((await ScheduledJobRegistryService.getSchedules()).find(row => row.key === CRON_JOB_IDS.PRIVACY_EXPORT_RETENTION)).toMatchObject({ status: 'UNHEALTHY', failureCount })
      const item = await fixture(), job = await queue.add('purge-real-artifact', {}, { attempts: 1 })
      expect(await job.waitUntilFinished(events, 15000)).toEqual({ purged: 1 })
      expect((await db.platformPrivacyRequest.findUniqueOrThrow({ where: { id: item.id } })).metadata).not.toHaveProperty('exportArtifact')
      expect(await db.platformScheduledJob.findUnique({ where: { key: CRON_JOB_IDS.PRIVACY_EXPORT_RETENTION } })).toMatchObject({ status: 'OK', failureCount, processedCount, lastSuccessAt: expect.any(Date) })
      expect((await ScheduledJobRegistryService.getSchedules()).find(row => row.key === CRON_JOB_IDS.PRIVACY_EXPORT_RETENTION)).toMatchObject({ status: 'HEALTHY', failureCount, processedCount, schedule: '0 * * * *' })
      await schedulePrivacyExportRetentionCron(queue)
      expect((await queue.getRepeatableJobs()).some(row => row.pattern === '0 * * * *')).toBe(true)
    } finally { await worker.close(); await events.close(); await queue.obliterate({ force: true }); await queue.close() }
  })
})
