import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions, requirePermission } from '@stuvin/auth'
import { createCreditService } from '@/lib/service-factory'
import { withTenantContext } from '@stuvin/db'
import { z } from 'zod'

const AdjustSchema = z.object({
  entitlementId: z.string().min(1, 'Mã thẻ tập là bắt buộc'),
  amount: z.number().int().refine((n) => n !== 0, 'Số buổi điều chỉnh phải khác 0'),
  reason: z.string().min(1, 'Lý do điều chỉnh là bắt buộc').max(500),
})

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

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const ctx = await buildCtx(webCtx.organizationId)
    await requirePermission(ctx.userId, webCtx.organizationId, 'membership.write')

    const body = await req.json()
    const parsed = AdjustSchema.parse(body)

    const result = await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = createCreditService(webCtx.organizationId, tx)
      return await service.adjustCredits(webCtx.organizationId, {
        entitlementId: parsed.entitlementId,
        amount: parsed.amount,
        reason: parsed.reason,
      })
    })

    return Response.json(
      {
        success: true,
        ...result,
      },
      { status: 200 }
    )
  } catch (err) {
    console.error('API Error in POST /api/credits/adjust:', err)
    return handleApiError(err)
  }
}
