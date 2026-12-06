import { withTenantContext } from '@stuvin/db'
import {
  type TenantContext,
  type CreateCommunityTierDTO,
  type UpdateCommunityTierDTO,
  type CreateCommunityTierRuleDTO,
  type CreateCommunityGrantDTO,
  TierNotFoundError,
  TierArchivedError,
  ConcurrencyConflictError,
  CrossTenantReferenceError,
  IdempotencyConflictError,
} from './types'
import { computePayloadHash } from './policies'

export class CommunityTierService {
  /**
   * Creates a new Community Access Tier.
   */
  async createTier(ctx: TenantContext, dto: CreateCommunityTierDTO) {
    const { organizationId } = ctx

    return withTenantContext(organizationId, async (tx) => {
      return tx.communityAccessTier.create({
        data: {
          organizationId,
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          status: 'ACTIVE',
          version: 1,
        },
      })
    })
  }

  /**
   * Updates an existing Community Access Tier with OCC check.
   */
  async updateTier(ctx: TenantContext, tierId: string, dto: UpdateCommunityTierDTO) {
    const { organizationId } = ctx

    return withTenantContext(organizationId, async (tx) => {
      const existing = await tx.communityAccessTier.findFirst({
        where: { id: tierId, organizationId, deletedAt: null },
      })

      if (!existing) {
        throw new TierNotFoundError()
      }

      if (existing.version !== dto.expectedVersion) {
        throw new ConcurrencyConflictError()
      }

      return tx.communityAccessTier.update({
        where: { id: tierId },
        data: {
          ...(dto.name ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
          ...(dto.status ? { status: dto.status } : {}),
          version: { increment: 1 },
        },
      })
    })
  }

  /**
   * Archives an existing Community Access Tier.
   */
  async archiveTier(ctx: TenantContext, tierId: string, expectedVersion: number) {
    return this.updateTier(ctx, tierId, {
      expectedVersion,
      status: 'ARCHIVED',
    })
  }

  /**
   * Lists all Access Tiers for the tenant.
   */
  async listTiers(ctx: TenantContext, includeArchived = false) {
    const { organizationId } = ctx

    return withTenantContext(organizationId, async (tx) => {
      return tx.communityAccessTier.findMany({
        where: {
          organizationId,
          deletedAt: null,
          ...(includeArchived ? {} : { status: 'ACTIVE' }),
        },
        include: {
          rules: {
            where: { status: 'ACTIVE' },
          },
          _count: {
            select: { grants: true, audiences: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      })
    })
  }

  /**
   * Gets tier by ID with full rules and grant counts.
   */
  async getTierById(ctx: TenantContext, tierId: string) {
    const { organizationId } = ctx

    return withTenantContext(organizationId, async (tx) => {
      const tier = await tx.communityAccessTier.findFirst({
        where: { id: tierId, organizationId, deletedAt: null },
        include: {
          rules: {
            orderBy: { createdAt: 'desc' },
          },
          grants: {
            where: { status: 'ACTIVE' },
            include: {
              customerProfile: {
                select: { id: true, fullName: true, email: true, phone: true },
              },
            },
            take: 100,
          },
        },
      })

      if (!tier) {
        throw new TierNotFoundError()
      }

      return tier
    })
  }

  /**
   * Adds an evaluation rule to an Access Tier.
   */
  async addRule(ctx: TenantContext, tierId: string, dto: CreateCommunityTierRuleDTO) {
    const { organizationId } = ctx

    return withTenantContext(organizationId, async (tx) => {
      // 1. Verify tier exists and is ACTIVE
      const tier = await tx.communityAccessTier.findFirst({
        where: { id: tierId, organizationId, deletedAt: null },
      })

      if (!tier) {
        throw new TierNotFoundError()
      }

      if (tier.status === 'ARCHIVED') {
        throw new TierArchivedError()
      }

      // 2. Validate referenced entity belongs to the same organization
      if (dto.ruleType === 'OFFERING_ENTITLEMENT') {
        const offering = await tx.offering.findFirst({
          where: { id: dto.referenceId, organizationId },
        })
        if (!offering) {
          throw new CrossTenantReferenceError('Referenced offering does not exist in this organization')
        }
      } else if (dto.ruleType === 'CUSTOMER_TAG') {
        const tag = await tx.customerTagDefinition.findFirst({
          where: {
            organizationId,
            OR: [{ id: dto.referenceId }, { name: dto.referenceId }],
            deletedAt: null,
          },
        })
        if (!tag) {
          throw new CrossTenantReferenceError('Referenced customer tag does not exist in this organization')
        }
      }

      return tx.communityAccessTierRule.create({
        data: {
          organizationId,
          tierId,
          ruleType: dto.ruleType,
          referenceId: dto.referenceId,
          status: 'ACTIVE',
          effectiveFrom: dto.effectiveFrom ? new Date(dto.effectiveFrom) : new Date(),
          effectiveTo: dto.effectiveTo ? new Date(dto.effectiveTo) : null,
        },
      })
    })
  }

  /**
   * Ends an active tier rule.
   */
  async endRule(ctx: TenantContext, ruleId: string) {
    const { organizationId } = ctx

    return withTenantContext(organizationId, async (tx) => {
      const rule = await tx.communityAccessTierRule.findFirst({
        where: { id: ruleId, organizationId },
      })

      if (!rule) {
        throw new CrossTenantReferenceError('Rule not found')
      }

      return tx.communityAccessTierRule.update({
        where: { id: ruleId },
        data: {
          status: 'ENDED',
          effectiveTo: new Date(),
        },
      })
    })
  }

  /**
   * Grants manual access to a customer for a tier.
   */
  async createGrant(ctx: TenantContext, tierId: string, dto: CreateCommunityGrantDTO) {
    const { organizationId, userId } = ctx

    return withTenantContext(organizationId, async (tx) => {
      // 1. Verify tier is active
      const tier = await tx.communityAccessTier.findFirst({
        where: { id: tierId, organizationId, deletedAt: null },
      })

      if (!tier) {
        throw new TierNotFoundError()
      }

      if (tier.status === 'ARCHIVED') {
        throw new TierArchivedError()
      }

      // 2. Verify customer belongs to organization
      const customer = await tx.customerProfile.findFirst({
        where: { id: dto.customerProfileId, organizationId, deletedAt: null },
      })

      if (!customer) {
        throw new CrossTenantReferenceError('Customer profile not found in this organization')
      }

      const payloadHash = computePayloadHash(dto)

      // 3. Idempotency check if idempotencyKey provided
      if (dto.idempotencyKey) {
        const existingGrant = await tx.communityAccessGrant.findFirst({
          where: {
            organizationId,
            idempotencyKey: dto.idempotencyKey,
          },
        })

        if (existingGrant) {
          if (existingGrant.payloadHash !== payloadHash) {
            throw new IdempotencyConflictError()
          }
          return existingGrant
        }
      }

      return tx.communityAccessGrant.create({
        data: {
          organizationId,
          tierId,
          customerProfileId: dto.customerProfileId,
          source: dto.source || 'MANUAL',
          status: 'ACTIVE',
          effectiveFrom: dto.effectiveFrom ? new Date(dto.effectiveFrom) : new Date(),
          effectiveTo: dto.effectiveTo ? new Date(dto.effectiveTo) : null,
          grantedBy: userId || null,
          idempotencyKey: dto.idempotencyKey || null,
          payloadHash,
        },
      })
    })
  }

  /**
   * Revokes a manual grant immediately.
   */
  async revokeGrant(ctx: TenantContext, grantId: string) {
    const { organizationId, userId } = ctx

    return withTenantContext(organizationId, async (tx) => {
      const grant = await tx.communityAccessGrant.findFirst({
        where: { id: grantId, organizationId },
      })

      if (!grant) {
        throw new CrossTenantReferenceError('Grant not found')
      }

      return tx.communityAccessGrant.update({
        where: { id: grantId },
        data: {
          status: 'REVOKED',
          revokedAt: new Date(),
          revokedBy: userId || null,
        },
      })
    })
  }
}

export const defaultCommunityTierService = new CommunityTierService()
