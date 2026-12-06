import { describe, it, expect, beforeEach } from 'vitest'
import { platformPrisma } from '@stuvin/db'
import { SearchService } from '../src/index'

describe('Global Search Tenant Isolation Tests', () => {
  const tenantA = 'tenant_iso_search_a'
  const tenantB = 'tenant_iso_search_b'
  let searchService: SearchService

  beforeEach(async () => {
    searchService = new SearchService()

    await platformPrisma.organization.upsert({
      where: { id: tenantA },
      create: { id: tenantA, name: 'Tenant A Search', slug: 'tenant-a-search' },
      update: {},
    })
    await platformPrisma.organization.upsert({
      where: { id: tenantB },
      create: { id: tenantB, name: 'Tenant B Search', slug: 'tenant-b-search' },
      update: {},
    })

    // Seed customer in Tenant A only
    await platformPrisma.customerProfile.upsert({
      where: { id: 'cust_secret_a' },
      create: {
        id: 'cust_secret_a',
        organizationId: tenantA,
        fullName: 'Bí Mật Tuyệt Đối Tenant A',
        code: 'CUST-SECRET-A',
        phone: '0909090909',
        email: 'secret-a@stuvin.test',
      },
      update: {},
    })
  })

  it('1. Never leaks search results from Tenant A to Tenant B queries', async () => {
    // Search in Tenant A finds the record
    const resultsA = await searchService.search(tenantA, 'Bí Mật Tuyệt Đối')
    expect(resultsA.length).toBeGreaterThan(0)
    expect(resultsA[0]?.title).toContain('Bí Mật Tuyệt Đối')

    // Exact same search query in Tenant B returns ZERO results
    const resultsB = await searchService.search(tenantB, 'Bí Mật Tuyệt Đối')
    expect(resultsB.length).toBe(0)
  })
})
