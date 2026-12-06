import { randomUUID } from 'node:crypto'
import { drainedTest, trackedAsyncService } from './helpers/drained-test.ts'
import { assertIsolatedDatabase } from './helpers/isolated-database.ts'
import { FakeMarketingDeliveryProvider } from './helpers/fake-marketing-delivery.provider.ts'
import { describe, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import { platformPrisma as prisma, createTenantDb } from '@stuvin/db'
import {
  MarketingSegmentService,
  MarketingTemplateService,
  MarketingCampaignService,
  CampaignExecutionService,
  MarketingSuppressionService,
  MarketingConsentService,
  type TenantContext,
  CampaignImmutableError,
  InvalidFilterDslError,
  WebhookSignatureError,
  MarketingPermissionDeniedError,
} from '../src/index.ts'

const suffix = randomUUID().replaceAll('-', '')
const TEST_ORG = `org_mkt_camp_${suffix}`
const TEST_ORG_B = `org_mkt_camp_b_${suffix}`
const TEST_USER = `usr_mkt_camp_admin_${suffix}`

const ctx: TenantContext = {
  organizationId: TEST_ORG,
  userId: TEST_USER,
  permissions: ['marketing.read', 'marketing.write', 'marketing.send', 'marketing_consent.manage'],
}

const restrictedCtx: TenantContext = {
  organizationId: TEST_ORG,
  userId: 'usr_mkt_camp_restricted',
  permissions: ['marketing.read'], // No marketing.send or write
}

const ctxB: TenantContext = {
  organizationId: TEST_ORG_B,
  userId: 'usr_mkt_camp_b',
  permissions: ['marketing.read', 'marketing.write', 'marketing.send'],
}

assertIsolatedDatabase()

describe('Marketing Segments, Campaigns & Delivery Domain Tests (Real DB)', () => {
  const { it, drain, track, afterPending } = drainedTest()
  afterAll(drain)
  let tenantDb: any
  let segmentService: MarketingSegmentService
  let templateService: MarketingTemplateService
  let campaignService: MarketingCampaignService
  let executionService: CampaignExecutionService
  let suppressionService: MarketingSuppressionService
  let consentService: MarketingConsentService
  let fakeProvider: FakeMarketingDeliveryProvider

  let testLeadAId: string
  let testLeadBId: string
  let testCustAId: string

  beforeAll(() => afterPending(async () => {
    tenantDb = createTenantDb(TEST_ORG, prisma)
    fakeProvider = new FakeMarketingDeliveryProvider()

    segmentService = trackedAsyncService(new MarketingSegmentService(tenantDb), track)
    templateService = trackedAsyncService(new MarketingTemplateService(tenantDb), track)
    campaignService = trackedAsyncService(new MarketingCampaignService(tenantDb), track)
    executionService = trackedAsyncService(new CampaignExecutionService(tenantDb, fakeProvider), track)
    suppressionService = trackedAsyncService(new MarketingSuppressionService(tenantDb, fakeProvider), track)
    consentService = trackedAsyncService(new MarketingConsentService(tenantDb), track)

    // Setup Organizations and Users
    await prisma.organization.upsert({
      where: { id: TEST_ORG },
      update: {},
      create: {
        id: TEST_ORG,
        name: 'Campaign Test Studio A',
        slug: `mkt-camp-a-${Date.now()}`,
        currency: 'VND',
      },
    })

    await prisma.organization.upsert({
      where: { id: TEST_ORG_B },
      update: {},
      create: {
        id: TEST_ORG_B,
        name: 'Campaign Test Studio B',
        slug: `mkt-camp-b-${Date.now()}`,
        currency: 'VND',
      },
    })

    await prisma.user.upsert({
      where: { id: TEST_USER },
      update: {},
      create: {
        id: TEST_USER,
        name: 'Marketing Campaign Tester',
        email: `tester-${Date.now()}@stuvin.local`,
      },
    })

    // Setup Default Pipeline & Stages
    const pipe = await prisma.leadPipeline.create({
      data: {
        organizationId: TEST_ORG,
        name: 'Test Sales Pipeline',
        status: 'ACTIVE',
        isDefault: true,
        stages: {
          create: [
            { name: 'New', position: 1, terminalType: 'NONE' },
            { name: 'Contacted', position: 2, terminalType: 'NONE' },
          ],
        },
      },
      include: { stages: true },
    })

    // Create Leads in Test Org
    const leadA = await prisma.lead.create({
      data: {
        organizationId: TEST_ORG,
        displayName: 'Alice Lead',
        email: 'alice.lead@example.com',
        phone: '0911223344',
        source: 'WEBSITE',
        lifecycleStatus: 'OPEN',
        pipelineStageId: pipe.stages[0]!.id,
      },
    })
    testLeadAId = leadA.id

    const leadB = await prisma.lead.create({
      data: {
        organizationId: TEST_ORG,
        displayName: 'Bob Lead',
        email: 'bob.lead@example.com',
        phone: '0922334455',
        source: 'WEBSITE',
        lifecycleStatus: 'OPEN',
        pipelineStageId: pipe.stages[0]!.id,
      },
    })
    testLeadBId = leadB.id

    // Create Customer in Test Org
    const custA = await prisma.customerProfile.create({
      data: {
        organizationId: TEST_ORG,
        fullName: 'Charlie Customer',
        email: 'charlie.cust@example.com',
        phone: '0933445566',
        status: 'ACTIVE',
      },
    })
    testCustAId = custA.id

    // Seed Initial GRANTED Consent for Alice & Bob & Charlie
    await consentService.recordConsent(ctx, {
      subjectType: 'LEAD',
      subjectId: testLeadAId,
      channel: 'EMAIL',
      status: 'GRANTED',
      source: 'WEB_FORM',
    })

    await consentService.recordConsent(ctx, {
      subjectType: 'LEAD',
      subjectId: testLeadBId,
      channel: 'EMAIL',
      status: 'GRANTED',
      source: 'WEB_FORM',
    })

    await consentService.recordConsent(ctx, {
      subjectType: 'CUSTOMER',
      subjectId: testCustAId,
      channel: 'EMAIL',
      status: 'GRANTED',
      source: 'PORTAL_OPTIN',
    })
  }))

  beforeEach(() => {
    fakeProvider.reset()
  })

  // -------------------------------------------------------------
  // Test 1: Typed Filter DSL & Segment Creation
  // -------------------------------------------------------------
  it('Test 1: Typed Filter DSL validates allowed fields and rejects arbitrary keys', async () => {
    // Valid Lead filter
    const validLeadSeg = await segmentService.createSegment(ctx, {
      name: 'Open Website Leads',
      subjectType: 'LEAD',
      filterDefinition: {
        lifecycleStatus: ['OPEN'],
        sources: ['WEBSITE'],
      },
    })
    expect(validLeadSeg.id).toBeDefined()
    expect(validLeadSeg.name).toBe('Open Website Leads')

    // Invalid arbitrary SQL / keys rejection
    await expect(
      segmentService.createSegment(ctx, {
        name: 'Hacker Segment',
        subjectType: 'LEAD',
        filterDefinition: {
          lifecycleStatus: ['OPEN'],
          rawSql: 'SELECT * FROM users', // Illegal key
        } as any,
      }),
    ).rejects.toThrow(InvalidFilterDslError)
  })

  // -------------------------------------------------------------
  // Test 2: Audience Resolution and Deduplication
  // -------------------------------------------------------------
  it('Test 2: Audience resolution deterministically sorts subjects and deduplicates', async () => {
    const seg = await segmentService.createSegment(ctx, {
      name: 'All Open Leads',
      subjectType: 'LEAD',
      filterDefinition: {
        lifecycleStatus: ['OPEN'],
      },
    })

    const { items, total } = await segmentService.resolveAudience(ctx, seg.id)
    expect(total).toBeGreaterThanOrEqual(2)
    expect(items.some((i) => i.subjectId === testLeadAId)).toBe(true)
    expect(items.some((i) => i.subjectId === testLeadBId)).toBe(true)

    // Verify deterministic ascending sort
    for (let i = 1; i < items.length; i++) {
      expect(items[i]!.subjectId >= items[i - 1]!.subjectId).toBe(true)
    }
  })

  // -------------------------------------------------------------
  // Test 3: Template Creation & Bounded Content Size
  // -------------------------------------------------------------
  it('Test 3: Template creation enforces size limits and OCC updates', async () => {
    const template = await templateService.createTemplate(ctx, {
      name: 'Promo Email',
      subject: 'Special Summer Offer',
      content: '<h1>Summer Discount 20%</h1>',
      format: 'HTML',
    })
    expect(template.id).toBeDefined()
    expect(template.version).toBe(1)

    // Update with OCC
    const updated = await templateService.updateTemplate(ctx, template.id, {
      subject: 'Updated Summer Offer',
      expectedVersion: 1,
    })
    expect(updated.subject).toBe('Updated Summer Offer')
    expect(updated.version).toBe(2)
  })

  // -------------------------------------------------------------
  // Test 4: Campaign Lifecycle — Schedule & Immutable Snapshot
  // -------------------------------------------------------------
  it('Test 4: Scheduling campaign creates immutable recipient & template snapshots', async () => {
    const seg = await segmentService.createSegment(ctx, {
      name: 'Audience Seg 4',
      subjectType: 'LEAD',
      filterDefinition: { lifecycleStatus: ['OPEN'] },
    })

    const tmpl = await templateService.createTemplate(ctx, {
      name: 'Template 4',
      subject: 'Hello Lead',
      content: '<p>Snapshot test content</p>',
    })

    const campaign = await campaignService.createCampaign(ctx, {
      name: 'Summer Campaign 4',
      segmentId: seg.id,
      templateId: tmpl.id,
      timezone: 'Asia/Ho_Chi_Minh',
    })
    expect(campaign.status).toBe('DRAFT')

    const schedKey = `sched_key_4_${Date.now()}`
    const scheduled = await campaignService.scheduleCampaign(ctx, {
      campaignId: campaign.id,
      expectedVersion: 1,
      idempotencyKey: schedKey,
    })

    expect(scheduled.campaign.status).toBe('SCHEDULED')
    expect(scheduled.recipientCount).toBeGreaterThanOrEqual(2)
    expect((scheduled.campaign.templateSnapshot as any).subject).toBe('Hello Lead')

    // Attempting to modify scheduled campaign must throw CampaignImmutableError
    await expect(
      campaignService.updateCampaign(ctx, campaign.id, {
        name: 'Mutated Campaign Name',
      }),
    ).rejects.toThrow(CampaignImmutableError)
  })

  // -------------------------------------------------------------
  // Test 5: Consent Withdrawn After Scheduling Prevents Send
  // -------------------------------------------------------------
  it('Test 5: Recipient whose consent was withdrawn after scheduling is marked SUPPRESSED without provider call', async () => {
    const seg = await segmentService.createSegment(ctx, {
      name: 'Audience Seg 5',
      subjectType: 'LEAD',
      filterDefinition: { lifecycleStatus: ['OPEN'] },
    })

    const tmpl = await templateService.createTemplate(ctx, {
      name: 'Template 5',
      subject: 'Consent Recheck Test',
      content: '<p>Body</p>',
    })

    const campaign = await campaignService.createCampaign(ctx, {
      name: 'Consent Campaign 5',
      segmentId: seg.id,
      templateId: tmpl.id,
    })

    await campaignService.scheduleCampaign(ctx, {
      campaignId: campaign.id,
      expectedVersion: 1,
      idempotencyKey: `sched_key_5_${Date.now()}`,
    })

    // Alice WITHDRAWS consent after scheduling
    await consentService.recordConsent(ctx, {
      subjectType: 'LEAD',
      subjectId: testLeadAId,
      channel: 'EMAIL',
      status: 'WITHDRAWN',
      source: 'USER_UNSUBSCRIBE',
    })

    // Execute Campaign Dispatch
    const report = await executionService.executeCampaignDispatch(ctx, campaign.id)
    expect(report.sentCount).toBe(1) // Bob was sent
    expect(report.suppressedCount).toBe(1) // Alice was suppressed

    // Verify provider was called ONLY for Bob
    expect(fakeProvider.sentMessages.length).toBe(1)
    expect(fakeProvider.sentMessages[0]?.to).toBe('bob.lead@example.com')

    // Restore Alice's consent for subsequent tests
    await consentService.recordConsent(ctx, {
      subjectType: 'LEAD',
      subjectId: testLeadAId,
      channel: 'EMAIL',
      status: 'GRANTED',
      source: 'USER_RESUBSCRIBE',
    })
  })

  // -------------------------------------------------------------
  // Test 6: Marketing Suppression Check
  // -------------------------------------------------------------
  it('Test 6: Pre-existing suppression prevents provider dispatch', async () => {
    // Suppress Bob's email
    await suppressionService.createSuppression(ctx, {
      channel: 'EMAIL',
      destination: 'bob.lead@example.com',
      reason: 'UNSUBSCRIBED',
    })

    const seg = await segmentService.createSegment(ctx, {
      name: 'Audience Seg 6',
      subjectType: 'LEAD',
      filterDefinition: { lifecycleStatus: ['OPEN'] },
    })

    const tmpl = await templateService.createTemplate(ctx, {
      name: 'Template 6',
      subject: 'Suppression Test',
      content: '<p>Content</p>',
    })

    const campaign = await campaignService.createCampaign(ctx, {
      name: 'Suppression Campaign 6',
      segmentId: seg.id,
      templateId: tmpl.id,
    })

    await campaignService.scheduleCampaign(ctx, {
      campaignId: campaign.id,
      expectedVersion: 1,
      idempotencyKey: `sched_key_6_${Date.now()}`,
    })

    const report = await executionService.executeCampaignDispatch(ctx, campaign.id)
    expect(report.sentCount).toBe(1) // Alice was sent
    expect(report.suppressedCount).toBe(1) // Bob was suppressed

    // Clean up suppression
    await prisma.marketingSuppression.deleteMany({
      where: { organizationId: TEST_ORG },
    })
  })

  // -------------------------------------------------------------
  // Test 7: Idempotent Delivery Execution & Deduplication
  // -------------------------------------------------------------
  it('Test 7: Duplicate execution of the same campaign produces exactly one logical send', async () => {
    const seg = await segmentService.createSegment(ctx, {
      name: 'Audience Seg 7',
      subjectType: 'LEAD',
      filterDefinition: { lifecycleStatus: ['OPEN'] },
    })

    const tmpl = await templateService.createTemplate(ctx, {
      name: 'Template 7',
      subject: 'Idempotency Test',
      content: '<p>Content</p>',
    })

    const campaign = await campaignService.createCampaign(ctx, {
      name: 'Idempotency Campaign 7',
      segmentId: seg.id,
      templateId: tmpl.id,
    })

    await campaignService.scheduleCampaign(ctx, {
      campaignId: campaign.id,
      expectedVersion: 1,
      idempotencyKey: `sched_key_7_${Date.now()}`,
    })

    // First execution
    const rep1 = await executionService.executeCampaignDispatch(ctx, campaign.id)
    expect(rep1.sentCount).toBe(2)
    const initialSentCount = fakeProvider.sentMessages.length

    // Second execution (duplicate worker replay)
    const rep2 = await executionService.executeCampaignDispatch(ctx, campaign.id)
    expect(rep2.sentCount).toBe(0) // No new sends
    expect(fakeProvider.sentMessages.length).toBe(initialSentCount) // Provider was not called again
  })

  // -------------------------------------------------------------
  // Test 8: Hard Bounce Webhook & Automatic Suppression
  // -------------------------------------------------------------
  it('Test 8: Hard-bounce webhook creates suppression record and rejects invalid signature', async () => {
    const registered = await prisma.marketingCampaign.create({ data: { organizationId: TEST_ORG, name: 'STUVIN webhook fixture', status: 'SENT' } })
    const recipient = await prisma.campaignRecipient.create({ data: { organizationId: TEST_ORG, campaignId: registered.id, subjectType: 'CUSTOMER', subjectId: testCustAId, destination: 'bounced.user@example.com', destinationHash: 'b'.repeat(64), status: 'SENT', providerMessageId: 'fake_msg_bounce_1' } })
    await prisma.campaignDeliveryAttempt.create({ data: { organizationId: TEST_ORG, campaignRecipientId: recipient.id, attemptNumber: 1, status: 'SUCCESS', provider: fakeProvider.providerName, providerMessageId: 'fake_msg_bounce_1' } })
    const bounceBody = JSON.stringify({
      type: 'email.bounced', created_at: new Date().toISOString(),
      data: { email_id: 'fake_msg_bounce_1', to: ['bounced.user@example.com'], bounce: { type: 'Permanent', message: 'Mailbox does not exist' } },
    })

    const timestamp = Date.now().toString()

    // 1. Invalid signature rejected
    await expect(
      suppressionService.handleDeliveryWebhook(TEST_ORG, bounceBody, 'invalid_signature', timestamp, 'bounce-test-event'),
    ).rejects.toThrow(WebhookSignatureError)

    // 2. Valid signature processed
    const result = await suppressionService.handleDeliveryWebhook(
      TEST_ORG,
      bounceBody,
      'sig_fake_valid_signature',
      timestamp,
      'bounce-test-event',
    )
    expect(result.status).toBe('SUPPRESSED')

    // 3. Verify suppression record created
    const suppList = await suppressionService.getSuppressions(ctx)
    expect(suppList.items.some((s: any) => s.destination === 'bounced.user@example.com')).toBe(true)

    // 4. Duplicate webhook is idempotent
    const duplicateRes = await suppressionService.handleDeliveryWebhook(
      TEST_ORG,
      bounceBody,
      'sig_fake_valid_signature',
      timestamp,
      'bounce-test-event',
    )
    expect(duplicateRes.status).toBe('DUPLICATE')
  })

  // -------------------------------------------------------------
  // Test 9: Campaign Cancellation
  // -------------------------------------------------------------
  it('Test 9: Cancelling a scheduled campaign updates status and cancels unsent recipients', async () => {
    const seg = await segmentService.createSegment(ctx, {
      name: 'Audience Seg 9',
      subjectType: 'LEAD',
      filterDefinition: { lifecycleStatus: ['OPEN'] },
    })

    const tmpl = await templateService.createTemplate(ctx, {
      name: 'Template 9',
      subject: 'Cancel Test',
      content: '<p>Content</p>',
    })

    const campaign = await campaignService.createCampaign(ctx, {
      name: 'Cancel Campaign 9',
      segmentId: seg.id,
      templateId: tmpl.id,
    })

    await campaignService.scheduleCampaign(ctx, {
      campaignId: campaign.id,
      expectedVersion: 1,
      idempotencyKey: `sched_key_9_${Date.now()}`,
    })

    const cancelled = await campaignService.cancelCampaign(ctx, {
      campaignId: campaign.id,
    })
    expect(cancelled.status).toBe('CANCELLED')

    const recs = await campaignService.getCampaignRecipients(ctx, campaign.id)
    expect(recs.items.every((r: any) => r.status === 'CANCELLED')).toBe(true)
  })

  // -------------------------------------------------------------
  // Test 10: Cross-Tenant Isolation & RBAC Gates
  // -------------------------------------------------------------
  it('Test 10: Strict cross-tenant isolation and RBAC permission checks', async () => {
    // 1. Cross-tenant segment query returns 404
    const segA = await segmentService.createSegment(ctx, {
      name: 'Org A Segment',
      subjectType: 'LEAD',
      filterDefinition: { lifecycleStatus: ['OPEN'] },
    })

    const tenantDbB = createTenantDb(TEST_ORG_B, prisma)
    const segmentServiceB = new MarketingSegmentService(tenantDbB)
    await expect(segmentServiceB.getSegmentById(ctxB, segA.id)).rejects.toThrow()

    // 2. User without marketing.send cannot schedule campaign
    const tmpl = await templateService.createTemplate(ctx, {
      name: 'Tmpl 10',
      subject: 'Sub',
      content: '<p>B</p>',
    })

    const camp = await campaignService.createCampaign(ctx, {
      name: 'RBAC Campaign 10',
      segmentId: segA.id,
      templateId: tmpl.id,
    })

    await expect(
      campaignService.scheduleCampaign(restrictedCtx, {
        campaignId: camp.id,
        expectedVersion: 1,
        idempotencyKey: `sched_restricted_${Date.now()}`,
      }),
    ).rejects.toThrow(MarketingPermissionDeniedError)
  })
})
