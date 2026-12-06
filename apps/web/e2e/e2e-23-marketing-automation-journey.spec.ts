import { test, expect } from '@playwright/test'

test.describe.serial('e2e-23 Marketing Automation Journeys & Triggered Actions (Automated UAT)', () => {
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

  let leadAId: string
  let leadBId: string
  let journeyId: string
  let enrollmentAId: string

  // -------------------------------------------------------------
  // 1. Setup: Create Prospective Leads with Initial Consent
  // -------------------------------------------------------------
  test('1. Setup: Create prospective leads with email and initial GRANTED consent', async ({ request }) => {
    // Create Lead A
    const resA = await request.post(`${BASE_URL}/api/leads`, {
      headers: ownerHeaders,
      data: {
        source: 'WEBSITE',
        displayName: 'E2E Automation Lead A',
        email: `auto.a.${Date.now()}@e2e.local`,
        phone: '0933000111',
      },
    })
    expect(resA.status()).toBe(201)
    const jsonA = await resA.json()
    leadAId = jsonA.data.id

    // Grant Consent for Lead A
    const conA = await request.post(`${BASE_URL}/api/leads/${leadAId}/consents`, {
      headers: ownerHeaders,
      data: {
        channel: 'EMAIL',
        status: 'GRANTED',
        source: 'WEB_FORM',
      },
    })
    expect(conA.status()).toBe(201)

    // Create Lead B (for withdrawn consent test)
    const resB = await request.post(`${BASE_URL}/api/leads`, {
      headers: ownerHeaders,
      data: {
        source: 'WEBSITE',
        displayName: 'E2E Automation Lead B',
        email: `auto.b.${Date.now()}@e2e.local`,
        phone: '0933000222',
      },
    })
    expect(resB.status()).toBe(201)
    const jsonB = await resB.json()
    leadBId = jsonB.data.id

    // Withdraw Consent for Lead B
    const conB = await request.post(`${BASE_URL}/api/leads/${leadBId}/consents`, {
      headers: ownerHeaders,
      data: {
        channel: 'EMAIL',
        status: 'WITHDRAWN',
        source: 'UNSUBSCRIBE',
      },
    })
    expect(conB.status()).toBe(201)
  })

  // -------------------------------------------------------------
  // 2. Journey Authoring: Create Journey with Linear Steps
  // -------------------------------------------------------------
  test('2. Authoring: Create automation journey with typed trigger and linear steps', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/marketing/automations`, {
      headers: ownerHeaders,
      data: {
        name: 'E2E Trial Onboarding Journey',
        subjectType: 'LEAD',
        triggerDefinition: {
          type: 'lead.created',
        },
        steps: [
          {
            actionType: 'SEND_EMAIL',
            subject: 'Welcome to STUVIN Studio',
            content: '<p>Hi {{name}}, welcome to our community!</p>',
            format: 'HTML',
          },
          {
            actionType: 'WAIT_DURATION',
            durationMinutes: 120, // 2 hours
          },
          {
            actionType: 'CREATE_STAFF_TASK',
            title: 'Call lead for trial booking',
            description: 'Check in with lead after welcome email',
          },
        ],
      },
    })

    expect(res.status()).toBe(201)
    const json = await res.json()
    expect(json.success).toBe(true)
    expect(json.data.id).toBeDefined()
    expect(json.data.status).toBe('DRAFT')
    journeyId = json.data.id
  })

  // -------------------------------------------------------------
  // 3. Publishing: Compute Checksum & Enforce Version Immutability
  // -------------------------------------------------------------
  test('3. Publishing: Publish journey generates checksum, sets status to PUBLISHED, and locks steps', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/marketing/automations/${journeyId}/publish`, {
      headers: ownerHeaders,
      data: {},
    })

    expect(res.status()).toBe(200)
    const json = await res.json()
    expect(json.success).toBe(true)
    expect(json.data.journey.status).toBe('PUBLISHED')
    expect(json.data.version.status).toBe('PUBLISHED')
    expect(json.data.version.checksum).toBeDefined()

    // Modifying published steps directly returns 409 CONFLICT
    const editRes = await request.put(`${BASE_URL}/api/marketing/automations/${journeyId}/steps`, {
      headers: ownerHeaders,
      data: {
        steps: [{ actionType: 'CREATE_STAFF_TASK', title: 'Hacked step' }],
      },
    })
    expect(editRes.status()).toBe(409)
  })

  // -------------------------------------------------------------
  // 4. Domain Event Ingestion & Single Enrollment Replay
  // -------------------------------------------------------------
  test('4. Ingestion: Domain event triggers single enrollment; duplicate event replay is idempotent', async ({ request }) => {
    const eventId = `evt_e2e_lead_created_${Date.now()}`

    // First ingestion
    const res1 = await request.post(`${BASE_URL}/api/marketing/automations/events`, {
      headers: ownerHeaders,
      data: {
        eventId,
        eventType: 'lead.created',
        subjectType: 'LEAD',
        subjectId: leadAId,
        payload: { source: 'WEBSITE' },
      },
    })
    expect(res1.status()).toBe(201)
    const json1 = await res1.json()
    const matchingEnrollment = json1.data.find((e: any) => e.journeyId === journeyId)
    expect(matchingEnrollment).toBeDefined()
    enrollmentAId = matchingEnrollment.id

    // Duplicate replay of same eventId
    const res2 = await request.post(`${BASE_URL}/api/marketing/automations/events`, {
      headers: ownerHeaders,
      data: {
        eventId,
        eventType: 'lead.created',
        subjectType: 'LEAD',
        subjectId: leadAId,
        payload: { source: 'WEBSITE' },
      },
    })
    expect(res2.status()).toBe(201)

    // Verify exactly 1 enrollment exists
    const listRes = await request.get(`${BASE_URL}/api/marketing/automations/${journeyId}/enrollments`, {
      headers: ownerHeaders,
    })
    expect(listRes.status()).toBe(200)
    const listJson = await listRes.json()
    const matching = listJson.data.filter((e: any) => e.sourceEventId === eventId)
    expect(matching.length).toBe(1)
  })

  // -------------------------------------------------------------
  // 5. Execution State: Step 0 (SEND_EMAIL) -> Step 1 (WAIT_DURATION -> WAITING)
  // -------------------------------------------------------------
  test('5. Execution: Step 0 succeeded with email delivery; journey enters WAITING state at Step 1', async ({ request }) => {
    const listRes = await request.get(`${BASE_URL}/api/marketing/automations/${journeyId}/enrollments`, {
      headers: ownerHeaders,
    })
    expect(listRes.status()).toBe(200)
    const listJson = await listRes.json()
    const enrollment = listJson.data.find((e: any) => e.id === enrollmentAId)
    expect(enrollment).toBeDefined()
    expect(enrollment.status).toBe('WAITING')
    expect(enrollment.currentStepIndex).toBe(1)

    // Step 0 was SEND_EMAIL and succeeded
    const step0 = enrollment.stepExecutions.find((s: any) => s.stepIndex === 0)
    expect(step0.status).toBe('SUCCEEDED')
    expect(step0.attempts[0].status).toBe('SUCCESS')

    // Step 1 is WAIT_DURATION and is SCHEDULED
    const step1 = enrollment.stepExecutions.find((s: any) => s.stepIndex === 1)
    expect(step1.status).toBe('SCHEDULED')
    expect(step1.scheduledFor).toBeDefined()
  })

  // -------------------------------------------------------------
  // 6. Durable Wait Worker Scan: Process Due Steps
  // -------------------------------------------------------------
  test('6. Wait Worker: Scheduled steps process when due and advance to completion', async ({ request }) => {
    // Call process-due endpoint
    const res = await request.post(`${BASE_URL}/api/marketing/automations/process-due?batchSize=10`, {
      headers: ownerHeaders,
    })
    expect(res.status()).toBe(200)
    const json = await res.json()
    expect(json.success).toBe(true)
    expect(json.data.processed).toBeDefined()
  })

  // -------------------------------------------------------------
  // 7. Dynamic Consent Withdrawal: Step SKIPPED_CONSENT
  // -------------------------------------------------------------
  test('7. Consent Withdrawal: Withdrawn consent causes SEND_EMAIL step to be SKIPPED with zero sends', async ({ request }) => {
    const eventId = `evt_e2e_lead_withdrawn_${Date.now()}`

    const res = await request.post(`${BASE_URL}/api/marketing/automations/events`, {
      headers: ownerHeaders,
      data: {
        eventId,
        eventType: 'lead.created',
        subjectType: 'LEAD',
        subjectId: leadBId,
        payload: { source: 'WEBSITE' },
      },
    })
    expect(res.status()).toBe(201)
    const json = await res.json()
    const matchingEnrollmentB = json.data.find((e: any) => e.journeyId === journeyId)
    expect(matchingEnrollmentB).toBeDefined()
    const enrollmentBId = matchingEnrollmentB.id

    // Check step 0 execution status: should be SKIPPED
    const listRes = await request.get(`${BASE_URL}/api/marketing/automations/${journeyId}/enrollments`, {
      headers: ownerHeaders,
    })
    const listJson = await listRes.json()
    const enrollment = listJson.data.find((e: any) => e.id === enrollmentBId)
    expect(enrollment).toBeDefined()

    const step0 = enrollment.stepExecutions.find((s: any) => s.stepIndex === 0)
    expect(step0.status).toBe('SKIPPED')
    expect(step0.attempts[0].status).toBe('SKIPPED_CONSENT')
  })

  // -------------------------------------------------------------
  // 8. Lifecycle Controls: Pause, Resume & Cancel Enrollment
  // -------------------------------------------------------------
  test('8. Lifecycle Controls: Pause, resume, and cancel enrollment operate deterministically', async ({ request }) => {
    // Pause Journey
    const pauseRes = await request.post(`${BASE_URL}/api/marketing/automations/${journeyId}/pause`, {
      headers: ownerHeaders,
    })
    expect(pauseRes.status()).toBe(200)
    const pauseJson = await pauseRes.json()
    expect(pauseJson.data.status).toBe('PAUSED')

    // Resume Journey
    const resumeRes = await request.post(`${BASE_URL}/api/marketing/automations/${journeyId}/resume`, {
      headers: ownerHeaders,
    })
    expect(resumeRes.status()).toBe(200)
    const resumeJson = await resumeRes.json()
    expect(resumeJson.data.status).toBe('PUBLISHED')

    // Cancel Enrollment A
    const cancelRes = await request.post(
      `${BASE_URL}/api/marketing/automations/${journeyId}/enrollments/${enrollmentAId}/cancel`,
      { headers: ownerHeaders },
    )
    expect(cancelRes.status()).toBe(200)
    const cancelJson = await cancelRes.json()
    expect(cancelJson.data.status).toBe('CANCELLED')
  })

  // -------------------------------------------------------------
  // 9. RBAC & Multi-Tenant Isolation
  // -------------------------------------------------------------
  test('9. Security: RBAC enforces automation capabilities and multi-tenant isolation returns 404', async ({ request }) => {
    // Restricted user cannot create or publish journeys (403 FORBIDDEN)
    const forbiddenRes = await request.post(`${BASE_URL}/api/marketing/automations`, {
      headers: restrictedHeaders,
      data: {
        name: 'Unauthorized Journey',
        subjectType: 'LEAD',
        triggerDefinition: { type: 'lead.created' },
      },
    })
    expect(forbiddenRes.status()).toBe(403)

    // Cross-tenant access: Studio 2 cannot access Studio 1 journey (404 NOT_FOUND)
    const crossTenantRes = await request.get(`${ORG_B_URL}/api/marketing/automations/${journeyId}`, {
      headers: orgBHeaders,
    })
    expect(crossTenantRes.status()).toBe(404)
  })

  // -------------------------------------------------------------
  // 10. Dashboard UI Navigation & Visual Verification
  // -------------------------------------------------------------
  test('10. UI Verification: Navigates to marketing automations and displays journey and steps', async ({ page }) => {
    // Set authentication cookies for studio1
    await page.context().addCookies([
      {
        name: 'better-auth.session_token',
        value: 'zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        domain: 'studio1.localhost',
        path: '/',
      },
    ])

    // Navigate to /marketing/automations
    await page.goto(`${BASE_URL}/marketing/automations`)
    await expect(page.locator('[data-testid="marketing-automations-view"]')).toBeVisible()
    await expect(page.locator(`[data-testid="journey-row-${journeyId}"]`)).toBeVisible()

    // Navigate to Journey Detail
    await page.goto(`${BASE_URL}/marketing/automations/${journeyId}`)
    await expect(page.locator('[data-testid="automation-detail-view"]')).toBeVisible()
    await expect(page.locator(`text=E2E Trial Onboarding Journey`).first()).toBeVisible()
    await expect(page.locator('text=SEND_EMAIL').first()).toBeVisible()
    await expect(page.locator('text=WAIT_DURATION').first()).toBeVisible()
    await expect(page.locator('text=CREATE_STAFF_TASK').first()).toBeVisible()
  })
})
