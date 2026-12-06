import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createServer, type Server } from 'node:http'
import { randomUUID } from 'node:crypto'
import { Queue, QueueEvents, type Job } from 'bullmq'
import { PrismaClient, prisma, platformPrisma, withTenantContext, type NotificationDeliveryStatus } from '@stuvin/db'
import { NotificationRepository, ResendEmailAdapter, NotificationRecoveryJob, ExpoPushProviderAdapter } from '@stuvin/notification'
import { QueueOperationsService } from '../../../packages/auth/src/platform-operations'
import { createNotificationDeliveryWorker, processNotificationDeliveryJob, type NotificationDeliveryJobPayload } from '../src/notification-worker'
import { enqueueNotificationDelivery, processNotificationRecoveryJob, createNotificationRecoveryWorker, scheduleNotificationRecoveryCron } from '../src/notification-recovery.worker'
import { WorkerRuntime } from '../src/index'
import { getRedisConnectionOptions, QUEUE_NAMES } from '../src/queue-registry'

const enabled = process.env.STUVIN_NOTIFICATION_INTEGRATION === 'true'
if (enabled) {
  const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
  const redis = new URL(process.env.REDIS_URL ?? '')
  if (process.env.TEST_USE_APP_ROLE !== 'true' || urls[1]?.username !== 'stuvin_app'
    || urls[2]?.username !== 'stuvin_platform_admin' || urls[0]?.username !== 'stuvin'
    || !urls.every(url => ['127.0.0.1', 'localhost'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]?.pathname)
    || redis.hostname !== '127.0.0.1' || redis.port !== '6388') {
    throw new Error('Notification certification requires isolated local PostgreSQL roles and test Redis on port 6388')
  }
}

describe.skipIf(!enabled)('Notification delivery through PostgreSQL RLS, real Redis/BullMQ and loopback HTTP', () => {
  const suffix = randomUUID().replaceAll('-', '')
  const organizationId = `notify_org_${suffix}`, otherOrg = `notify_other_${suffix}`, actorId = `notify_actor_${suffix}`
  const prefix = `notify_gate_${suffix}`
  const roleGuard = `notify_role_${suffix}`
  const requests: Array<{ key: string; destination: string }> = []
  const mode = new Map<string, 'reject' | 'malformed' | 'disconnect'>()
  let server: Server
  let endpoint: string
  let queue: Queue<NotificationDeliveryJobPayload>
  let events: QueueEvents
  let worker: ReturnType<typeof createNotificationDeliveryWorker>
  let adapter: ResendEmailAdapter
  const owner = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } })

  beforeAll(async () => {
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    expect(await platformPrisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_platform_admin' }])
    await platformPrisma.organization.createMany({ data: [organizationId, otherOrg].map(id => ({ id, slug: id, name: 'STUVIN notification certification' })) })
    await platformPrisma.user.create({ data: { id: actorId, name: 'STUVIN operator', email: `${actorId}@example.invalid` } })
    await owner.$executeRawUnsafe(`CREATE FUNCTION ${roleGuard}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId" = '${organizationId}' AND NEW.status = 'PROCESSING' AND OLD.status IN ('PENDING', 'FAILED') AND current_user <> 'stuvin_app' THEN RAISE EXCEPTION 'STUVIN notification claim requires app role'; END IF; RETURN NEW; END $$`)
    await owner.$executeRawUnsafe(`CREATE TRIGGER ${roleGuard} BEFORE UPDATE ON notification_deliveries FOR EACH ROW EXECUTE FUNCTION ${roleGuard}()`)
    server = createServer(async (request, response) => {
      const buffers: Buffer[] = []
      for await (const chunk of request) buffers.push(Buffer.from(chunk))
      const body = JSON.parse(Buffer.concat(buffers).toString()) as { to: string[] | string }
      const destination = typeof body.to === 'string' ? body.to : body.to[0]!
      requests.push({ key: String(request.headers['idempotency-key'] ?? ''), destination })
      response.setHeader('Content-Type', 'application/json')
      if (mode.get(destination) === 'disconnect') { request.socket.destroy(); return }
      if (mode.get(destination) === 'reject') { response.writeHead(422).end(JSON.stringify({ message: 'fixture rejected recipient' })); return }
      if (mode.get(destination) === 'malformed') { response.end('{}'); return }
      if (request.url === '/push') { response.end(JSON.stringify({ data: { status: 'ok', id: `expo_ticket_${suffix}` } })); return }
      response.end(JSON.stringify({ id: `accepted_${request.headers['idempotency-key']}` }))
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Loopback server has no TCP address')
    endpoint = `http://127.0.0.1:${address.port}/emails`
    const transport: typeof fetch = (url, init) => {
      expect(String(url)).toBe('https://api.resend.com/emails')
      return fetch(endpoint, init)
    }
    adapter = new ResendEmailAdapter('isolated-test-key', false, transport)
    const connection = getRedisConnectionOptions()
    queue = new Queue(QUEUE_NAMES.NOTIFICATION_DELIVERY, { prefix, connection })
    events = new QueueEvents(QUEUE_NAMES.NOTIFICATION_DELIVERY, { prefix, connection })
    worker = createNotificationDeliveryWorker(connection, { prefix, adapters: { EMAIL: adapter } })
    await Promise.all([queue.waitUntilReady(), events.waitUntilReady(), worker.waitUntilReady()])
  }, 15_000)

  afterAll(async () => {
    if (worker) await worker.close()
    if (events) await events.close()
    if (queue) { await queue.obliterate({ force: true }); await queue.close() }
    if (server) {
      server.closeAllConnections()
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    }
    await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${roleGuard} ON notification_deliveries`)
    await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${roleGuard}()`)
    const where = { organizationId: { in: [organizationId, otherOrg] } }
    await platformPrisma.notificationDelivery.deleteMany({ where })
    await platformPrisma.notification.deleteMany({ where })
    await platformPrisma.auditLogBusiness.deleteMany({ where })
    await platformPrisma.organization.deleteMany({ where: { id: { in: [organizationId, otherOrg] } } })
    await platformPrisma.user.deleteMany({ where: { id: actorId } })
    await platformPrisma.platformScheduledJob.deleteMany({ where: { key: 'notification-recovery-cron' } })
    await owner.$disconnect()
  }, 15_000)

  async function delivery(status: NotificationDeliveryStatus = 'PENDING', options: { channel?: 'EMAIL' | 'IN_APP' | 'PUSH'; type?: string; destination?: string; future?: boolean } = {}) {
    const parent = await platformPrisma.notification.create({ data: {
      organizationId, type: options.type ?? 'CLASS_REMINDER', title: 'STUVIN Private Class', body: 'Recorded class reminder', recipientUserId: actorId,
    } })
    return platformPrisma.notificationDelivery.create({ data: {
      organizationId, notificationId: parent.id, channel: options.channel ?? 'EMAIL', status,
      destination: options.destination ?? `${randomUUID()}@example.invalid`, idempotencyKey: randomUUID(),
      scheduledAt: new Date(Date.now() + (options.future ? 3600_000 : -1000)),
    } })
  }
  const job = (id: string, org = organizationId) => ({ id: randomUUID(), data: { organizationId: org, deliveryId: id } }) as Job<NotificationDeliveryJobPayload>
  async function dispatch(id: string, jobId?: string) {
    const queued = await queue.add('notification-certification', { organizationId, deliveryId: id }, { attempts: 1, removeOnFail: false, ...(jobId ? { jobId } : {}) })
    return queued.waitUntilFinished(events, 15_000)
  }
  const requestCount = (destination: string) => requests.filter(row => row.destination === destination).length

  it('persists an actual HTTP acceptance using the app role, tenant RLS and the provider message ID', async () => {
    const row = await delivery()
    expect(await dispatch(row.id)).toEqual({ outcome: 'sent' })
    const saved = await platformPrisma.notificationDelivery.findUniqueOrThrow({ where: { id: row.id } })
    expect(saved).toMatchObject({ status: 'SENT', provider: 'RESEND', attemptCount: 1, leaseWorkerId: null, leaseExpiresAt: null })
    expect(saved.providerMessageId).toMatch(/^accepted_[a-f0-9]{64}$/)
    expect(requestCount(row.destination)).toBe(1)
    expect(await prisma.notificationDelivery.findMany({ where: { id: row.id } })).toEqual([])
  })

  it('isolates tenants even when a job contains an existing delivery ID from another studio', async () => {
    const row = await delivery()
    await expect(processNotificationDeliveryJob(job(row.id, otherOrg), { EMAIL: adapter })).rejects.toThrow(/requested tenant/)
    expect((await platformPrisma.notificationDelivery.findUniqueOrThrow({ where: { id: row.id } })).attemptCount).toBe(0)
    expect(requestCount(row.destination)).toBe(0)
  })

  it('allows one send when distinct BullMQ jobs compete for the same delivery', async () => {
    const row = await delivery()
    const results = await Promise.all([dispatch(row.id), dispatch(row.id)])
    expect(results).toContainEqual({ outcome: 'sent' })
    expect(requestCount(row.destination)).toBe(1)
    expect((await platformPrisma.notificationDelivery.findUniqueOrThrow({ where: { id: row.id } })).attemptCount).toBe(1)
  })

  it('leaves a scheduled delivery unclaimed before its due time', async () => {
    const row = await delivery('PENDING', { future: true })
    expect(await dispatch(row.id)).toEqual({ outcome: 'deferred' })
    expect(requestCount(row.destination)).toBe(0)
    expect((await platformPrisma.notificationDelivery.findUniqueOrThrow({ where: { id: row.id } })).attemptCount).toBe(0)
  })

  it('does not accept a stale dispatch revision after a pending record was changed', async () => {
    const row = await delivery()
    await platformPrisma.notificationDelivery.update({ where: { id: row.id }, data: { updatedAt: new Date(row.updatedAt.getTime() + 10_000) } })
    const stale = job(row.id)
    stale.data.expectedUpdatedAt = row.updatedAt.toISOString()
    expect(await processNotificationDeliveryJob(stale, { EMAIL: adapter })).toEqual({ outcome: 'already_processed' })
    expect(requestCount(row.destination)).toBe(0)
    expect((await platformPrisma.notificationDelivery.findUniqueOrThrow({ where: { id: row.id } })).attemptCount).toBe(0)
    await platformPrisma.notificationDelivery.update({ where: { id: row.id }, data: { status: 'SKIPPED' } })
  })

  it('does not reclaim an external delivery while its lease is still live', async () => {
    const row = await delivery('PROCESSING')
    await platformPrisma.notificationDelivery.update({ where: { id: row.id }, data: { leaseWorkerId: 'live-worker', leaseExpiresAt: new Date(Date.now() + 60_000) } })
    expect(await dispatch(row.id)).toEqual({ outcome: 'already_processed' })
    expect(requestCount(row.destination)).toBe(0)
    expect((await platformPrisma.notificationDelivery.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('PROCESSING')
  })

  it('safely completes an expired internal delivery using only the stored notification', async () => {
    const row = await delivery('PROCESSING', { channel: 'IN_APP' })
    await platformPrisma.notificationDelivery.update({ where: { id: row.id }, data: { leaseWorkerId: 'dead-worker', leaseExpiresAt: new Date(Date.now() - 1000) } })
    expect(await dispatch(row.id)).toEqual({ outcome: 'sent' })
    expect((await platformPrisma.notificationDelivery.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('SENT')
    expect(requestCount(row.destination)).toBe(0)
  })

  it('fails an explicitly configured console provider instead of reporting a real delivery', async () => {
    const row = await delivery()
    vi.stubEnv('EMAIL_PROVIDER', 'console')
    try {
      await expect(processNotificationDeliveryJob(job(row.id))).rejects.toThrow(/real provider/)
    } finally { vi.unstubAllEnvs() }
    expect((await platformPrisma.notificationDelivery.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('FAILED')
    expect(requestCount(row.destination)).toBe(0)
  })

  it('records an actual HTTP push ticket as accepted without claiming receipt confirmation', async () => {
    const row = await delivery('PENDING', { channel: 'PUSH', destination: `ExponentPushToken[${suffix}]` })
    const transport: typeof fetch = (url, init) => {
      expect(String(url)).toBe('https://exp.host/--/api/v2/push/send')
      return fetch(endpoint.replace('/emails', '/push'), init)
    }
    const push = new ExpoPushProviderAdapter(undefined, undefined, 10_000, transport)
    expect(await processNotificationDeliveryJob(job(row.id), { PUSH: push })).toEqual({ outcome: 'accepted' })
    expect(await platformPrisma.notificationDelivery.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
      status: 'TICKET_ACCEPTED', provider: 'EXPO_PUSH', providerMessageId: `expo_ticket_${suffix}`, sentAt: null,
    })
  })

  it.each(['SENT', 'DELIVERED', 'RECEIPT_CONFIRMED', 'TICKET_ACCEPTED', 'SKIPPED', 'UNKNOWN_RECONCILIATION_REQUIRED'] as const)('never resends a %s delivery', async status => {
    const row = await delivery(status)
    await dispatch(row.id)
    expect(requestCount(row.destination)).toBe(0)
    expect((await platformPrisma.notificationDelivery.findUniqueOrThrow({ where: { id: row.id } })).status).toBe(status)
  })

  it('does not confuse different notifications to the same destination at the provider', async () => {
    const destination = `${randomUUID()}@example.invalid`
    const rows = await Promise.all([delivery('PENDING', { destination }), delivery('PENDING', { destination })])
    await Promise.all(rows.map(row => dispatch(row.id)))
    const keys = requests.filter(row => row.destination === destination).map(row => row.key)
    expect(keys).toHaveLength(2)
    expect(new Set(keys).size).toBe(2)
  })

  it.each(['malformed', 'disconnect'] as const)('quarantines an uncertain %s response and blocks automatic/manual resend', async failure => {
    const row = await delivery()
    mode.set(row.destination, failure)
    expect(await dispatch(row.id)).toEqual({ outcome: 'uncertain' })
    expect((await platformPrisma.notificationDelivery.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('UNKNOWN_RECONCILIATION_REQUIRED')
    await dispatch(row.id)
    await expect(QueueOperationsService.retryJob({ jobId: row.id, queueName: 'notification-delivery', reason: 'STUVIN isolated retry', actorId })).rejects.toThrow(/Không thể/)
    expect(requestCount(row.destination)).toBe(1)
  })

  it('operator retry survives a retained failed BullMQ job and is actually delivered by recovery', async () => {
    const row = await delivery()
    mode.set(row.destination, 'reject')
    await expect(dispatch(row.id, row.id)).rejects.toThrow(/422/)
    expect((await platformPrisma.notificationDelivery.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('FAILED')
    const failed = await queue.getFailed()
    expect(failed.some(item => item.data.deliveryId === row.id)).toBe(true)
    mode.delete(row.destination)
    await QueueOperationsService.retryJob({ jobId: row.id, queueName: 'notification-delivery', reason: 'STUVIN isolated retry', actorId })
    const pending = await platformPrisma.notificationDelivery.findUniqueOrThrow({ where: { id: row.id } })
    await queue.pause()
    try {
      await Promise.all([
        enqueueNotificationDelivery(queue, organizationId, row.id, pending.updatedAt),
        enqueueNotificationDelivery(queue, organizationId, row.id, pending.updatedAt),
      ])
      const jobs = (await queue.getWaiting()).filter(item => item.data.deliveryId === row.id)
      const paused = (await queue.getJobs(['paused'])).filter(item => item.data.deliveryId === row.id)
      const queued = [...jobs, ...paused].filter((item, index, all) => all.findIndex(other => other.id === item.id) === index)
      expect(queued).toHaveLength(1)
      await queue.resume()
      expect(await queued[0]!.waitUntilFinished(events, 15_000)).toEqual({ outcome: 'sent' })
    } finally { await queue.resume() }
    expect(requestCount(row.destination)).toBe(2)
    const keys = requests.filter(item => item.destination === row.destination).map(item => item.key)
    expect(keys[0]).toBe(keys[1])
    expect((await platformPrisma.notificationDelivery.findUniqueOrThrow({ where: { id: row.id } })).attemptCount).toBe(2)
    expect(await platformPrisma.auditLogBusiness.count({ where: { entityId: row.id, action: 'JOB_RETRY' } })).toBe(1)
    expect(await (await queue.getJob(row.id))?.getState()).toBe('failed')
  })

  it('discovers due DB records without sending future jobs or developer webhooks through the notification channel', async () => {
    const due = await delivery(), future = await delivery('PENDING', { future: true })
    const webhook = await delivery('PENDING', { channel: 'PUSH', type: 'WEBHOOK_CLASS_CREATED' })
    const selected: string[] = []
    await new NotificationRecoveryJob(platformPrisma).runSystemWide(async (_org, id) => { selected.push(id) }, { pendingAgeMinutes: 0, limitPerBatch: 1000, organizationId })
    expect(selected).toContain(due.id)
    expect(selected).not.toContain(future.id)
    expect(selected).not.toContain(webhook.id)
    await platformPrisma.notificationDelivery.updateMany({ where: { id: { in: [future.id, webhook.id] } }, data: { status: 'SKIPPED' } })
    await queue.pause()
    try {
      await processNotificationRecoveryJob(queue, platformPrisma, { organizationId })
      const queued = (await queue.getJobs(['wait', 'paused'])).find(item => item.data.deliveryId === due.id)
      expect(queued).toBeDefined()
      await queue.resume()
      await queued!.waitUntilFinished(events, 15_000)
    } finally { await queue.resume() }
    const saved = await platformPrisma.notificationDelivery.findUniqueOrThrow({ where: { id: due.id } })
    expect(saved.status).toBe('SENT')
    expect(requestCount(due.destination)).toBe(1)
  })

  it('quarantines an expired external lease and refuses a stale worker settlement', async () => {
    const row = await delivery('PROCESSING')
    await platformPrisma.notificationDelivery.update({ where: { id: row.id }, data: { leaseWorkerId: 'dead-worker', leaseExpiresAt: new Date(Date.now() - 1000) } })
    expect(await dispatch(row.id)).toEqual({ outcome: 'uncertain' })
    const saved = await withTenantContext(organizationId, tx => new NotificationRepository(tx).settleDeliveryClaim(
      { organizationId, userId: 'dead-worker', role: 'SYSTEM', permissions: [] }, row.id, 'dead-worker', { status: 'SENT' },
    ))
    expect(saved).toBe(false)
    expect((await platformPrisma.notificationDelivery.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('UNKNOWN_RECONCILIATION_REQUIRED')
    expect(requestCount(row.destination)).toBe(0)
  })

  it('does not label provider acceptance as a rejected send if the final DB update fails', async () => {
    const row = await delivery()
    const trigger = `notify_acceptance_fault_${suffix}`
    try {
      await owner.$executeRawUnsafe(`CREATE FUNCTION ${trigger}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id = '${row.id}' AND NEW.status = 'SENT' THEN RAISE EXCEPTION 'STUVIN acceptance persistence fault'; END IF; RETURN NEW; END $$`)
      await owner.$executeRawUnsafe(`CREATE TRIGGER ${trigger} BEFORE UPDATE ON notification_deliveries FOR EACH ROW EXECUTE FUNCTION ${trigger}()`)
      await expect(dispatch(row.id)).rejects.toThrow(/STUVIN acceptance persistence fault/)
    } finally {
      await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${trigger} ON notification_deliveries`)
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${trigger}()`)
    }
    expect((await platformPrisma.notificationDelivery.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('PROCESSING')
    await platformPrisma.notificationDelivery.update({ where: { id: row.id }, data: { leaseExpiresAt: new Date(Date.now() - 1000) } })
    expect(await dispatch(row.id)).toEqual({ outcome: 'uncertain' })
    expect(requestCount(row.destination)).toBe(1)
  })

  it('runs the actual recovery Worker, records execution evidence and registers the recurring schedule', async () => {
    const row = await delivery()
    const connection = getRedisConnectionOptions()
    const recoveryQueue = new Queue(QUEUE_NAMES.NOTIFICATION_RECOVERY, { prefix, connection })
    const recoveryEvents = new QueueEvents(QUEUE_NAMES.NOTIFICATION_RECOVERY, { prefix, connection })
    const recoveryWorker = createNotificationRecoveryWorker(platformPrisma, connection, queue)
    try {
      await Promise.all([recoveryQueue.waitUntilReady(), recoveryEvents.waitUntilReady(), recoveryWorker.waitUntilReady()])
      await queue.pause()
      const unavailable = vi.spyOn(queue, 'add').mockRejectedValueOnce(new Error('STUVIN isolated enqueue fault'))
      try {
        const failed = await recoveryQueue.add('actual-notification-recovery-failure', {}, { attempts: 1 })
        await expect(failed.waitUntilFinished(recoveryEvents, 15_000)).rejects.toThrow(/Failed to enqueue/)
        expect(await platformPrisma.platformScheduledJob.findUniqueOrThrow({ where: { key: 'notification-recovery-cron' } })).toMatchObject({ status: 'FAILED', failureCount: 1 })
      } finally { unavailable.mockRestore() }
      const pending = await recoveryQueue.add('actual-notification-recovery', {}, { attempts: 1 })
      expect(await pending.waitUntilFinished(recoveryEvents, 15_000)).toMatchObject({ errors: 0 })
      const recorded = await platformPrisma.platformScheduledJob.findUniqueOrThrow({ where: { key: 'notification-recovery-cron' } })
      expect(recorded).toMatchObject({ status: 'OK', failureCount: 1, metadata: { processedMetric: 'deliveries_enqueued' } })
      expect(recorded.lastSuccessAt).not.toBeNull()
      const dispatched = (await queue.getJobs(['wait', 'paused'])).find(item => item.data.deliveryId === row.id)
      expect(dispatched).toBeDefined()
      await queue.resume()
      await dispatched!.waitUntilFinished(events, 15_000)
      expect(requestCount(row.destination)).toBe(1)
      await scheduleNotificationRecoveryCron(recoveryQueue)
      expect((await recoveryQueue.getRepeatableJobs()).some(item => item.pattern === '*/30 * * * * *')).toBe(true)
    } finally {
      await queue.resume()
      await recoveryWorker.close()
      await recoveryEvents.close()
      await recoveryQueue.obliterate({ force: true })
      await recoveryQueue.close()
    }
  })

  it('fails startup and closes workers if cron registration is rejected', async () => {
    const runtime = new WorkerRuntime()
    const add = vi.spyOn(Queue.prototype, 'add').mockRejectedValueOnce(new Error('STUVIN isolated scheduler fault'))
    try {
      await expect(runtime.start()).rejects.toThrow('STUVIN isolated scheduler fault')
      expect(runtime.getState()).toMatchObject({ status: 'stopped', lastError: 'Failed to register canonical cron schedules' })
    } finally {
      add.mockRestore()
      await runtime.shutdown()
    }
  })
})
