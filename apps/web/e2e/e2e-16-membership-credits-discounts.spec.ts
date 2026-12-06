/**
 * e2e-16-membership-credits-discounts.spec.ts
 *
 * Phase 3.1 — Consolidated P0 Correction Round
 *
 * UAT Fixture:
 *   URL: http://studio1.localhost:4000
 *   Owner: zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D
 */

import { test, expect } from '@playwright/test'

const BASE_URL = 'http://studio1.localhost:4000'

const ownerHeaders = {
  Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
  'X-Tenant-Id': 'org_e2e_studio1',
}

// ─── Tests ───────────────────────────────────────────────────────────────────

test.describe.serial('e2e-16 Memberships, Credits, and Discounts (Automated UAT)', () => {

  let offeringId = ''
  let entitlementId = ''
  const discountCode = 'TEST_DISCOUNT_100'
  const customerId = 'seed_stu_studio1_john' // from seed

  test('1. Create Membership / Pack offering', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/offerings`, {
      headers: ownerHeaders,
      data: { 
        name: `E2E Pack ${Date.now()}`, 
        type: 'CREDIT_PACK',
        idempotencyKey: `idem_offering_${Date.now()}`,
        status: 'PUBLISHED'
      },
    })
    expect(res.status()).toBe(201)
    const body = await res.json()
    console.log('Create offering body:', body)
    offeringId = body.data.id
    expect(offeringId).toBeTruthy()
  })

  test('2. Create Discount', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/discounts`, {
      headers: ownerHeaders,
      data: {
        id: `discount_${Date.now()}`,
        code: discountCode,
        type: 'PERCENTAGE',
        value: 10,
        stackable: false
      }
    })
    expect(res.status()).toBe(201)
  })

  test('3. Grant entitlement (Provision)', async ({ request }) => {
    console.log('Using offeringId:', offeringId)
    const res = await request.post(`${BASE_URL}/api/entitlements`, {
      headers: ownerHeaders,
      data: {
        customerId,
        offeringId,
        initialCredits: 20,
        sourceId: 'direct_e2e_1',
        idempotencyKey: `idem_prov_${Date.now()}`
      }
    })
    expect(res.status()).toBe(201)
    const body = await res.json()
    entitlementId = body.data.entitlement.id
    expect(body.data.entitlement.remainingCredits).toBe(20)
  })

  const consumeIdempotencyKey = `idem_consume_${Date.now()}`

  test('4. Consume credits (FEFO)', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/credits/consume`, {
      headers: ownerHeaders,
      data: {
        customerId,
        amountToConsume: 5,
        sourceType: 'BOOKING',
        sourceId: 'booking_e2e_1',
        idempotencyKey: consumeIdempotencyKey
      }
    })
    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.data.totalConsumed).toBe(5)
  })

  test('5. Restore credits', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/credits/restore`, {
      headers: ownerHeaders,
      data: {
        customerId,
        originalIdempotencyKeyPrefix: consumeIdempotencyKey,
        reversalIdempotencyKey: `idem_restore_${Date.now()}`,
        reason: 'E2E Cancellation'
      }
    })
    const body = await res.json()
    expect(res.status(), `Restore credits failed: ${JSON.stringify(body)}`).toBe(200)
    expect(body.data.totalReversed).toBe(5)
  })

  test('6. Cancel entitlement (Forfeit remaining)', async ({ request }) => {
    // Version should be 3: Provision (1) -> Consume (+1) -> Restore (+1)
    const url = `${BASE_URL}/api/entitlements/${entitlementId}/cancel`
    console.log('Sending Cancel to:', url)
    
    const res = await request.post(url, {
      headers: ownerHeaders,
      data: {
        expectedVersion: 3,
        idempotencyKey: `idem_cancel_${Date.now()}`,
        reason: 'E2E test cancel'
      }
    })
    const rawBody = await res.text()
    expect(res.status(), `Cancel failed with status ${res.status()}: ${rawBody}`).toBe(200)

    
    // We can't query Prisma easily due to RLS, so we trust the 200 OK
  })
})
