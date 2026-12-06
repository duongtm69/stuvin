/**
 * e2e-15-offering-pricing.spec.ts
 *
 * Phase 3.0 — Offering Catalog & Pricing Core
 * 10 test cases as required by Engineering Gate directive.
 *
 * UAT Fixture:
 *   URL: http://studio1.localhost:4000
 *   Owner: zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D
 *   Teacher: dSvJgtQXyZt1zk5jSC9s3ciBwtoLK3uP.oUIDZtUyusiv%2F6N89TsPtWksGFCd60F%2FiPsmXpX1tuw%3D
 */

import { test, expect } from '@playwright/test'

const BASE_URL = 'http://studio1.localhost:4000'

const ownerHeaders = {
  Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
  'X-Tenant-Id': 'org_e2e_studio1',
}

const teacherHeaders = {
  Cookie: 'better-auth.session_token=dSvJgtQXyZt1zk5jSC9s3ciBwtoLK3uP.oUIDZtUyusiv%2F6N89TsPtWksGFCd60F%2FiPsmXpX1tuw%3D',
  'X-Tenant-Id': 'org_e2e_studio1',
}

// ─── Tests ───────────────────────────────────────────────────────────────────

test.describe.serial('e2e-15 Offering Catalog & Pricing Core', () => {

  // ─── 1. Create Offering ──────────────────────────────────────────────────
  test('1. Create offering (DRAFT)', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/offerings`, {
      headers: ownerHeaders,
      data: { name: `E2E Yoga ${Date.now()}`, description: 'Automated test offering' },
    })

    expect(res.status()).toBe(201)
    const json = await res.json()
    expect(json.data.status).toBe('DRAFT')
    expect(json.data.version).toBe(1)
  })

  // ─── 2. Create Initial Price ─────────────────────────────────────────────
  test('2. Create initial price for DRAFT offering', async ({ request }) => {
    const createRes = await request.post(`${BASE_URL}/api/offerings`, {
      headers: ownerHeaders,
      data: { name: `E2E Price Test ${Date.now()}` },
    })
    expect(createRes.status()).toBe(201)
    const offering = (await createRes.json()).data

    const priceRes = await request.post(`${BASE_URL}/api/offerings/${offering.id}/prices`, {
      headers: ownerHeaders,
      data: { amount: 300000, currency: 'VND', pricingModel: 'FLAT_FEE', effectiveFrom: new Date().toISOString(), expectedVersion: offering.version },
    })
    expect(priceRes.status()).toBe(201)
    const priceJson = await priceRes.json()
    expect(priceJson.data.status).toBe('ACTIVE')
    expect(Number(priceJson.data.amount)).toBe(300000)
  })

  // ─── 3. Activate Offering ────────────────────────────────────────────────
  test('3. Activate offering (DRAFT → ACTIVE)', async ({ request }) => {
    const createRes = await request.post(`${BASE_URL}/api/offerings`, {
      headers: ownerHeaders,
      data: { name: `E2E Activate ${Date.now()}` },
    })
    let offering = (await createRes.json()).data

    await request.post(`${BASE_URL}/api/offerings/${offering.id}/prices`, {
      headers: ownerHeaders,
      data: { amount: 200000, currency: 'VND', pricingModel: 'FLAT_FEE', effectiveFrom: new Date().toISOString(), expectedVersion: offering.version },
    })

    const getRes = await request.get(`${BASE_URL}/api/offerings/${offering.id}`, { headers: ownerHeaders })
    offering = (await getRes.json()).data

    const activateRes = await request.post(`${BASE_URL}/api/offerings/${offering.id}/activate`, {
      headers: ownerHeaders,
      data: { expectedVersion: offering.version },
    })
    expect(activateRes.status()).toBe(200)
    const actJson = await activateRes.json()
    expect(actJson.data.status).toBe('ACTIVE')
  })

  // ─── 4. Effective-Dated Price Replacement ────────────────────────────────
  test('4. Effective-dated price replacement closes old price', async ({ request }) => {
    const createRes = await request.post(`${BASE_URL}/api/offerings`, {
      headers: ownerHeaders,
      data: { name: `E2E DatePrice ${Date.now()}` },
    })
    let offering = (await createRes.json()).data

    const t1 = new Date()
    const p1 = await request.post(`${BASE_URL}/api/offerings/${offering.id}/prices`, {
      headers: ownerHeaders,
      data: { amount: 100000, currency: 'VND', pricingModel: 'FLAT_FEE', effectiveFrom: t1.toISOString(), expectedVersion: offering.version },
    })
    expect((await p1.json()).data.status).toBe('ACTIVE')

    const getRes = await request.get(`${BASE_URL}/api/offerings/${offering.id}`, { headers: ownerHeaders })
    offering = (await getRes.json()).data

    const t2 = new Date(t1.getTime() + 1000)
    const p2 = await request.post(`${BASE_URL}/api/offerings/${offering.id}/prices`, {
      headers: ownerHeaders,
      data: { amount: 150000, currency: 'VND', pricingModel: 'FLAT_FEE', effectiveFrom: t2.toISOString(), expectedVersion: offering.version },
    })
    const p2Json = await p2.json()
    expect(p2Json.data.status).toBe('ACTIVE')
    expect(Number(p2Json.data.amount)).toBe(150000)

    const detailRes = await request.get(`${BASE_URL}/api/offerings/${offering.id}`, { headers: ownerHeaders })
    const prices = (await detailRes.json()).data.prices as Array<{ amount: string; status: string; effectiveTo: string | null }>
    const oldPrice = prices.find((p) => Number(p.amount) === 100000)
    expect(oldPrice?.status).toBe('ARCHIVED')
    expect(oldPrice?.effectiveTo).not.toBeNull()
  })

  // ─── 5. Boundary Price Resolution ────────────────────────────────────────
  test('5. API returns offering with exactly one active price', async ({ request }) => {
    const createRes = await request.post(`${BASE_URL}/api/offerings`, {
      headers: ownerHeaders,
      data: { name: `E2E Boundary ${Date.now()}` },
    })
    const offering = (await createRes.json()).data

    await request.post(`${BASE_URL}/api/offerings/${offering.id}/prices`, {
      headers: ownerHeaders,
      data: { amount: 250000, currency: 'VND', pricingModel: 'FLAT_FEE', effectiveFrom: new Date().toISOString(), expectedVersion: offering.version },
    })

    const detailRes = await request.get(`${BASE_URL}/api/offerings/${offering.id}`, { headers: ownerHeaders })
    const activePrices = ((await detailRes.json()).data.prices as Array<{ status: string }>).filter((p) => p.status === 'ACTIVE')
    expect(activePrices.length).toBe(1)
  })

  // ─── 6. OCC Enforcement & Concurrency ────────────────────────────────────
  test('6. OCC validation, stale version, and concurrent updates', async ({ request }) => {
    const createRes = await request.post(`${BASE_URL}/api/offerings`, {
      headers: ownerHeaders,
      data: { name: `E2E OCC ${Date.now()}` },
    })
    const id = (await createRes.json()).data.id

    // (A) missing expectedVersion is rejected
    const missingRes = await request.post(`${BASE_URL}/api/offerings/${id}/prices`, {
      headers: ownerHeaders,
      data: { amount: 100000 },
    })
    expect(missingRes.status()).toBe(400) // validation error

    // GET Offering và lưu version V
    let getRes = await request.get(`${BASE_URL}/api/offerings/${id}`, { headers: ownerHeaders })
    let offering = (await getRes.json()).data
    let versionV = offering.version

    const t = new Date().toISOString()
    
    // (B) correct expectedVersion -> success và version tăng đúng 1
    const resA = await request.post(`${BASE_URL}/api/offerings/${id}/prices`, {
      headers: ownerHeaders,
      data: { amount: 200000, currency: 'VND', pricingModel: 'FLAT_FEE', effectiveFrom: t, expectedVersion: versionV },
    })
    expect(resA.ok()).toBeTruthy()
    
    getRes = await request.get(`${BASE_URL}/api/offerings/${id}`, { headers: ownerHeaders })
    offering = (await getRes.json()).data
    expect(offering.version).toBe(versionV + 1)

    // (C) stale expectedVersion -> 409 CONCURRENCY_CONFLICT
    const resB = await request.post(`${BASE_URL}/api/offerings/${id}/prices`, {
      headers: ownerHeaders,
      data: { amount: 300000, currency: 'VND', pricingModel: 'FLAT_FEE', effectiveFrom: t, expectedVersion: versionV },
    })
    expect(resB.status()).toBe(409)
    const errorB = await resB.json()
    expect(errorB.code).toBe('CONCURRENCY_CONFLICT')

    // (D) concurrent identical expectedVersion -> đúng 1 success, 1 conflict
    versionV = offering.version
    const [r1, r2] = await Promise.allSettled([
      request.post(`${BASE_URL}/api/offerings/${id}/prices`, {
        headers: ownerHeaders,
        data: { amount: 400000, currency: 'VND', pricingModel: 'FLAT_FEE', effectiveFrom: t, expectedVersion: versionV },
      }),
      request.post(`${BASE_URL}/api/offerings/${id}/prices`, {
        headers: ownerHeaders,
        data: { amount: 500000, currency: 'VND', pricingModel: 'FLAT_FEE', effectiveFrom: t, expectedVersion: versionV },
      }),
    ])

    const res1 = r1.status === 'fulfilled' ? r1.value.status() : 500
    const res2 = r2.status === 'fulfilled' ? r2.value.status() : 500

    const statuses = [res1, res2]
    expect(statuses).toContain(201)
    expect(statuses).toContain(409)
  })

  // ─── 7. Location Availability ────────────────────────────────────────────
  test('7. Create offering with location availability', async ({ request }) => {
    const locsRes = await request.get(`${BASE_URL}/api/locations`, { headers: ownerHeaders })
    const locations = (await locsRes.json()).data as Array<{ id: string }>

    if (locations.length === 0) {
      test.skip()
      return
    }

    const locationId = locations[0]!.id

    const createRes = await request.post(`${BASE_URL}/api/offerings`, {
      headers: ownerHeaders,
      data: { name: `E2E Location ${Date.now()}`, locationIds: [locationId] },
    })

    expect(createRes.status()).toBe(201)
    const id = (await createRes.json()).data.id

    const detailRes = await request.get(`${BASE_URL}/api/offerings/${id}`, { headers: ownerHeaders })
    const avail = (await detailRes.json()).data.locationAvailabilities as Array<{ locationId: string }>
    expect(avail.some((a) => a.locationId === locationId)).toBe(true)
  })

  // ─── 8. Archived Offering Rejection ─────────────────────────────────────
  test('8. Archived offering rejects new prices', async ({ request }) => {
    const createRes = await request.post(`${BASE_URL}/api/offerings`, {
      headers: ownerHeaders,
      data: { name: `E2E Archive ${Date.now()}` },
    })
    let offering = (await createRes.json()).data

    await request.post(`${BASE_URL}/api/offerings/${offering.id}/prices`, {
      headers: ownerHeaders,
      data: { amount: 100000, currency: 'VND', pricingModel: 'FLAT_FEE', effectiveFrom: new Date().toISOString(), expectedVersion: offering.version },
    })
    
    let getRes = await request.get(`${BASE_URL}/api/offerings/${offering.id}`, { headers: ownerHeaders })
    offering = (await getRes.json()).data

    await request.post(`${BASE_URL}/api/offerings/${offering.id}/activate`, {
      headers: ownerHeaders,
      data: { expectedVersion: offering.version },
    })
    
    getRes = await request.get(`${BASE_URL}/api/offerings/${offering.id}`, { headers: ownerHeaders })
    offering = (await getRes.json()).data

    await request.delete(`${BASE_URL}/api/offerings/${offering.id}`, {
      headers: ownerHeaders,
      data: { expectedVersion: offering.version },
    })
    
    getRes = await request.get(`${BASE_URL}/api/offerings/${offering.id}`, { headers: ownerHeaders })
    offering = (await getRes.json()).data

    const priceRes = await request.post(`${BASE_URL}/api/offerings/${offering.id}/prices`, {
      headers: ownerHeaders,
      data: { amount: 999000, currency: 'VND', pricingModel: 'FLAT_FEE', effectiveFrom: new Date().toISOString(), expectedVersion: offering.version },
    })
    
    expect(priceRes.status()).toBeGreaterThanOrEqual(400)
    expect(priceRes.status()).toBeLessThan(500)
  })

  // ─── 9. Historical Snapshot Preservation ─────────────────────────────────
  test('9. Historical price snapshot is preserved after update', async ({ request }) => {
    const createRes = await request.post(`${BASE_URL}/api/offerings`, {
      headers: ownerHeaders,
      data: { name: `E2E Snapshot ${Date.now()}` },
    })
    let offering = (await createRes.json()).data

    const t1 = new Date()
    const p1Res = await request.post(`${BASE_URL}/api/offerings/${offering.id}/prices`, {
      headers: ownerHeaders,
      data: { amount: 100000, currency: 'VND', pricingModel: 'FLAT_FEE', effectiveFrom: t1.toISOString(), expectedVersion: offering.version },
    })
    const p1Id = (await p1Res.json()).data.id

    const getRes = await request.get(`${BASE_URL}/api/offerings/${offering.id}`, { headers: ownerHeaders })
    offering = (await getRes.json()).data

    const t2 = new Date(t1.getTime() + 2000)
    await request.post(`${BASE_URL}/api/offerings/${offering.id}/prices`, {
      headers: ownerHeaders,
      data: { amount: 200000, currency: 'VND', pricingModel: 'FLAT_FEE', effectiveFrom: t2.toISOString(), expectedVersion: offering.version },
    })

    const detailRes = await request.get(`${BASE_URL}/api/offerings/${offering.id}`, { headers: ownerHeaders })
    const prices = (await detailRes.json()).data.prices as Array<{ id: string; amount: string; status: string }>
    const historical = prices.find((p) => p.id === p1Id)

    expect(historical).toBeDefined()
    expect(Number(historical?.amount)).toBe(100000)
    expect(historical?.status).toBe('ARCHIVED')
  })

  // ─── 10. Tenant and Permission Denial ───────────────────────────────────
  test('10. Teacher role cannot create offerings (permission denied)', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/offerings`, {
      headers: teacherHeaders,
      data: { name: `Unauthorized Offering ${Date.now()}` },
    })

    expect(res.status()).toBeGreaterThanOrEqual(400)
    expect(res.status()).toBeLessThan(500)
  })
})
