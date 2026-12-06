import { requireOfferingWriteScope } from '@/lib/offering-write-scope'
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { OfferingCatalogService } from '@stuvin/offering'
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

/**
 * POST /api/offerings/:offeringId/prices
 *
 * Creates or replaces the active price for an offering using OCC.
 * Body: { amount, currency?, pricingModel?, effectiveFrom? }
 *
 * Behavior:
 * - If the offering has no active price, this creates the initial price.
 * - The previous range ends when the replacement begins. A scheduled replacement
 *   keeps the current price payable until that boundary.
 * - Historical prices are immutable — they are never edited, only closed.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ offeringId: string }> }
): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_offerings_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    requireOfferingWriteScope(req, ctx)

    const { offeringId } = await params
    const body = await req.json() as unknown

    const service = new OfferingCatalogService()

    const result = await service.replacePrice(ctx, offeringId, body)

    return Response.json({ data: result }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
