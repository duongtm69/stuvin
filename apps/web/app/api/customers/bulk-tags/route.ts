/**
 * POST /api/customers/bulk-tags
 * 
 * Gán hoặc Gỡ Tag hàng loạt cho danh sách khách hàng.
 * Kiểm tra phân quyền và đảm bảo cô lập Tenant chặt chẽ (Tenant Isolation Invariant).
 */

import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, getUserPermissions, auth } from '@stuvin/auth'
import { CustomerTagService } from '@stuvin/customer'

const bulkTagSchema = z.object({
  customerIds: z.array(z.string().min(1)).min(1, 'Vui lòng chọn ít nhất 1 khách hàng'),
  tags: z.array(z.string().min(1)).min(1, 'Vui lòng chọn ít nhất 1 nhãn'),
  action: z.enum(['ASSIGN', 'REMOVE']),
})

export async function POST(req: NextRequest): Promise<Response> {
  try {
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

    await requirePermission(ctx.userId, ctx.organizationId, 'customer.write')

    const json = await req.json()
    const body = bulkTagSchema.parse(json)

    const result = await CustomerTagService.bulkProcessTags({
      organizationId: ctx.organizationId,
      customerIds: body.customerIds,
      tags: body.tags,
      action: body.action,
      actorUserId: ctx.userId,
    })

    return Response.json({
      success: true,
      data: result,
      message:
        body.action === 'ASSIGN'
          ? `Đã gán nhãn thành công cho ${result.processedCount} khách hàng`
          : `Đã gỡ nhãn thành công cho ${result.processedCount} khách hàng`,
    })
  } catch (err) {
    return handleApiError(err)
  }
}
