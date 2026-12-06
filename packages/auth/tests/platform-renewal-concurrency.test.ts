import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'
import { RenewalDunningService } from '../src/index'
import { platformPrisma } from '@stuvin/db'

describe('Platform Renewal Concurrency Guard (R0-11)', () => {
  const testOrgId = `org_concurrency_cert_${Date.now()}`
  const testSubId = `sub_concurrency_cert_${Date.now()}`

  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterAll(async () => {
    try {
      await platformPrisma.platformInvoice.deleteMany({ where: { subscriptionId: testSubId } })
      await platformPrisma.platformSubscription.deleteMany({ where: { id: testSubId } })
      await platformPrisma.organization.deleteMany({ where: { id: testOrgId } })
    } catch {
      // ignore cleanup errors
    }
  }, 30000)

  it(
    'Real DB Concurrency Certification: 25 concurrent attempts produce exactly 1 PlatformInvoice and 0 unhandled errors',
    async () => {
      // 1. Seed Real Organization & PlatformSubscription
      await platformPrisma.organization.create({
        data: {
          id: testOrgId,
          name: 'Concurrency Certification Studio',
          slug: `concurrency-cert-${Date.now()}`,
        },
      })

      const fixedPeriodStart = new Date('2026-11-01T00:00:00.000Z')
      const fixedPeriodEnd = new Date('2026-12-01T00:00:00.000Z')

      await platformPrisma.platformSubscription.create({
        data: {
          id: testSubId,
          organizationId: testOrgId,
          planTier: 'PRO',
          billingCycle: 'MONTHLY',
          status: 'ACTIVE',
          currentPeriodStart: new Date('2026-10-01T00:00:00.000Z'),
          currentPeriodEnd: fixedPeriodStart,
          preferredProvider: 'SEPAY',
        },
      })

    // 2. Launch 25 concurrent renewal attempts targeting the exact same cycle
    const CONCURRENCY_COUNT = 25
    const attempts = Array.from({ length: CONCURRENCY_COUNT }, () =>
      RenewalDunningService.generateRenewalInvoice({
        organizationId: testOrgId,
        periodStart: fixedPeriodStart,
        periodEnd: fixedPeriodEnd,
      }),
    )

    const results = await Promise.all(attempts)

    // 3. Assert zero unhandled errors: all 25 promises resolved successfully
    expect(results).toHaveLength(CONCURRENCY_COUNT)

    // 4. Verify exactly 1 PlatformInvoice exists in the real PostgreSQL database
    const dbInvoices = await platformPrisma.platformInvoice.findMany({
      where: {
        subscriptionId: testSubId,
        periodStart: fixedPeriodStart,
        periodEnd: fixedPeriodEnd,
      },
    })
    expect(dbInvoices).toHaveLength(1)

    // 5. Verify return outcomes: exactly 1 isNew: true and 24 isNew: false
    const canonicalInvoiceId = dbInvoices[0]!.id
    const newCount = results.filter((r) => r.isNew).length
    const reusedCount = results.filter((r) => !r.isNew).length

    expect(newCount).toBe(1)
    expect(reusedCount).toBe(CONCURRENCY_COUNT - 1)

    // 6. Verify all 25 returned the canonical invoice ID
    for (const res of results) {
      expect(res.invoice.id).toBe(canonicalInvoiceId)
    }
  }, 30000)
})
