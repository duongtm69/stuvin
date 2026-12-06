import { withTenantContext, type Prisma } from '@stuvin/db'
import {
  type TenantContext,
  CommunityAccessDeniedError,
  CustomerPortalAccessInactiveError,
} from './types'
import { computePayloadHash } from './policies'

export interface AccessEvaluationResult {
  hasAccess: boolean
  matchedTierIds: string[]
  eligibilityVersion: string
}

export class CommunityAccessEvaluatorService {
  async requireActiveCustomer(ctx: TenantContext, tx: Prisma.TransactionClient, lock = false): Promise<void> {
    const { organizationId, customerProfileId, userId } = ctx
    if (!customerProfileId) throw new CommunityAccessDeniedError()
    if (lock) {
      if (userId) await tx.$queryRaw`SELECT id FROM users WHERE id=${userId} FOR SHARE`
      await tx.$queryRaw`SELECT id FROM organizations WHERE id=${organizationId} FOR SHARE`
      await tx.$queryRaw`SELECT id FROM customer_profiles WHERE id=${customerProfileId} AND "organizationId"=${organizationId} FOR SHARE`
      await tx.$queryRaw`SELECT id FROM customer_portal_accesses WHERE "customerProfileId"=${customerProfileId} AND "organizationId"=${organizationId} FOR SHARE`
    }
    const [organization, customer, access] = await Promise.all([
      tx.organization.findFirst({ where: { id: organizationId, deletedAt: null }, select: { id: true } }),
      tx.customerProfile.findFirst({ where: { id: customerProfileId, organizationId, status: 'ACTIVE', deletedAt: null }, select: { id: true } }),
      tx.customerPortalAccess.findFirst({ where: { organizationId, customerProfileId, ...(userId ? { userId } : {}), status: 'ACTIVE', deletedAt: null, user: { disabledAt: null } }, select: { id: true } }),
    ])
    if (!organization || !customer) throw new CommunityAccessDeniedError()
    if (!access) throw new CustomerPortalAccessInactiveError()
  }
  /**
   * Evaluates all active Community Access Tier IDs that the given customer is currently eligible for.
   * Derives eligibility live from:
   * 1. Active Entitlements matching OFFERING_ENTITLEMENT rules.
   * 2. Active Memberships matching MEMBERSHIP_STATUS rules.
   * 3. Active Customer Tags matching CUSTOMER_TAG rules.
   * 4. Active Manual Grants in community_access_grants.
   */
  async evaluateCustomerTiers(
    ctx: TenantContext,
    customerProfileId: string,
    dbTx?: Prisma.TransactionClient,
  ): Promise<AccessEvaluationResult> {
    const { organizationId } = ctx
    const now = new Date()

    const runner = async (tx: Prisma.TransactionClient): Promise<AccessEvaluationResult> => {
      // 1. Verify CustomerProfile belongs to organization
      const customer = await tx.customerProfile.findFirst({
        where: { id: customerProfileId, organizationId, status: 'ACTIVE', deletedAt: null },
        select: { id: true },
      })

      if (!customer) {
        return {
          hasAccess: false,
          matchedTierIds: [],
          eligibilityVersion: 'none',
        }
      }

      const matchedTierIds = new Set<string>()
      const auditTokens: string[] = []

      // 2. Fetch all ACTIVE tiers in this organization
      const activeTiers = await tx.communityAccessTier.findMany({
        where: { organizationId, status: 'ACTIVE', deletedAt: null },
        include: {
          rules: {
            where: {
              status: 'ACTIVE',
              effectiveFrom: { lte: now },
              OR: [{ effectiveTo: null }, { effectiveTo: { gte: now } }],
            },
          },
        },
      })

      // 3. Fetch customer's active manual grants
      const activeGrants = await tx.communityAccessGrant.findMany({
        where: {
          organizationId,
          customerProfileId,
          status: 'ACTIVE',
          effectiveFrom: { lte: now },
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: now } }],
          tier: { status: 'ACTIVE', deletedAt: null },
        },
        select: { id: true, tierId: true },
      })

      for (const grant of activeGrants) {
        matchedTierIds.add(grant.tierId)
        auditTokens.push(`grant:${grant.id}`)
      }

      // 4. Fetch customer's active tags
      const activeTags = await tx.customerTagAssignment.findMany({
        where: {
          organizationId,
          customerId: customerProfileId,
          tag: { status: 'ACTIVE', deletedAt: null },
        },
        select: { tagId: true, tag: { select: { name: true } } },
      })
      const customerTagIds = new Set(activeTags.map((t) => t.tagId))
      const customerTagNames = new Set(activeTags.map((t) => t.tag.name.toLowerCase()))

      // 5. Fetch active entitlements for customer
      const activeEntitlements = await tx.entitlement.findMany({
        where: {
          organizationId,
          customerId: customerProfileId,
          status: 'ACTIVE',
          deletedAt: null,
          OR: [
            { validFrom: null },
            { validFrom: { lte: now } },
          ],
          AND: [
            {
              OR: [
                { validUntil: null },
                { validUntil: { gte: now } },
              ],
            },
          ],
        },
        include: {
          offering: {
            select: { id: true, type: true, name: true },
          },
        },
      })

      const activeOfferingIds = new Set(activeEntitlements.map((e) => e.offeringId))
      const hasActiveMembership = activeEntitlements.some((e) => e.offering.type === 'MEMBERSHIP')

      for (const ent of activeEntitlements) {
        auditTokens.push(`ent:${ent.id}:${ent.status}`)
      }
      for (const tag of activeTags) {
        auditTokens.push(`tag:${tag.tagId}`)
      }

      // 6. Evaluate Tier Rules
      for (const tier of activeTiers) {
        for (const rule of tier.rules) {
          if (rule.ruleType === 'OFFERING_ENTITLEMENT') {
            if (activeOfferingIds.has(rule.referenceId)) {
              matchedTierIds.add(tier.id)
              auditTokens.push(`rule_offering:${rule.id}`)
            }
          } else if (rule.ruleType === 'MEMBERSHIP_STATUS') {
            if (
              (rule.referenceId === 'ACTIVE' && hasActiveMembership) ||
              activeOfferingIds.has(rule.referenceId)
            ) {
              matchedTierIds.add(tier.id)
              auditTokens.push(`rule_membership:${rule.id}`)
            }
          } else if (rule.ruleType === 'CUSTOMER_TAG') {
            if (
              customerTagIds.has(rule.referenceId) ||
              customerTagNames.has(rule.referenceId.toLowerCase())
            ) {
              matchedTierIds.add(tier.id)
              auditTokens.push(`rule_tag:${rule.id}`)
            }
          }
        }
      }

      const matchedList = Array.from(matchedTierIds).sort()
      const eligibilityVersion = computePayloadHash(auditTokens.sort())

      return {
        hasAccess: matchedList.length > 0,
        matchedTierIds: matchedList,
        eligibilityVersion,
      }
    }

    if (dbTx) return runner(dbTx)
    return withTenantContext(organizationId, runner)
  }

  /**
   * Verifies if a customer or staff has permission to view a specific community post.
   * Throws CommunityAccessDeniedError (HTTP 404) if ineligible.
   */
  async requirePostAccess(
    ctx: TenantContext,
    postId: string,
    options?: { allowArchived?: boolean },
    dbTx?: Prisma.TransactionClient,
  ): Promise<{ post: Record<string, unknown>; isStaff: boolean }> {
    const { organizationId, staffProfileId, customerProfileId, isStaff } = ctx

    const runner = async (tx: Prisma.TransactionClient): Promise<{ post: Record<string, unknown>; isStaff: boolean }> => {
      const post = await tx.communityPost.findFirst({
        where: { id: postId, organizationId },
        include: {
          audiences: true,
        },
      })

      if (!post) {
        throw new CommunityAccessDeniedError()
      }

      // Staff with appropriate permissions can view drafts, scheduled, and staff-only posts
      if (isStaff || staffProfileId) {
        return { post, isStaff: true }
      }

      // Customer viewing rules:
      // 1. Post must be PUBLISHED (or ARCHIVED if allowArchived is set)
      if (post.status !== 'PUBLISHED' && !(options?.allowArchived && post.status === 'ARCHIVED')) {
        throw new CommunityAccessDeniedError()
      }

      if (!post.publishedAt || post.publishedAt > new Date() || (post.archivedAt && !options?.allowArchived)) throw new CommunityAccessDeniedError()

      const revision = post.currentRevisionId ? await tx.communityPostRevision.findFirst({
        where: { organizationId, postId, id: post.currentRevisionId }, select: { id: true },
      }) : null
      if (!revision) throw new CommunityAccessDeniedError()

      if (!customerProfileId) {
        throw new CommunityAccessDeniedError()
      }
      await this.requireActiveCustomer(ctx, tx)

      // 2. Evaluate customer eligibility against audiences
      const audienceTypes = post.audiences.map((a) => a.audienceType)
      if (audienceTypes.includes('STAFF_ONLY') && post.audiences.length === 1) {
        throw new CommunityAccessDeniedError()
      }

      if (audienceTypes.includes('ALL_ACTIVE_CUSTOMERS')) {
        // Check customer profile is active
        const customer = await tx.customerProfile.findFirst({
          where: { id: customerProfileId, organizationId, status: 'ACTIVE', deletedAt: null },
        })
        if (customer) {
          return { post, isStaff: false }
        }
      }

      // 3. Evaluate Tier-based Audiences
      const requiredTierIds = post.audiences
        .filter((a) => a.audienceType === 'ACCESS_TIER' && a.accessTierId)
        .map((a) => a.accessTierId as string)

      if (requiredTierIds.length > 0) {
        const evaluation = await this.evaluateCustomerTiers(ctx, customerProfileId, tx)
        const hasMatchingTier = requiredTierIds.some((tierId) => evaluation.matchedTierIds.includes(tierId))
        if (hasMatchingTier) {
          return { post, isStaff: false }
        }
      }

      throw new CommunityAccessDeniedError()
    }

    if (dbTx) return runner(dbTx)
    return withTenantContext(organizationId, runner)
  }
}

export const defaultCommunityAccessEvaluatorService = new CommunityAccessEvaluatorService()
