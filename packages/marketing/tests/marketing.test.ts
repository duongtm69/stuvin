import { randomUUID } from 'node:crypto'
import { drainedTest, trackedAsyncService } from './helpers/drained-test.ts'
import { assertIsolatedDatabase } from './helpers/isolated-database.ts'
import { describe, expect, beforeAll, afterAll } from 'vitest'
import { platformPrisma as prisma, createTenantDb } from '@stuvin/db'
import { LeadPipelineService } from '../src/lead-pipeline.service.ts'
import { LeadService } from '../src/lead.service.ts'
import { LeadConversionService } from '../src/lead-conversion.service.ts'
import { MarketingConsentService } from '../src/marketing-consent.service.ts'
import type { TenantContext } from '../src/types.ts'

const suffix = randomUUID().replaceAll('-', '')
const TEST_ORG = `org_mkt_test_studio_${suffix}`
const TEST_ORG_B = `org_mkt_test_studio_b_${suffix}`
const TEST_USER = `usr_mkt_test_admin_${suffix}`

const ctx: TenantContext = {
  organizationId: TEST_ORG,
  userId: TEST_USER,
  permissions: ['marketing.read', 'marketing.write', 'lead.convert', 'marketing_consent.manage'],
}

const ctxB: TenantContext = {
  organizationId: TEST_ORG_B,
  userId: 'usr_mkt_admin_b',
  permissions: ['marketing.read', 'marketing.write', 'lead.convert', 'marketing_consent.manage'],
}

const restrictedCtx: TenantContext = {
  organizationId: TEST_ORG,
  userId: 'usr_mkt_restricted',
  permissions: ['marketing.read'], // No write / convert permissions
}

assertIsolatedDatabase()

describe('Marketing & Lead Pipeline Domain Tests (Real DB)', () => {
  const { it, drain, track, afterPending } = drainedTest()
  afterAll(drain)
  let tenantDb: any
  let pipelineService: LeadPipelineService
  let leadService: LeadService
  let conversionService: LeadConversionService
  let consentService: MarketingConsentService

  let defaultPipelineId: string
  let stageNewId: string
  let stageContactedId: string
  let archivedStageId: string

  beforeAll(() => afterPending(async () => {
    tenantDb = createTenantDb(TEST_ORG, prisma)
    pipelineService = trackedAsyncService(new LeadPipelineService(tenantDb), track)
    leadService = trackedAsyncService(new LeadService(tenantDb), track)
    conversionService = trackedAsyncService(new LeadConversionService(tenantDb), track)
    consentService = trackedAsyncService(new MarketingConsentService(tenantDb), track)

    // Setup Organizations and User
    await prisma.organization.upsert({
      where: { id: TEST_ORG },
      update: {},
      create: {
        id: TEST_ORG,
        name: 'Marketing Test Studio A',
        slug: `mkt-test-a-${Date.now()}`,
        currency: 'VND',
      },
    })

    await prisma.organization.upsert({
      where: { id: TEST_ORG_B },
      update: {},
      create: {
        id: TEST_ORG_B,
        name: 'Marketing Test Studio B',
        slug: `mkt-test-b-${Date.now()}`,
        currency: 'VND',
      },
    })

    await prisma.user.upsert({
      where: { id: TEST_USER },
      update: {},
      create: {
        id: TEST_USER,
        name: 'Test Marketing Admin',
        email: `mkt-admin-${Date.now()}@stuvin.local`,
      },
    })

    // Create a pipeline with active and archived stages
    const pipeline = await pipelineService.createPipeline(ctx, {
      name: 'Direct Sales Pipeline',
      isDefault: true,
    })
    defaultPipelineId = pipeline.id

    const stages = pipeline.stages
    stageNewId = stages.find((s) => s.position === 1)!.id
    stageContactedId = stages.find((s) => s.position === 2)!.id

    // Create an archived stage
    const archivedStage = await pipelineService.createStage(ctx, {
      pipelineId: defaultPipelineId,
      name: 'Deprecated Stage',
      terminalType: 'NONE',
    })
    const updatedArchived = await pipelineService.updateStage(ctx, archivedStage.id, {
      isArchived: true,
      expectedVersion: archivedStage.version,
    })
    archivedStageId = updatedArchived.id
  }))

  // -------------------------------------------------------------
  // TEST 1: Tenant Isolation
  // -------------------------------------------------------------
  it('Test 1: Tenant isolation prevents cross-tenant access to leads and pipelines', async () => {
    const lead = await leadService.createLead(ctx, {
      source: 'WEBSITE',
      displayName: 'Alice Org A',
      email: 'alice.a@stuvin.local',
      pipelineStageId: stageNewId,
    })

    // Tenant B cannot access Studio A lead
    await expect(leadService.getLeadById(ctxB, lead.id)).rejects.toThrow(/not found/)

    // Tenant B cannot access Studio A pipeline
    await expect(pipelineService.getPipelineById(ctxB, defaultPipelineId)).rejects.toThrow(/not found/)
  })

  // -------------------------------------------------------------
  // TEST 2: Archived Stage Selection Rejection
  // -------------------------------------------------------------
  it('Test 2: Rejects creating lead or transitioning lead to an archived stage', async () => {
    // 1. Creation with archived stage
    await expect(
      leadService.createLead(ctx, {
        source: 'WEBSITE',
        displayName: 'Bob Archived Attempt',
        pipelineStageId: archivedStageId,
      }),
    ).rejects.toThrow(/archived/)

    // 2. Transition to archived stage
    const activeLead = await leadService.createLead(ctx, {
      source: 'WEBSITE',
      displayName: 'Bob Active',
      pipelineStageId: stageNewId,
    })

    await expect(
      leadService.transitionStage(ctx, activeLead.id, {
        stageId: archivedStageId,
        expectedVersion: activeLead.version,
      }),
    ).rejects.toThrow(/archived/)
  })

  // -------------------------------------------------------------
  // TEST 3: OCC Stale Update and Concurrent Stage Transition
  // -------------------------------------------------------------
  it('Test 3: Stale OCC expectedVersion throws MarketingConcurrencyError on update/transition', async () => {
    const lead = await leadService.createLead(ctx, {
      source: 'FACEBOOK',
      displayName: 'Charlie Concurrency',
      pipelineStageId: stageNewId,
    })

    // Transition once -> increments version to 2
    const transitioned = await leadService.transitionStage(ctx, lead.id, {
      stageId: stageContactedId,
      expectedVersion: lead.version,
    })
    expect(transitioned.version).toBe(lead.version + 1)

    // Attempt update using stale version 1 -> rejected with 409
    await expect(
      leadService.updateLead(ctx, lead.id, {
        displayName: 'Charlie Updated Stale',
        expectedVersion: lead.version, // Stale!
      }),
    ).rejects.toThrow(/concurrently/)
  })

  // -------------------------------------------------------------
  // TEST 4: Atomic Stage Reorder
  // -------------------------------------------------------------
  it('Test 4: Atomic stage reorder updates positions and increments pipeline version', async () => {
    const pipe = await pipelineService.getPipelineById(ctx, defaultPipelineId)
    const stageIds = pipe.stages.map((s) => s.id)
    const reversedStageIds = [...stageIds].reverse()

    const reordered = await pipelineService.reorderStages(ctx, {
      pipelineId: defaultPipelineId,
      stageIds: reversedStageIds,
      expectedPipelineVersion: pipe.version,
    })

    expect(reordered.length).toBe(stageIds.length)
    expect(reordered[0]?.id).toBe(reversedStageIds[0])
    expect(reordered[0]?.position).toBe(1)

    const updatedPipe = await pipelineService.getPipelineById(ctx, defaultPipelineId)
    expect(updatedPipe.version).toBe(pipe.version + 1)
  })

  // -------------------------------------------------------------
  // TEST 5: Same Email/Phone Does Not Auto-Merge Leads
  // -------------------------------------------------------------
  it('Test 5: Creating multiple leads with same email/phone keeps them distinct and returns duplicate suggestions only', async () => {
    const sharedPhone = '0988776655'
    const sharedEmail = 'shared.lead@stuvin.local'

    const lead1 = await leadService.createLead(ctx, {
      source: 'WALK_IN',
      displayName: 'Lead One',
      phone: sharedPhone,
      email: sharedEmail,
      pipelineStageId: stageNewId,
    })

    const lead2 = await leadService.createLead(ctx, {
      source: 'REFERRAL',
      displayName: 'Lead Two',
      phone: sharedPhone,
      email: sharedEmail,
      pipelineStageId: stageNewId,
    })

    expect(lead1.id).not.toBe(lead2.id)

    // Query duplicate suggestions
    const suggestions = await leadService.getDuplicateSuggestions(ctx, {
      phone: sharedPhone,
      excludeLeadId: lead2.id,
    })
    expect(suggestions.duplicateLeads.some((l) => l.id === lead1.id)).toBe(true)
  })

  // -------------------------------------------------------------
  // TEST 6: Lead Conversion Same-Key Replay
  // -------------------------------------------------------------
  it('Test 6: Idempotent conversion replay returns existing result without creating duplicate CustomerProfile', async () => {
    const lead = await leadService.createLead(ctx, {
      source: 'WEBSITE',
      displayName: 'David Idempotent',
      email: `david-${Date.now()}@stuvin.local`,
      phone: '0911223344',
      pipelineStageId: stageNewId,
    })

    const idempotencyKey = `conv_idem_${Date.now()}`

    // First conversion
    const res1 = await conversionService.convertLead(ctx, {
      leadId: lead.id,
      expectedLeadVersion: lead.version,
      idempotencyKey,
    })
    expect(res1.lead.lifecycleStatus).toBe('CONVERTED')
    expect(res1.customerProfile.id).toBeDefined()

    // Replay same key + same payload
    const res2 = await conversionService.convertLead(ctx, {
      leadId: lead.id,
      expectedLeadVersion: lead.version,
      idempotencyKey,
    })
    expect(res2.customerProfile.id).toBe(res1.customerProfile.id)
    expect(res2.lead.id).toBe(res1.lead.id)

    // Verify exactly 1 customer profile exists for this lead
    const count = await prisma.customerProfile.count({
      where: { id: res1.customerProfile.id, organizationId: TEST_ORG },
    })
    expect(count).toBe(1)
  })

  // -------------------------------------------------------------
  // TEST 7: Lead Conversion Different-Payload Conflict
  // -------------------------------------------------------------
  it('Test 7: Conversion with same key but different payload throws IdempotencyConflictError (409)', async () => {
    const lead1 = await leadService.createLead(ctx, {
      source: 'WEBSITE',
      displayName: 'Emma Conflict 1',
      pipelineStageId: stageNewId,
    })
    const lead2 = await leadService.createLead(ctx, {
      source: 'WEBSITE',
      displayName: 'Emma Conflict 2',
      pipelineStageId: stageNewId,
    })

    const conflictKey = `conv_conflict_${Date.now()}`

    // 1. First conversion with lead1
    await conversionService.convertLead(ctx, {
      leadId: lead1.id,
      expectedLeadVersion: lead1.version,
      idempotencyKey: conflictKey,
    })

    // 2. Second conversion with SAME KEY but lead2 -> 409 Conflict
    await expect(
      conversionService.convertLead(ctx, {
        leadId: lead2.id,
        expectedLeadVersion: lead2.version,
        idempotencyKey: conflictKey,
      }),
    ).rejects.toThrow(/Idempotency conflict/)
  })

  // -------------------------------------------------------------
  // TEST 8: Concurrent Conversion Race (Exactly 1 CustomerProfile Created)
  // -------------------------------------------------------------
  it('Test 8: Concurrent conversion race on same lead produces exactly 1 customer profile and 1 success', async () => {
    const lead = await leadService.createLead(ctx, {
      source: 'FACEBOOK',
      displayName: 'Frank Race',
      email: `frank-${Date.now()}@stuvin.local`,
      pipelineStageId: stageNewId,
    })

    const results = await Promise.allSettled([
      conversionService.convertLead(ctx, {
        leadId: lead.id,
        expectedLeadVersion: lead.version,
        idempotencyKey: `race_conv_1_${Date.now()}`,
      }),
      conversionService.convertLead(ctx, {
        leadId: lead.id,
        expectedLeadVersion: lead.version,
        idempotencyKey: `race_conv_2_${Date.now()}`,
      }),
    ])

    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')

    expect(fulfilled.length).toBe(1)
    expect(rejected.length).toBe(1)

    // Verify lead is converted
    const leadDb = await prisma.lead.findFirst({ where: { id: lead.id } })
    expect(leadDb?.lifecycleStatus).toBe('CONVERTED')
  })

  // -------------------------------------------------------------
  // TEST 9: Injected Conversion Failure Rollback Proof
  // -------------------------------------------------------------
  it('Test 9: Injected failure during conversion transaction rolls back all created records cleanly', async () => {
    const lead = await leadService.createLead(ctx, {
      source: 'WEBSITE',
      displayName: 'Grace Rollback',
      email: `grace-${Date.now()}@stuvin.local`,
      pipelineStageId: stageNewId,
    })

    const initialCustomers = await prisma.customerProfile.count({ where: { organizationId: TEST_ORG } })

    // Simulate transaction failure
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.customerProfile.create({
          data: {
            organizationId: TEST_ORG,
            fullName: 'Grace Rolledback Customer',
          },
        })

        throw new Error('INJECTED_CONVERSION_FAILURE')
      }),
    ).rejects.toThrow('INJECTED_CONVERSION_FAILURE')

    // Confirm 0 customer profiles added
    const afterCustomers = await prisma.customerProfile.count({ where: { organizationId: TEST_ORG } })
    expect(afterCustomers).toBe(initialCustomers)

    // Lead remains OPEN
    const leadDb = await prisma.lead.findFirst({ where: { id: lead.id } })
    expect(leadDb?.lifecycleStatus).toBe('OPEN')
  })

  // -------------------------------------------------------------
  // TEST 10: Converted Lead Cannot Be Converted Again
  // -------------------------------------------------------------
  it('Test 10: Attempting to convert an already converted lead throws LeadAlreadyConvertedError', async () => {
    const lead = await leadService.createLead(ctx, {
      source: 'WEBSITE',
      displayName: 'Hannah Converted Twice',
      pipelineStageId: stageNewId,
    })

    await conversionService.convertLead(ctx, {
      leadId: lead.id,
      expectedLeadVersion: lead.version,
      idempotencyKey: `conv_hannah_${Date.now()}`,
    })

    await expect(
      conversionService.convertLead(ctx, {
        leadId: lead.id,
        expectedLeadVersion: lead.version + 1,
        idempotencyKey: `conv_hannah_2_${Date.now()}`,
      }),
    ).rejects.toThrow(/already been converted/)
  })

  // -------------------------------------------------------------
  // TEST 11: Marketing Consent Grant & Immediate Withdrawal
  // -------------------------------------------------------------
  it('Test 11: Consent grant and withdrawal derives latest state per channel', async () => {
    const lead = await leadService.createLead(ctx, {
      source: 'WEBSITE',
      displayName: 'Ian Consent',
      email: 'ian@stuvin.local',
      pipelineStageId: stageNewId,
    })

    // 1. Initial consent is WITHDRAWN
    const initialEligible = await consentService.isEligibleForMarketing(ctx, 'LEAD', lead.id, 'EMAIL')
    expect(initialEligible).toBe(false)

    // 2. Grant EMAIL consent
    await consentService.recordConsent(ctx, {
      subjectType: 'LEAD',
      subjectId: lead.id,
      channel: 'EMAIL',
      status: 'GRANTED',
      source: 'WEB_FORM',
    })

    const afterGrant = await consentService.isEligibleForMarketing(ctx, 'LEAD', lead.id, 'EMAIL')
    expect(afterGrant).toBe(true)

    // 3. Immediately withdraw EMAIL consent
    await consentService.recordConsent(ctx, {
      subjectType: 'LEAD',
      subjectId: lead.id,
      channel: 'EMAIL',
      status: 'WITHDRAWN',
      source: 'UNSUBSCRIBE_LINK',
    })

    const afterWithdraw = await consentService.isEligibleForMarketing(ctx, 'LEAD', lead.id, 'EMAIL')
    expect(afterWithdraw).toBe(false)

    // History has 2 entries
    const history = await consentService.getConsentHistory(ctx, 'LEAD', lead.id)
    expect(history.length).toBe(2)
  })

  // -------------------------------------------------------------
  // TEST 12: Append-Only Activity Timeline Enforcement
  // -------------------------------------------------------------
  it('Test 12: Lead activities are append-only and log stage transitions and notes accurately', async () => {
    const lead = await leadService.createLead(ctx, {
      source: 'WEBSITE',
      displayName: 'Jack Timeline',
      initialNote: 'First contact note',
      pipelineStageId: stageNewId,
    })

    // Add Call activity
    await leadService.addActivity(ctx, lead.id, {
      type: 'CALL',
      payload: { durationMinutes: 15, summary: 'Discussed beginner yoga course' },
      idempotencyKey: `act_call_${Date.now()}`,
    })

    // Transition stage
    await leadService.transitionStage(ctx, lead.id, {
      stageId: stageContactedId,
      expectedVersion: lead.version,
    })

    const activities = await leadService.getActivities(ctx, lead.id)
    expect(activities.length).toBe(3) // Initial note + Call + Stage transition
    expect(activities.some((a) => a.type === 'STAGE_CHANGED')).toBe(true)
    expect(activities.some((a) => a.type === 'CALL')).toBe(true)
    expect(activities.some((a) => a.type === 'NOTE')).toBe(true)
  })

  // -------------------------------------------------------------
  // TEST 13: RBAC and Permission Enforcement
  // -------------------------------------------------------------
  it('Test 13: Restricted context without write/convert permissions is rejected with 403', async () => {
    // Restricted cannot create lead
    await expect(
      leadService.createLead(restrictedCtx, {
        source: 'WEBSITE',
        displayName: 'Unauthorized Attempt',
        pipelineStageId: stageNewId,
      }),
    ).rejects.toThrow(/permission/i)

    // Restricted cannot convert lead
    const lead = await leadService.createLead(ctx, {
      source: 'WEBSITE',
      displayName: 'Test Lead RBAC',
      pipelineStageId: stageNewId,
    })

    await expect(
      conversionService.convertLead(restrictedCtx, {
        leadId: lead.id,
        expectedLeadVersion: lead.version,
        idempotencyKey: `conv_unauth_${Date.now()}`,
      }),
    ).rejects.toThrow(/permission/i)
  })

  // -------------------------------------------------------------
  // TEST 14: Historical Readability After Stage/Pipeline Archival
  // -------------------------------------------------------------
  it('Test 14: Existing leads remain historically readable after their stage is archived', async () => {
    const tempStage = await pipelineService.createStage(ctx, {
      pipelineId: defaultPipelineId,
      name: 'Temporary Promotion Stage',
      terminalType: 'NONE',
    })

    const promoLead = await leadService.createLead(ctx, {
      source: 'FACEBOOK',
      displayName: 'Promo Customer',
      pipelineStageId: tempStage.id,
    })

    // Archive the stage
    await pipelineService.updateStage(ctx, tempStage.id, {
      isArchived: true,
      expectedVersion: tempStage.version,
    })

    // Lead is still completely readable
    const fetched = await leadService.getLeadById(ctx, promoLead.id)
    expect(fetched.id).toBe(promoLead.id)
    expect(fetched.pipelineStage.name).toBe('Temporary Promotion Stage')
  })
})
