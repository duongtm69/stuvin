/**
 * apps/web/app/api/revenue/intelligence/route.ts
 *
 * STUVIN Studio revenue metrics from tenant payment and membership records.
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth, checkPermission } from '@stuvin/auth'
import { requireTenant } from '@/lib/tenant'
import { getStudioRevenueIntelligence } from '@/lib/revenue-intelligence'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const webCtx = await requireTenant()

    const { searchParams } = new URL(req.url)
    const requestedIds = [searchParams.get('organizationId'), req.headers.get('x-organization-id')]
    if (requestedIds.some((id) => id && id !== webCtx.organizationId)) {
      return Response.json({ error: 'Forbidden' }, { status: 403 })
    }
    const permissions = await Promise.all([
      checkPermission(session.user.id, webCtx.organizationId, 'analytics.read'),
      checkPermission(session.user.id, webCtx.organizationId, 'customer.read'),
    ])
    if (permissions.some((allowed) => !allowed)) {
      return Response.json({ error: 'Forbidden' }, { status: 403 })
    }

    const intelligence = await getStudioRevenueIntelligence(webCtx.organizationId)

    return Response.json({
      success: true,
      organizationId: webCtx.organizationId,
      organizationName: webCtx.name,
      ...intelligence,
    })
  } catch (err) {
    console.error('[API /api/revenue/intelligence] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}
