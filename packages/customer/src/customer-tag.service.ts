import { prisma, withTenantContext } from '@stuvin/db'

export interface CreateTagInput {
  organizationId: string
  name: string
  color?: string
  description?: string
}

export interface BulkTagInput {
  organizationId: string
  customerIds: string[]
  tags: string[] // List of tag names or tag IDs
  action: 'ASSIGN' | 'REMOVE'
  actorUserId?: string
}

export interface BulkTagResult {
  success: boolean
  processedCount: number
  totalRequested: number
  failedCount: number
  tagsProcessed: string[]
}

export class CustomerTagService {
  /**
   * Create a tenant-scoped Tag Definition.
   */
  static async createTagDefinition(input: CreateTagInput) {
    if (!input.organizationId) {
      throw new Error('organizationId is required')
    }
    const normalizedName = input.name.trim()
    if (!normalizedName) {
      throw new Error('Tag name cannot be empty')
    }

    return withTenantContext(input.organizationId, async (tx) => {
      return tx.customerTagDefinition.create({
        data: {
          organizationId: input.organizationId,
          name: normalizedName,
          color: input.color || '#64748B',
          description: input.description || null,
          status: 'ACTIVE',
        },
      })
    })
  }

  /**
   * List all active Tag Definitions for an organization.
   */
  static async listTagDefinitions(organizationId: string) {
    return withTenantContext(organizationId, async (tx) => {
      return tx.customerTagDefinition.findMany({
        where: {
          organizationId,
          status: 'ACTIVE',
          deletedAt: null,
        },
        orderBy: { name: 'asc' },
      })
    })
  }

  /**
   * Idempotently assign a Tag to a Customer with tenant verification.
   */
  static async assignTag(organizationId: string, customerId: string, tagId: string, actorUserId?: string) {
    return withTenantContext(organizationId, async (tx) => {
      // 1. Verify tenant ownership of customer and tag
      const [customer, tag] = await Promise.all([
        tx.customerProfile.findFirst({ where: { id: customerId, organizationId, deletedAt: null } }),
        tx.customerTagDefinition.findFirst({ where: { id: tagId, organizationId, deletedAt: null } }),
      ])

      if (!customer) {
        throw new Error('CustomerProfile not found or tenant access denied')
      }
      if (!tag) {
        throw new Error('CustomerTagDefinition not found or tenant access denied')
      }

      // 2. Upsert tag assignment idempotently
      return tx.customerTagAssignment.upsert({
        where: {
          organizationId_customerId_tagId: {
            organizationId,
            customerId,
            tagId,
          },
        },
        create: {
          organizationId,
          customerId,
          tagId,
          assignedBy: actorUserId || null,
        },
        update: {},
      })
    })
  }

  /**
   * Remove a Tag assignment from a Customer.
   */
  static async removeTag(organizationId: string, customerId: string, tagId: string) {
    return withTenantContext(organizationId, async (tx) => {
      const existing = await tx.customerTagAssignment.findUnique({
        where: {
          organizationId_customerId_tagId: {
            organizationId,
            customerId,
            tagId,
          },
        },
      })

      if (!existing) {
        return { success: true }
      }

      await tx.customerTagAssignment.delete({
        where: { id: existing.id },
      })

      return { success: true }
    })
  }

  /**
   * Bulk Assign or Remove Tags across multiple customers with strict tenant validation.
   */
  static async bulkProcessTags(input: BulkTagInput): Promise<BulkTagResult> {
    const { organizationId, customerIds, tags, action, actorUserId } = input

    if (!organizationId) {
      throw new Error('organizationId is required')
    }

    if (!customerIds || customerIds.length === 0) {
      return {
        success: true,
        processedCount: 0,
        totalRequested: 0,
        failedCount: 0,
        tagsProcessed: [],
      }
    }

    if (!tags || tags.length === 0) {
      throw new Error('At least one tag must be specified')
    }

    // 1. Strictly validate tenant ownership of ALL requested customerIds
    const validCustomers = await prisma.customerProfile.findMany({
      where: {
        id: { in: customerIds },
        organizationId,
        deletedAt: null,
      },
      select: { id: true },
    })

    const validCustomerIds = validCustomers.map((c) => c.id)
    const invalidCount = customerIds.length - validCustomerIds.length

    if (validCustomerIds.length === 0) {
      throw new Error('None of the specified customers exist in this organization')
    }

    // 2. Resolve Tag Definitions (by ID or by Name)
    const resolvedTagIds: string[] = []
    const resolvedTagNames: string[] = []

    for (const tagIdentifier of tags) {
      const cleanIdentifier = tagIdentifier.trim()
      if (!cleanIdentifier) continue

      let tagDef = await prisma.customerTagDefinition.findFirst({
        where: {
          organizationId,
          OR: [
            { id: cleanIdentifier },
            { name: { equals: cleanIdentifier, mode: 'insensitive' } },
          ],
          deletedAt: null,
        },
      })

      // If ASSIGN action and tag doesn't exist, create it automatically
      if (!tagDef && action === 'ASSIGN') {
        tagDef = await prisma.customerTagDefinition.create({
          data: {
            organizationId,
            name: cleanIdentifier,
            color: '#64748B',
            status: 'ACTIVE',
          },
        })
      }

      if (tagDef) {
        resolvedTagIds.push(tagDef.id)
        resolvedTagNames.push(tagDef.name)
      }
    }

    if (resolvedTagIds.length === 0) {
      return {
        success: true,
        processedCount: 0,
        totalRequested: customerIds.length,
        failedCount: invalidCount,
        tagsProcessed: [],
      }
    }

    // 3. Execute ASSIGN or REMOVE in safe transaction chunks (50 items per batch)
    const CHUNK_SIZE = 50
    let processedAssignmentsCount = 0

    if (action === 'ASSIGN') {
      const recordsToCreate: Array<{
        organizationId: string
        customerId: string
        tagId: string
        assignedBy: string | null
      }> = []

      for (const cId of validCustomerIds) {
        for (const tId of resolvedTagIds) {
          recordsToCreate.push({
            organizationId,
            customerId: cId,
            tagId: tId,
            assignedBy: actorUserId || null,
          })
        }
      }

      for (let i = 0; i < recordsToCreate.length; i += CHUNK_SIZE) {
        const chunk = recordsToCreate.slice(i, i + CHUNK_SIZE)
        await prisma.$transaction(async (tx) => {
          for (const item of chunk) {
            await tx.customerTagAssignment.upsert({
              where: {
                organizationId_customerId_tagId: {
                  organizationId: item.organizationId,
                  customerId: item.customerId,
                  tagId: item.tagId,
                },
              },
              create: item,
              update: {},
            })
          }
        })
      }
      processedAssignmentsCount = validCustomerIds.length
    } else {
      // REMOVE action
      for (let i = 0; i < validCustomerIds.length; i += CHUNK_SIZE) {
        const chunkIds = validCustomerIds.slice(i, i + CHUNK_SIZE)
        await prisma.customerTagAssignment.deleteMany({
          where: {
            organizationId,
            customerId: { in: chunkIds },
            tagId: { in: resolvedTagIds },
          },
        })
      }
      processedAssignmentsCount = validCustomerIds.length
    }

    // 4. Log Audit Event
    await prisma.auditLogBusiness.create({
      data: {
        entity: 'CustomerProfile',
        entityId: validCustomerIds[0] || 'bulk',
        action: action === 'ASSIGN' ? 'bulk_tags_assigned' : 'bulk_tags_removed',
        actorId: actorUserId || 'SYSTEM',
        organizationId,
        metadata: {
          action,
          customerCount: validCustomerIds.length,
          totalRequested: customerIds.length,
          tags: resolvedTagNames,
          tagIds: resolvedTagIds,
        },
      },
    })

    return {
      success: true,
      processedCount: processedAssignmentsCount,
      totalRequested: customerIds.length,
      failedCount: invalidCount,
      tagsProcessed: resolvedTagNames,
    }
  }
}
