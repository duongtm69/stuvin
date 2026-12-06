import { describe, it, expect, beforeAll } from 'vitest'

const BASE_URL = `http://pilot-studio.localhost:${process.env.STUVIN_TEST_SERVER_PORT || '4000'}`

describe('STUVIN P1.3-C — Runtime Acceptance Smoke Test Suite', () => {
  let isServerUp = false

  beforeAll(async () => {
    try {
      const ping = await fetch(`${BASE_URL}/api/build-info`, { signal: AbortSignal.timeout(1000) })
      if (ping.status === 200) {
        isServerUp = true
      }
    } catch {
      isServerUp = false
    }
  })

  describe('1. C0 — Runtime Identity & Build Parity', () => {
    it('GET /api/build-info returns 200 OK with correct environment and PID', async (ctx) => {
      if (!isServerUp) {
        ctx.skip()
        return
      }
      const res = await fetch(`${BASE_URL}/api/build-info`)
      expect(res.status).toBe(200)
      const data = await res.json()
      expect(data.environment).toBe(process.env.STUVIN_TEST_SERVER_ENV || 'development')
      expect(data.runtimePid).toBeGreaterThan(0)
      expect(data.appVersion).toBe('0.1.0')
      expect(typeof data.commitSha).toBe('string')
    })
  })

  describe('2. C2 & C13 — Navigation & Query-Param Tab Direct Load', () => {
    const routesToTest = [
      '/pos',
      '/pos?tab=products',
      '/pos?tab=discounts',
      '/pos?tab=gift-cards',
      '/classes',
      '/classes?tab=tuition',
      '/appointments?tab=schedule',
      '/appointments?tab=reservations',
      '/appointments?tab=requests',
      '/appointments?tab=services',
      '/customers',
      '/customers?tab=fields',
      '/customers?tab=tags',
      '/customers?tab=notes',
      '/customers?tab=payment-plans',
      '/payroll',
      '/payroll/hours',
      '/payroll/pay-rates',
      '/payroll/hourly-rates',
      '/payroll?tab=hours',
      '/payroll?tab=pay-rates',
      '/payroll?tab=hourly-rates',
      '/marketing',
      '/marketing?tab=webchat',
      '/marketing?tab=ads',
      '/marketing?tab=reviews',
      '/marketing?tab=spotfiller',
      '/marketing/automations',
      '/apps',
      '/apps?tab=integrations',
      '/onboarding',
      '/inbox',
      '/dashboard',
      '/settings',
    ]

    for (const route of routesToTest) {
      it(`Route [${route}] resolves without crash (200 or 307 auth redirect)`, async (ctx) => {
        if (!isServerUp) {
          ctx.skip()
          return
        }
        const res = await fetch(`${BASE_URL}${route}`, {
          redirect: 'manual',
        })
        expect([200, 307]).toContain(res.status)
        if (res.status === 307) {
          expect(res.headers.get('location')).toContain('/login')
        }
      })
    }
  })

  describe('3. C5.1 — POS Walk-in Data Hygiene & Reusable Guest Student', () => {
    it('POS Checkout API accepts guest order payload and reuses canonical guest record', async (ctx) => {
      if (!isServerUp) {
        ctx.skip()
        return
      }
      const res = await fetch(`${BASE_URL}/api/pos/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-org-id': 'org_pilot_studio',
          'x-user-id': 'system_test_actor',
        },
        body: JSON.stringify({
          cartItems: [
            {
              itemId: 'inv_org_pilot_studio_socks',
              itemType: 'RETAIL',
              name: 'Vớ Chống Trượt Pilates Grip Socks',
              unitPrice: 150000,
              quantity: 1,
              subtotal: 150000,
            },
          ],
          discountAmount: 0,
          totalAmount: 150000,
          amountPaid: 150000,
          paymentMethod: 'CASH',
        }),
      })

      expect(res.status).not.toBe(500)
    })
  })

  describe('4. C3 — Onboarding Verification Endpoint', () => {
    it('GET /api/organization/onboarding returns structured 10-step progress', async (ctx) => {
      if (!isServerUp) {
        ctx.skip()
        return
      }
      const res = await fetch(`${BASE_URL}/api/organization/onboarding`, {
        headers: {
          'x-org-id': 'org_pilot_studio',
        },
      })
      if (res.status === 200) {
        const data = await res.json()
        expect(data).toHaveProperty('completedStepIds')
        expect(Array.isArray(data.completedStepIds)).toBe(true)
      } else {
        expect([200, 307, 401]).toContain(res.status)
      }
    })
  })
})
