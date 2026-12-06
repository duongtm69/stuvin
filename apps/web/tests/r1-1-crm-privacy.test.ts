/**
 * apps/web/tests/r1-1-crm-privacy.test.ts
 *
 * STUVIN FORENSIC REMEDIATION R1.1
 * CRM Multi-Studio Privacy & Cross-Tenant Route Access Proofs
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { PrismaClient } from '@stuvin/db'
import { calculateAndPersistHealthScore } from '@/lib/health-score'
import { GET as revenueIntelligenceGET } from '@/app/api/revenue/intelligence/route'
import { GET as retentionInsightsGET } from '@/app/api/retention/insights/route'
import { GET as dailySummaryGET } from '@/app/api/ai/customer-success/daily-summary/route'
import { NextRequest } from 'next/server'

const ADMIN_DB_URL =
  process.env.DATABASE_URL ||
  'postgresql://stuvin:localdev@127.0.0.1:5434/stuvin_dev'

// Mock session
let currentMockSession: any = null
const tenantState = vi.hoisted(() => ({ organizationId: '' }))
vi.mock('@stuvin/auth', () => ({
  auth: {
    api: {
      getSession: async () => currentMockSession,
    },
  },
  checkPermission: async () => true,
}))

vi.mock('@/lib/tenant', () => ({
  requireTenant: async () => ({ organizationId: tenantState.organizationId }),
}))

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
}))

describe('R1.1 CRM Multi-Studio Privacy & Access Isolation Suite', () => {
  let adminClient: PrismaClient

  const ORG_A = `org_crm_a_${Date.now()}`
  const ORG_B = `org_crm_b_${Date.now()}`

  const USER_A_ID = `usr_crm_owner_a_${Date.now()}`
  const USER_B_ID = `usr_crm_owner_b_${Date.now()}`
  const GLOBAL_CUSTOMER_USER_ID = `usr_crm_cust_shared_${Date.now()}`

  let custProfileAId: string
  let custProfileBId: string

  beforeAll(async () => {
    tenantState.organizationId = ORG_A
    adminClient = new PrismaClient({
      datasources: { db: { url: ADMIN_DB_URL } },
    })

    // 1. Create Studio A and Studio B
    await adminClient.organization.createMany({
      data: [
        { id: ORG_A, name: 'Studio Alpha CRM', slug: `alpha-crm-${Date.now()}` },
        { id: ORG_B, name: 'Studio Beta CRM', slug: `beta-crm-${Date.now()}` },
      ],
    })

    // 2. Create Studio Owners and Shared Customer User
    await adminClient.user.createMany({
      data: [
        { id: USER_A_ID, name: 'Owner Alpha', email: `owner_a_${Date.now()}@stuvin.local` },
        { id: USER_B_ID, name: 'Owner Beta', email: `owner_b_${Date.now()}@stuvin.local` },
        { id: GLOBAL_CUSTOMER_USER_ID, name: 'Shared Member', email: `shared_${Date.now()}@stuvin.local` },
      ],
    })

    // 3. Memberships
    await adminClient.membership.createMany({
      data: [
        { organizationId: ORG_A, userId: USER_A_ID, role: 'ADMIN' },
        { organizationId: ORG_B, userId: USER_B_ID, role: 'ADMIN' },
      ],
    })

    // 4. Customer profiles for the same central user in both studios
    const cpA = await adminClient.customerProfile.create({
      data: {
        organizationId: ORG_A,
        userId: GLOBAL_CUSTOMER_USER_ID,
        fullName: 'Shared Member in Alpha',
        email: `shared_${Date.now()}@stuvin.local`,
        status: 'ACTIVE',
      },
    })
    custProfileAId = cpA.id

    const cpB = await adminClient.customerProfile.create({
      data: {
        organizationId: ORG_B,
        userId: GLOBAL_CUSTOMER_USER_ID,
        fullName: 'Shared Member in Beta',
        email: `shared_${Date.now()}@stuvin.local`,
        status: 'ACTIVE',
      },
    })
    custProfileBId = cpB.id

    // 5. Add rich activity in Studio A
    await adminClient.invoice.create({
      data: {
        organizationId: ORG_A,
        customerProfileId: cpA.id,
        sourceType: 'POS_CHECKOUT',
        sourceId: `src_${Date.now()}`,
        sourceKey: `key_${Date.now()}`,
        pricingSourceType: 'CLASS_SCHEDULE',
        pricingSourceId: `ps_${Date.now()}`,
        description: 'Monthly Pass Studio A',
        amount: 2500000,
        currency: 'VND',
        paymentCode: `INV-A-${Date.now()}`,
        status: 'PAID',
        dueAt: new Date(),
      },
    })

    // Studio B has ZERO activity
  })

  afterAll(async () => {
    await adminClient.customerHealthScore.deleteMany({
      where: { organizationId: { in: [ORG_A, ORG_B] } },
    })
    await adminClient.invoice.deleteMany({
      where: { organizationId: { in: [ORG_A, ORG_B] } },
    })
    await adminClient.customerProfile.deleteMany({
      where: { organizationId: { in: [ORG_A, ORG_B] } },
    })
    await adminClient.membership.deleteMany({
      where: { organizationId: { in: [ORG_A, ORG_B] } },
    })
    await adminClient.user.deleteMany({
      where: { id: { in: [USER_A_ID, USER_B_ID, GLOBAL_CUSTOMER_USER_ID] } },
    })
    await adminClient.organization.deleteMany({
      where: { id: { in: [ORG_A, ORG_B] } },
    })
    await adminClient.$disconnect()
  })

  it('1. Customer Health Score Privacy: Studio A activity never bleeds into Studio B', async () => {
    const scoreA = await calculateAndPersistHealthScore(custProfileAId, ORG_A)
    const scoreB = await calculateAndPersistHealthScore(custProfileBId, ORG_B)

    expect(scoreA).not.toBeNull()
    expect(scoreB).not.toBeNull()

    // Studio A has paid invoices
    expect(scoreA.paymentHealthRatio).toBe(1.0)

    // Studio B has NO activity -> zero bleed from Studio A (frequency = 0, segment = CHURN_RISK)
    expect(scoreB.attendanceFrequency).toBe(0)
    expect(scoreB.daysSinceLastVisit).toBe(30)
    expect(scoreB.segment).toBe('CHURN_RISK')

    // Cross-tenant execution is rejected
    await expect(
      calculateAndPersistHealthScore(custProfileAId, ORG_B),
    ).rejects.toThrow(/CustomerProfile not found in organization/i)
  })

  it('2. Revenue Intelligence API: blocks cross-studio queries with 403 Forbidden', async () => {
    // Session is Owner of Studio A
    currentMockSession = {
      user: { id: USER_A_ID, name: 'Owner Alpha' },
    }

    // 2.1 Owner A queries Studio A -> HTTP 200
    const reqA = new NextRequest(`http://localhost:4000/api/revenue/intelligence?organizationId=${ORG_A}`)
    const resA = await revenueIntelligenceGET(reqA)
    expect(resA.status).toBe(200)
    const dataA = await resA.json()
    expect(dataA.success).toBe(true)
    expect(dataA.organizationId).toBe(ORG_A)

    // 2.2 Owner A attempts to query Studio B -> HTTP 403 Forbidden!
    const reqB = new NextRequest(`http://localhost:4000/api/revenue/intelligence?organizationId=${ORG_B}`)
    const resB = await revenueIntelligenceGET(reqB)
    expect(resB.status).toBe(403)
    const dataB = await resB.json()
    expect(dataB.error).toBe('Forbidden')
  })

  it('3. Retention Insights API: blocks cross-studio queries with 403 Forbidden', async () => {
    // Session is Owner of Studio A
    currentMockSession = {
      user: { id: USER_A_ID, name: 'Owner Alpha' },
    }

    // 3.1 Owner A queries Studio A -> HTTP 200
    const reqA = new NextRequest(`http://localhost:4000/api/retention/insights?organizationId=${ORG_A}`)
    const resA = await retentionInsightsGET(reqA)
    expect(resA.status).toBe(200)

    // 3.2 Owner A attempts to query Studio B -> HTTP 403 Forbidden!
    const reqB = new NextRequest(`http://localhost:4000/api/retention/insights?organizationId=${ORG_B}`)
    const resB = await retentionInsightsGET(reqB)
    expect(resB.status).toBe(403)
    const dataB = await resB.json()
    expect(dataB.error).toBe('Forbidden')
  })

  it('4. AI Customer Success Daily Summary API: blocks cross-studio queries with 403 Forbidden', async () => {
    // Session is Owner of Studio A
    currentMockSession = {
      user: { id: USER_A_ID, name: 'Owner Alpha' },
    }

    // 4.1 Owner A queries Studio A -> HTTP 200
    const reqA = new NextRequest(`http://localhost:4000/api/ai/customer-success/daily-summary?organizationId=${ORG_A}`)
    const resA = await dailySummaryGET(reqA)
    expect(resA.status).toBe(200)

    // 4.2 Owner A attempts to query Studio B -> HTTP 403 Forbidden!
    const reqB = new NextRequest(`http://localhost:4000/api/ai/customer-success/daily-summary?organizationId=${ORG_B}`)
    const resB = await dailySummaryGET(reqB)
    expect(resB.status).toBe(403)
    const dataB = await resB.json()
    expect(dataB.error).toBe('Forbidden')
  })
})
