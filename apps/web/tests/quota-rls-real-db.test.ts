import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { platformPrisma, withTenantContext } from '@stuvin/db'
import { checkQuota, decrementUsage, getEffectiveQuotaLimit, incrementUsage, requireQuota } from '@stuvin/auth'

describe.skipIf(process.env.TEST_USE_APP_ROLE !== 'true')('quota counters under application-role RLS', () => {
  const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const organizationId = `org_quota_rls_${suffix}`
  const otherOrganizationId = `org_quota_rls_other_${suffix}`

  beforeAll(async () => {
    await platformPrisma.organization.createMany({
      data: [
        { id: organizationId, name: 'Quota RLS Studio', slug: `quota-rls-${suffix}` },
        { id: otherOrganizationId, name: 'Other Quota RLS Studio', slug: `quota-rls-other-${suffix}` },
      ],
    })
  })

  afterAll(async () => {
    await platformPrisma.usageCounter.deleteMany({
      where: { organizationId: { in: [organizationId, otherOrganizationId] } },
    })
    await platformPrisma.organization.deleteMany({
      where: { id: { in: [organizationId, otherOrganizationId] } },
    })
  })

  it('initializes, increments and decrements a tenant counter without bypassing RLS', async () => {
    expect(await getEffectiveQuotaLimit(organizationId, 'active_students')).toBe(30)
    await requireQuota(organizationId, 'active_students')
    expect(await checkQuota(organizationId, 'active_students')).toBe(true)

    await incrementUsage(organizationId, 'active_students')
    const afterIncrement = await withTenantContext(organizationId, (tx) => tx.usageCounter.findUnique({
      where: { organizationId_resourceKey: { organizationId, resourceKey: 'active_students' } },
      select: { used: true },
    }))
    expect(afterIncrement?.used).toBe(1)

    const crossTenantRead = await withTenantContext(otherOrganizationId, (tx) => tx.usageCounter.findFirst({
      where: { organizationId, resourceKey: 'active_students' },
    }))
    expect(crossTenantRead).toBeNull()

    await decrementUsage(organizationId, 'active_students')
    const afterDecrement = await withTenantContext(organizationId, (tx) => tx.usageCounter.findUnique({
      where: { organizationId_resourceKey: { organizationId, resourceKey: 'active_students' } },
      select: { used: true },
    }))
    expect(afterDecrement?.used).toBe(0)
  })
})
