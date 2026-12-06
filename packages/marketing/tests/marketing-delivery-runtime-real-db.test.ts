import { drainedTest, trackedAsyncService } from './helpers/drained-test.ts'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { afterAll, beforeAll, beforeEach, describe, expect } from 'vitest'
import { PrismaClient, platformPrisma as db, prisma, withTenantContext } from '@stuvin/db'
import { CampaignExecutionService } from '../src/campaign-execution.service.ts'
import { MarketingDeliveryWebhookService } from '../src/delivery/marketing-webhook.service.ts'
import { ResendMarketingDeliveryProvider, marketingDeliveryKey } from '../src/delivery/resend-marketing-delivery.provider.ts'
import { ProductionProviderError } from '../src/types.ts'
import { AutomationExecutionService } from '../src/automation/automation-execution.service.ts'

const enabled = (() => {
  try {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    return process.env.TEST_USE_APP_ROLE === 'true' && urls[1]?.username === 'stuvin_app' && urls[2]?.username === 'stuvin_platform_admin' && urls.every(url => ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]?.pathname)
  } catch { return false }
})()

// Production adapter -> real loopback HTTP protocol fixture; PostgreSQL/app-role/RLS are real.
// The local server controls Resend-shaped responses; this does not certify the external Resend account.
describe.skipIf(!enabled)('Marketing delivery runtime with PostgreSQL and HTTP', () => {
  const { it, drain, track, afterPending } = drainedTest()
  const suffix = randomUUID().replaceAll('-', ''), org = `mkt_runtime_${suffix}`, otherOrg = `mkt_runtime_b_${suffix}`
  const owner = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const ctx = { organizationId: org, userId: `mkt_actor_${suffix}`, permissions: ['marketing.send'] }
  const secret = `whsec_${randomBytes(32).toString('base64')}`
  let server: Server, base = '', mode = 'ACCEPT', calls = 0
  let whileSending: (() => Promise<void>) | undefined
  const recorded: Array<{ id: string; key: string; body: { to: string[]; tags: Array<{ name: string; value: string }>; text?: string; html?: string } }> = []
  let provider: ResendMarketingDeliveryProvider
  const roleGuard = `mkt_runtime_role_${suffix}`, fault = `mkt_runtime_fault_${suffix}`
  beforeAll(() => afterPending(async () => {
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    await db.organization.createMany({ data: [org, otherOrg].map(id => ({ id, slug: id, name: 'STUVIN Marketing Runtime' })) })
    server = createServer(async (request, response) => {
      try {
        let body = ''
        for await (const chunk of request) body += chunk.toString()
        expect(request.url).toBe('/emails')
        expect(request.method).toBe('POST')
        expect(request.headers.authorization).toBe('Bearer isolated-provider-key')
        calls++
        const id = `accepted_${randomUUID()}`
        recorded.push({ id, key: String(request.headers['idempotency-key']), body: JSON.parse(body) })
        await whileSending?.()
        if (mode === 'DISCONNECT') { request.socket.destroy(); return }
        response.setHeader('content-type', 'application/json')
        response.statusCode = mode === 'REJECT' ? 422 : mode === 'SERVER_ERROR' ? 500 : ['RATE_LIMIT', 'RATE_LIMIT_NO_HINT', 'QUOTA'].includes(mode) ? 429 : 200
        if (mode === 'RATE_LIMIT') response.setHeader('retry-after', '120')
        response.end(JSON.stringify(mode === 'MISSING_ID' ? {} : mode === 'QUOTA' ? { name: 'monthly_quota_exceeded' } : { id }))
      } catch { response.statusCode = 500; response.end('{}') }
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Loopback server did not start')
    base = `http://127.0.0.1:${address.port}`
    provider = new ResendMarketingDeliveryProvider({ apiKey: 'isolated-provider-key', from: 'STUVIN <sender@example.invalid>', webhookSecret: secret, fetchImpl: async (url, init) => {
      expect(String(url)).toBe('https://api.resend.com/emails')
      return fetch(`${base}/emails`, init)
    } })
    await owner.$executeRawUnsafe(`CREATE FUNCTION ${roleGuard}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId" = '${org}' AND current_user <> 'stuvin_app' THEN RAISE EXCEPTION 'STUVIN Marketing must use app role'; END IF; RETURN NEW; END $$`)
    for (const table of ['campaign_recipients', 'campaign_delivery_attempts', 'marketing_delivery_webhook_events']) await owner.$executeRawUnsafe(`CREATE TRIGGER ${roleGuard} BEFORE UPDATE ON ${table} FOR EACH ROW EXECUTE FUNCTION ${roleGuard}()`)
  }))
  beforeEach(() => afterPending(async () => { mode = 'ACCEPT'; calls = 0; recorded.length = 0; whileSending = undefined }))
  afterAll(async () => {
    await drain()
    try {
      for (const table of ['campaign_recipients', 'campaign_delivery_attempts', 'marketing_delivery_webhook_events']) await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${roleGuard} ON ${table}`)
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${roleGuard}()`)
      await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${fault} ON campaign_recipients`)
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`)
      const where = { organizationId: { in: [org, otherOrg] } }
      await db.automationExecutionAttempt.deleteMany({ where }); await db.automationStepExecution.deleteMany({ where }); await db.outboxEvent.deleteMany({ where }); await db.automationEnrollment.deleteMany({ where }); await db.automationJourneyVersion.deleteMany({ where }); await db.automationJourney.deleteMany({ where })
      await db.marketingDeliveryWebhookEvent.deleteMany({ where }); await db.campaignDeliveryAttempt.deleteMany({ where }); await db.campaignRecipient.deleteMany({ where }); await db.marketingCampaign.deleteMany({ where })
      await db.marketingSuppression.deleteMany({ where }); await db.marketingConsentRecord.deleteMany({ where }); await db.customerProfile.deleteMany({ where })
      await db.organization.deleteMany({ where: { id: { in: [org, otherOrg] } } })
    } finally {
      try {
        if (server?.listening) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
      } finally { await owner.$disconnect() }
    }

  })
  async function fixture(options: { organizationId?: string; consent?: boolean; future?: boolean } = {}) {
    const organizationId = options.organizationId ?? org
    const customer = await db.customerProfile.create({ data: { organizationId, fullName: 'STUVIN Marketing Recipient', email: `${randomUUID()}@example.invalid` } })
    if (options.consent !== false) await db.marketingConsentRecord.create({ data: { organizationId, subjectType: 'CUSTOMER', subjectId: customer.id, channel: 'EMAIL', status: 'GRANTED', source: 'ISOLATED_RUNTIME_TEST' } })
    const campaign = await db.marketingCampaign.create({ data: { organizationId, name: 'STUVIN Recorded Campaign', status: 'SCHEDULED', scheduleAt: new Date(Date.now() + (options.future ? 60_000 : -1000)), templateSnapshot: { subject: 'STUVIN recorded email', content: 'Plain text content', format: 'TEXT' }, expectedRecipientCount: 1 } })
    const recipient = await db.campaignRecipient.create({ data: { organizationId, campaignId: campaign.id, subjectType: 'CUSTOMER', subjectId: customer.id, destination: customer.email!, destinationHash: createHash('sha256').update(customer.email!).digest('hex') } })
    return { customer, campaign, recipient }
  }
  const service = () => trackedAsyncService(new CampaignExecutionService(undefined, provider), track)
  async function automation() {
    const { customer } = await fixture()
    const action = { actionType: 'SEND_EMAIL', subject: 'STUVIN follow-up', content: 'Recorded follow-up', format: 'TEXT' }
    const journey = await db.automationJourney.create({ data: { organizationId: org, name: 'STUVIN HTTP Journey', subjectType: 'CUSTOMER', status: 'PUBLISHED', createdBy: ctx.userId } })
    const version = await db.automationJourneyVersion.create({ data: { organizationId: org, journeyId: journey.id, versionNumber: 1, triggerDefinition: { type: 'customer.created' }, stepDefinition: [action], status: 'PUBLISHED' } })
    const enrollment = await db.automationEnrollment.create({ data: { organizationId: org, journeyId: journey.id, journeyVersionId: version.id, subjectType: 'CUSTOMER', subjectId: customer.id, sourceEventId: randomUUID(), sourceEventType: 'customer.created' } })
    const persistedAction = (version.stepDefinition as unknown[])[0]
    const step = await db.automationStepExecution.create({ data: { organizationId: org, enrollmentId: enrollment.id, stepIndex: 0, actionType: 'SEND_EMAIL', status: 'RUNNING', idempotencyKey: `org:${org}:enrollment:${enrollment.id}:step:0`, payloadHash: createHash('sha256').update(JSON.stringify(persistedAction)).digest('hex') } })
    const deliveryId = `automation:${step.id}:send_email`
    const outbox = await db.outboxEvent.create({ data: { organizationId: org, eventType: 'marketing.automation.send_email', idempotencyKey: deliveryId, payload: { deliveryId, idempotencyKey: step.idempotencyKey, deliveryState: 'PENDING', lockedUntil: null, lockedBy: null, leaseDurationMs: 30000, stepExecutionId: step.id, enrollmentId: enrollment.id, journeyId: journey.id, recipientEmail: customer.email!, subject: 'STUVIN follow-up', content: 'Recorded follow-up', format: 'TEXT', payloadHash: step.payloadHash } } })
    return { customer, journey, enrollment, step, outbox }
  }
  function webhook(record: typeof recorded[number], type = 'email.delivered', destination = record.body.to[0]!) {
    return JSON.stringify({ type, created_at: new Date().toISOString(), data: { email_id: record.id, to: [destination], tags: Object.fromEntries(record.body.tags.map(tag => [tag.name, tag.value])), ...(type === 'email.bounced' ? { bounce: { type: 'Permanent' } } : {}) } })
  }
  function signed(body: string, id = `event_${randomUUID()}`, timestamp = String(Math.floor(Date.now() / 1000))) {
    return { id, timestamp, signature: `v1,${createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update(`${id}.${timestamp}.${body}`).digest('base64')}` }
  }
  it('fails missing runtime configuration without claiming a recipient or fabricating a send', async () => {
    const { campaign, recipient } = await fixture()
    await expect(new CampaignExecutionService().executeCampaignDispatch(ctx, campaign.id)).rejects.toBeInstanceOf(ProductionProviderError)
    expect(await db.campaignRecipient.findUnique({ where: { id: recipient.id } })).toMatchObject({ status: 'PENDING', attemptCount: 0 })
    expect(await db.campaignDeliveryAttempt.count({ where: { campaignRecipientId: recipient.id } })).toBe(0)
    expect(calls).toBe(0)
  })
  it('sends once under concurrent execution, uses a stable key and makes no HTTP call inside a DB transaction', async () => {
    const { campaign, recipient } = await fixture()
    whileSending = async () => {
      // A second connection can lock this exact recipient while the provider is awaiting its response.
      // This would fail immediately if the send retained its claim transaction's row lock.
      await owner.$transaction(async tx => { await tx.$queryRaw`SELECT id FROM campaign_recipients WHERE id=${recipient.id} FOR UPDATE NOWAIT` })
      expect(await db.campaignRecipient.findUnique({ where: { id: recipient.id } })).toMatchObject({ status: 'PROCESSING', attemptCount: 1 })
    }
    const reports = await Promise.all([service().executeCampaignDispatch(ctx, campaign.id), service().executeCampaignDispatch(ctx, campaign.id)])
    expect(calls).toBe(1)
    expect(reports.reduce((sum, report) => sum + report.sentCount, 0)).toBe(1)
    expect(recorded[0]!.key).toBe(marketingDeliveryKey(org, `campaign:${recipient.id}`))
    expect(recorded[0]!.body.text).toBe('Plain text content')
    expect(recorded[0]!.body.html).toBeUndefined()
    expect(await db.marketingCampaign.findUnique({ where: { id: campaign.id } })).toMatchObject({ status: 'SENT', sentCount: 1, unknownCount: 0 })
    await service().executeCampaignDispatch(ctx, campaign.id)
    expect(calls).toBe(1)
  })
  it('honors the scheduled time, consent and cancellation without contacting the provider', async () => {
    const future = await fixture({ future: true })
    expect((await service().executeCampaignDispatch(ctx, future.campaign.id)).totalProcessed).toBe(0)
    const unconsented = await fixture({ consent: false })
    expect((await service().executeCampaignDispatch(ctx, unconsented.campaign.id)).suppressedCount).toBe(1)
    const canceled = await fixture()
    await db.marketingCampaign.update({ where: { id: canceled.campaign.id }, data: { status: 'CANCELLED' } })
    expect((await service().executeCampaignDispatch(ctx, canceled.campaign.id)).finalStatus).toBe('CANCELLED')
    expect(calls).toBe(0)
  })
  for (const outcome of ['DISCONNECT', 'MISSING_ID', 'SERVER_ERROR'] as const) {
    it(`quarantines ${outcome} outcomes and does not resend them`, async () => {
      const { campaign, recipient } = await fixture()
      mode = outcome
      expect(await service().executeCampaignDispatch(ctx, campaign.id)).toMatchObject({ sentCount: 0, unknownCount: 1, finalStatus: 'NEEDS_RECONCILIATION' })
      expect(await db.campaignRecipient.findUnique({ where: { id: recipient.id } })).toMatchObject({ status: 'UNKNOWN_RECONCILIATION_REQUIRED', providerMessageId: null })
      expect(await db.campaignDeliveryAttempt.findFirst({ where: { campaignRecipientId: recipient.id } })).toMatchObject({ status: 'UNKNOWN' })
      await service().executeCampaignDispatch(ctx, campaign.id)
      expect(calls).toBe(1)
    })
  }
  it('records an explicit rejection as failure and does not fabricate acceptance', async () => {
    const { campaign } = await fixture(); mode = 'REJECT'
    expect(await service().executeCampaignDispatch(ctx, campaign.id)).toMatchObject({ failedCount: 1, sentCount: 0, unknownCount: 0, finalStatus: 'FAILED' })
  })
  it('recovers a database failure after provider acceptance without resending, then accepts signed delivery evidence', async () => {
    const { campaign, recipient } = await fixture()
    try {
      await owner.$executeRawUnsafe(`CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id = '${recipient.id}' AND NEW.status::text = 'SENT' THEN RAISE EXCEPTION 'STUVIN settlement failure'; END IF; RETURN NEW; END $$`)
      await owner.$executeRawUnsafe(`CREATE TRIGGER ${fault} BEFORE UPDATE ON campaign_recipients FOR EACH ROW EXECUTE FUNCTION ${fault}()`)
      await expect(service().executeCampaignDispatch(ctx, campaign.id)).rejects.toThrow()
    } finally {
      await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${fault} ON campaign_recipients`)
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`)
    }
    // The lease timestamp is controlled to exercise recovery without sleeping.
    await withTenantContext(org, tx => tx.campaignRecipient.update({ where: { id: recipient.id }, data: { lockedUntil: new Date(Date.now() - 1000) } }))
    expect((await service().executeCampaignDispatch(ctx, campaign.id)).finalStatus).toBe('NEEDS_RECONCILIATION')
    expect(calls).toBe(1)
    const body = webhook(recorded[0]!), headers = signed(body)
    const receiver = new MarketingDeliveryWebhookService(provider)
    expect(await receiver.handle(body, headers)).toEqual({ status: 'PROCESSED' })
    expect(await receiver.handle(body, headers)).toEqual({ status: 'DUPLICATE' })
    expect(await db.campaignRecipient.findUnique({ where: { id: recipient.id } })).toMatchObject({ status: 'SENT', deliveryStatus: 'DELIVERED', providerMessageId: recorded[0]!.id })
    expect(await db.marketingCampaign.findUnique({ where: { id: campaign.id } })).toMatchObject({ sentCount: 1, unknownCount: 0, status: 'SENT' })
    expect(await withTenantContext(otherOrg, tx => tx.marketingDeliveryWebhookEvent.count({ where: { organizationId: org } }))).toBe(0)
  })
  it('rejects forged, stale, changed and cross-recipient webhook evidence', async () => {
    const { campaign } = await fixture(); await service().executeCampaignDispatch(ctx, campaign.id)
    const body = webhook(recorded[0]!), receiver = new MarketingDeliveryWebhookService(provider)
    await expect(receiver.handle(body, { ...signed(body), signature: 'v1,aW52YWxpZA==' })).rejects.toThrow()
    await expect(receiver.handle(body, signed(body, 'old-event', String(Math.floor(Date.now() / 1000) - 301)))).rejects.toThrow()
    await expect(receiver.handle(`${body} `, signed(body))).rejects.toThrow()
    const wrong = webhook(recorded[0]!, 'email.bounced', 'other@example.invalid')
    await expect(receiver.handle(wrong, signed(wrong))).rejects.toMatchObject({ statusCode: 409 })
    expect(await db.marketingSuppression.count({ where: { organizationId: org } })).toBe(0)
  })
  it('uses verified permanent bounce evidence and prevents replay or later events from clearing suppression', async () => {
    const { campaign, recipient } = await fixture(); await service().executeCampaignDispatch(ctx, campaign.id)
    const body = webhook(recorded[0]!, 'email.bounced'), headers = signed(body), receiver = new MarketingDeliveryWebhookService(provider)
    expect(await receiver.handle(body, headers)).toEqual({ status: 'SUPPRESSED' })
    expect(await receiver.handle(body, headers)).toEqual({ status: 'DUPLICATE' })
    const delivered = webhook(recorded[0]!)
    await receiver.handle(delivered, signed(delivered))
    expect(await db.campaignRecipient.findUnique({ where: { id: recipient.id } })).toMatchObject({ deliveryStatus: 'BOUNCED' })
    expect(await db.marketingSuppression.count({ where: { organizationId: org, destination: recipient.destination, reason: 'HARD_BOUNCE' } })).toBe(1)
  })
  it('denies cross-tenant campaign execution and invalid batch sizes', async () => {
    const { campaign } = await fixture({ organizationId: otherOrg })
    await expect(service().executeCampaignDispatch(ctx, campaign.id)).rejects.toMatchObject({ statusCode: 404 })
    for (const batch of [0, -1, 201, NaN, 1.1]) await expect(service().executeCampaignDispatch(ctx, campaign.id, batch)).rejects.toMatchObject({ statusCode: 400 })
    expect(calls).toBe(0)
  })
  it('records a signed failed campaign event without claiming success or letting a later sent event erase the failure', async () => {
    const { campaign, recipient } = await fixture(); mode = 'DISCONNECT'
    await service().executeCampaignDispatch(ctx, campaign.id)
    const receiver = new MarketingDeliveryWebhookService(provider), failed = webhook(recorded[0]!, 'email.failed')
    await receiver.handle(failed, signed(failed))
    expect(await db.campaignRecipient.findUnique({ where: { id: recipient.id } })).toMatchObject({ status: 'FAILED', deliveryStatus: 'FAILED', lastError: 'PROVIDER_DELIVERY_FAILED' })
    expect(await db.marketingCampaign.findUnique({ where: { id: campaign.id } })).toMatchObject({ status: 'FAILED', failedCount: 1, sentCount: 0, unknownCount: 0 })
    const sent = webhook(recorded[0]!, 'email.sent'); await receiver.handle(sent, signed(sent))
    expect(await db.campaignRecipient.findUnique({ where: { id: recipient.id } })).toMatchObject({ status: 'FAILED', deliveryStatus: 'FAILED' })
  })
  it('keeps an automation failed event from advancing its enrollment or being overwritten by a sent event', async () => {
    const { outbox, enrollment, step } = await automation(); mode = 'DISCONNECT'
    await trackedAsyncService(new AutomationExecutionService(undefined, provider), track).dispatchOutboxEvent(ctx, outbox.id)
    const receiver = new MarketingDeliveryWebhookService(provider), failed = webhook(recorded[0]!, 'email.failed')
    await receiver.handle(failed, signed(failed))
    const sent = webhook(recorded[0]!, 'email.sent'); await receiver.handle(sent, signed(sent))
    expect(await db.automationStepExecution.findUnique({ where: { id: step.id } })).toMatchObject({ status: 'FAILED', lastError: 'PROVIDER_DELIVERY_FAILED' })
    expect(await db.automationEnrollment.findUnique({ where: { id: enrollment.id } })).toMatchObject({ status: 'FAILED', currentStepIndex: 0 })
    expect((await db.outboxEvent.findUniqueOrThrow({ where: { id: outbox.id } })).payload).toMatchObject({ deliveryState: 'FAILED', deliveryStatus: 'FAILED' })
  })
  it('confirms an uncertain automation by signed webhook and advances its step once', async () => {
    const { enrollment, step, outbox } = await automation()
    mode = 'DISCONNECT'
    const execution = trackedAsyncService(new AutomationExecutionService(undefined, provider), track)
    expect(await execution.dispatchOutboxEvent(ctx, outbox.id)).toBe(false)
    await expect(execution.retryStepExecution(ctx, step.id)).rejects.toMatchObject({ code: 'UNSAFE_DELIVERY_RETRY' })
    await expect(execution.reconcileUnknownDelivery(ctx, outbox.id, 'MARK_SENT', 'A manual note without provider evidence')).rejects.toMatchObject({ code: 'PROVIDER_EVIDENCE_REQUIRED' })
    const body = webhook(recorded[0]!), receiver = new MarketingDeliveryWebhookService(provider), headers = signed(body)
    expect(await receiver.handle(body, headers)).toEqual({ status: 'PROCESSED' })
    expect(await receiver.handle(body, headers)).toEqual({ status: 'DUPLICATE' })
    expect(await db.automationStepExecution.findUnique({ where: { id: step.id } })).toMatchObject({ status: 'SUCCEEDED' })
    expect(await db.automationEnrollment.findUnique({ where: { id: enrollment.id } })).toMatchObject({ currentStepIndex: 1 })
    expect(await execution.reconcileUnknownDelivery(ctx, outbox.id, 'MARK_SENT', 'Already confirmed')).toBe(true)
    await expect(execution.retryStepExecution(ctx, step.id)).rejects.toMatchObject({ code: 'UNSAFE_DELIVERY_RETRY' })
    expect(calls).toBe(1)
  })
  it('fences a late automation response after lease expiry and never resends it automatically', async () => {
    const { outbox } = await automation(), execution = trackedAsyncService(new AutomationExecutionService(undefined, provider), track)
    whileSending = async () => {
      await withTenantContext(org, async tx => {
        const current = await tx.outboxEvent.findUniqueOrThrow({ where: { id: outbox.id } })
        await tx.outboxEvent.update({ where: { id: outbox.id }, data: { payload: { ...(current.payload as object), lockedUntil: new Date(Date.now() - 1000).toISOString() } } })
      })
    }
    expect(await execution.dispatchOutboxEvent(ctx, outbox.id)).toBe(false)
    expect((await db.outboxEvent.findUniqueOrThrow({ where: { id: outbox.id } })).payload).toMatchObject({ deliveryState: 'UNKNOWN_RECONCILIATION_REQUIRED' })
    expect(await execution.dispatchOutboxEvent(ctx, outbox.id, { isReconciliation: true })).toBe(false)
    expect(calls).toBe(1)
  })
  it('does not execute automation actions with read-only permissions', async () => {
    const { enrollment } = await automation()
    await expect(trackedAsyncService(new AutomationExecutionService(undefined, provider), track).executeEnrollmentStep({ ...ctx, permissions: ['marketing.read'] }, enrollment.id)).rejects.toThrow()
    expect(calls).toBe(0)
  })
  it('resets an explicitly rejected exhausted outbox for an authorized retry without looping or pretending it was sent', async () => {
    const { enrollment, outbox, step } = await automation(), execution = trackedAsyncService(new AutomationExecutionService(undefined, provider), track)
    mode = 'REJECT'
    expect(await execution.dispatchOutboxEvent(ctx, outbox.id)).toBe(false)
    expect(await execution.dispatchOutboxEvent(ctx, outbox.id)).toBe(false)
    expect(calls).toBe(1)
    expect(await db.automationEnrollment.findUnique({ where: { id: enrollment.id } })).toMatchObject({ status: 'FAILED', currentStepIndex: 0 })
    mode = 'ACCEPT'
    expect(await execution.retryStepExecution(ctx, step.id, { runImmediately: true })).toMatchObject({ status: 'COMPLETED', currentStepIndex: 1 })
    expect(calls).toBe(2)
    expect((await db.outboxEvent.findUniqueOrThrow({ where: { id: outbox.id } })).payload).toMatchObject({ deliveryState: 'SENT' })
  })
  it('persists provider Retry-After, rejects early manual retry and claims a due retry once with the same key', async () => {
    const { outbox, step } = await automation(), execution = trackedAsyncService(new AutomationExecutionService(undefined, provider), track)
    mode = 'RATE_LIMIT'
    const before = Date.now()
    expect(await execution.dispatchOutboxEvent(ctx, outbox.id)).toBe(false)
    const scheduled = await db.outboxEvent.findUniqueOrThrow({ where: { id: outbox.id } })
    expect(scheduled.status).toBe('RETRY')
    expect(scheduled.nextAttemptAt?.getTime()).toBeGreaterThanOrEqual(before + 120_000)
    expect(await trackedAsyncService(new AutomationExecutionService(undefined, provider), track).dispatchOutboxEvent(ctx, outbox.id)).toBe(false)
    await expect(execution.retryStepExecution(ctx, step.id)).rejects.toMatchObject({ code: 'DELIVERY_RETRY_NOT_DUE' })
    expect(calls).toBe(1)
    await db.outboxEvent.update({ where: { id: outbox.id }, data: { nextAttemptAt: new Date(Date.now() - 1000) } })
    mode = 'ACCEPT'
    await Promise.all([execution.dispatchOutboxEvent(ctx, outbox.id), execution.dispatchOutboxEvent(ctx, outbox.id)])
    expect(calls).toBe(2)
    expect(recorded[1]!.key).toBe(recorded[0]!.key)
    expect(await db.outboxEvent.findUnique({ where: { id: outbox.id } })).toMatchObject({ status: 'PROCESSED', nextAttemptAt: null })
  })
  it('bounds transient attempts and keeps a provider quota rejection terminal', async () => {
    const row = await automation(), execution = trackedAsyncService(new AutomationExecutionService(undefined, provider), track)
    mode = 'RATE_LIMIT'
    for (let attempt = 0; attempt < 3; attempt++) {
      await db.outboxEvent.update({ where: { id: row.outbox.id }, data: { nextAttemptAt: new Date(Date.now() - 1000) } })
      expect(await execution.dispatchOutboxEvent(ctx, row.outbox.id)).toBe(false)
    }
    expect(calls).toBe(3)
    expect(await db.outboxEvent.findUnique({ where: { id: row.outbox.id } })).toMatchObject({ status: 'DEAD_LETTER', nextAttemptAt: null })
    expect(await execution.dispatchOutboxEvent(ctx, row.outbox.id)).toBe(false)
    const quota = await automation(); mode = 'QUOTA'
    await execution.dispatchOutboxEvent(ctx, quota.outbox.id)
    expect(await db.outboxEvent.findUnique({ where: { id: quota.outbox.id } })).toMatchObject({ status: 'DEAD_LETTER', nextAttemptAt: null })
    expect(calls).toBe(4)
  })
  it('filters terminal and future deliveries before the tenant scan limit', async () => {
    const execution = trackedAsyncService(new AutomationExecutionService(undefined, provider), track), unknown = await automation()
    mode = 'DISCONNECT'; await execution.dispatchOutboxEvent(ctx, unknown.outbox.id)
    const future = await automation(); mode = 'RATE_LIMIT'; await execution.dispatchOutboxEvent(ctx, future.outbox.id)
    const ready = await automation(); mode = 'ACCEPT'
    for (const [index, row] of [unknown, future, ready].entries()) await db.outboxEvent.update({ where: { id: row.outbox.id }, data: { createdAt: new Date(index) } })
    const before = calls
    expect(await execution.processPendingOutboxDeliveries(ctx, 1)).toBe(1)
    expect(calls - before).toBe(1)
    expect(await db.outboxEvent.findUnique({ where: { id: ready.outbox.id } })).toMatchObject({ status: 'PROCESSED' })
    expect(await db.outboxEvent.findUnique({ where: { id: future.outbox.id } })).toMatchObject({ status: 'RETRY' })
  })
  it('uses increasing durable backoff when the provider does not supply Retry-After', async () => {
    const { outbox } = await automation(), execution = trackedAsyncService(new AutomationExecutionService(undefined, provider), track)
    mode = 'RATE_LIMIT_NO_HINT'
    for (const delay of [30_000, 60_000]) {
      const before = Date.now()
      expect(await execution.dispatchOutboxEvent(ctx, outbox.id)).toBe(false)
      const row = await db.outboxEvent.findUniqueOrThrow({ where: { id: outbox.id } })
      expect(row.nextAttemptAt!.getTime()).toBeGreaterThanOrEqual(before + delay)
      expect(row.nextAttemptAt!.getTime()).toBeLessThanOrEqual(Date.now() + delay)
      await db.outboxEvent.update({ where: { id: outbox.id }, data: { nextAttemptAt: new Date(Date.now() - 1000) } })
    }
    expect(calls).toBe(2)
  })
  for (const lockedUntil of [null, undefined] as const) {
    it(`recovers a PROCESSING outbox with missing lease ${lockedUntil} without sending again`, async () => {
      const { outbox } = await automation(), execution = trackedAsyncService(new AutomationExecutionService(undefined, provider), track)
      await db.outboxEvent.update({ where: { id: outbox.id }, data: { status: 'PROCESSING', createdAt: new Date(0), payload: { ...(outbox.payload as object), deliveryState: 'PROCESSING', lockedUntil } } })
      const before = calls
      await execution.processPendingOutboxDeliveries(ctx, 1)
      expect((await db.outboxEvent.findUniqueOrThrow({ where: { id: outbox.id } })).payload).toMatchObject({ deliveryState: 'UNKNOWN_RECONCILIATION_REQUIRED' })
      expect(calls).toBe(before)
    })
  }
})
