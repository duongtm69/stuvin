import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions, requirePermission } from '@stuvin/auth'
import { createNotificationService } from '@/lib/service-factory'
import { withTenantContext } from '@stuvin/db'

export async function GET(req: NextRequest) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    
    const userPermissions = await getUserPermissions(session.user.id, webCtx.organizationId)
    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions: userPermissions,
    }

    await requirePermission(ctx.userId, ctx.organizationId, 'notification.read')

    const unreadOnly = req.nextUrl.searchParams.get('unreadOnly') === 'true'

    const notifications = await withTenantContext(ctx.organizationId, tx =>
      createNotificationService(tx).getMyNotifications(ctx, unreadOnly),
    )

    
    return Response.json({ data: notifications })
  } catch (err) {
    return handleApiError(err)
  }
}
