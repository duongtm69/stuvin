import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createPortalAccessService, createPortalBookingService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'

async function buildCtx(organizationId: string) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  const permissions = await getUserPermissions(session.user.id, organizationId)
  return {
    organizationId,
    userId: session.user.id,
    role: (session.user as { role?: string }).role ?? 'MEMBER',
    permissions,
  }
}

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_customer_portal_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const accessService = createPortalAccessService(webCtx.organizationId)
    const bookingService = createPortalBookingService(webCtx.organizationId)

    const url = new URL(req.url)
    let customerProfileId = url.searchParams.get('customerProfileId')

    if (!customerProfileId) {
      const myProfile = await accessService.getMyPortalProfile(ctx)
      customerProfileId = myProfile.customerProfileId
    }

    const data = await bookingService.getMyMembershipsAndCredits(ctx, customerProfileId)
    return Response.json({ data })
  } catch (err) {
    return handleApiError(err)
  }
}
