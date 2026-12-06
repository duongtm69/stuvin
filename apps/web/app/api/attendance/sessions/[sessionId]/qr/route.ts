import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth, requirePermission, getUserPermissions } from '@stuvin/auth'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { createAttendanceService } from '@/lib/service-factory'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user?.id) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const userPermissions = await getUserPermissions(session.user.id, webCtx.organizationId)
    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'STAFF',
      permissions: userPermissions,
    }

    await requirePermission(ctx.userId, ctx.organizationId, 'attendance.write')

    const { sessionId } = await params
    const service = createAttendanceService(ctx.userId, ctx.organizationId)

    const qrResult = await service.generateSessionQr(ctx, sessionId, {
      ttlSeconds: 60,
    })

    return Response.json({
      token: qrResult.token,
      expiresAt: qrResult.expiresAt.toISOString(),
      nonce: qrResult.nonce,
    })
  } catch (error) {
    return handleApiError(error)
  }
}
