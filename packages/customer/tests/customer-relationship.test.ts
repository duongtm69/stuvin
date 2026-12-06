import { describe, it, expect, beforeEach } from 'vitest'
import { platformPrisma } from '@stuvin/db'
import { CustomerRelationshipService, CustomerProfileService } from '../src'

describe('CustomerRelationshipService Tests', () => {
  const orgA = 'org_rel_a'
  const orgB = 'org_rel_b'

  beforeEach(async () => {
    await platformPrisma.organization.upsert({
      where: { id: orgA },
      create: { id: orgA, name: 'Test Org Rel A', slug: 'test-org-rel-a' },
      update: {},
    })
    await platformPrisma.organization.upsert({
      where: { id: orgB },
      create: { id: orgB, name: 'Test Org Rel B', slug: 'test-org-rel-b' },
      update: {},
    })

    await platformPrisma.customerRelationship.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await platformPrisma.customerProfile.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
  })

  it('rejects cross-tenant relationship creation', async () => {
    const custA = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Customer A',
    })
    const custB = await CustomerProfileService.createProfile({
      organizationId: orgB,
      fullName: 'Customer B',
    })

    // Attempting to link Customer A (org A) to Customer B (org B) under org A
    await expect(
      CustomerRelationshipService.createRelationship({
        organizationId: orgA,
        customerId: custA.id,
        relatedCustomerId: custB.id,
        relationshipType: 'PARENT',
      })
    ).rejects.toThrow(/not found in organization/)
  })

  it('rejects self-referential relationships', async () => {
    const custA = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Customer A',
    })

    await expect(
      CustomerRelationshipService.createRelationship({
        organizationId: orgA,
        customerId: custA.id,
        relatedCustomerId: custA.id,
        relationshipType: 'PARENT',
      })
    ).rejects.toThrow(/Self-referential customer relationships are not permitted/)
  })

  it('creates and lists dependent relationships correctly', async () => {
    const parent = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Parent Customer',
      email: 'parent@stuvin.test',
      phone: '0901112222',
    })
    const child = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Child Customer',
    })

    const rel = await CustomerRelationshipService.createRelationship({
      organizationId: orgA,
      customerId: parent.id,
      relatedCustomerId: child.id,
      relationshipType: 'DEPENDENT',
      isPrimaryContact: true,
      isEmergencyContact: true,
      isFinancialContact: true,
    })

    expect(rel.id).toBeDefined()
    expect(rel.customerId).toBe(parent.id)
    expect(rel.relatedCustomerId).toBe(child.id)
    expect(rel.relationshipType).toBe('DEPENDENT')

    const dependents = await CustomerRelationshipService.getDependents(orgA, parent.id)
    expect(dependents).toHaveLength(1)
    expect(dependents[0]?.relatedCustomer?.id).toBe(child.id)

    const guardians = await CustomerRelationshipService.getGuardians(orgA, child.id)
    expect(guardians).toHaveLength(1)
    expect(guardians[0]?.customer?.id).toBe(parent.id)
  })

  it('updates and deletes relationship correctly', async () => {
    const parent = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Parent Customer',
    })
    const child = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Child Customer',
    })

    const rel = await CustomerRelationshipService.createRelationship({
      organizationId: orgA,
      customerId: parent.id,
      relatedCustomerId: child.id,
      relationshipType: 'PARENT',
      isEmergencyContact: false,
    })

    const updated = await CustomerRelationshipService.updateRelationship({
      organizationId: orgA,
      id: rel.id,
      isEmergencyContact: true,
    })
    expect(updated.isEmergencyContact).toBe(true)

    await CustomerRelationshipService.deleteRelationship(orgA, rel.id)
    const remaining = await CustomerRelationshipService.getDependents(orgA, parent.id)
    expect(remaining).toHaveLength(0)
  })
})
