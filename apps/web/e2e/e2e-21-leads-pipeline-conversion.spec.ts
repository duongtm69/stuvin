import { test, expect } from '@playwright/test'

test.describe.serial('e2e-21 Leads, Sales Pipeline & Marketing Consent (Automated UAT)', () => {
  const BASE_URL = 'http://studio1.localhost:4000'
  const ORG_B_URL = 'http://studio2.localhost:4000'

  const ownerHeaders = {
    Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
    'X-Tenant-Id': 'org_e2e_studio1',
    'Content-Type': 'application/json',
  }

  const restrictedHeaders = {
    Cookie: 'better-auth.session_token=dSvJgtQXyZt1zk5jSC9s3ciBwtoLK3uP.oUIDZtUyusiv%2F6N89TsPtWksGFCd60F%2FiPsmXpX1tuw%3D',
    'X-Tenant-Id': 'org_e2e_studio1',
    'Content-Type': 'application/json',
  }

  const orgBHeaders = {
    Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
    'X-Tenant-Id': 'org_e2e_studio2',
    'Content-Type': 'application/json',
  }

  let pipelineId: string
  let stageNewId: string
  let stageContactedId: string
  let stageTrialId: string
  let stageWonId: string
  let stageLostId: string
  let leadId: string
  let leadVersion: number
  let customerProfileId: string

  // -------------------------------------------------------------
  // 1. Setup & Pipeline Verification
  // -------------------------------------------------------------
  test('1. Setup: Retrieve default pipeline and stages', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/marketing/pipelines`, { headers: ownerHeaders })
    expect(res.status()).toBe(200)

    const json = await res.json()
    expect(json.data.length).toBeGreaterThan(0)

    const defaultPipeline = json.data.find((p: any) => p.isDefault) || json.data[0]
    pipelineId = defaultPipeline.id
    expect(defaultPipeline.stages.length).toBeGreaterThanOrEqual(4)

    stageNewId = defaultPipeline.stages.find((s: any) => s.position === 1).id
    stageContactedId = defaultPipeline.stages.find((s: any) => s.position === 2).id
    stageTrialId = defaultPipeline.stages.find((s: any) => s.position === 3).id
    stageWonId = defaultPipeline.stages.find((s: any) => s.terminalType === 'WON').id
    stageLostId = defaultPipeline.stages.find((s: any) => s.terminalType === 'LOST').id

    expect(stageNewId).toBeDefined()
    expect(stageContactedId).toBeDefined()
    expect(stageWonId).toBeDefined()
    expect(stageLostId).toBeDefined()
  })

  // -------------------------------------------------------------
  // 2. Lead Creation
  // -------------------------------------------------------------
  test('2. Lead Creation: Create prospective lead with initial note and contact info', async ({ request }) => {
    const createKey = `lead_create_e2e_${Date.now()}`

    const res = await request.post(`${BASE_URL}/api/leads`, {
      headers: ownerHeaders,
      data: {
        source: 'WEBSITE',
        sourceKey: 'google_cpc_e2e_campaign',
        displayName: 'Trần Văn Lead E2E',
        email: `lead.tran.${Date.now()}@e2e.local`,
        phone: '0933445566',
        pipelineStageId: stageNewId,
        initialNote: 'Customer inquired about unlimited class memberships',
        idempotencyKey: createKey,
      },
    })

    expect(res.status()).toBe(201)
    const json = await res.json()
    expect(json.data.id).toBeDefined()
    expect(json.data.displayName).toBe('Trần Văn Lead E2E')
    expect(json.data.lifecycleStatus).toBe('OPEN')
    expect(json.data.version).toBe(1)

    leadId = json.data.id
    leadVersion = json.data.version
  })

  // -------------------------------------------------------------
  // 3. Stage Transition with OCC Versioning
  // -------------------------------------------------------------
  test('3. Stage Transition: Move lead to Contacted stage and increment OCC version', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/leads/${leadId}/transition`, {
      headers: ownerHeaders,
      data: {
        stageId: stageContactedId,
        reason: 'Contacted via phone call',
        expectedVersion: leadVersion,
      },
    })

    expect(res.status()).toBe(200)
    const json = await res.json()
    expect(json.data.pipelineStageId).toBe(stageContactedId)
    expect(json.data.version).toBe(leadVersion + 1)
    leadVersion = json.data.version
  })

  // -------------------------------------------------------------
  // 4. Stale OCC Version Conflict
  // -------------------------------------------------------------
  test('4. OCC Concurrency: Stale expectedVersion returns 409 CONCURRENCY_CONFLICT', async ({ request }) => {
    const staleVersion = leadVersion - 1

    const res = await request.post(`${BASE_URL}/api/leads/${leadId}/transition`, {
      headers: ownerHeaders,
      data: {
        stageId: stageTrialId,
        expectedVersion: staleVersion,
      },
    })

    expect(res.status()).toBe(409)
    const json = await res.json()
    expect(json.code).toBe('CONCURRENCY_CONFLICT')
  })

  // -------------------------------------------------------------
  // 5. Lead Assignment & Activity Logging
  // -------------------------------------------------------------
  test('5. Lead Assignment & Activities: Assign lead and add note & call activities', async ({ request }) => {
    // 1. Assign lead
    const assignRes = await request.post(`${BASE_URL}/api/leads/${leadId}/assign`, {
      headers: ownerHeaders,
      data: {
        assigneeStaffProfileId: 'staff_e2e_counselor_1',
        reason: 'Assigned to senior yoga advisor',
        expectedVersion: leadVersion,
      },
    })
    expect(assignRes.status()).toBe(200)
    const assignJson = await assignRes.json()
    expect(assignJson.data.assigneeStaffProfileId).toBe('staff_e2e_counselor_1')
    leadVersion = assignJson.data.version

    // 2. Add Call activity
    const callRes = await request.post(`${BASE_URL}/api/leads/${leadId}/activities`, {
      headers: ownerHeaders,
      data: {
        type: 'CALL',
        payload: { durationMinutes: 10, outcome: 'INTERESTED', notes: 'Scheduled trial for Saturday' },
      },
    })
    expect(callRes.status()).toBe(201)

    // 3. Verify timeline
    const activitiesRes = await request.get(`${BASE_URL}/api/leads/${leadId}/activities`, { headers: ownerHeaders })
    expect(activitiesRes.status()).toBe(200)
    const actJson = await activitiesRes.json()
    expect(actJson.data.length).toBeGreaterThanOrEqual(3) // Initial note + stage changed + assignee changed + call
  })

  // -------------------------------------------------------------
  // 6. Marketing Consent Grant & Immediate Withdrawal
  // -------------------------------------------------------------
  test('6. Marketing Consent: Grant consent and verify immediate withdrawal', async ({ request }) => {
    // 1. Grant EMAIL consent
    const grantRes = await request.post(`${BASE_URL}/api/leads/${leadId}/consents`, {
      headers: ownerHeaders,
      data: {
        channel: 'EMAIL',
        status: 'GRANTED',
        source: 'CONSENT_CHECKBOX',
        policyVersion: '1.0',
      },
    })
    expect(grantRes.status()).toBe(201)

    // Verify effective consent is GRANTED
    const getRes1 = await request.get(`${BASE_URL}/api/leads/${leadId}/consents`, { headers: ownerHeaders })
    expect(getRes1.status()).toBe(200)
    const getJson1 = await getRes1.json()
    expect(getJson1.data.effective.EMAIL.status).toBe('GRANTED')

    // 2. Withdraw EMAIL consent immediately
    const withdrawRes = await request.post(`${BASE_URL}/api/leads/${leadId}/consents`, {
      headers: ownerHeaders,
      data: {
        channel: 'EMAIL',
        status: 'WITHDRAWN',
        source: 'USER_UNSUBSCRIBE',
        policyVersion: '1.0',
      },
    })
    expect(withdrawRes.status()).toBe(201)

    // Verify effective consent is now WITHDRAWN
    const getRes2 = await request.get(`${BASE_URL}/api/leads/${leadId}/consents`, { headers: ownerHeaders })
    expect(getRes2.status()).toBe(200)
    const getJson2 = await getRes2.json()
    expect(getJson2.data.effective.EMAIL.status).toBe('WITHDRAWN')
  })

  // -------------------------------------------------------------
  // 7. Duplicate Detection (Suggestions Only, Never Auto-Merge)
  // -------------------------------------------------------------
  test('7. Duplicate Isolation: Shared phone/email does not auto-merge leads and provides suggestions', async ({ request }) => {
    const dupPhone = '0933445566'

    const createDupRes = await request.post(`${BASE_URL}/api/leads`, {
      headers: ownerHeaders,
      data: {
        source: 'FACEBOOK',
        displayName: 'Trần Văn Second Lead',
        phone: dupPhone,
      },
    })
    expect(createDupRes.status()).toBe(201)
    const dupJson = await createDupRes.json()
    expect(dupJson.data.id).not.toBe(leadId)

    // Query duplicate suggestions
    const sugRes = await request.get(`${BASE_URL}/api/marketing/duplicates?phone=${dupPhone}&excludeLeadId=${dupJson.data.id}`, {
      headers: ownerHeaders,
    })
    expect(sugRes.status()).toBe(200)
    const sugJson = await sugRes.json()
    expect(sugJson.data.duplicateLeads.some((l: any) => l.id === leadId)).toBe(true)
  })

  // -------------------------------------------------------------
  // 8. Atomic Lead-to-Customer Conversion
  // -------------------------------------------------------------
  test('8. Lead Conversion: Convert lead to CustomerProfile atomically with idempotencyKey', async ({ request }) => {
    const convKey = `conv_e2e_lead_${Date.now()}`

    const res = await request.post(`${BASE_URL}/api/leads/${leadId}/convert`, {
      headers: ownerHeaders,
      data: {
        expectedLeadVersion: leadVersion,
        idempotencyKey: convKey,
      },
    })

    expect(res.status()).toBe(200)
    const json = await res.json()
    expect(json.data.lead.lifecycleStatus).toBe('CONVERTED')
    expect(json.data.customerProfile.id).toBeDefined()
    expect(json.data.customerProfile.fullName).toBe('Trần Văn Lead E2E')

    customerProfileId = json.data.customerProfile.id
    leadVersion = json.data.lead.version

    // 2. Replay conversion with same key -> returns identical result
    const replayRes = await request.post(`${BASE_URL}/api/leads/${leadId}/convert`, {
      headers: ownerHeaders,
      data: {
        expectedLeadVersion: leadVersion - 1, // Handled idempotently before OCC
        idempotencyKey: convKey,
      },
    })

    expect(replayRes.status()).toBe(200)
    const replayJson = await replayRes.json()
    expect(replayJson.data.customerProfile.id).toBe(customerProfileId)
  })

  // -------------------------------------------------------------
  // 9. Idempotency Conflict Protection on Conversion
  // -------------------------------------------------------------
  test('9. Conversion Conflict: Same idempotencyKey with different payload returns 409 IDEMPOTENCY_CONFLICT', async ({ request }) => {
    const sharedKey = `conv_conflict_test_${Date.now()}`

    // Create a dummy lead to test
    const dummyRes = await request.post(`${BASE_URL}/api/leads`, {
      headers: ownerHeaders,
      data: {
        source: 'WEBSITE',
        displayName: 'Dummy Conflict Lead A',
      },
    })
    const dummyA = (await dummyRes.json()).data

    const dummyResB = await request.post(`${BASE_URL}/api/leads`, {
      headers: ownerHeaders,
      data: {
        source: 'WEBSITE',
        displayName: 'Dummy Conflict Lead B',
      },
    })
    const dummyB = (await dummyResB.json()).data

    // First conversion with dummyA
    await request.post(`${BASE_URL}/api/leads/${dummyA.id}/convert`, {
      headers: ownerHeaders,
      data: {
        expectedLeadVersion: dummyA.version,
        idempotencyKey: sharedKey,
      },
    })

    // Second conversion using SAME KEY but dummyB -> 409 Conflict
    const conflictRes = await request.post(`${BASE_URL}/api/leads/${dummyB.id}/convert`, {
      headers: ownerHeaders,
      data: {
        expectedLeadVersion: dummyB.version,
        idempotencyKey: sharedKey,
      },
    })

    expect(conflictRes.status()).toBe(409)
    const conflictJson = await conflictRes.json()
    expect(conflictJson.code).toBe('IDEMPOTENCY_CONFLICT')
  })

  // -------------------------------------------------------------
  // 10. Converted Lead Immutability
  // -------------------------------------------------------------
  test('10. Converted Invariant: Converted lead cannot be transitioned or converted again', async ({ request }) => {
    // Attempt transition on converted lead -> rejected with 400
    const transRes = await request.post(`${BASE_URL}/api/leads/${leadId}/transition`, {
      headers: ownerHeaders,
      data: {
        stageId: stageWonId,
        expectedVersion: leadVersion,
      },
    })
    expect([400, 409]).toContain(transRes.status())

    // Attempt second conversion -> rejected with 400 or 409
    const convRes = await request.post(`${BASE_URL}/api/leads/${leadId}/convert`, {
      headers: ownerHeaders,
      data: {
        expectedLeadVersion: leadVersion,
        idempotencyKey: `conv_attempt_2_${Date.now()}`,
      },
    })
    expect([400, 409]).toContain(convRes.status())
  })

  // -------------------------------------------------------------
  // 11. Cross-Tenant Isolation (404 Not Found)
  // -------------------------------------------------------------
  test('11. Tenant Isolation: Studio 2 cannot access Studio 1 leads or pipelines (404 Not Found)', async ({ request }) => {
    const crossLeadRes = await request.get(`${ORG_B_URL}/api/leads/${leadId}`, { headers: orgBHeaders })
    expect(crossLeadRes.status()).toBe(404)

    const crossPipeRes = await request.get(`${ORG_B_URL}/api/marketing/pipelines/${pipelineId}`, { headers: orgBHeaders })
    expect(crossPipeRes.status()).toBe(404)
  })

  // -------------------------------------------------------------
  // 12. Permission & Feature-Flag Gate
  // -------------------------------------------------------------
  test('12. Permission Gate: User without marketing permissions is rejected', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/leads`, {
      headers: restrictedHeaders,
      data: {
        source: 'WEBSITE',
        displayName: 'Unauthorized Lead',
      },
    })
    expect(res.status()).toBe(403)
  })

  // -------------------------------------------------------------
  // 13. UI Navigation & Page Render
  // -------------------------------------------------------------
  test('13. UI Verification: Load Leads page and verify pipeline board and cards', async ({ page, context }) => {
    await context.addCookies([
      {
        name: 'better-auth.session_token',
        value: 'zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        url: BASE_URL,
      },
    ])

    await page.goto(`${BASE_URL}/marketing/leads`)
    await page.waitForLoadState('networkidle')

    await expect(page.locator('h1')).toContainText(/Leads & Sales Pipeline|Khách tiềm năng/i)
    await expect(page.locator('#pipeline-select')).toBeVisible()
    await expect(page.locator('#btn-new-lead')).toBeVisible()
    await expect(page.locator('#lead-search')).toBeVisible()

    // Verify stage columns render
    const stageColumns = page.locator('[data-testid^="stage-column-"]')
    await expect(stageColumns.first()).toBeVisible()
  })
})
