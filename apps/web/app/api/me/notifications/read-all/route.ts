import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'

export async function POST(_req: NextRequest) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    await requirePermission(session.user.id, webCtx.organizationId, 'notification.read')
    await withTenantContext(webCtx.organizationId, tx => tx.notification.updateMany({
      where: {
        organizationId: webCtx.organizationId,
        recipientUserId: session.user.id,
        deletedAt: null,
        readAt: null,
      },
      data: {
        readAt: new Date(),
      },
    }))

    return Response.json({ success: true }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
