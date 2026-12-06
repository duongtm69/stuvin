import { test, expect } from '@playwright/test'

test.describe.serial('e2e-22 Marketing Segments, Campaigns & Consent-Aware Delivery (Automated UAT)', () => {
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

  let segmentId: string
  let templateId: string
  let campaignId: string
  let leadAId: string
  let leadBId: string
  let recipientAId: string
  let recipientBId: string

  // -------------------------------------------------------------
  // 1. Setup: Create Test Leads with Email & Consent
  // -------------------------------------------------------------
  test('1. Setup: Create prospective leads with email and initial GRANTED consent', async ({ request }) => {
    // Create Lead A
    const resA = await request.post(`${BASE_URL}/api/leads`, {
      headers: ownerHeaders,
      data: {
        source: 'WEBSITE',
        displayName: 'E2E Campaign Lead A',
        email: `campaign.a.${Date.now()}@e2e.local`,
        phone: '0911000111',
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

    // Create Lead B
    const resB = await request.post(`${BASE_URL}/api/leads`, {
      headers: ownerHeaders,
      data: {
        source: 'WEBSITE',
        displayName: 'E2E Campaign Lead B',
        email: `campaign.b.${Date.now()}@e2e.local`,
        phone: '0922000222',
      },
    })
    expect(resB.status()).toBe(201)
    const jsonB = await resB.json()
    leadBId = jsonB.data.id

    // Grant Consent for Lead B
    const conB = await request.post(`${BASE_URL}/api/leads/${leadBId}/consents`, {
      headers: ownerHeaders,
      data: {
        channel: 'EMAIL',
        status: 'GRANTED',
        source: 'WEB_FORM',
      },
    })
    expect(conB.status()).toBe(201)
  })

  // -------------------------------------------------------------
  // 2. Audience Segment: Create with Typed Filter DSL
  // -------------------------------------------------------------
  test('2. Segment Creation: Create dynamic audience segment with typed filter DSL', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/marketing/segments`, {
      headers: ownerHeaders,
      data: {
        name: `E2E Open Web Leads ${Date.now()}`,
        subjectType: 'LEAD',
        filterDefinition: {
          lifecycleStatus: ['OPEN'],
          sources: ['WEBSITE'],
        },
      },
    })

    expect(res.status()).toBe(201)
    const json = await res.json()
    expect(json.data.id).toBeDefined()
    expect(json.data.status).toBe('ACTIVE')
    segmentId = json.data.id
  })

  // -------------------------------------------------------------
  // 3. Audience Preview
  // -------------------------------------------------------------
  test('3. Audience Preview: Resolve dynamic audience matching filter definition', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/marketing/segments/${segmentId}/preview`, {
      headers: ownerHeaders,
    })

    expect(res.status()).toBe(200)
    const json = await res.json()
    expect(json.data.length).toBeGreaterThanOrEqual(2)
    expect(json.data.some((m: any) => m.subjectId === leadAId)).toBe(true)
    expect(json.data.some((m: any) => m.subjectId === leadBId)).toBe(true)
  })

  // -------------------------------------------------------------
  // 4. Marketing Template: Create Bounded HTML Template
  // -------------------------------------------------------------
  test('4. Template Creation: Create bounded HTML marketing email template', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/marketing/templates`, {
      headers: ownerHeaders,
      data: {
        name: `E2E Summer Promotion ${Date.now()}`,
        subject: 'Special 30% Off on Yoga Class Packs!',
        content: '<h1>Hello!</h1><p>Join our yoga studio with an exclusive summer promotion.</p>',
        format: 'HTML',
        status: 'ACTIVE',
      },
    })

    expect(res.status()).toBe(201)
    const json = await res.json()
    expect(json.data.id).toBeDefined()
    templateId = json.data.id
  })

  // -------------------------------------------------------------
  // 5. Campaign Creation: Create Draft Campaign
  // -------------------------------------------------------------
  test('5. Campaign Draft: Create draft campaign referencing segment and template', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/marketing/campaigns`, {
      headers: ownerHeaders,
      data: {
        name: `E2E Summer Campaign ${Date.now()}`,
        channel: 'EMAIL',
        segmentId,
        templateId,
        timezone: 'Asia/Ho_Chi_Minh',
      },
    })

    expect(res.status()).toBe(201)
    const json = await res.json()
    expect(json.data.id).toBeDefined()
    expect(json.data.status).toBe('DRAFT')
    campaignId = json.data.id
  })

  // -------------------------------------------------------------
  // 6. Campaign Scheduling & Audience Snapshotting
  // -------------------------------------------------------------
  test('6. Schedule Campaign: Snapshot audience membership, template, and segment immutably', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/marketing/campaigns/${campaignId}/schedule`, {
      headers: ownerHeaders,
      data: {
        expectedVersion: 1,
        idempotencyKey: `sched_e2e_${campaignId}_${Date.now()}`,
      },
    })

    expect(res.status()).toBe(200)
    const json = await res.json()
    expect(json.data.campaign.status).toBe('SCHEDULED')
    expect(json.data.recipientCount).toBeGreaterThanOrEqual(2)

    // Inspect recipient snapshot list
    const recRes = await request.get(`${BASE_URL}/api/marketing/campaigns/${campaignId}/recipients`, {
      headers: ownerHeaders,
    })
    expect(recRes.status()).toBe(200)
    const recJson = await recRes.json()
    expect(recJson.data.length).toBeGreaterThanOrEqual(2)

    const recA = recJson.data.find((r: any) => r.subjectId === leadAId)
    const recB = recJson.data.find((r: any) => r.subjectId === leadBId)
    expect(recA).toBeDefined()
    expect(recB).toBeDefined()
    expect(recA.status).toBe('PENDING')
    expect(recB.status).toBe('PENDING')

    recipientAId = recA.id
    recipientBId = recB.id
  })

  // -------------------------------------------------------------
  // 7. Immutability Invariant
  // -------------------------------------------------------------
  test('7. Immutability Invariant: Modifying a scheduled campaign returns 400 rejection', async ({ request }) => {
    const res = await request.patch(`${BASE_URL}/api/marketing/campaigns/${campaignId}`, {
      headers: ownerHeaders,
      data: {
        name: 'Hacked Campaign Name',
      },
    })
    expect(res.status()).toBe(400)
  })

  // -------------------------------------------------------------
  // 8. Dynamic Consent Withdrawal After Scheduling
  // -------------------------------------------------------------
  test('8. Dynamic Consent Withdrawal: Lead A withdraws EMAIL consent after scheduling', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/leads/${leadAId}/consents`, {
      headers: ownerHeaders,
      data: {
        channel: 'EMAIL',
        status: 'WITHDRAWN',
        source: 'USER_UNSUBSCRIBE',
      },
    })
    expect(res.status()).toBe(201)
  })

  // -------------------------------------------------------------
  // 9. Batch Dispatch & Immediate Consent Re-check Gate
  // -------------------------------------------------------------
  test('9. Execution Gate: Lead B is SENT and withdrawn Lead A is marked SUPPRESSED without provider call', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/marketing/campaigns/${campaignId}/send-batch`, {
      headers: ownerHeaders,
    })

    expect(res.status()).toBe(200)
    const json = await res.json()
    expect(json.data.sentCount).toBeGreaterThanOrEqual(1)
    expect(json.data.suppressedCount).toBeGreaterThanOrEqual(1)

    // Inspect recipient statuses
    const recRes = await request.get(`${BASE_URL}/api/marketing/campaigns/${campaignId}/recipients`, {
      headers: ownerHeaders,
    })
    const recJson = await recRes.json()
    const recA = recJson.data.find((r: any) => r.id === recipientAId)
    const recB = recJson.data.find((r: any) => r.id === recipientBId)

    expect(recA.status).toBe('SUPPRESSED')
    expect(recB.status).toBe('SENT')
    expect(recB.providerMessageId).toBeDefined()
  })

  // -------------------------------------------------------------
  // 10. Worker Idempotency & Duplicate Replay
  // -------------------------------------------------------------
  test('10. Delivery Idempotency: Duplicate worker execution produces 0 new sends', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/marketing/campaigns/${campaignId}/send-batch`, {
      headers: ownerHeaders,
    })

    expect(res.status()).toBe(200)
    const json = await res.json()
    expect(json.data.sentCount).toBe(0)
    expect(json.data.totalProcessed).toBe(0)
  })

  // -------------------------------------------------------------
  // 11. Hard Bounce Webhook & Suppression Creation
  // -------------------------------------------------------------
  test('11. Delivery Webhook: Hard-bounce webhook creates suppression record and rejects invalid signature', async ({ request }) => {
    const bouncedEmail = `bounced.client.${Date.now()}@e2e.local`
    const bouncePayload = JSON.stringify({
      eventType: 'HARD_BOUNCE',
      destination: bouncedEmail,
      reason: '550 5.1.1 User unknown',
      providerMessageId: 'msg_bounce_e2e_1',
    })
    const timestamp = Date.now().toString()

    // 1. Invalid signature -> 401
    const invalidRes = await request.post(`${BASE_URL}/api/webhooks/marketing/delivery`, {
      headers: {
        'x-delivery-signature': 'invalid_signature',
        'x-delivery-timestamp': timestamp,
        'Content-Type': 'application/json',
      },
      data: bouncePayload,
    })
    expect(invalidRes.status()).toBe(401)

    // 2. Valid signature -> 200 & Suppressed
    const validRes = await request.post(`${BASE_URL}/api/webhooks/marketing/delivery`, {
      headers: {
        'x-delivery-signature': 'sig_fake_e2e_valid',
        'x-delivery-timestamp': timestamp,
        'Content-Type': 'application/json',
      },
      data: bouncePayload,
    })
    expect(validRes.status()).toBe(200)
    const json = await validRes.json()
    expect(json.data.status).toBe('SUPPRESSED')

    // 3. Verify suppression list contains bounced email
    const suppRes = await request.get(`${BASE_URL}/api/marketing/suppressions?channel=EMAIL`, {
      headers: ownerHeaders,
    })
    expect(suppRes.status()).toBe(200)
    const suppJson = await suppRes.json()
    expect(suppJson.data.some((s: any) => s.destination === bouncedEmail)).toBe(true)
  })

  // -------------------------------------------------------------
  // 12. Campaign Cancellation
  // -------------------------------------------------------------
  test('12. Campaign Cancellation: Cancel open campaign and verify unsent recipients are halted', async ({ request }) => {
    // Create new campaign to test cancellation
    const draftRes = await request.post(`${BASE_URL}/api/marketing/campaigns`, {
      headers: ownerHeaders,
      data: {
        name: `Campaign To Cancel ${Date.now()}`,
        segmentId,
        templateId,
      },
    })
    const draft = (await draftRes.json()).data

    await request.post(`${BASE_URL}/api/marketing/campaigns/${draft.id}/schedule`, {
      headers: ownerHeaders,
      data: {
        expectedVersion: 1,
        idempotencyKey: `sched_cancel_${draft.id}`,
      },
    })

    const cancelRes = await request.post(`${BASE_URL}/api/marketing/campaigns/${draft.id}/cancel`, {
      headers: ownerHeaders,
    })
    expect(cancelRes.status()).toBe(200)
    const cancelJson = await cancelRes.json()
    expect(cancelJson.data.status).toBe('CANCELLED')

    const recRes = await request.get(`${BASE_URL}/api/marketing/campaigns/${draft.id}/recipients`, {
      headers: ownerHeaders,
    })
    const recs = (await recRes.json()).data
    expect(recs.every((r: any) => r.status === 'CANCELLED')).toBe(true)
  })

  // -------------------------------------------------------------
  // 13. Tenant Isolation & RBAC
  // -------------------------------------------------------------
  test('13. Cross-Tenant & RBAC Isolation: Tenant B cannot access Tenant A campaigns and restricted user cannot schedule', async ({ request }) => {
    // 1. Cross-tenant 404
    const crossRes = await request.get(`${ORG_B_URL}/api/marketing/campaigns/${campaignId}`, {
      headers: orgBHeaders,
    })
    expect(crossRes.status()).toBe(404)

    // 2. Restricted user without marketing.send -> 403
    const restrictedRes = await request.post(`${BASE_URL}/api/marketing/campaigns/${campaignId}/schedule`, {
      headers: restrictedHeaders,
      data: {
        expectedVersion: 1,
        idempotencyKey: `sched_forbidden_${Date.now()}`,
      },
    })
    expect(restrictedRes.status()).toBe(403)
  })

  // -------------------------------------------------------------
  // 14. UI Verification: Load Campaigns and Segments Pages
  // -------------------------------------------------------------
  test('14. UI Verification: Load Campaigns, Segments, and Detail pages in browser', async ({ page, context }) => {
    await context.addCookies([
      {
        name: 'better-auth.session_token',
        value: 'zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        url: BASE_URL,
      },
    ])

    // 1. Campaigns List
    await page.goto(`${BASE_URL}/marketing/campaigns`)
    await page.waitForLoadState('networkidle')
    await expect(page.locator('h1')).toContainText('Marketing Campaigns')
    await expect(page.locator('#btn-new-campaign')).toBeVisible()

    // 2. Segments List
    await page.goto(`${BASE_URL}/marketing/segments`)
    await page.waitForLoadState('networkidle')
    await expect(page.locator('h1')).toContainText(/Audience Segments|Phân khúc/i)
    await expect(page.locator('#btn-new-segment')).toBeVisible()

    // 3. Templates List
    await page.goto(`${BASE_URL}/marketing/templates`)
    await page.waitForLoadState('networkidle')
    await expect(page.locator('h1')).toContainText(/Email Templates|Template/i)
    await expect(page.locator('#btn-new-template')).toBeVisible()

    // 4. Campaign Detail
    await page.goto(`${BASE_URL}/marketing/campaigns/${campaignId}`)
    await page.waitForLoadState('networkidle')
    await expect(page.locator('h1')).toBeVisible()
    await expect(page.locator('table')).toBeVisible()
  })
})
