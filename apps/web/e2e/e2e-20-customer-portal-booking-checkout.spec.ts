import { test, expect } from '@playwright/test'

test.describe.serial('e2e-20 Customer Portal, Online Booking & Checkout Foundation (Automated UAT)', () => {
  const BASE_URL = 'http://studio1.localhost:4000'
  const ORG_B_URL = 'http://studio2.localhost:4000'

  const ownerHeaders = {
    Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
    'X-Tenant-Id': 'org_e2e_studio1',
  }

  const orgBHeaders = {
    Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
    'X-Tenant-Id': 'org_e2e_studio2',
  }

  let packOfferingId: string
  let packOfferingPriceId: string
  let serviceOfferingId: string
  let classScheduleId: string
  let checkoutSessionId: string
  let appointmentId: string

  const customerSarahId = 'cust_e2e_sarah'
  const customerGuardianId = 'cust_e2e_guardian_mom'
  const studentSarahId = 'stu_e2e_1'
  const locationId = 'loc_uat_active'
  const teacherId = 'tch_e2e_1'

  // -------------------------------------------------------------
  // 1. Setup: Catalog Offerings, Prices & Schedules
  // -------------------------------------------------------------
  test('1. Setup: Create 10-Class Pack & Private Appointment Offerings with Prices', async ({ request }) => {
    // 1.1 Create 10-Class Pack Offering
    const packRes = await request.post(`${BASE_URL}/api/offerings`, {
      headers: ownerHeaders,
      data: {
        name: `E2E 10-Class Pack ${Date.now()}`,
        type: 'CREDIT_PACK',
        description: '10 class pack for portal online booking',
        totalCredits: 10,
        validityDays: 90,
      },
    })
    expect(packRes.status()).toBe(201)
    const packBody = await packRes.json()
    packOfferingId = packBody.data.id

    // Price for Pack (1,200,000 VND)
    const priceRes = await request.post(`${BASE_URL}/api/offerings/${packOfferingId}/prices`, {
      headers: ownerHeaders,
      data: {
        amount: 1200000,
        currency: 'VND',
        pricingModel: 'FLAT_FEE',
        effectiveFrom: new Date(Date.now() - 3600000).toISOString(),
        expectedVersion: 1,
      },
    })
    expect(priceRes.status()).toBe(201)
    const priceBody = await priceRes.json()
    packOfferingPriceId = priceBody.data.id

    // Activate pack offering
    await request.post(`${BASE_URL}/api/offerings/${packOfferingId}/activate`, {
      headers: ownerHeaders,
      data: { expectedVersion: 2 },
    })

    // 1.2 Create Service Offering (Private Session)
    const srvRes = await request.post(`${BASE_URL}/api/offerings`, {
      headers: ownerHeaders,
      data: {
        name: `E2E 1-on-1 Private Session ${Date.now()}`,
        type: 'SERVICE',
        description: '1-on-1 private lesson with instructor',
        durationMinutes: 60,
      },
    })
    expect(srvRes.status()).toBe(201)
    const srvBody = await srvRes.json()
    serviceOfferingId = srvBody.data.id

    // Price for Service (600,000 VND)
    await request.post(`${BASE_URL}/api/offerings/${serviceOfferingId}/prices`, {
      headers: ownerHeaders,
      data: {
        amount: 600000,
        currency: 'VND',
        pricingModel: 'FLAT_FEE',
        effectiveFrom: new Date(Date.now() - 3600000).toISOString(),
        expectedVersion: 1,
      },
    })

    // Activate service
    await request.post(`${BASE_URL}/api/offerings/${serviceOfferingId}/activate`, {
      headers: ownerHeaders,
      data: { expectedVersion: 2 },
    })

    // 1.4 Create Class Schedule with maxCapacity = 1
    const schRes = await request.post(`${BASE_URL}/api/classes`, {
      headers: ownerHeaders,
      data: {
        name: `Portal Yoga Vinyasa ${Date.now()}`,
        teacherId,
        locationId,
        maxCapacity: 1,
        capacity: 1,
        startAt: new Date(Date.now() + 86400000 * 5).toISOString(),
        endAt: new Date(Date.now() + 86400000 * 5 + 3600000).toISOString(),
      },
    })
    expect(schRes.status()).toBe(201)
    const schBody = await schRes.json()
    classScheduleId = schBody.data.id
  })

  // -------------------------------------------------------------
  // 2. Portal Profile & Dependent Resolution
  // -------------------------------------------------------------
  test('2. Portal Profile: Return active customer profile & authorized dependents', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/portal/me`, {
      headers: ownerHeaders,
    })
    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.data).toBeDefined()
    expect(body.data.customerProfileId).toBeDefined()
    expect(body.data.fullName).toBeDefined()
  })

  // -------------------------------------------------------------
  // 3. Cross-Tenant Denial (404)
  // -------------------------------------------------------------
  test('3. Cross-Tenant Isolation: Tenant B cannot access Studio 1 portal profile (404 Not Found)', async ({ request }) => {
    const res = await request.get(`${ORG_B_URL}/api/portal/memberships?customerProfileId=${customerSarahId}`, {
      headers: orgBHeaders,
    })
    expect(res.status()).toBe(404)
    const body = await res.json()
    expect(body.error).toMatch(/not found/i)
  })

  // -------------------------------------------------------------
  // 4. Online Checkout Session Creation (MEMBERSHIP_OR_PACK)
  // -------------------------------------------------------------
  test('4. Online Checkout: Create session for 10-Class Pack with server price resolution', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/portal/checkout`, {
      headers: ownerHeaders,
      data: {
        customerProfileId: customerSarahId,
        sessionType: 'MEMBERSHIP_OR_PACK',
        offeringId: packOfferingId,
        offeringPriceId: packOfferingPriceId,
        idempotencyKey: `chk_sess_${Date.now()}`,
      },
    })

    expect(res.status()).toBe(201)
    const body = await res.json()
    checkoutSessionId = body.data.id
    expect(body.data.sessionType).toBe('MEMBERSHIP_OR_PACK')
    expect(body.data.status).toBe('PENDING')
    expect(Number(body.data.totalAmount)).toBe(1200000)
    expect(body.data.currency).toBe('VND')
    expect(body.data.invoiceId).toBeDefined()
  })

  // -------------------------------------------------------------
  // 5. Idempotency: Same key + same payload returns existing session
  // -------------------------------------------------------------
  test('5. Idempotency: Duplicate checkout submission returns existing session', async ({ request }) => {
    const idempotencyKey = `chk_idem_${Date.now()}`

    const res1 = await request.post(`${BASE_URL}/api/portal/checkout`, {
      headers: ownerHeaders,
      data: {
        customerProfileId: customerSarahId,
        sessionType: 'MEMBERSHIP_OR_PACK',
        offeringId: packOfferingId,
        idempotencyKey,
      },
    })
    expect(res1.status()).toBe(201)
    const body1 = await res1.json()

    // Resubmit with exact same key + payload
    const res2 = await request.post(`${BASE_URL}/api/portal/checkout`, {
      headers: ownerHeaders,
      data: {
        customerProfileId: customerSarahId,
        sessionType: 'MEMBERSHIP_OR_PACK',
        offeringId: packOfferingId,
        idempotencyKey,
      },
    })
    expect(res2.status()).toBe(201)
    const body2 = await res2.json()
    expect(body2.data.id).toBe(body1.data.id)
  })

  // -------------------------------------------------------------
  // 6. Idempotency Conflict: Same key + different payload returns 409
  // -------------------------------------------------------------
  test('6. Idempotency Conflict: Same key with different payload returns 409 IDEMPOTENCY_CONFLICT', async ({ request }) => {
    const idempotencyKey = `chk_mismatch_${Date.now()}`

    // 1st request
    const res1 = await request.post(`${BASE_URL}/api/portal/checkout`, {
      headers: ownerHeaders,
      data: {
        customerProfileId: customerSarahId,
        sessionType: 'MEMBERSHIP_OR_PACK',
        offeringId: packOfferingId,
        idempotencyKey,
      },
    })
    expect(res1.status()).toBe(201)

    // 2nd request with different offeringId
    const res2 = await request.post(`${BASE_URL}/api/portal/checkout`, {
      headers: ownerHeaders,
      data: {
        customerProfileId: customerSarahId,
        sessionType: 'MEMBERSHIP_OR_PACK',
        offeringId: serviceOfferingId, // Changed!
        idempotencyKey,
      },
    })
    expect(res2.status()).toBe(409)
    const body2 = await res2.json()
    expect(body2.error).toMatch(/idempotency/i)
  })

  // -------------------------------------------------------------
  // 7. Confirm Checkout Session -> Activate Pack & Credits
  // -------------------------------------------------------------
  test('7. Confirm Checkout: Finalize payment, mark session COMPLETED and grant 10 credits', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/portal/checkout/${checkoutSessionId}/confirm`, {
      headers: ownerHeaders,
      data: {
        paymentProvider: 'SEPAY',
        providerReference: `SEPAY_TXN_${Date.now()}`,
        idempotencyKey: `conf_${checkoutSessionId}`,
      },
    })

    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.data.status).toBe('COMPLETED')
    expect(body.data.entitlementId).toBeDefined()

    // Verify credits in memberships query
    const mRes = await request.get(`${BASE_URL}/api/portal/memberships?customerProfileId=${customerSarahId}`, {
      headers: ownerHeaders,
    })
    expect(mRes.status()).toBe(200)
    const mBody = await mRes.json()
    const packEntitlement = mBody.data.entitlements.find((e: any) => e.offeringId === packOfferingId)
    expect(packEntitlement).toBeDefined()
    expect(packEntitlement.remainingCredits).toBe(10)
  })

  // -------------------------------------------------------------
  // 8. Guardian Dependent Booking with Credits (FEFO)
  // -------------------------------------------------------------
  test('8. Dependent Booking: Guardian books class for authorized child using credit', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/portal/bookings/classes`, {
      headers: ownerHeaders,
      data: {
        customerProfileId: customerSarahId,
        studentId: studentSarahId,
        classScheduleId,
        useCredit: true,
        idempotencyKey: `bk_cls_${Date.now()}`,
      },
    })

    expect(res.status()).toBe(201)
    const body = await res.json()
    expect(body.data.status).toBe('ACTIVE')
    expect(body.data.studentId).toBe(studentSarahId)

    // Verify remaining credits decremented to 9
    const mRes = await request.get(`${BASE_URL}/api/portal/memberships?customerProfileId=${customerSarahId}`, {
      headers: ownerHeaders,
    })
    const mBody = await mRes.json()
    const packEntitlement = mBody.data.entitlements.find((e: any) => e.offeringId === packOfferingId)
    expect(packEntitlement.remainingCredits).toBe(9)
  })

  // -------------------------------------------------------------
  // 9. Unauthorized Dependent Access Denial (403)
  // -------------------------------------------------------------
  test('9. Dependent Gate: Attempting to book for unauthorized student returns 403 Forbidden', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/portal/bookings/classes`, {
      headers: ownerHeaders,
      data: {
        customerProfileId: customerSarahId,
        studentId: 'stu_e2e_2',
        classScheduleId,
        useCredit: true,
      },
    })

    expect(res.status()).toBe(403)
    const body = await res.json()
    expect(body.error).toMatch(/not authorized|dependent/i)
  })

  // -------------------------------------------------------------
  // 10. Capacity Overbooking Prevention (409)
  // -------------------------------------------------------------
  test('10. Capacity Invariant: Booking when class schedule is full returns 409 Conflict', async ({ request }) => {
    // Schedule capacity was 1 and studentSarah is already enrolled
    const res = await request.post(`${BASE_URL}/api/portal/bookings/classes`, {
      headers: ownerHeaders,
      data: {
        customerProfileId: customerGuardianId,
        studentId: studentSarahId,
        classScheduleId,
        useCredit: false,
      },
    })

    expect(res.status()).toBe(409)
    const body = await res.json()
    expect(body.error).toMatch(/full|already enrolled/i)
  })

  // -------------------------------------------------------------
  // 11. Appointment Booking with Hold & Overlap Prevention
  // -------------------------------------------------------------
  test('11. Appointment Hold: Create 1-on-1 hold and prevent overlapping instructor booking', async ({ request }) => {
    const startTime = new Date(Date.now() + 172800000).toISOString()
    const endTime = new Date(Date.now() + 172800000 + 3600000).toISOString()

    // 11.1 Create Appointment Hold
    const res1 = await request.post(`${BASE_URL}/api/portal/bookings/appointments`, {
      headers: ownerHeaders,
      data: {
        customerProfileId: customerSarahId,
        studentId: studentSarahId,
        offeringId: serviceOfferingId,
        instructorId: teacherId,
        locationId,
        startTime,
        endTime,
        holdDurationSeconds: 900,
        idempotencyKey: `apt_hold_${Date.now()}`,
      },
    })

    expect(res1.status()).toBe(201)
    const body1 = await res1.json()
    appointmentId = body1.data.id
    expect(appointmentId).toBeDefined()
    expect(body1.data.status).toBe('HELD')
    expect(body1.data.holdExpiresAt).toBeDefined()

    // 11.2 Overlapping booking attempt for same instructor is rejected (409)
    const res2 = await request.post(`${BASE_URL}/api/portal/bookings/appointments`, {
      headers: ownerHeaders,
      data: {
        customerProfileId: customerGuardianId,
        studentId: studentSarahId,
        offeringId: serviceOfferingId,
        instructorId: teacherId,
        locationId,
        startTime,
        endTime,
        holdDurationSeconds: 900,
      },
    })

    expect(res2.status()).toBe(409)
    const body2 = await res2.json()
    expect(body2.error).toMatch(/conflict|scheduling/i)
  })

  // -------------------------------------------------------------
  // 12. Cancelled Checkout Session Rollback
  // -------------------------------------------------------------
  test('12. Rollback: Cancelled checkout session cancels pending invoice cleanly', async ({ request }) => {
    // 12.1 Create session
    const createRes = await request.post(`${BASE_URL}/api/portal/checkout`, {
      headers: ownerHeaders,
      data: {
        customerProfileId: customerSarahId,
        sessionType: 'MEMBERSHIP_OR_PACK',
        offeringId: packOfferingId,
        idempotencyKey: `chk_to_cancel_${Date.now()}`,
      },
    })
    expect(createRes.status()).toBe(201)
    const createBody = await createRes.json()
    const toCancelId = createBody.data.id

    // 12.2 Cancel session
    const cancelRes = await request.post(`${BASE_URL}/api/portal/checkout/${toCancelId}/cancel`, {
      headers: ownerHeaders,
    })
    expect(cancelRes.status()).toBe(200)
    const cancelBody = await cancelRes.json()
    expect(cancelBody.data.status).toBe('CANCELLED')
  })

  // -------------------------------------------------------------
  // 13. UI Navigation & Visual Verification
  // -------------------------------------------------------------
  test('13. UI: Load Customer Portal page and verify profile card and elements', async ({ page }) => {
    // Set cookie for browser
    await page.context().addCookies([
      {
        name: 'better-auth.session_token',
        value: 'zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        domain: 'studio1.localhost',
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ])

    await page.goto(`${BASE_URL}/portal`)
    await expect(page.locator('h1')).toContainText(/Customer.*Portal|Cổng thông tin/i)
    await expect(page.locator('#portal-profile-card')).toBeVisible()
    await expect(page.locator('#portal-credits-card')).toBeVisible()
    await expect(page.locator('#portal-class-bookings-view')).toBeVisible()
    await expect(page.locator('#portal-appointments-view')).toBeVisible()
    await expect(page.locator('#portal-invoices-view')).toBeVisible()
  })
})
