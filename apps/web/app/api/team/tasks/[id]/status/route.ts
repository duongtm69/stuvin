/**
 * POST /api/team/tasks/[id]/status
 * 
 * Cập nhật trạng thái công việc (Kanban Drag-and-Drop) với OCC và Audit Log.
 */

import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, auth } from '@stuvin/auth'
import { StaffTaskService } from '@stuvin/team'

const paramsSchema = z.object({
  id: z.string().min(1),
})

const bodySchema = z.object({
  status: z.enum(['TODO', 'IN_PROGRESS', 'DONE', 'CANCELED']),
})

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const rawParams = await params
    const { id } = paramsSchema.parse(rawParams)
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    await requirePermission(session.user.id, webCtx.organizationId, 'team.write')

    const json = await req.json()
    const body = bodySchema.parse(json)

    const updated = await StaffTaskService.updateTaskStatus(
      webCtx.organizationId,
      id,
      body.status,
      session.user.id,
    )

    return Response.json({
      success: true,
      data: updated,
      message: 'Đã cập nhật trạng thái công việc thành công',
    })
  } catch (err) {
    return handleApiError(err)
  }
}
