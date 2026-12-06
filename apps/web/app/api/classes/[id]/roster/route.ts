/**
 * GET /api/classes/[id]/roster
 *
 * Lấy danh sách lớp & điểm danh theo chuẩn STUVIN UX
 * Phân chia thành: Main Roster, Waitlist (FIFO), và Cancelled Audit list.
 */

import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, getUserPermissions, auth } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { createClassService } from '@/lib/service-factory'

const paramsSchema = z.object({
  id: z.string().min(1),
})

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const rawParams = await params
    const { id: sessionId } = paramsSchema.parse(rawParams)
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const permissions = await getUserPermissions(session.user.id, webCtx.organizationId)
    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions,
    }

    await requirePermission(ctx.userId, ctx.organizationId, 'class.read')

    const roster = await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = createClassService(ctx.userId, ctx.organizationId, tx)
      return service.getClassRoster(ctx, sessionId)
    })

    return Response.json({ success: true, data: roster })
  } catch (err) {
    return handleApiError(err)
  }
}
