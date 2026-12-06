import { withTenantContext, type CustomerRelationshipType, type RelationshipStatus } from '@stuvin/db'

export interface CreateCustomerRelationshipInput {
  organizationId: string
  customerId: string
  relatedCustomerId: string
  relationshipType: CustomerRelationshipType
  isPrimaryContact?: boolean
  isEmergencyContact?: boolean
  isFinancialContact?: boolean
  status?: RelationshipStatus
  effectiveDate?: Date
  actorUserId?: string
}

export interface UpdateCustomerRelationshipInput {
  organizationId: string
  id: string
  relationshipType?: CustomerRelationshipType
  isPrimaryContact?: boolean
  isEmergencyContact?: boolean
  isFinancialContact?: boolean
  status?: RelationshipStatus
  endDate?: Date | null
  actorUserId?: string
}

export class CustomerRelationshipService {
  /**
   * Create a canonical Customer-to-Customer relationship.
   * Both customerId and relatedCustomerId must exist within the same organization.
   * Self-relationships (customerId === relatedCustomerId) are strictly forbidden.
   */
  static async createRelationship(input: CreateCustomerRelationshipInput) {
    const {
      organizationId,
      customerId,
      relatedCustomerId,
      relationshipType,
      isPrimaryContact,
      isEmergencyContact,
      isFinancialContact,
      status,
      effectiveDate,
    } = input

    if (!organizationId || !customerId || !relatedCustomerId) {
      throw new Error('organizationId, customerId, and relatedCustomerId are required')
    }

    if (customerId === relatedCustomerId) {
      throw new Error('Self-referential customer relationships are not permitted')
    }

    return withTenantContext(organizationId, async (tx) => {
      // Verify both customer profiles exist within the tenant
      const [primaryCustomer, relatedCustomer] = await Promise.all([
        tx.customerProfile.findFirst({
          where: { id: customerId, organizationId, deletedAt: null },
        }),
        tx.customerProfile.findFirst({
          where: { id: relatedCustomerId, organizationId, deletedAt: null },
        }),
      ])

      if (!primaryCustomer) {
        throw new Error(`CustomerProfile ${customerId} not found in organization ${organizationId}`)
      }
      if (!relatedCustomer) {
        throw new Error(`Related CustomerProfile ${relatedCustomerId} not found in organization ${organizationId}`)
      }

      return tx.customerRelationship.create({
        data: {
          organizationId,
          customerId,
          relatedCustomerId,
          relationshipType,
          isPrimaryContact: isPrimaryContact ?? false,
          isEmergencyContact: isEmergencyContact ?? false,
          isFinancialContact: isFinancialContact ?? false,
          status: status ?? 'ACTIVE',
          effectiveDate: effectiveDate ?? new Date(),
        },
        include: {
          customer: true,
          relatedCustomer: true,
        },
      })
    })
  }

  /**
   * Update relationship flags or status.
   */
  static async updateRelationship(input: UpdateCustomerRelationshipInput) {
    const {
      organizationId,
      id,
      relationshipType,
      isPrimaryContact,
      isEmergencyContact,
      isFinancialContact,
      status,
      endDate,
    } = input

    return withTenantContext(organizationId, async (tx) => {
      return tx.customerRelationship.update({
        where: { id, organizationId },
        data: {
          ...(relationshipType !== undefined && { relationshipType }),
          ...(isPrimaryContact !== undefined && { isPrimaryContact }),
          ...(isEmergencyContact !== undefined && { isEmergencyContact }),
          ...(isFinancialContact !== undefined && { isFinancialContact }),
          ...(status !== undefined && { status }),
          ...(endDate !== undefined && { endDate }),
        },
        include: {
          customer: true,
          relatedCustomer: true,
        },
      })
    })
  }

  /**
   * Delete / Soft-delete a customer relationship.
   */
  static async deleteRelationship(organizationId: string, id: string) {
    return withTenantContext(organizationId, async (tx) => {
      const existing = await tx.customerRelationship.findFirst({
        where: { id, organizationId },
      })
      if (!existing) {
        throw new Error('Relationship not found')
      }

      return tx.customerRelationship.delete({
        where: { id },
      })
    })
  }

  /**
   * Get all active relationships where customerId is the primary/guardian.
   */
  static async getDependents(organizationId: string, customerId: string) {
    return withTenantContext(organizationId, async (tx) => {
      return tx.customerRelationship.findMany({
        where: {
          organizationId,
          customerId,
          status: 'ACTIVE',
          deletedAt: null,
        },
        include: {
          relatedCustomer: true,
        },
        orderBy: { createdAt: 'desc' },
      })
    })
  }

  /**
   * Get all active relationships where relatedCustomerId is the dependent/ward.
   */
  static async getGuardians(organizationId: string, relatedCustomerId: string) {
    return withTenantContext(organizationId, async (tx) => {
      return tx.customerRelationship.findMany({
        where: {
          organizationId,
          relatedCustomerId,
          status: 'ACTIVE',
          deletedAt: null,
        },
        include: {
          customer: true,
        },
        orderBy: { createdAt: 'desc' },
      })
    })
  }

  /**
   * Get all relationships for a customer (as primary or related).
   */
  static async getAllRelationships(organizationId: string, customerId: string) {
    return withTenantContext(organizationId, async (tx) => {
      return tx.customerRelationship.findMany({
        where: {
          organizationId,
          deletedAt: null,
          OR: [
            { customerId },
            { relatedCustomerId: customerId },
          ],
        },
        include: {
          customer: true,
          relatedCustomer: true,
        },
        orderBy: { createdAt: 'desc' },
      })
    })
  }
}
