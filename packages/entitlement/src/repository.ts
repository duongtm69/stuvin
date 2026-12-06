import type { TenantPrismaClient } from '@stuvin/db'

type TxClient = Omit<TenantPrismaClient, '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'>

export class EntitlementRepository {
  constructor(private db: TxClient) {}

  async createEntitlement(data: {
    organizationId: string
    customerId: string
    offeringId: string
    invoiceId?: string
    initialCredits?: number
    validFrom?: Date
    validUntil?: Date
  }) {
    return this.db.entitlement.create({
      data: {
        organizationId: data.organizationId,
        customerId: data.customerId,
        offeringId: data.offeringId,
        status: 'ACTIVE',
        ...(data.invoiceId && { invoiceId: data.invoiceId }),
        ...(data.initialCredits !== undefined && { initialCredits: data.initialCredits }),
        ...(data.initialCredits !== undefined && { remainingCredits: data.initialCredits }), // Initialize remaining to initial
        ...(data.validFrom && { validFrom: data.validFrom }),
        ...(data.validUntil && { validUntil: data.validUntil }),
        version: 1,
      },
    })
  }

  async revokeEntitlement(organizationId: string, entitlementId: string, expectedVersion: number, deletedBy: string) {
    const result = await this.db.entitlement.updateMany({
      where: {
        id: entitlementId,
        organizationId,
        version: expectedVersion,
        status: { not: 'REVOKED' },
      },
      data: {
        status: 'REVOKED',
        deletedBy,
        remainingCredits: 0, // Void remaining credits
        version: { increment: 1 },
      },
    })

    if (result.count === 0) {
      throw new Error('CONCURRENCY_CONFLICT: Entitlement was modified concurrently or already revoked.')
    }
  }

  async updateStatus(organizationId: string, entitlementId: string, expectedVersion: number, status: 'PAUSED' | 'CANCELLED' | 'ACTIVE') {
    const result = await this.db.entitlement.updateMany({
      where: {
        id: entitlementId,
        organizationId,
        version: expectedVersion,
        status: { notIn: ['REVOKED', 'CANCELLED'] }, // Cannot update from these terminal states
      },
      data: {
        status,
        version: { increment: 1 },
      },
    })

    if (result.count === 0) {
      throw new Error(`CONCURRENCY_CONFLICT: Entitlement could not be updated to ${status}.`)
    }
  }

  async expireEntitlements(organizationId: string, beforeDate: Date) {
    const result = await this.db.entitlement.updateMany({
      where: {
        organizationId,
        status: 'ACTIVE',
        validUntil: { lte: beforeDate },
      },
      data: {
        status: 'EXPIRED',
        remainingCredits: 0,
        version: { increment: 1 },
      },
    })

    return result.count
  }

  async updateEntitlementStatusAndValidity(
    organizationId: string,
    entitlementId: string,
    data: { status?: 'ACTIVE' | 'PAUSED' | 'EXPIRED' | 'CANCELLED' | 'REVOKED' | 'PENDING'; validUntil?: Date | null }
  ) {
    return this.db.entitlement.update({
      where: { id: entitlementId, organizationId },
      data: {
        ...(data.status && { status: data.status }),
        ...(data.validUntil !== undefined && { validUntil: data.validUntil }),
        version: { increment: 1 },
      },
    })
  }

  async createMembershipFreeze(data: {
    organizationId: string
    membershipId: string
    startDate: Date
    endDate?: Date | null
    status: 'ACTIVE' | 'PENDING' | 'COMPLETED' | 'CANCELLED'
    freezeFee?: number | null
    reason?: string | null
  }) {
    return this.db.membershipFreeze.create({
      data: {
        organizationId: data.organizationId,
        membershipId: data.membershipId,
        startDate: data.startDate,
        ...(data.endDate !== undefined && { endDate: data.endDate }),
        status: data.status,
        ...(data.freezeFee !== undefined && data.freezeFee !== null && { freezeFee: data.freezeFee }),
        ...(data.reason && { reason: data.reason }),
      },
    })
  }

  async getMembershipFreezeById(organizationId: string, freezeId: string) {
    return this.db.membershipFreeze.findUnique({
      where: { id: freezeId, organizationId },
      include: {
        membership: true,
      },
    })
  }

  async getActiveOrPendingFreeze(organizationId: string, membershipId: string) {
    return this.db.membershipFreeze.findFirst({
      where: {
        organizationId,
        membershipId,
        status: { in: ['ACTIVE', 'PENDING'] },
        deletedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    })
  }

  async updateMembershipFreeze(
    organizationId: string,
    freezeId: string,
    data: {
      status?: 'ACTIVE' | 'PENDING' | 'COMPLETED' | 'CANCELLED'
      resumedAt?: Date | null
      endDate?: Date | null
    }
  ) {
    return this.db.membershipFreeze.update({
      where: { id: freezeId, organizationId },
      data: {
        ...(data.status && { status: data.status }),
        ...(data.resumedAt !== undefined && { resumedAt: data.resumedAt }),
        ...(data.endDate !== undefined && { endDate: data.endDate }),
      },
    })
  }

  async getEntitlementById(organizationId: string, entitlementId: string) {
    return this.db.entitlement.findUnique({
      where: { id: entitlementId, organizationId },
    })
  }

  async getActiveEntitlementsByCustomer(organizationId: string, customerId: string) {
    return this.db.entitlement.findMany({
      where: {
        organizationId,
        customerId,
        status: 'ACTIVE',
        OR: [{ validUntil: null }, { validUntil: { gt: new Date() } }],
      },
      orderBy: { createdAt: 'desc' },
    })
  }

  async getFreezesByMembershipId(organizationId: string, membershipId: string) {
    return this.db.membershipFreeze.findMany({
      where: {
        organizationId,
        membershipId,
        deletedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    })
  }
}

