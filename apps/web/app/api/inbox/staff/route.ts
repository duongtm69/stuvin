import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { withTenantContext } from '@stuvin/db'
import { InboxPermissionDeniedError } from '@stuvin/inbox'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_inbox_enabled')

    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })

    const permissions = await getUserPermissions(session.user.id, webCtx.organizationId)
    if (!permissions.includes('inbox.read')) {
      throw new InboxPermissionDeniedError('inbox.read')
    }

    const organizationId = webCtx.organizationId

    // Load all active staff profiles in the studio
    const staffProfiles = await withTenantContext(organizationId, async (tx) => {
      return tx.staffProfile.findMany({
        where: {
          organizationId,
          deletedAt: null,
          status: 'ACTIVE',
        },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          avatarUrl: true,
        },
        orderBy: { fullName: 'asc' },
      })
    })

    return Response.json({
      staff: staffProfiles,
    })
  } catch (err) {
    return handleApiError(err)
  }
}
