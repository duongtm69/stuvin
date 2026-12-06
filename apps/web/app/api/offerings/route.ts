import { requireOfferingWriteScope } from '@/lib/offering-write-scope'
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { OfferingCatalogService } from '@stuvin/offering'
import { createOfferingService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'

async function buildCtx(organizationId: string) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  const permissions = await getUserPermissions(session.user.id, organizationId)
  return {
    organizationId,
    userId: session.user.id,
    sessionId: session.session.id,
    role: (session.user as { role?: string }).role ?? 'MEMBER',
    permissions,
  }
}

import { withTenantContext } from '@stuvin/db'

export async function GET(_req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_offerings_enabled')
    const ctx = await buildCtx(webCtx.organizationId)

    const url = new URL(_req.url)
    const status = url.searchParams.get('status') || 'ACTIVE'
    const search = url.searchParams.get('search')?.trim().toLowerCase() || ''
    const type = url.searchParams.get('type') || 'ALL'

    const service = createOfferingService(webCtx.organizationId)
    const allOfferings = await service.getOfferings(ctx, true)

    // Calculate active entitlement counts per offering
    const activeCountsMap = await withTenantContext(webCtx.organizationId, async (tx) => {
      const grouped = await tx.entitlement.groupBy({
        by: ['offeringId'],
        where: {
          organizationId: webCtx.organizationId,
          status: 'ACTIVE',
        },
        _count: { id: true },
      })
      const map: Record<string, number> = {}
      for (const item of grouped) {
        if (item.offeringId) {
          map[item.offeringId] = item._count.id
        }
      }
      return map
    })

    const offeringsWithCounts = allOfferings.map((o) => ({
      ...o,
      activeHoldersCount: activeCountsMap[o.id] ?? 0,
      activeMembersCount: activeCountsMap[o.id] ?? 0,
    }))

    // Calculate tab counts
    const counts = {
      active: offeringsWithCounts.filter((o) => o.status === 'ACTIVE').length,
      draft: offeringsWithCounts.filter((o) => o.status === 'DRAFT').length,
      inactive: offeringsWithCounts.filter((o) => o.status === 'ARCHIVED').length,
      all: offeringsWithCounts.length,
    }

    let filtered = offeringsWithCounts

    // Status filter
    if (status === 'ACTIVE') {
      filtered = filtered.filter((o) => o.status === 'ACTIVE')
    } else if (status === 'DRAFT') {
      filtered = filtered.filter((o) => o.status === 'DRAFT')
    } else if (status === 'INACTIVE' || status === 'ARCHIVED') {
      filtered = filtered.filter((o) => o.status === 'ARCHIVED')
    }

    // Type filter
    if (type && type !== 'ALL') {
      if (type === 'SUBSCRIPTIONS') {
        filtered = filtered.filter((o) => ['MEMBERSHIP', 'FAMILY_MEMBERSHIP', 'CORPORATE_MEMBERSHIP', 'GIFT_MEMBERSHIP'].includes(o.type))
      } else if (type === 'PACKAGES') {
        filtered = filtered.filter((o) => o.type === 'CREDIT_PACK')
      } else if (type === 'ON_DEMAND') {
        filtered = filtered.filter((o) => o.type === 'BUNDLE_PACKAGE')
      } else {
        filtered = filtered.filter((o) => o.type === type)
      }
    }

    // Search filter
    if (search) {
      filtered = filtered.filter(
        (o) =>
          o.name.toLowerCase().includes(search) ||
          (o.description && o.description.toLowerCase().includes(search)) ||
          (o.tags && Array.isArray(o.tags) && o.tags.some((t: string) => t.toLowerCase().includes(search)))
      )
    }

    // Sort order
    filtered.sort((a, b) => {
      if ((a.sortOrder ?? 0) !== (b.sortOrder ?? 0)) {
        return (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    })

    return Response.json({
      data: filtered,
      offerings: filtered,
      counts,
      total: filtered.length,
    })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_offerings_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    requireOfferingWriteScope(req, ctx)

    const body: unknown = await req.json()
    const createdOffering = await new OfferingCatalogService().create(ctx, body)

    return Response.json({ data: createdOffering }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
