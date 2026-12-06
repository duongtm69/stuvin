/**
 * apps/web/app/api/customer/memberships/route.ts
 *
 * Returns active memberships, credit packs, and available catalog for the customer.
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { platformPrisma, withTenantContext } from '@stuvin/db'

async function loadStudioMemberships(
  targetOrgId: string,
  userId: string,
  sessionId: string,
  now: Date,
) {
  return await withTenantContext(targetOrgId, async (tx) => {
    // Re-authorize inside the tenant transaction; platform access is discovery only.
    const live = await tx.session.findFirst({
      where: { id: sessionId, userId, expiresAt: { gt: now }, user: { disabledAt: null } },
      select: { id: true },
    })
    if (!live) return { status: 401 as const, error: 'Unauthorized' }

    const organization = await tx.organization.findFirst({
      where: { id: targetOrgId, deletedAt: null },
      select: { id: true, name: true },
    })
    if (!organization) {
      return { status: 403 as const, error: 'Bạn không có quyền truy cập studio này', code: 'STUDIO_ACCESS_DENIED' }
    }

    const disabled = await tx.featureFlag.findFirst({
      where: { organizationId: targetOrgId, key: 'feature_customer_portal_enabled', enabled: false },
      select: { id: true },
    })
    const profiles = await tx.customerProfile.findMany({
      where: { organizationId: targetOrgId, userId, status: 'ACTIVE', deletedAt: null },
      select: { id: true },
    })
    const accesses = await tx.customerPortalAccess.findMany({
      where: {
        organizationId: targetOrgId,
        userId,
        customerProfileId: { in: profiles.map((profile) => profile.id) },
        status: 'ACTIVE',
        deletedAt: null,
      },
      select: { customerProfileId: true },
    })
    const customerProfileIds = [...new Set(accesses.map((access) => access.customerProfileId))]
    if (!customerProfileIds.length) {
      return { status: 403 as const, error: 'Bạn không có quyền truy cập studio này', code: 'STUDIO_ACCESS_DENIED' }
    }

    const entitlements = await tx.entitlement.findMany({
      where: {
        customerId: { in: customerProfileIds },
        organizationId: targetOrgId,
        deletedAt: null,
      },
      include: { offering: true },
      orderBy: { createdAt: 'desc' },
    })

    const catalog = disabled
      ? []
      : await tx.offering.findMany({
          where: {
            organizationId: targetOrgId,
            status: 'ACTIVE',
            type: { in: ['MEMBERSHIP', 'CREDIT_PACK'] },
            deletedAt: null,
          },
          include: {
            prices: {
              where: {
                status: 'ACTIVE',
                deletedAt: null,
                effectiveFrom: { lte: now },
                OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
              },
              orderBy: { effectiveFrom: 'desc' },
              take: 1,
            },
          },
        })

    return {
      status: 200 as const,
      purchaseEnabled: !disabled,
      purchaseScope:
        customerProfileIds.length === 1
          ? { organizationId: targetOrgId, viewerUserId: userId, customerProfileId: customerProfileIds[0]! }
          : null,
      activeMemberships: entitlements.map((e) => ({
        id: e.id,
        organizationId: targetOrgId,
        studioName: organization.name,
        memberSubscriptionId: e.memberSubscriptionId,
        name: e.offering.name,
        type: e.offering.type,
        status: e.status,
        startDate: e.validFrom,
        endDate: e.validUntil,
        initialCredits: e.initialCredits,
        remainingCredits: e.remainingCredits,
        autoRenew: e.autoRenew,
        renewalInterval: e.renewalInterval,
        _createdAtMs: e.createdAt.getTime(),
      })),
      catalog: catalog
        .filter(
          (c) =>
            c.prices[0] &&
            c.entitlementType &&
            (c.entitlementType !== 'CREDIT_BASED' || (c.creditsPerPeriod ?? 0) > 0),
        )
        .map((c) => ({
          id: c.id,
          organizationId: targetOrgId,
          studioName: organization.name,
          version: c.version,
          offeringPriceId: c.prices[0]!.id,
          name: c.name,
          description: c.description,
          type: c.type,
          price: c.prices[0]!.amount.toFixed(4),
          currency: c.prices[0]!.currency,
          creditsPerPeriod: c.creditsPerPeriod,
          entitlementType: c.entitlementType,
          intervalUnit: c.intervalUnit,
          intervalCount: c.intervalCount,
        })),
    }
  })
}

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', memberships: [] }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const orgId = searchParams.get('organizationId') || req.headers.get('x-tenant-id') || req.headers.get('x-organization-id') || undefined

    // Discovery uses active self grants; tenant reads recheck the same authority.
    const customerProfiles = await platformPrisma.customerPortalAccess.findMany({
      where: {
        userId: session.user.id,
        deletedAt: null,
        status: 'ACTIVE',
        customerProfile: { userId: session.user.id, deletedAt: null, status: 'ACTIVE' },
      },
      select: {
        id: true,
        organizationId: true,
      },
    })

    const enrolledOrgIds = Array.from(new Set(customerProfiles.map((cp) => cp.organizationId)))

    if (orgId && !enrolledOrgIds.includes(orgId)) {
      return Response.json(
        { error: 'Bạn không có quyền truy cập studio này', code: 'STUDIO_ACCESS_DENIED', activeMemberships: [], catalog: [] },
        { status: 403 },
      )
    }

    const targetOrgIds = orgId ? [orgId] : enrolledOrgIds
    if (targetOrgIds.length === 0) {
      return Response.json(
        { success: true, activeMemberships: [], catalog: [] },
        { headers: { 'Cache-Control': 'private, no-store' } },
      )
    }

    const now = new Date()
    const results = await Promise.all(
      targetOrgIds.map((targetOrgId) =>
        loadStudioMemberships(targetOrgId, session.user.id, session.session.id, now),
      ),
    )

    // For explicit single-studio requests, propagate 401/403 directly
    if (targetOrgIds.length === 1 && results[0]!.status !== 200) {
      const failed = results[0]!
      return Response.json(
        { error: failed.error, ...(failed.code ? { code: failed.code } : {}) },
        { status: failed.status },
      )
    }

    const valid = results.filter(
      (r): r is Extract<typeof r, { status: 200 }> => r.status === 200,
    )
    if (valid.length === 0) {
      const firstErr = results[0]!
      return Response.json(
        { error: firstErr.error, ...(firstErr.code ? { code: firstErr.code } : {}) },
        { status: firstErr.status },
      )
    }

    const activeMemberships = valid
      .flatMap((r) => r.activeMemberships)
      .sort((a, b) => b._createdAtMs - a._createdAtMs)
      .map(({ _createdAtMs: _, ...rest }) => rest)

    const catalog = valid.flatMap((r) => r.catalog)

    return Response.json(
      {
        success: true,
        purchaseEnabled: valid.some((r) => r.purchaseEnabled),
        purchaseScope: valid.length === 1 ? valid[0]!.purchaseScope : null,
        activeMemberships,
        catalog,
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (err) {
    console.error('[API /api/customer/memberships] Error:', err)
    return Response.json({ error: 'Internal server error', memberships: [] }, { status: 500 })
  }
}
