/**
 * offering.tenant-isolation.test.ts
 *
 * Validates that:
 * 1. Organizations cannot read each other's offerings.
 * 2. Archived offerings from Org1 do not appear in Org2's list.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { TenantPrismaClient } from '@stuvin/db'
import { PrismaClient } from '@stuvin/db'
import { OfferingService } from '../src/service'

vi.mock('@stuvin/auth', () => ({
  requirePermission: vi.fn(),
}))

const prisma = new PrismaClient()
const db = prisma as unknown as TenantPrismaClient
const ORG_1 = 'org_iso_test_1'
const ORG_2 = 'org_iso_test_2'

function makeCtx(organizationId: string) {
  return {
    organizationId,
    userId: `user_${organizationId}`,
    role: 'OWNER',
    permissions: ['offering.manage', 'pricing.manage', 'offering.read', 'pricing.read'],
  }
}

describe('OfferingService - Tenant Isolation', () => {
  const service = new OfferingService(db)
  const ctx1 = makeCtx(ORG_1)
  const ctx2 = makeCtx(ORG_2)

  beforeEach(async () => {
    await prisma.offeringPrice.deleteMany({ where: { organizationId: { in: [ORG_1, ORG_2] } } })
    await prisma.offeringLocationAvailability.deleteMany({ where: { organizationId: { in: [ORG_1, ORG_2] } } })
    await prisma.offering.deleteMany({ where: { organizationId: { in: [ORG_1, ORG_2] } } })
  })

  it('Org1 offerings are not visible to Org2', async () => {
    await service.createOffering(ctx1, { name: 'Org1 Yoga' })
    await service.createOffering(ctx2, { name: 'Org2 Pilates' })

    const org1Offerings = await service.getOfferings(ctx1)
    const org2Offerings = await service.getOfferings(ctx2)

    expect(org1Offerings.every((o) => o.organizationId === ORG_1)).toBe(true)
    expect(org2Offerings.every((o) => o.organizationId === ORG_2)).toBe(true)

    expect(org1Offerings.find((o) => o.name === 'Org2 Pilates')).toBeUndefined()
    expect(org2Offerings.find((o) => o.name === 'Org1 Yoga')).toBeUndefined()
  })

  it('Org2 cannot read Org1 offering by ID', async () => {
    const org1Offering = await service.createOffering(ctx1, { name: 'Private Org1 Service' })

    // Org2 attempts to read Org1's offering by ID — must return null
    const result = await service.getOfferingById(ctx2, org1Offering.id)
    expect(result).toBeNull()
  })

  it('Archived offerings are excluded from default list', async () => {
    const draft = await service.createOffering(ctx1, { name: 'To Be Archived' })
    await service.updatePrice(ctx1, draft.id, { amount: 100000, currency: 'VND', pricingModel: 'FLAT_FEE', effectiveFrom: new Date().toISOString(), expectedVersion: draft.version })
    
    let current = await service.getOfferingById(ctx1, draft.id)
    await service.activateOffering(ctx1, draft.id, { expectedVersion: current!.version })
    
    current = await service.getOfferingById(ctx1, draft.id)
    await service.archiveOffering(ctx1, draft.id, { expectedVersion: current!.version })

    const offerings = await service.getOfferings(ctx1, false)
    expect(offerings.find((o) => o.id === draft.id)).toBeUndefined()

    // But visible with includeArchived = true
    const allOfferings = await service.getOfferings(ctx1, true)
    expect(allOfferings.find((o) => o.id === draft.id)).toBeDefined()
  })
})
