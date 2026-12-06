import { describe, it, expect, vi, beforeEach } from 'vitest'
import { CustomerTagService } from '../src/customer-tag.service.ts'
import { prisma } from '@stuvin/db'

describe('P1.2-B Task B3 — Customer Bulk Tag Assignment & Tenant Security Suite', () => {
  const orgA = 'org_test_bulk_a'
  const orgB = 'org_test_bulk_b'

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('1. Successfully assigns tags to multiple customers belonging to the tenant', async () => {
    const validCustomers = [
      { id: 'cust_1', organizationId: orgA },
      { id: 'cust_2', organizationId: orgA },
    ]

    const mockTag = {
      id: 'tag_vip',
      name: 'VIP',
      organizationId: orgA,
    }

    vi.spyOn(prisma.customerProfile, 'findMany').mockResolvedValue(validCustomers as any)
    vi.spyOn(prisma.customerTagDefinition, 'findFirst').mockResolvedValue(mockTag as any)
    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      const tx = {
        customerTagAssignment: {
          upsert: vi.fn().mockResolvedValue({ id: 'assign_1' }),
        },
      }
      return cb(tx)
    })
    vi.spyOn(prisma.auditLogBusiness, 'create').mockResolvedValue({ id: 'audit_1' } as any)

    const result = await CustomerTagService.bulkProcessTags({
      organizationId: orgA,
      customerIds: ['cust_1', 'cust_2'],
      tags: ['VIP'],
      action: 'ASSIGN',
      actorUserId: 'usr_staff_1',
    })

    expect(result.success).toBe(true)
    expect(result.processedCount).toBe(2)
    expect(result.tagsProcessed).toContain('VIP')
  })

  it('2. Automatically creates tag definition if tag does not exist during ASSIGN', async () => {
    const validCustomers = [{ id: 'cust_1', organizationId: orgA }]

    vi.spyOn(prisma.customerProfile, 'findMany').mockResolvedValue(validCustomers as any)
    vi.spyOn(prisma.customerTagDefinition, 'findFirst').mockResolvedValue(null)
    const createTagSpy = vi.spyOn(prisma.customerTagDefinition, 'create').mockResolvedValue({
      id: 'tag_new_1',
      name: 'Pilates VIP',
      organizationId: orgA,
    } as any)

    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      const tx = {
        customerTagAssignment: {
          upsert: vi.fn().mockResolvedValue({ id: 'assign_1' }),
        },
      }
      return cb(tx)
    })
    vi.spyOn(prisma.auditLogBusiness, 'create').mockResolvedValue({ id: 'audit_1' } as any)

    const result = await CustomerTagService.bulkProcessTags({
      organizationId: orgA,
      customerIds: ['cust_1'],
      tags: ['Pilates VIP'],
      action: 'ASSIGN',
    })

    expect(createTagSpy).toHaveBeenCalled()
    expect(result.success).toBe(true)
    expect(result.tagsProcessed).toContain('Pilates VIP')
  })

  it('3. Cross-Tenant Adversarial Test: Reject customer IDs belonging to another organization', async () => {
    // Org A context requests tag assignment for customer belonging to Org B
    vi.spyOn(prisma.customerProfile, 'findMany').mockImplementation(((args: any) => {
      if (args.where.organizationId === orgA) {
        return Promise.resolve([])
      }
      return Promise.resolve([{ id: 'cust_org_b_1', organizationId: orgB }])
    }) as any)

    await expect(
      CustomerTagService.bulkProcessTags({
        organizationId: orgA,
        customerIds: ['cust_org_b_1'],
        tags: ['VIP'],
        action: 'ASSIGN',
      })
    ).rejects.toThrow(/None of the specified customers exist in this organization/)
  })

  it('4. Successfully removes tags from multiple customers', async () => {
    const validCustomers = [
      { id: 'cust_1', organizationId: orgA },
      { id: 'cust_2', organizationId: orgA },
    ]

    const mockTag = {
      id: 'tag_vip',
      name: 'VIP',
      organizationId: orgA,
    }

    vi.spyOn(prisma.customerProfile, 'findMany').mockResolvedValue(validCustomers as any)
    vi.spyOn(prisma.customerTagDefinition, 'findFirst').mockResolvedValue(mockTag as any)
    const deleteSpy = vi.spyOn(prisma.customerTagAssignment, 'deleteMany').mockResolvedValue({ count: 2 })
    vi.spyOn(prisma.auditLogBusiness, 'create').mockResolvedValue({ id: 'audit_1' } as any)

    const result = await CustomerTagService.bulkProcessTags({
      organizationId: orgA,
      customerIds: ['cust_1', 'cust_2'],
      tags: ['tag_vip'],
      action: 'REMOVE',
    })

    expect(deleteSpy).toHaveBeenCalled()
    expect(result.success).toBe(true)
    expect(result.processedCount).toBe(2)
  })
})
