import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, getUserPermissions, auth } from '@stuvin/auth'
import { createAttendanceService } from '@/lib/service-factory'

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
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

    await requirePermission(ctx.userId, ctx.organizationId, 'attendance.write')

    const { id } = await params
    const service = createAttendanceService(ctx.userId, ctx.organizationId)

    await service.deleteRecord(ctx, id)

    return Response.json({ success: true })
  } catch (err) {
    return handleApiError(err)
  }
}
