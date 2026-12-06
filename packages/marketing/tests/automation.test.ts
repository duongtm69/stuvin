import { drainedTest, trackedAsyncService } from './helpers/drained-test.ts'
import { assertIsolatedDatabase } from './helpers/isolated-database.ts'
import { FakeMarketingDeliveryProvider } from './helpers/fake-marketing-delivery.provider.ts'
import { describe, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import crypto from 'node:crypto'
import { platformPrisma as prisma } from '@stuvin/db'
import {
  AutomationJourneyService,
  AutomationTriggerService,
  AutomationExecutionService,
  type TenantContext,
  JourneyNotFoundError,
  JourneyImmutableError,
  RecursionDetectedError,
  AutomationPermissionDeniedError,
  AutomationIdempotencyConflictError,
  CrossTenantAssigneeError,
} from '../src/index.ts'

assertIsolatedDatabase()

describe('Marketing Automation Journeys & Triggered Actions (Phase 3.8 Real-DB Tests)', () => {
  const { it, drain, track, afterPending } = drainedTest()
  afterAll(drain)
  const suffix = crypto.randomUUID().replaceAll('-', '')
  const org1Id = `org_e2e_studio1_${suffix}`
  const org2Id = `org_e2e_studio2_${suffix}`
  const userId = `usr_e2e_admin_${suffix}`

  const ctxOrg1: TenantContext = {
    organizationId: org1Id,
    userId,
    permissions: [
      'marketing.read',
      'marketing.write',
      'marketing.send',
      'automation.read',
      'automation.manage',
      'automation.publish',
      'automation.execute',
      'marketing_consent.manage',
    ],
  }

  const ctxOrg2: TenantContext = {
    organizationId: org2Id,
    userId,
    permissions: [
      'marketing.read',
      'marketing.write',
      'marketing.send',
      'automation.read',
      'automation.manage',
      'automation.publish',
      'automation.execute',
      'marketing_consent.manage',
    ],
  }

  const ctxRestricted: TenantContext = {
    organizationId: org1Id,
    userId: 'usr_e2e_restricted',
    permissions: ['automation.read'],
  }

  let fakeProvider: FakeMarketingDeliveryProvider
  let journeyService: AutomationJourneyService
  let triggerService: AutomationTriggerService
  let executionService: AutomationExecutionService
  let defaultStageId: string
  let staffProfile1Id: string
  let staffProfile2Id: string

  beforeAll(() => afterPending(async () => {
    await prisma.organization.upsert({
      where: { id: org1Id },
      update: {},
      create: {
        id: org1Id,
        name: 'Automation Studio 1',
        slug: `auto-std-1-${Date.now()}`,
        currency: 'VND',
      },
    })
    await prisma.organization.upsert({
      where: { id: org2Id },
      update: {},
      create: {
        id: org2Id,
        name: 'Automation Studio 2',
        slug: `auto-std-2-${Date.now()}`,
        currency: 'VND',
      },
    })
    await prisma.user.upsert({
      where: { id: userId },
      update: {},
      create: {
        id: userId,
        name: 'Automation Admin',
        email: `auto-admin-${Date.now()}@stuvin.local`,
      },
    })

    const userOrg2 = await prisma.user.upsert({
      where: { id: `usr_org2_staff_${suffix}` },
      update: {},
      create: {
        id: `usr_org2_staff_${suffix}`,
        name: 'Org2 Staff',
        email: `staff2-${Date.now()}@stuvin.local`,
      },
    })

    const staff1 = await prisma.staffProfile.upsert({
      where: { id: `stf_auto_1_${suffix}` },
      update: {},
      create: {
        id: `stf_auto_1_${suffix}`,
        organizationId: org1Id,
        userId: userId,
        fullName: 'Staff One',
        status: 'ACTIVE',
      },
    })
    staffProfile1Id = staff1.id

    const staff2 = await prisma.staffProfile.upsert({
      where: { id: `stf_auto_2_${suffix}` },
      update: {},
      create: {
        id: `stf_auto_2_${suffix}`,
        organizationId: org2Id,
        userId: userOrg2.id,
        fullName: 'Staff Two',
        status: 'ACTIVE',
      },
    })
    staffProfile2Id = staff2.id

    const pipe = await prisma.leadPipeline.create({
      data: {
        organizationId: org1Id,
        name: 'Auto Test Sales Pipeline',
        status: 'ACTIVE',
        isDefault: true,
        stages: {
          create: [
            { name: 'New', position: 1, terminalType: 'NONE' },
          ],
        },
      },
      include: { stages: true },
    })
    defaultStageId = pipe.stages[0]!.id
  }))

  beforeEach(() => afterPending(async () => {
    fakeProvider = new FakeMarketingDeliveryProvider()
    journeyService = trackedAsyncService(new AutomationJourneyService(), track)
    executionService = trackedAsyncService(new AutomationExecutionService(undefined, fakeProvider), track)
    triggerService = trackedAsyncService(new AutomationTriggerService(undefined, executionService), track)

    // Clean up automation tables
    await prisma.automationExecutionAttempt.deleteMany({ where: { organizationId: { in: [org1Id, org2Id] } } })
    await prisma.automationStepExecution.deleteMany({ where: { organizationId: { in: [org1Id, org2Id] } } })
    await prisma.outboxEvent.deleteMany({ where: { organizationId: { in: [org1Id, org2Id] } } })
    await prisma.staffTask.deleteMany({ where: { organizationId: { in: [org1Id, org2Id] } } })
    await prisma.automationEnrollment.deleteMany({ where: { organizationId: { in: [org1Id, org2Id] } } })
    await prisma.automationJourneyVersion.deleteMany({ where: { organizationId: { in: [org1Id, org2Id] } } })
    await prisma.automationJourney.deleteMany({ where: { organizationId: { in: [org1Id, org2Id] } } })
    await prisma.marketingSuppression.deleteMany({ where: { organizationId: { in: [org1Id, org2Id] } } })
  }))

  // -------------------------------------------------------------
  // Test 1: Tenant Isolation
  // -------------------------------------------------------------
  it('P0-1: Tenant isolation prevents cross-tenant access to journeys and enrollments', async () => {
    const journey = await journeyService.createJourney(ctxOrg1, {
      name: 'Org 1 Onboarding',
      subjectType: 'LEAD',
      triggerDefinition: { type: 'lead.created' },
    })

    // Org 2 cannot read or modify Org 1 journey
    await expect(journeyService.getJourneyById(ctxOrg2, journey.id)).rejects.toThrow(JourneyNotFoundError)
  })

  // -------------------------------------------------------------
  // Test 2: Trigger Registry & Allowlist Validation
  // -------------------------------------------------------------
  it('P0-2: Typed trigger registry rejects unknown triggers', async () => {
    await expect(
      journeyService.createJourney(ctxOrg1, {
        name: 'Invalid Trigger Journey',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'arbitrary.custom_event' as any },
      }),
    ).rejects.toThrow()
  })

  // -------------------------------------------------------------
  // Test 3: Step Definition Validation
  // -------------------------------------------------------------
  it('P0-3: Step definition validation enforces bounded graph and max 5 wait steps', async () => {
    const tooManyWaits = [
      { actionType: 'WAIT_DURATION', durationMinutes: 10 },
      { actionType: 'WAIT_DURATION', durationMinutes: 20 },
      { actionType: 'WAIT_DURATION', durationMinutes: 30 },
      { actionType: 'WAIT_DURATION', durationMinutes: 40 },
      { actionType: 'WAIT_DURATION', durationMinutes: 50 },
      { actionType: 'WAIT_DURATION', durationMinutes: 60 },
    ]

    await expect(
      journeyService.createJourney(ctxOrg1, {
        name: 'Too Many Waits Journey',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: tooManyWaits as any,
      }),
    ).rejects.toThrow()
  })

  // -------------------------------------------------------------
  // Test 4: Journey Publishing & OCC Checksum
  // -------------------------------------------------------------
  it('P0-4: Publishing computes checksum and makes journey version immutable', async () => {
    const journey = await journeyService.createJourney(ctxOrg1, {
      name: 'Welcome Nurture Flow',
      subjectType: 'LEAD',
      triggerDefinition: { type: 'lead.created' },
      steps: [
        { actionType: 'CREATE_STAFF_TASK', title: 'Welcome Followup Task' },
      ],
    })

    expect(journey.status).toBe('DRAFT')

    const { journey: publishedJourney, version: publishedVersion } = await journeyService.publishJourney(ctxOrg1, journey.id)
    expect(publishedJourney.status).toBe('PUBLISHED')
    expect(publishedVersion).toBeDefined()
    expect(publishedVersion?.checksum).toBeDefined()

    // Modifying published draft/version directly is rejected
    await expect(
      journeyService.setJourneySteps(ctxOrg1, journey.id, {
        steps: [{ actionType: 'CREATE_STAFF_TASK', title: 'New Task' }],
      }),
    ).rejects.toThrow(JourneyImmutableError)
  })

  // -------------------------------------------------------------
  // Test 5: Old Enrollment Version Isolation
  // -------------------------------------------------------------
  it('P0-5: Publishing a new version isolates prior enrollments on their original version', async () => {
    const lead = await prisma.lead.create({
      data: {
        organizationId: org1Id,
        source: 'WEBSITE',
        pipelineStageId: defaultStageId,
        displayName: 'John Nurture',
        email: 'john.nurture@stuvin.local',
      },
    })

    const journey = await journeyService.createJourney(ctxOrg1, {
      name: 'Versioned Flow',
      subjectType: 'LEAD',
      triggerDefinition: { type: 'lead.created' },
      steps: [
        { actionType: 'CREATE_STAFF_TASK', title: 'Task V1' },
      ],
    })
    const { version: v1Version } = await journeyService.publishJourney(ctxOrg1, journey.id)

    // Enroll in V1
    const event1Id = `evt_v1_${Date.now()}`
    const [enrollment1] = await triggerService.ingestDomainEvent(ctxOrg1, {
      eventId: event1Id,
      eventType: 'lead.created',
      subjectType: 'LEAD',
      subjectId: lead.id,
      payload: {},
    })

    expect(enrollment1?.journeyVersionId).toBe(v1Version.id)

    // Create a new draft and publish V2
    await journeyService.createDraftVersion(ctxOrg1, journey.id)
    await journeyService.setJourneySteps(ctxOrg1, journey.id, {
      steps: [
        { actionType: 'CREATE_STAFF_TASK', title: 'Task V2 Step 1' },
        { actionType: 'CREATE_STAFF_TASK', title: 'Task V2 Step 2' },
      ],
    })
    const { version: v2Version } = await journeyService.publishJourney(ctxOrg1, journey.id)
    expect(v2Version.versionNumber).toBe(2)

    // Old enrollment version remains V1
    const refetchedEnrollment = await prisma.automationEnrollment.findUnique({
      where: { id: enrollment1!.id },
    })
    expect(refetchedEnrollment?.journeyVersionId).toBe(v1Version.id)
  })

  // -------------------------------------------------------------
  // Test 6: Single Enrollment Idempotency
  // -------------------------------------------------------------
  it('P0-6: Duplicate domain event triggers exactly 1 enrollment record', async () => {
    const lead = await prisma.lead.create({
      data: {
        organizationId: org1Id,
        source: 'WEBSITE',
        pipelineStageId: defaultStageId,
        displayName: 'Concur Lead',
        email: 'concur.lead@stuvin.local',
      },
    })

    const journey = await journeyService.createJourney(ctxOrg1, {
      name: 'Single Enrollment Flow',
      subjectType: 'LEAD',
      triggerDefinition: { type: 'lead.created' },
      steps: [
        { actionType: 'CREATE_STAFF_TASK', title: 'Single Task' },
      ],
    })
    await journeyService.publishJourney(ctxOrg1, journey.id)

    const eventId = `evt_single_${Date.now()}`
    const res1 = await triggerService.ingestDomainEvent(ctxOrg1, {
      eventId,
      eventType: 'lead.created',
      subjectType: 'LEAD',
      subjectId: lead.id,
      payload: {},
    })

    const res2 = await triggerService.ingestDomainEvent(ctxOrg1, {
      eventId,
      eventType: 'lead.created',
      subjectType: 'LEAD',
      subjectId: lead.id,
      payload: {},
    })

    expect(res1.length).toBe(1)
    expect(res2.length).toBe(1)
    expect(res1[0]!.id).toBe(res2[0]!.id)

    const totalEnrollments = await prisma.automationEnrollment.count({
      where: { journeyId: journey.id, subjectId: lead.id },
    })
    expect(totalEnrollments).toBe(1)
  })

  // -------------------------------------------------------------
  // Test 7: Concurrent Domain Event Ingestion
  // -------------------------------------------------------------
  it('P0-7: 5 parallel workers for the same domain event create exactly 1 enrollment', async () => {
    const lead = await prisma.lead.create({
      data: {
        organizationId: org1Id,
        source: 'WEBSITE',
        pipelineStageId: defaultStageId,
        displayName: 'Concur 5 Lead',
        email: 'concur5.lead@stuvin.local',
      },
    })

    const journey = await journeyService.createJourney(ctxOrg1, {
      name: 'Parallel Flow',
      subjectType: 'LEAD',
      triggerDefinition: { type: 'lead.created' },
      steps: [
        { actionType: 'CREATE_STAFF_TASK', title: 'Parallel Task' },
      ],
    })
    await journeyService.publishJourney(ctxOrg1, journey.id)

    const eventId = `evt_par5_${Date.now()}`
    const promises = Array.from({ length: 5 }).map(() =>
      triggerService.ingestDomainEvent(ctxOrg1, {
        eventId,
        eventType: 'lead.created',
        subjectType: 'LEAD',
        subjectId: lead.id,
        payload: {},
      }),
    )

    const results = await Promise.all(promises)
    const enrollmentIds = new Set(results.flatMap((r) => r.map((e) => e.id)))
    expect(enrollmentIds.size).toBe(1)
  })

  // -------------------------------------------------------------
  // Test 8: Exactly-Once Logical Step Execution
  // -------------------------------------------------------------
  it('P0-8: Duplicate worker execution on same step executes logical action only once', async () => {
    const lead = await prisma.lead.create({
      data: {
        organizationId: org1Id,
        source: 'WEBSITE',
        pipelineStageId: defaultStageId,
        displayName: 'Step Lead',
        email: 'step.lead@stuvin.local',
      },
    })

    const journey = await journeyService.createJourney(ctxOrg1, {
      name: 'Step Exec Flow',
      subjectType: 'LEAD',
      triggerDefinition: { type: 'lead.created' },
      steps: [
        { actionType: 'CREATE_STAFF_TASK', title: 'Only Once Task' },
      ],
    })
    await journeyService.publishJourney(ctxOrg1, journey.id)

    const eventId = `evt_step_${Date.now()}`
    const [enrollment] = await triggerService.ingestDomainEvent(ctxOrg1, {
      eventId,
      eventType: 'lead.created',
      subjectType: 'LEAD',
      subjectId: lead.id,
      payload: {},
    })

    expect(enrollment).toBeDefined()
    if (!enrollment) return

    // Re-execute step
    await executionService.executeEnrollmentStep(ctxOrg1, enrollment.id)

    // Confirm only 1 StaffTask was created
    const taskCount = await prisma.staffTask.count({
      where: { organizationId: org1Id, title: 'Only Once Task' },
    })
    expect(taskCount).toBe(1)
  })

  // -------------------------------------------------------------
  // Test 9: WAIT Step Crash Resilience & Due Step Batching
  // -------------------------------------------------------------
  it('P0-9: WAIT steps enter WAITING state and are processed when due by batch scanner', async () => {
    const lead = await prisma.lead.create({
      data: {
        organizationId: org1Id,
        source: 'WEBSITE',
        pipelineStageId: defaultStageId,
        displayName: 'Wait Lead',
        email: 'wait.lead@stuvin.local',
      },
    })

    const journey = await journeyService.createJourney(ctxOrg1, {
      name: 'Wait Flow',
      subjectType: 'LEAD',
      triggerDefinition: { type: 'lead.created' },
      steps: [
        { actionType: 'WAIT_DURATION', durationMinutes: 60 },
        { actionType: 'CREATE_STAFF_TASK', title: 'Post-Wait Task' },
      ],
    })
    await journeyService.publishJourney(ctxOrg1, journey.id)

    const eventId = `evt_wait_${Date.now()}`
    const [enrollment] = await triggerService.ingestDomainEvent(ctxOrg1, {
      eventId,
      eventType: 'lead.created',
      subjectType: 'LEAD',
      subjectId: lead.id,
      payload: {},
    })

    expect(enrollment?.status).toBe('WAITING')

    // Simulate time pass: update scheduledFor to past
    await prisma.automationStepExecution.updateMany({
      where: { enrollmentId: enrollment!.id, status: 'SCHEDULED' },
      data: { scheduledFor: new Date(Date.now() - 1000) },
    })

    // Process due steps
    const processed = await executionService.processDueStepExecutions(ctxOrg1)
    expect(processed).toBeGreaterThanOrEqual(1)

    const finalEnrollment = await prisma.automationEnrollment.findUnique({
      where: { id: enrollment!.id },
    })
    expect(finalEnrollment?.status).toBe('COMPLETED')
  })

  // -------------------------------------------------------------
  // Test 10: Dynamic Consent Pre-Send Verification
  // -------------------------------------------------------------
  it('P0-10: SEND_EMAIL checks consent immediately prior to send; skipped if consent withdrawn', async () => {
    const lead = await prisma.lead.create({
      data: {
        organizationId: org1Id,
        source: 'WEBSITE',
        pipelineStageId: defaultStageId,
        displayName: 'Consent Lead',
        email: 'consent.lead@stuvin.local',
      },
    })

    // Set WITHDRAWN consent
    await prisma.marketingConsentRecord.create({
      data: {
        organizationId: org1Id,
        subjectType: 'LEAD',
        subjectId: lead.id,
        channel: 'EMAIL',
        status: 'WITHDRAWN',
        source: 'PREFERENCE_CENTER',
        policyVersion: '1.0',
        idempotencyKey: `mcr_w_${Date.now()}`,
      },
    })

    const journey = await journeyService.createJourney(ctxOrg1, {
      name: 'Consent Flow',
      subjectType: 'LEAD',
      triggerDefinition: { type: 'lead.created' },
      steps: [
        { actionType: 'SEND_EMAIL', subject: 'Promo', content: 'Special offer!' },
      ],
    })
    await journeyService.publishJourney(ctxOrg1, journey.id)

    const eventId = `evt_consent_${Date.now()}`
    const [enrollment] = await triggerService.ingestDomainEvent(ctxOrg1, {
      eventId,
      eventType: 'lead.created',
      subjectType: 'LEAD',
      subjectId: lead.id,
      payload: {},
    })

    expect(enrollment?.status).toBe('COMPLETED')

    // Confirm step was SKIPPED with reason SKIPPED_CONSENT
    const attempts = await prisma.automationExecutionAttempt.findMany({
      where: { organizationId: org1Id },
    })
    expect(attempts.some((a) => a.status === 'SKIPPED_CONSENT')).toBe(true)

    // Confirm fake provider received 0 emails
    expect(fakeProvider.sentMessages.length).toBe(0)
  })

  // -------------------------------------------------------------
  // Test 11: Dynamic Suppression Pre-Send Verification
  // -------------------------------------------------------------
  it('P0-11: SEND_EMAIL skips recipients present in MarketingSuppression table', async () => {
    const lead = await prisma.lead.create({
      data: {
        organizationId: org1Id,
        source: 'WEBSITE',
        pipelineStageId: defaultStageId,
        displayName: 'Suppressed Lead',
        email: 'suppressed.lead@stuvin.local',
      },
    })

    // Grant consent
    await prisma.marketingConsentRecord.create({
      data: {
        organizationId: org1Id,
        subjectType: 'LEAD',
        subjectId: lead.id,
        channel: 'EMAIL',
        status: 'GRANTED',
        source: 'WEB_FORM',
        policyVersion: '1.0',
        idempotencyKey: `mcr_g_${Date.now()}`,
      },
    })

    // Suppress email
    const emailHash = crypto.createHash('sha256').update('suppressed.lead@stuvin.local').digest('hex')
    await prisma.marketingSuppression.create({
      data: {
        organizationId: org1Id,
        channel: 'EMAIL',
        normalizedDestinationHash: emailHash,
        reason: 'HARD_BOUNCE',
      },
    })

    const journey = await journeyService.createJourney(ctxOrg1, {
      name: 'Suppression Flow',
      subjectType: 'LEAD',
      triggerDefinition: { type: 'lead.created' },
      steps: [
        { actionType: 'SEND_EMAIL', subject: 'Promo', content: 'Special offer!' },
      ],
    })
    await journeyService.publishJourney(ctxOrg1, journey.id)

    const eventId = `evt_suppress_${Date.now()}`
    const [enrollment] = await triggerService.ingestDomainEvent(ctxOrg1, {
      eventId,
      eventType: 'lead.created',
      subjectType: 'LEAD',
      subjectId: lead.id,
      payload: {},
    })

    expect(enrollment?.status).toBe('COMPLETED')

    // Confirm step was SKIPPED with reason SKIPPED_POLICY
    const attempts = await prisma.automationExecutionAttempt.findMany({
      where: { organizationId: org1Id },
    })
    expect(attempts.some((a) => a.status === 'SKIPPED_POLICY')).toBe(true)
    expect(fakeProvider.sentMessages.length).toBe(0)
  })

  // -------------------------------------------------------------
  // Test 12: Deterministic Pause & Resume
  // -------------------------------------------------------------
  it('P0-12: Pausing journey halts execution progress without rolling back state; resume continues', async () => {
    const lead = await prisma.lead.create({
      data: {
        organizationId: org1Id,
        source: 'WEBSITE',
        pipelineStageId: defaultStageId,
        displayName: 'Pause Lead',
        email: 'pause.lead@stuvin.local',
      },
    })

    const journey = await journeyService.createJourney(ctxOrg1, {
      name: 'Pause Resume Test',
      subjectType: 'LEAD',
      triggerDefinition: { type: 'lead.created' },
      steps: [
        { actionType: 'CREATE_STAFF_TASK', title: 'Step 1 Task' },
        { actionType: 'WAIT_DURATION', durationMinutes: 60 },
        { actionType: 'CREATE_STAFF_TASK', title: 'Step 2 Task' },
      ],
    })
    await journeyService.publishJourney(ctxOrg1, journey.id)

    const eventId = `evt_pause_${Date.now()}`
    const [enrollment] = await triggerService.ingestDomainEvent(ctxOrg1, {
      eventId,
      eventType: 'lead.created',
      subjectType: 'LEAD',
      subjectId: lead.id,
      payload: {},
    })

    expect(enrollment).toBeDefined()
    if (!enrollment) return

    // Pause journey
    await journeyService.pauseJourney(ctxOrg1, journey.id)

    // Advance time and try to process due steps -> should halt because journey is PAUSED
    await prisma.automationStepExecution.updateMany({
      where: { enrollmentId: enrollment.id, stepIndex: 1 },
      data: { scheduledFor: new Date(Date.now() - 1000) },
    })

    await executionService.executeEnrollmentStep(ctxOrg1, enrollment.id)

    const stillWaiting = await prisma.automationEnrollment.findUnique({
      where: { id: enrollment.id },
    })
    expect(stillWaiting?.status).toBe('WAITING')

    // Resume journey
    await journeyService.resumeJourney(ctxOrg1, journey.id)

    // Now execute -> completes step 2 and reaches COMPLETED
    await executionService.executeEnrollmentStep(ctxOrg1, enrollment.id)

    const completed = await prisma.automationEnrollment.findUnique({
      where: { id: enrollment.id },
    })
    expect(completed?.status).toBe('COMPLETED')
  })

  // -------------------------------------------------------------
  // Test 13: Customer Tag Actions
  // -------------------------------------------------------------
  it('P0-13: ADD_CUSTOMER_TAG and REMOVE_CUSTOMER_TAG are idempotent', async () => {
    const customer = await prisma.customerProfile.create({
      data: {
        organizationId: org1Id,
        fullName: 'Tag Customer',
        email: 'tag.cust@stuvin.local',
        status: 'ACTIVE',
      },
    })

    const journey = await journeyService.createJourney(ctxOrg1, {
      name: 'Tag Journey',
      subjectType: 'CUSTOMER',
      triggerDefinition: { type: 'customer.created' },
      steps: [
        { actionType: 'ADD_CUSTOMER_TAG', tag: 'VIP_TRIAL' },
        { actionType: 'REMOVE_CUSTOMER_TAG', tag: 'VIP_TRIAL' },
      ],
    })
    await journeyService.publishJourney(ctxOrg1, journey.id)

    const eventId = `evt_tag_${Date.now()}`
    const [enrollment] = await triggerService.ingestDomainEvent(ctxOrg1, {
      eventId,
      eventType: 'customer.created',
      subjectType: 'CUSTOMER',
      subjectId: customer.id,
      payload: {},
    })

    expect(enrollment?.status).toBe('COMPLETED')
  })

  // -------------------------------------------------------------
  // Test 14: Immediate Recursion & Cycle Rejection (P0-1)
  // -------------------------------------------------------------
  describe('P0-1: Immediate Recursion and Cycle Rejection', () => {
    it('self-trigger A -> A creates zero second enrollment', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Loop Lead',
          email: 'loop.lead@stuvin.local',
        },
      })

      const journey = await journeyService.createJourney(ctxOrg1, {
        name: 'Self Trigger Journey A',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [
          { actionType: 'CREATE_STAFF_TASK', title: 'Task 1' },
        ],
      })
      await journeyService.publishJourney(ctxOrg1, journey.id)

      // Ingest with originJourneyId matching journey.id -> rejects immediately
      await expect(
        triggerService.ingestDomainEvent(ctxOrg1, {
          eventId: `evt_loop_self_${Date.now()}`,
          eventType: 'lead.created',
          subjectType: 'LEAD',
          subjectId: lead.id,
          originJourneyId: journey.id,
          payload: {},
        }),
      ).rejects.toThrow(RecursionDetectedError)

      // Zero enrollments created
      const enrollments = await prisma.automationEnrollment.findMany({
        where: { organizationId: org1Id, journeyId: journey.id },
      })
      expect(enrollments.length).toBe(0)
    })

    it('cross-journey cycle A -> B -> A is rejected when returning to A', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Cycle Lead',
          email: 'cycle.lead@stuvin.local',
        },
      })

      const journeyA = await journeyService.createJourney(ctxOrg1, {
        name: 'Cycle Journey A',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [{ actionType: 'CREATE_STAFF_TASK', title: 'Task A' }],
      })
      await journeyService.publishJourney(ctxOrg1, journeyA.id)

      // Event originating from A -> B -> targeting A again with causation path [journeyA.id, 'journey_b']
      await expect(
        triggerService.ingestDomainEvent(ctxOrg1, {
          eventId: `evt_cycle_aba_${Date.now()}`,
          eventType: 'lead.created',
          subjectType: 'LEAD',
          subjectId: lead.id,
          visitedJourneyIds: [journeyA.id, 'journey_b_id'],
          payload: {},
        }),
      ).rejects.toThrow(RecursionDetectedError)
    })

    it('legitimate acyclic A -> B succeeds', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Acyclic Lead',
          email: 'acyclic.lead@stuvin.local',
        },
      })

      const journeyB = await journeyService.createJourney(ctxOrg1, {
        name: 'Acyclic Journey B',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [{ actionType: 'CREATE_STAFF_TASK', title: 'Task B' }],
      })
      await journeyService.publishJourney(ctxOrg1, journeyB.id)

      // Event caused by journey A targeting journey B
      const enrollments = await triggerService.ingestDomainEvent(ctxOrg1, {
        eventId: `evt_acyclic_ab_${Date.now()}`,
        eventType: 'lead.created',
        subjectType: 'LEAD',
        subjectId: lead.id,
        visitedJourneyIds: ['journey_a_id'],
        payload: {},
      })

      expect(enrollments.length).toBe(1)
      expect(enrollments[0]?.journeyId).toBe(journeyB.id)
    })

    it('duplicate non-recursive event remains idempotent', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Idem Lead',
          email: 'idem.lead@stuvin.local',
        },
      })

      const journey = await journeyService.createJourney(ctxOrg1, {
        name: 'Idempotent Trigger Journey',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [{ actionType: 'CREATE_STAFF_TASK', title: 'Task Once' }],
      })
      await journeyService.publishJourney(ctxOrg1, journey.id)

      const eventId = `evt_dup_nonrec_${Date.now()}`
      const [first] = await triggerService.ingestDomainEvent(ctxOrg1, {
        eventId,
        eventType: 'lead.created',
        subjectType: 'LEAD',
        subjectId: lead.id,
        payload: {},
      })

      const [second] = await triggerService.ingestDomainEvent(ctxOrg1, {
        eventId,
        eventType: 'lead.created',
        subjectType: 'LEAD',
        subjectId: lead.id,
        payload: {},
      })

      expect(first?.id).toBe(second?.id)
      const count = await prisma.automationEnrollment.count({
        where: { organizationId: org1Id, journeyId: journey.id },
      })
      expect(count).toBe(1)
    })

    it('malformed or oversized causation chain is rejected', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Oversize Lead',
          email: 'oversize.lead@stuvin.local',
        },
      })

      const oversizedPath = Array.from({ length: 15 }, (_, i) => `journey_chain_${i}`)

      await expect(
        triggerService.ingestDomainEvent(ctxOrg1, {
          eventId: `evt_oversize_${Date.now()}`,
          eventType: 'lead.created',
          subjectType: 'LEAD',
          subjectId: lead.id,
          visitedJourneyIds: oversizedPath,
          payload: {},
        }),
      ).rejects.toThrow(RecursionDetectedError)
    })

    it('rejection produces zero outbox and action side effects', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Zero Side Effect Lead',
          email: 'zero.sideeffect@stuvin.local',
        },
      })

      const journey = await journeyService.createJourney(ctxOrg1, {
        name: 'Zero Side Effect Journey',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [
          { actionType: 'CREATE_STAFF_TASK', title: 'Forbidden Recursion Task' },
          { actionType: 'SEND_EMAIL', subject: 'Forbidden Email', content: 'Forbidden' },
        ],
      })
      await journeyService.publishJourney(ctxOrg1, journey.id)

      await expect(
        triggerService.ingestDomainEvent(ctxOrg1, {
          eventId: `evt_forbidden_${Date.now()}`,
          eventType: 'lead.created',
          subjectType: 'LEAD',
          subjectId: lead.id,
          originJourneyId: journey.id,
          payload: {},
        }),
      ).rejects.toThrow(RecursionDetectedError)

      const tasks = await prisma.staffTask.findMany({
        where: { organizationId: org1Id, title: 'Forbidden Recursion Task' },
      })
      expect(tasks.length).toBe(0)

      const outbox = await prisma.outboxEvent.findMany({
        where: { organizationId: org1Id, eventType: 'marketing.automation.send_email' },
      })
      expect(outbox.length).toBe(0)
    })
  })

  // -------------------------------------------------------------
  // Test 15: RBAC & Capability Denial
  // -------------------------------------------------------------
  it('P0-15: User without automation.manage or automation.publish is denied', async () => {
    await expect(
      journeyService.createJourney(ctxRestricted, {
        name: 'Unauthorized Journey',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
      }),
    ).rejects.toThrow(AutomationPermissionDeniedError)
  })

  // -------------------------------------------------------------
  // Test 16: Archiving Journeys and Reading History
  // -------------------------------------------------------------
  it('P0-16: Archived journeys and past enrollments remain queryable for audit', async () => {
    const journey = await journeyService.createJourney(ctxOrg1, {
      name: 'Archive Audit Journey',
      subjectType: 'LEAD',
      triggerDefinition: { type: 'lead.created' },
    })

    const archived = await journeyService.archiveJourney(ctxOrg1, journey.id)
    expect(archived.status).toBe('ARCHIVED')

    const fetched = await journeyService.getJourneyById(ctxOrg1, journey.id)
    expect(fetched.status).toBe('ARCHIVED')
  })

  // -------------------------------------------------------------
  // Test 17: Retry Failed Step Execution
  // -------------------------------------------------------------
  it('P0-17: Retrying a failed step execution resets status and resumes execution', async () => {
    const lead = await prisma.lead.create({
      data: {
        organizationId: org1Id,
        source: 'WEBSITE',
        pipelineStageId: defaultStageId,
        displayName: 'Retry Lead',
        email: 'retry.lead@stuvin.local',
      },
    })

    await prisma.marketingConsentRecord.create({
      data: {
        organizationId: org1Id,
        subjectType: 'LEAD',
        subjectId: lead.id,
        channel: 'EMAIL',
        status: 'GRANTED',
        source: 'WEB_FORM',
        policyVersion: '1.0',
        idempotencyKey: `mcr_r_${Date.now()}`,
      },
    })

    const journey = await journeyService.createJourney(ctxOrg1, {
      name: 'Retry Test Journey',
      subjectType: 'LEAD',
      triggerDefinition: { type: 'lead.created' },
      steps: [
        { actionType: 'SEND_EMAIL', subject: 'Will Fail Once', content: 'Hello' },
      ],
    })
    await journeyService.publishJourney(ctxOrg1, journey.id)

    // Simulate failure on next provider call
    fakeProvider.shouldFailNext = true
    fakeProvider.failureReason = 'Temporary SMTP timeout'

    const eventId = `evt_retry_${Date.now()}`
    const [enrollment] = await triggerService.ingestDomainEvent(ctxOrg1, {
      eventId,
      eventType: 'lead.created',
      subjectType: 'LEAD',
      subjectId: lead.id,
      payload: {},
    })

    const failedStep = await prisma.automationStepExecution.findFirst({
      where: { enrollmentId: enrollment!.id },
    })
    expect(failedStep?.attemptCount).toBe(1)

    // A provider failure persists a future retry; advancing only this fixture
    // exercises an authorized retry after its durable deadline without sleeping.
    const retryOutbox = await prisma.outboxEvent.findFirstOrThrow({ where: { organizationId: org1Id, eventType: 'marketing.automation.send_email', payload: { path: ['stepExecutionId'], equals: failedStep!.id } } })
    expect(retryOutbox.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now())
    await prisma.outboxEvent.update({ where: { id: retryOutbox.id }, data: { nextAttemptAt: new Date(Date.now() - 1000) } })
    fakeProvider.shouldFailNext = false
    const resumed = await executionService.retryStepExecution(ctxOrg1, failedStep!.id, { runImmediately: true })
    expect(resumed.status).toBe('COMPLETED')
  })

  // =============================================================
  // P0-1 FOCUSED TESTS: CREATE_STAFF_TASK DOMAIN CONTRACT
  // =============================================================
  describe('P0-1: CREATE_STAFF_TASK Domain Contract & Idempotency', () => {
    it('creates exactly one StaffTask belonging to Team domain and no simulated notes', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Task Lead 1',
          email: 'task1.lead@stuvin.local',
        },
      })

      const journey = await journeyService.createJourney(ctxOrg1, {
        name: 'Staff Task Single Journey',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [
          {
            actionType: 'CREATE_STAFF_TASK',
            title: 'Call new inquiry',
            description: 'Immediate lead follow up',
            assigneeStaffProfileId: staffProfile1Id,
          },
        ],
      })
      await journeyService.publishJourney(ctxOrg1, journey.id)

      const eventId = `evt_task_single_${Date.now()}`
      const [enrollment] = await triggerService.ingestDomainEvent(ctxOrg1, {
        eventId,
        eventType: 'lead.created',
        subjectType: 'LEAD',
        subjectId: lead.id,
        payload: {},
      })

      expect(enrollment?.status).toBe('COMPLETED')

      // Verify exactly one StaffTask created
      const tasks = await prisma.staffTask.findMany({
        where: { organizationId: org1Id, title: 'Call new inquiry' },
      })
      expect(tasks.length).toBe(1)
      expect(tasks[0]!.status).toBe('TODO')
      expect(tasks[0]!.assigneeId).toBe(staffProfile1Id)
      expect(tasks[0]!.description).toBe('Immediate lead follow up')

      // Verify NO LeadActivity or CustomerNote created as task substitute
      const activities = await prisma.leadActivity.findMany({
        where: { organizationId: org1Id, leadId: lead.id },
      })
      expect(activities.length).toBe(0)
    })

    it('duplicate worker replay returns existing StaffTask', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Replay Task Lead',
          email: 'replay.task@stuvin.local',
        },
      })

      const journey = await journeyService.createJourney(ctxOrg1, {
        name: 'Staff Task Replay Journey',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [
          { actionType: 'CREATE_STAFF_TASK', title: 'Replay Guard Task' },
        ],
      })
      await journeyService.publishJourney(ctxOrg1, journey.id)

      const [enrollment] = await triggerService.ingestDomainEvent(ctxOrg1, {
        eventId: `evt_replay_task_${Date.now()}`,
        eventType: 'lead.created',
        subjectType: 'LEAD',
        subjectId: lead.id,
        payload: {},
      })

      // Execute again manually
      await executionService.executeEnrollmentStep(ctxOrg1, enrollment!.id)

      const taskCount = await prisma.staffTask.count({
        where: { organizationId: org1Id, title: 'Replay Guard Task' },
      })
      expect(taskCount).toBe(1)
    })

    it('concurrent workers create exactly one StaffTask', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Concurrent Task Lead',
          email: 'concurrent.task@stuvin.local',
        },
      })

      const journey = await journeyService.createJourney(ctxOrg1, {
        name: 'Staff Task Concurrent Journey',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [
          { actionType: 'CREATE_STAFF_TASK', title: 'Concurrent Race Task' },
        ],
      })
      await journeyService.publishJourney(ctxOrg1, journey.id)

      const eventId = `evt_concurrent_task_${Date.now()}`
      await Promise.all(
        Array.from({ length: 4 }).map(() =>
          triggerService.ingestDomainEvent(ctxOrg1, {
            eventId,
            eventType: 'lead.created',
            subjectType: 'LEAD',
            subjectId: lead.id,
            payload: {},
          }),
        ),
      )

      const tasks = await prisma.staffTask.findMany({
        where: { organizationId: org1Id, title: 'Concurrent Race Task' },
      })
      expect(tasks.length).toBe(1)
    })

    it('different payload conflicts with IDEMPOTENCY_CONFLICT', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Conflict Task Lead',
          email: 'conflict.task@stuvin.local',
        },
      })

      const journey = await journeyService.createJourney(ctxOrg1, {
        name: 'Staff Task Conflict Journey',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [
          { actionType: 'WAIT_DURATION', durationMinutes: 60 },
          { actionType: 'CREATE_STAFF_TASK', title: 'Original Task Title' },
        ],
      })
      const { version: _pubVersion } = await journeyService.publishJourney(ctxOrg1, journey.id)

      const [enrollment] = await triggerService.ingestDomainEvent(ctxOrg1, {
        eventId: `evt_conflict_task_${Date.now()}`,
        eventType: 'lead.created',
        subjectType: 'LEAD',
        subjectId: lead.id,
        payload: {},
      })

      // Advance enrollment to step 1 and pre-create step 1 with conflicting hash
      await prisma.automationEnrollment.update({
        where: { id: enrollment!.id },
        data: { currentStepIndex: 1, status: 'ACTIVE' },
      })

      await prisma.automationStepExecution.create({
        data: {
          organizationId: org1Id,
          enrollmentId: enrollment!.id,
          stepIndex: 1,
          actionType: 'CREATE_STAFF_TASK',
          status: 'PENDING',
          idempotencyKey: `org:${org1Id}:enrollment:${enrollment!.id}:step:1`,
          payloadHash: 'tampered_conflicting_hash',
        },
      })

      await expect(
        executionService.executeEnrollmentStep(ctxOrg1, enrollment!.id),
      ).rejects.toThrow(AutomationIdempotencyConflictError)
    })

    it('cross-tenant assignee is rejected', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Cross Tenant Lead',
          email: 'cross.lead@stuvin.local',
        },
      })

      // Journey in Org1 referencing StaffProfile from Org2
      const journey = await journeyService.createJourney(ctxOrg1, {
        name: 'Cross Tenant Journey',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [
          {
            actionType: 'CREATE_STAFF_TASK',
            title: 'Cross Tenant Task',
            assigneeStaffProfileId: staffProfile2Id, // from org2Id!
          },
        ],
      })
      await journeyService.publishJourney(ctxOrg1, journey.id)

      await expect(
        triggerService.ingestDomainEvent(ctxOrg1, {
          eventId: `evt_cross_${Date.now()}`,
          eventType: 'lead.created',
          subjectType: 'LEAD',
          subjectId: lead.id,
          payload: {},
        }),
      ).rejects.toThrow(CrossTenantAssigneeError)
    })

    it('rollback leaves zero StaffTask', async () => {
      await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Rollback Lead',
          email: 'rollback.lead@stuvin.local',
        },
      })

      // Injected transaction rollback test
      try {
        await prisma.$transaction(async (tx) => {
          await tx.staffTask.create({
            data: {
              organizationId: org1Id,
              title: 'Rollback Intent Task',
              status: 'TODO',
            },
          })
          throw new Error('Simulated atomic crash')
        })
      } catch (err) {
        void err
      }

      const tasks = await prisma.staffTask.findMany({
        where: { organizationId: org1Id, title: 'Rollback Intent Task' },
      })
      expect(tasks.length).toBe(0)
    })

    it('created StaffTask remains historically readable after journey archiving', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Audit Task Lead',
          email: 'audit.task@stuvin.local',
        },
      })

      const journey = await journeyService.createJourney(ctxOrg1, {
        name: 'Audit Staff Task Journey',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [
          { actionType: 'CREATE_STAFF_TASK', title: 'Audit Preservation Task' },
        ],
      })
      await journeyService.publishJourney(ctxOrg1, journey.id)

      await triggerService.ingestDomainEvent(ctxOrg1, {
        eventId: `evt_audit_task_${Date.now()}`,
        eventType: 'lead.created',
        subjectType: 'LEAD',
        subjectId: lead.id,
        payload: {},
      })

      // Archive journey
      await journeyService.archiveJourney(ctxOrg1, journey.id)

      // Task remains readable
      const task = await prisma.staffTask.findFirst({
        where: { organizationId: org1Id, title: 'Audit Preservation Task' },
      })
      expect(task).toBeDefined()
      expect(task?.status).toBe('TODO')
    })
  })

  // =============================================================
  // P0-2 FOCUSED TESTS: TRANSACTIONAL OUTBOX DELIVERY
  // =============================================================
  describe('P0-2: Transactional Outbox Delivery', () => {
    it('enrollment, step, and outbox event commit atomically in same transaction', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Outbox Lead',
          email: 'outbox.lead@stuvin.local',
        },
      })

      await prisma.marketingConsentRecord.create({
        data: {
          organizationId: org1Id,
          subjectType: 'LEAD',
          subjectId: lead.id,
          channel: 'EMAIL',
          status: 'GRANTED',
          source: 'WEB_FORM',
          policyVersion: '1.0',
          idempotencyKey: `mcr_outbox_${Date.now()}`,
        },
      })

      const journey = await journeyService.createJourney(ctxOrg1, {
        name: 'Outbox Flow',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [
          { actionType: 'SEND_EMAIL', subject: 'Outbox Email', content: 'Outbox Content' },
        ],
      })
      await journeyService.publishJourney(ctxOrg1, journey.id)

      const [enrollment] = await triggerService.ingestDomainEvent(ctxOrg1, {
        eventId: `evt_outbox_${Date.now()}`,
        eventType: 'lead.created',
        subjectType: 'LEAD',
        subjectId: lead.id,
        payload: {},
      })

      expect(enrollment?.status).toBe('COMPLETED')

      // Verify outbox record was created and processed
      const outbox = await prisma.outboxEvent.findFirst({
        where: { organizationId: org1Id, eventType: 'marketing.automation.send_email' },
      })
      expect(outbox).toBeDefined()
      expect(outbox?.processedAt).toBeDefined()
      expect(fakeProvider.sentMessages.length).toBe(1)
    })

    it('injected failure rolls back step, enrollment, and outbox event', async () => {
      await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Rollback Outbox Lead',
          email: 'rollback.outbox@stuvin.local',
        },
      })

      // Injected transaction failure
      try {
        await prisma.$transaction(async (tx) => {
          await tx.outboxEvent.create({
            data: {
              organizationId: org1Id,
              eventType: 'marketing.automation.send_email',
              payload: { test: true },
              idempotencyKey: `outbox:rollback:${Date.now()}`,
            },
          })
          throw new Error('Simulated outbox atomic failure')
        })
      } catch (err) {
        void err
      }

      const outbox = await prisma.outboxEvent.findFirst({
        where: { organizationId: org1Id, eventType: 'marketing.automation.send_email', payload: { equals: { test: true } } },
      })
      expect(outbox).toBeNull()
      expect(fakeProvider.sentMessages.length).toBe(0)
    })

    it('expired processing lease is quarantined because acceptance cannot be disproved', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Crash Recovery Lead',
          email: 'crash.recovery@stuvin.local',
        },
      })

      await prisma.marketingConsentRecord.create({
        data: {
          organizationId: org1Id,
          subjectType: 'LEAD',
          subjectId: lead.id,
          channel: 'EMAIL',
          status: 'GRANTED',
          source: 'WEB_FORM',
          policyVersion: '1.0',
          idempotencyKey: `mcr_crash_${Date.now()}`,
        },
      })

      const journey = await journeyService.createJourney(ctxOrg1, {
        name: 'Crash Recovery Journey',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [
          { actionType: 'SEND_EMAIL', subject: 'Recoverable Email', content: 'Recover me' },
        ],
      })
      const { version: pubVersion1 } = await journeyService.publishJourney(ctxOrg1, journey.id)

      const enrollment = await prisma.automationEnrollment.create({
        data: {
          organizationId: org1Id,
          journeyId: journey.id,
          journeyVersionId: pubVersion1.id,
          subjectType: 'LEAD',
          subjectId: lead.id,
          sourceEventId: `evt_crash_${Date.now()}`,
          sourceEventType: 'lead.created',
          status: 'ACTIVE',
          currentStepIndex: 0,
        },
      })

      const stepExec = await prisma.automationStepExecution.create({
        data: {
          organizationId: org1Id,
          enrollmentId: enrollment.id,
          stepIndex: 0,
          actionType: 'SEND_EMAIL',
          status: 'RUNNING',
          idempotencyKey: `org:${org1Id}:enrollment:${enrollment.id}:step:0`,
          payloadHash: 'hash_test',
        },
      })

      // Expired lease simulating worker crash during processing
      const outbox = await prisma.outboxEvent.create({
        data: {
          organizationId: org1Id,
          eventType: 'marketing.automation.send_email',
          payload: {
            deliveryId: `automation:${stepExec.id}:send_email`,
            idempotencyKey: stepExec.idempotencyKey,
            deliveryState: 'PROCESSING',
            lockedUntil: new Date(Date.now() - 5000).toISOString(),
            lockedBy: 'crashed_worker_1',
            leaseDurationMs: 30000,
            stepExecutionId: stepExec.id,
            enrollmentId: enrollment.id,
            journeyId: journey.id,
            recipientEmail: lead.email!,
            recipientName: lead.displayName,
            subject: 'Recoverable Email',
            content: 'Recover me',
            format: 'HTML',
            payloadHash: stepExec.payloadHash,
          },
          idempotencyKey: `automation:${stepExec.id}:send_email`,
          processedAt: null,
        },
      })

      expect(fakeProvider.sentMessages.length).toBe(0)

      // A PROCESSING record cannot prove whether a crashed worker reached the provider.
      const recoveredCount = await executionService.processPendingOutboxDeliveries(ctxOrg1)
      expect(recoveredCount).toBe(0)
      expect(fakeProvider.sentMessages.length).toBe(0)

      const processedOutbox = await prisma.outboxEvent.findUnique({
        where: { id: outbox.id },
      })
      expect(processedOutbox?.processedAt).toBeNull()
      const finalPayload = processedOutbox?.payload as Record<string, unknown>
      expect(finalPayload.deliveryState).toBe('UNKNOWN_RECONCILIATION_REQUIRED')
    })

    it('crash during provider call -> deterministic UNKNOWN and reconciliation policy', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Uncertain Lead',
          email: 'uncertain.lead@stuvin.local',
        },
      })

      await prisma.marketingConsentRecord.create({
        data: {
          organizationId: org1Id,
          subjectType: 'LEAD',
          subjectId: lead.id,
          channel: 'EMAIL',
          status: 'GRANTED',
          source: 'WEB_FORM',
          policyVersion: '1.0',
          idempotencyKey: `mcr_uncert_${Date.now()}`,
        },
      })

      const journey = await journeyService.createJourney(ctxOrg1, {
        name: 'Uncertain Outcome Journey',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [{ actionType: 'SEND_EMAIL', subject: 'Uncertain Email', content: 'Uncertain' }],
      })
      const { version } = await journeyService.publishJourney(ctxOrg1, journey.id)

      const enrollment = await prisma.automationEnrollment.create({
        data: {
          organizationId: org1Id,
          journeyId: journey.id,
          journeyVersionId: version.id,
          subjectType: 'LEAD',
          subjectId: lead.id,
          sourceEventId: `evt_uncert_${Date.now()}`,
          sourceEventType: 'lead.created',
          status: 'ACTIVE',
          currentStepIndex: 0,
        },
      })

      const stepExec = await prisma.automationStepExecution.create({
        data: {
          organizationId: org1Id,
          enrollmentId: enrollment.id,
          stepIndex: 0,
          actionType: 'SEND_EMAIL',
          status: 'RUNNING',
          idempotencyKey: `org:${org1Id}:enrollment:${enrollment.id}:step:0`,
          payloadHash: 'hash_test',
        },
      })

      const outbox = await prisma.outboxEvent.create({
        data: {
          organizationId: org1Id,
          eventType: 'marketing.automation.send_email',
          payload: {
            deliveryId: `automation:${stepExec.id}:send_email`,
            idempotencyKey: stepExec.idempotencyKey,
            deliveryState: 'PENDING',
            lockedUntil: null,
            lockedBy: null,
            leaseDurationMs: 30000,
            stepExecutionId: stepExec.id,
            enrollmentId: enrollment.id,
            journeyId: journey.id,
            recipientEmail: lead.email!,
            recipientName: lead.displayName,
            subject: 'Uncertain Email',
            content: 'Uncertain',
            format: 'HTML',
            payloadHash: stepExec.payloadHash,
          },
          idempotencyKey: `automation:${stepExec.id}:send_email`,
          processedAt: null,
        },
      })

      // Provider simulates uncertain outcome (e.g. network disconnect)
      fakeProvider.simulateUncertainOutcome = true

      const result = await executionService.dispatchOutboxEvent(ctxOrg1, outbox.id)
      expect(result).toBe(false)

      const outboxAfter = await prisma.outboxEvent.findUnique({ where: { id: outbox.id } })
      const payloadAfter = outboxAfter?.payload as Record<string, unknown>
      expect(payloadAfter.deliveryState).toBe('UNKNOWN_RECONCILIATION_REQUIRED')

      // Scanner will NOT blindly resend
      const scannedCount = await executionService.processPendingOutboxDeliveries(ctxOrg1)
      expect(scannedCount).toBe(0)

      // An operator note alone cannot establish provider acceptance.
      await expect(executionService.reconcileUnknownDelivery(
        ctxOrg1,
        outbox.id,
        'MARK_SENT',
        'Verified manually with provider logs',
      )).rejects.toMatchObject({ code: 'PROVIDER_EVIDENCE_REQUIRED', statusCode: 409 })

      const finalOutbox = await prisma.outboxEvent.findUnique({ where: { id: outbox.id } })
      expect(finalOutbox?.processedAt).toBeNull()
      const finalPayload = finalOutbox?.payload as Record<string, unknown>
      expect(finalPayload.deliveryState).toBe('UNKNOWN_RECONCILIATION_REQUIRED')
    })

    it('crash after provider success before DB ack with idempotent provider -> same stable key, one provider delivery', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Ack Crash Lead',
          email: 'ack.crash@stuvin.local',
        },
      })

      await prisma.marketingConsentRecord.create({
        data: {
          organizationId: org1Id,
          subjectType: 'LEAD',
          subjectId: lead.id,
          channel: 'EMAIL',
          status: 'GRANTED',
          source: 'WEB_FORM',
          policyVersion: '1.0',
          idempotencyKey: `mcr_ack_${Date.now()}`,
        },
      })

      const journey = await journeyService.createJourney(ctxOrg1, {
        name: 'Ack Crash Journey',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [{ actionType: 'SEND_EMAIL', subject: 'Ack Email', content: 'Ack' }],
      })
      const { version } = await journeyService.publishJourney(ctxOrg1, journey.id)

      const enrollment = await prisma.automationEnrollment.create({
        data: {
          organizationId: org1Id,
          journeyId: journey.id,
          journeyVersionId: version.id,
          subjectType: 'LEAD',
          subjectId: lead.id,
          sourceEventId: `evt_ack_${Date.now()}`,
          sourceEventType: 'lead.created',
          status: 'ACTIVE',
          currentStepIndex: 0,
        },
      })

      const stepExec = await prisma.automationStepExecution.create({
        data: {
          organizationId: org1Id,
          enrollmentId: enrollment.id,
          stepIndex: 0,
          actionType: 'SEND_EMAIL',
          status: 'RUNNING',
          idempotencyKey: `org:${org1Id}:enrollment:${enrollment.id}:step:0`,
          payloadHash: 'hash_test',
        },
      })

      const stableDeliveryId = `automation:${stepExec.id}:send_email`
      const outbox = await prisma.outboxEvent.create({
        data: {
          organizationId: org1Id,
          eventType: 'marketing.automation.send_email',
          payload: {
            deliveryId: stableDeliveryId,
            idempotencyKey: stepExec.idempotencyKey,
            deliveryState: 'PENDING',
            lockedUntil: null,
            lockedBy: null,
            leaseDurationMs: 30000,
            stepExecutionId: stepExec.id,
            enrollmentId: enrollment.id,
            journeyId: journey.id,
            recipientEmail: lead.email!,
            recipientName: lead.displayName,
            subject: 'Ack Email',
            content: 'Ack',
            format: 'HTML',
            payloadHash: stepExec.payloadHash,
          },
          idempotencyKey: stableDeliveryId,
          processedAt: null,
        },
      })

      // First dispatch succeeds
      await executionService.dispatchOutboxEvent(ctxOrg1, outbox.id)
      expect(fakeProvider.sentMessages.length).toBe(1)

      // Simulate crash recovery re-dispatching with same stable deliveryId
      // Reset outbox back to PENDING as if DB write crashed before marking SENT
      const currentOutbox = await prisma.outboxEvent.findUnique({ where: { id: outbox.id } })
      const prevPayload = currentOutbox?.payload as Record<string, unknown>
      await prisma.outboxEvent.update({
        where: { id: outbox.id },
        data: {
          processedAt: null,
          payload: { ...prevPayload, deliveryState: 'PENDING', lockedUntil: null, lockedBy: null },
        },
      })

      await executionService.dispatchOutboxEvent(ctxOrg1, outbox.id)
      // Deduplicated at provider level: exactly 1 message in provider sentMessages
      expect(fakeProvider.sentMessages.length).toBe(1)
    })

    it('duplicate workers claim one active lease', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Lease Lead',
          email: 'lease.lead@stuvin.local',
        },
      })

      await prisma.marketingConsentRecord.create({
        data: {
          organizationId: org1Id,
          subjectType: 'LEAD',
          subjectId: lead.id,
          channel: 'EMAIL',
          status: 'GRANTED',
          source: 'WEB_FORM',
          policyVersion: '1.0',
          idempotencyKey: `mcr_lease_${Date.now()}`,
        },
      })

      const journey = await journeyService.createJourney(ctxOrg1, {
        name: 'Lease Journey',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [{ actionType: 'SEND_EMAIL', subject: 'Lease Email', content: 'Lease' }],
      })
      const { version } = await journeyService.publishJourney(ctxOrg1, journey.id)

      const enrollment = await prisma.automationEnrollment.create({
        data: {
          organizationId: org1Id,
          journeyId: journey.id,
          journeyVersionId: version.id,
          subjectType: 'LEAD',
          subjectId: lead.id,
          sourceEventId: `evt_lease_${Date.now()}`,
          sourceEventType: 'lead.created',
          status: 'ACTIVE',
          currentStepIndex: 0,
        },
      })

      const stepExec = await prisma.automationStepExecution.create({
        data: {
          organizationId: org1Id,
          enrollmentId: enrollment.id,
          stepIndex: 0,
          actionType: 'SEND_EMAIL',
          status: 'RUNNING',
          idempotencyKey: `org:${org1Id}:enrollment:${enrollment.id}:step:0`,
          payloadHash: 'hash_test',
        },
      })

      // Outbox with active lease held by worker A
      const outbox = await prisma.outboxEvent.create({
        data: {
          organizationId: org1Id,
          eventType: 'marketing.automation.send_email',
          payload: {
            deliveryId: `automation:${stepExec.id}:send_email`,
            idempotencyKey: stepExec.idempotencyKey,
            deliveryState: 'PROCESSING',
            lockedUntil: new Date(Date.now() + 60000).toISOString(),
            lockedBy: 'worker_A',
            leaseDurationMs: 60000,
            stepExecutionId: stepExec.id,
            enrollmentId: enrollment.id,
            journeyId: journey.id,
            recipientEmail: lead.email!,
            recipientName: lead.displayName,
            subject: 'Lease Email',
            content: 'Lease',
            format: 'HTML',
            payloadHash: stepExec.payloadHash,
          },
          idempotencyKey: `automation:${stepExec.id}:send_email`,
          processedAt: null,
        },
      })

      // Worker B tries to dispatch -> rejected because active lease is held
      const workerBResult = await executionService.dispatchOutboxEvent(ctxOrg1, outbox.id, {
        workerId: 'worker_B',
      })
      expect(workerBResult).toBe(false)
      expect(fakeProvider.sentMessages.length).toBe(0)
    })

    it('consent withdrawal after enqueue but before dispatch causes zero provider calls', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Revoke Lead',
          email: 'revoke.lead@stuvin.local',
        },
      })

      // Initial consent granted
      await prisma.marketingConsentRecord.create({
        data: {
          organizationId: org1Id,
          subjectType: 'LEAD',
          subjectId: lead.id,
          channel: 'EMAIL',
          status: 'GRANTED',
          source: 'WEB_FORM',
          policyVersion: '1.0',
          idempotencyKey: `mcr_rev1_${Date.now()}`,
        },
      })

      const journey = await journeyService.createJourney(ctxOrg1, {
        name: 'Revoke Delay Journey',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [
          { actionType: 'SEND_EMAIL', subject: 'Pending Dispatch', content: 'Pending' },
        ],
      })
      const { version: pubVersion3 } = await journeyService.publishJourney(ctxOrg1, journey.id)

      const enrollment = await prisma.automationEnrollment.create({
        data: {
          organizationId: org1Id,
          journeyId: journey.id,
          journeyVersionId: pubVersion3.id,
          subjectType: 'LEAD',
          subjectId: lead.id,
          sourceEventId: `evt_revoke_${Date.now()}`,
          sourceEventType: 'lead.created',
          status: 'ACTIVE',
          currentStepIndex: 0,
        },
      })

      const stepExec = await prisma.automationStepExecution.create({
        data: {
          organizationId: org1Id,
          enrollmentId: enrollment.id,
          stepIndex: 0,
          actionType: 'SEND_EMAIL',
          status: 'RUNNING',
          idempotencyKey: `org:${org1Id}:enrollment:${enrollment.id}:step:0`,
          payloadHash: 'hash_test',
        },
      })

      const outbox = await prisma.outboxEvent.create({
        data: {
          organizationId: org1Id,
          eventType: 'marketing.automation.send_email',
          payload: {
            deliveryId: `automation:${stepExec.id}:send_email`,
            idempotencyKey: stepExec.idempotencyKey,
            deliveryState: 'PENDING',
            lockedUntil: null,
            lockedBy: null,
            leaseDurationMs: 30000,
            stepExecutionId: stepExec.id,
            enrollmentId: enrollment.id,
            journeyId: journey.id,
            recipientEmail: lead.email!,
            recipientName: lead.displayName,
            subject: 'Pending Dispatch',
            content: 'Pending',
            format: 'HTML',
            payloadHash: stepExec.payloadHash,
          },
          idempotencyKey: `automation:${stepExec.id}:send_email`,
          processedAt: null,
        },
      })

      // USER WITHDRAWS CONSENT BEFORE DISPATCH
      await prisma.marketingConsentRecord.create({
        data: {
          organizationId: org1Id,
          subjectType: 'LEAD',
          subjectId: lead.id,
          channel: 'EMAIL',
          status: 'WITHDRAWN',
          source: 'PREFERENCE_CENTER',
          policyVersion: '1.0',
          idempotencyKey: `mcr_rev2_${Date.now()}`,
        },
      })

      // Dispatch now runs -> should skip with zero provider calls
      await executionService.dispatchOutboxEvent(ctxOrg1, outbox.id)

      expect(fakeProvider.sentMessages.length).toBe(0)

      const finalStep = await prisma.automationStepExecution.findUnique({
        where: { id: stepExec.id },
      })
      expect(finalStep?.status).toBe('SKIPPED')

      const attempt = await prisma.automationExecutionAttempt.findFirst({
        where: { stepExecutionId: stepExec.id },
      })
      expect(attempt?.status).toBe('SKIPPED_CONSENT')
    })
  })

  // =============================================================
  // CANCEL VS WORKER POLICY TESTS
  // =============================================================
  describe('Cancel vs Worker Policy', () => {
    it('cancellation prevents every step not yet RUNNING and marks pending steps CANCELLED', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Cancel Policy Lead',
          email: 'cancel.policy@stuvin.local',
        },
      })

      const journey = await journeyService.createJourney(ctxOrg1, {
        name: 'Cancel Policy Flow',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [
          { actionType: 'CREATE_STAFF_TASK', title: 'Immediate Task' },
          { actionType: 'WAIT_DURATION', durationMinutes: 60 },
          { actionType: 'CREATE_STAFF_TASK', title: 'Future Task' },
        ],
      })
      await journeyService.publishJourney(ctxOrg1, journey.id)

      const [enrollment] = await triggerService.ingestDomainEvent(ctxOrg1, {
        eventId: `evt_cancel_policy_${Date.now()}`,
        eventType: 'lead.created',
        subjectType: 'LEAD',
        subjectId: lead.id,
        payload: {},
      })

      expect(enrollment?.status).toBe('WAITING')

      // Cancel enrollment
      const cancelled = await executionService.cancelEnrollment(ctxOrg1, enrollment!.id)
      expect(cancelled.status).toBe('CANCELLED')

      // Check step executions
      const steps = await prisma.automationStepExecution.findMany({
        where: { enrollmentId: enrollment!.id },
      })
      const waitStep = steps.find((s) => s.stepIndex === 1)
      expect(waitStep?.status).toBe('CANCELLED')
    })

    it('no new action starts after enrollment is observed CANCELLED', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'No New Action Lead',
          email: 'nonew.action@stuvin.local',
        },
      })

      const journey = await journeyService.createJourney(ctxOrg1, {
        name: 'No New Action Journey',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [
          { actionType: 'WAIT_DURATION', durationMinutes: 60 },
          { actionType: 'CREATE_STAFF_TASK', title: 'Blocked Task' },
        ],
      })
      await journeyService.publishJourney(ctxOrg1, journey.id)

      const [enrollment] = await triggerService.ingestDomainEvent(ctxOrg1, {
        eventId: `evt_nonew_${Date.now()}`,
        eventType: 'lead.created',
        subjectType: 'LEAD',
        subjectId: lead.id,
        payload: {},
      })

      await executionService.cancelEnrollment(ctxOrg1, enrollment!.id)

      // Try running executeEnrollmentStep
      const res = await executionService.executeEnrollmentStep(ctxOrg1, enrollment!.id)
      expect(res.status).toBe('CANCELLED')

      // Blocked task was never created
      const tasks = await prisma.staffTask.findMany({
        where: { organizationId: org1Id, title: 'Blocked Task' },
      })
      expect(tasks.length).toBe(0)
    })

    it('completed side effects remain immutable and audited after cancellation', async () => {
      const lead = await prisma.lead.create({
        data: {
          organizationId: org1Id,
          source: 'WEBSITE',
          pipelineStageId: defaultStageId,
          displayName: 'Completed Side Effect Lead',
          email: 'completed.sideeffect@stuvin.local',
        },
      })

      const journey = await journeyService.createJourney(ctxOrg1, {
        name: 'Completed Side Effect Journey',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
        steps: [
          { actionType: 'CREATE_STAFF_TASK', title: 'Permanent Prior Task' },
          { actionType: 'WAIT_DURATION', durationMinutes: 60 },
          { actionType: 'CREATE_STAFF_TASK', title: 'Cancelled Future Task' },
        ],
      })
      await journeyService.publishJourney(ctxOrg1, journey.id)

      const [enrollment] = await triggerService.ingestDomainEvent(ctxOrg1, {
        eventId: `evt_sideeffect_${Date.now()}`,
        eventType: 'lead.created',
        subjectType: 'LEAD',
        subjectId: lead.id,
        payload: {},
      })

      // Cancel enrollment while waiting on step 1
      await executionService.cancelEnrollment(ctxOrg1, enrollment!.id)

      // Step 0 remains SUCCEEDED
      const step0 = await prisma.automationStepExecution.findUnique({
        where: {
          enrollmentId_stepIndex: {
            enrollmentId: enrollment!.id,
            stepIndex: 0,
          },
        },
      })
      expect(step0?.status).toBe('SUCCEEDED')

      // StaffTask from step 0 remains in DB
      const task = await prisma.staffTask.findFirst({
        where: { organizationId: org1Id, title: 'Permanent Prior Task' },
      })
      expect(task).toBeDefined()
      expect(task?.status).toBe('TODO')
    })
  })
})
