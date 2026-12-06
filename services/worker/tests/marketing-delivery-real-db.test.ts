import { createHash, randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { Queue, QueueEvents } from 'bullmq'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { platformPrisma as db, prisma, claimOutboxEvents } from '@stuvin/db'
import { ResendMarketingDeliveryProvider } from '@stuvin/marketing'
import { processMarketingDeliveryJob, createMarketingDeliveryWorker, scheduleMarketingDeliveryCron } from '../src/marketing-delivery.worker'
import { getRedisConnectionOptions, QUEUE_NAMES, CRON_JOB_IDS } from '../src/queue-registry'

const enabled = (() => {
  try {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? '')), redis = new URL(process.env.REDIS_URL ?? '')
    return process.env.TEST_USE_APP_ROLE === 'true' && urls[1]?.username === 'stuvin_app' && urls[2]?.username === 'stuvin_platform_admin' && urls.every(url => ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]?.pathname) && redis.hostname === '127.0.0.1' && redis.port === '6388'
  } catch { return false }
})()

describe.skipIf(!enabled)('Marketing Worker with real Redis, PostgreSQL and HTTP loopback', () => {
  const suffix = randomUUID().replaceAll('-', ''), org = `mkt_worker_${suffix}`, prefix = `mkt_worker_${suffix}`
  let server: Server, endpoint = '', calls = 0
  let provider: ResendMarketingDeliveryProvider
  beforeAll(async () => {
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    await db.organization.create({ data: { id: org, slug: org, name: 'STUVIN Marketing Worker Gate' } })
    server = createServer(async (request, response) => {
      for await (const chunk of request) void chunk
      calls++
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({ id: `accepted_${randomUUID()}` }))
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('No loopback address')
    endpoint = `http://127.0.0.1:${address.port}/emails`
    provider = new ResendMarketingDeliveryProvider({ apiKey: 'isolated-key', from: 'STUVIN <sender@example.invalid>', fetchImpl: (url, init) => {
      expect(String(url)).toBe('https://api.resend.com/emails')
      return fetch(endpoint, init)
    } })
  })
  afterAll(async () => {
    const where = { organizationId: org }
    await db.automationExecutionAttempt.deleteMany({ where }); await db.automationStepExecution.deleteMany({ where }); await db.outboxEvent.deleteMany({ where }); await db.automationEnrollment.deleteMany({ where }); await db.automationJourneyVersion.deleteMany({ where }); await db.automationJourney.deleteMany({ where })
    await db.campaignDeliveryAttempt.deleteMany({ where }); await db.campaignRecipient.deleteMany({ where }); await db.marketingCampaign.deleteMany({ where }); await db.marketingConsentRecord.deleteMany({ where }); await db.customerProfile.deleteMany({ where }); await db.organization.deleteMany({ where: { id: org } })
    await db.platformScheduledJob.deleteMany({ where: { key: CRON_JOB_IDS.MARKETING_DELIVERY } })
    server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()))
  })
  async function fixture() {
    const customer = await db.customerProfile.create({ data: { organizationId: org, fullName: 'STUVIN worker customer', email: `${randomUUID()}@example.invalid` } })
    await db.marketingConsentRecord.create({ data: { organizationId: org, subjectType: 'CUSTOMER', subjectId: customer.id, channel: 'EMAIL', status: 'GRANTED', source: 'ISOLATED_WORKER_GATE' } })
    const campaign = await db.marketingCampaign.create({ data: { organizationId: org, name: 'STUVIN scheduled email', status: 'SCHEDULED', scheduleAt: new Date(Date.now() - 1000), expectedRecipientCount: 1, templateSnapshot: { subject: 'STUVIN worker message', content: 'Recorded content', format: 'TEXT' } } })
    const recipient = await db.campaignRecipient.create({ data: { organizationId: org, campaignId: campaign.id, subjectType: 'CUSTOMER', subjectId: customer.id, destination: customer.email!, destinationHash: createHash('sha256').update(customer.email!).digest('hex') } })
    return { campaign, customer, recipient }
  }
  it('executes due campaigns once across concurrent sweeps and ignores future work', async () => {
    const { campaign, recipient } = await fixture(), future = await fixture()
    await db.marketingCampaign.update({ where: { id: future.campaign.id }, data: { scheduleAt: new Date(Date.now() + 60_000) } })
    const before = calls
    await Promise.all([processMarketingDeliveryJob({ organizationId: org }, { provider }), processMarketingDeliveryJob({ organizationId: org }, { provider })])
    expect(calls - before).toBe(1)
    expect(await db.campaignRecipient.findUnique({ where: { id: recipient.id } })).toMatchObject({ status: 'SENT' })
    expect(await db.marketingCampaign.findUnique({ where: { id: campaign.id } })).toMatchObject({ sentCount: 1, status: 'SENT' })
    expect(await db.campaignRecipient.findUnique({ where: { id: future.recipient.id } })).toMatchObject({ status: 'PENDING' })
    await db.marketingCampaign.update({ where: { id: future.campaign.id }, data: { status: 'CANCELLED' } })
  })
  it('keeps automation email outboxes out of the generic poller claim and sends them through the dedicated runtime', async () => {
    const { customer } = await fixture()
    const action = { actionType: 'SEND_EMAIL', subject: 'STUVIN follow-up', content: 'Recorded follow-up', format: 'TEXT' }
    const journey = await db.automationJourney.create({ data: { organizationId: org, name: 'STUVIN worker journey', subjectType: 'CUSTOMER', status: 'PUBLISHED', createdBy: 'system:isolated-test' } })
    const version = await db.automationJourneyVersion.create({ data: { organizationId: org, journeyId: journey.id, versionNumber: 1, triggerDefinition: {}, stepDefinition: [action], status: 'PUBLISHED' } })
    const enrollment = await db.automationEnrollment.create({ data: { organizationId: org, journeyId: journey.id, journeyVersionId: version.id, subjectType: 'CUSTOMER', subjectId: customer.id, sourceEventId: randomUUID(), sourceEventType: 'customer.created' } })
    const step = await db.automationStepExecution.create({ data: { organizationId: org, enrollmentId: enrollment.id, stepIndex: 0, actionType: 'SEND_EMAIL', status: 'RUNNING', idempotencyKey: randomUUID(), payloadHash: 'a'.repeat(64) } })
    const outbox = await db.outboxEvent.create({ data: { organizationId: org, eventType: 'marketing.automation.send_email', idempotencyKey: randomUUID(), payload: { deliveryId: `automation:${step.id}:send_email`, idempotencyKey: step.idempotencyKey, deliveryState: 'PENDING', enrollmentId: enrollment.id, stepExecutionId: step.id, journeyId: journey.id, recipientEmail: customer.email!, subject: action.subject, content: action.content, format: 'TEXT', payloadHash: step.payloadHash } } })
    const claimed = await claimOutboxEvents({ workerId: 'isolated-generic-poller', organizationId: org, excludedEventTypes: ['marketing.automation.send_email'] })
    expect(claimed.some(row => row.id === outbox.id)).toBe(false)
    await processMarketingDeliveryJob({ organizationId: org }, { provider })
    expect((await db.outboxEvent.findUniqueOrThrow({ where: { id: outbox.id } })).payload).toMatchObject({ deliveryState: 'SENT' })
    expect(await db.automationEnrollment.findUnique({ where: { id: enrollment.id } })).toMatchObject({ currentStepIndex: 1, status: 'COMPLETED' })
  })
  it('runs actual BullMQ jobs, persists OK/FAILED cron evidence and registers the repeat schedule', async () => {
    const priorFailures = (await db.platformScheduledJob.findUnique({ where: { key: CRON_JOB_IDS.MARKETING_DELIVERY } }))?.failureCount ?? 0
    const connection = getRedisConnectionOptions(), queue = new Queue(QUEUE_NAMES.MARKETING_DELIVERY, { prefix, connection }), events = new QueueEvents(QUEUE_NAMES.MARKETING_DELIVERY, { prefix, connection })
    const worker = createMarketingDeliveryWorker(db, connection, prefix, provider)
    try {
      await Promise.all([queue.waitUntilReady(), events.waitUntilReady(), worker.waitUntilReady()])
      const failed = await queue.add('invalid-input', { organizationId: org, batchSize: 0 }, { attempts: 1 })
      await expect(failed.waitUntilFinished(events, 15_000)).rejects.toThrow(/batch size/)
      expect(await db.platformScheduledJob.findUnique({ where: { key: CRON_JOB_IDS.MARKETING_DELIVERY } })).toMatchObject({ status: 'FAILED', failureCount: priorFailures + 1 })
      const { recipient } = await fixture(), pending = await queue.add('actual-marketing-delivery', { organizationId: org }, { attempts: 1 })
      await pending.waitUntilFinished(events, 15_000)
      expect(await db.campaignRecipient.findUnique({ where: { id: recipient.id } })).toMatchObject({ status: 'SENT' })
      expect(await db.platformScheduledJob.findUnique({ where: { key: CRON_JOB_IDS.MARKETING_DELIVERY } })).toMatchObject({ status: 'OK', failureCount: priorFailures + 1, lastSuccessAt: expect.any(Date) })
      await scheduleMarketingDeliveryCron(queue)
      expect((await queue.getRepeatableJobs()).some(row => row.pattern === '*/30 * * * * *')).toBe(true)
    } finally { await worker.close(); await events.close(); await queue.obliterate({ force: true }); await queue.close() }
  })
  it('does not let older failed enrollments starve runnable work when the sweep limit is one', async () => {
    const journey = await db.automationJourney.create({ data: { organizationId: org, name: 'STUVIN fairness gate', subjectType: 'CUSTOMER', status: 'PUBLISHED', createdBy: 'system:isolated-test' } })
    const version = await db.automationJourneyVersion.create({ data: { organizationId: org, journeyId: journey.id, versionNumber: 1, triggerDefinition: {}, stepDefinition: [], status: 'PUBLISHED' } })
    for (let index = 0; index < 2; index++) {
      const blocked = await db.automationEnrollment.create({ data: { organizationId: org, journeyId: journey.id, journeyVersionId: version.id, subjectType: 'CUSTOMER', subjectId: randomUUID(), sourceEventId: randomUUID(), sourceEventType: 'customer.created', updatedAt: new Date(Date.now() - 60_000) } })
      await db.automationStepExecution.create({ data: { organizationId: org, enrollmentId: blocked.id, stepIndex: 0, actionType: 'SEND_EMAIL', status: 'FAILED', idempotencyKey: randomUUID(), payloadHash: 'a'.repeat(64) } })
    }
    const ready = await db.automationEnrollment.create({ data: { organizationId: org, journeyId: journey.id, journeyVersionId: version.id, subjectType: 'CUSTOMER', subjectId: randomUUID(), sourceEventId: randomUUID(), sourceEventType: 'customer.created' } })
    const before = calls
    await processMarketingDeliveryJob({ organizationId: org, batchSize: 1 }, { provider })
    expect(await db.automationEnrollment.findUnique({ where: { id: ready.id } })).toMatchObject({ status: 'COMPLETED' })
    expect(calls).toBe(before)
  })
  it('filters future automation retries before LIMIT and dispatches them only after their durable deadline', async () => {
    const journey = await db.automationJourney.create({ data: { organizationId: org, name: 'STUVIN retry deadline gate', subjectType: 'CUSTOMER', status: 'PUBLISHED', createdBy: 'system:isolated-test' } })
    const action = { actionType: 'SEND_EMAIL', subject: 'STUVIN due delivery', content: 'Recorded content', format: 'TEXT' }
    const version = await db.automationJourneyVersion.create({ data: { organizationId: org, journeyId: journey.id, versionNumber: 1, triggerDefinition: {}, stepDefinition: [action], status: 'PUBLISHED' } })
    async function queued(nextAttemptAt: Date | null, updatedAt: Date) {
      const customer = await db.customerProfile.create({ data: { organizationId: org, fullName: 'STUVIN deadline recipient', email: `${randomUUID()}@example.invalid` } })
      await db.marketingConsentRecord.create({ data: { organizationId: org, subjectType: 'CUSTOMER', subjectId: customer.id, channel: 'EMAIL', status: 'GRANTED', source: 'ISOLATED_WORKER_GATE' } })
      const enrollment = await db.automationEnrollment.create({ data: { organizationId: org, journeyId: journey.id, journeyVersionId: version.id, subjectType: 'CUSTOMER', subjectId: customer.id, sourceEventId: randomUUID(), sourceEventType: 'customer.created' } })
      const step = await db.automationStepExecution.create({ data: { organizationId: org, enrollmentId: enrollment.id, stepIndex: 0, actionType: 'SEND_EMAIL', status: 'RUNNING', idempotencyKey: randomUUID(), payloadHash: 'a'.repeat(64) } })
      return db.outboxEvent.create({ data: { organizationId: org, eventType: 'marketing.automation.send_email', status: nextAttemptAt ? 'RETRY' : 'PENDING', nextAttemptAt, updatedAt, idempotencyKey: randomUUID(), payload: { deliveryId: `automation:${step.id}:send_email`, idempotencyKey: step.idempotencyKey, deliveryState: 'PENDING', enrollmentId: enrollment.id, stepExecutionId: step.id, journeyId: journey.id, recipientEmail: customer.email!, subject: action.subject, content: action.content, format: 'TEXT', payloadHash: step.payloadHash } } })
    }
    const future = await queued(new Date(Date.now() + 120_000), new Date(0)), ready = await queued(null, new Date(1))
    const before = calls
    await processMarketingDeliveryJob({ organizationId: org, batchSize: 1 }, { provider })
    expect(calls - before).toBe(1)
    expect(await db.outboxEvent.findUnique({ where: { id: future.id } })).toMatchObject({ status: 'RETRY', attempts: 0 })
    expect(await db.outboxEvent.findUnique({ where: { id: ready.id } })).toMatchObject({ status: 'PROCESSED', attempts: 1 })
    await db.outboxEvent.update({ where: { id: future.id }, data: { nextAttemptAt: new Date(Date.now() - 1000) } })
    await processMarketingDeliveryJob({ organizationId: org, batchSize: 1 }, { provider })
    expect(calls - before).toBe(2)
    expect(await db.outboxEvent.findUnique({ where: { id: future.id } })).toMatchObject({ status: 'PROCESSED', nextAttemptAt: null, attempts: 1 })
  })
})
