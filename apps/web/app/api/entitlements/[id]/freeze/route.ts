import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createEntitlementService } from '@/lib/service-factory'
import { z } from 'zod'

const FreezeSchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional().nullable(),
  reason: z.string().min(1, 'Lý do bảo lưu là bắt buộc').max(500),
  freezeFee: z.number().optional().nullable(),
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

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await buildCtx(webCtx.organizationId)

    const { id } = await params
    const body = await req.json()
    const parsed = FreezeSchema.parse(body)

    const service = createEntitlementService(webCtx.organizationId)
    const freezePayload: {
      startDate: Date
      endDate: Date | null
      reason: string
      freezeFee?: number | null
    } = {
      startDate: parsed.startDate ? new Date(parsed.startDate) : new Date(),
      endDate: parsed.endDate ? new Date(parsed.endDate) : null,
      reason: parsed.reason,
    }
    if (parsed.freezeFee !== undefined) {
      freezePayload.freezeFee = parsed.freezeFee
    }

    const result = await service.freezeMembership(webCtx.organizationId, id, freezePayload)

    return Response.json(
      {
        success: true,
        freeze: result.freeze,
        entitlement: result.entitlement,
      },
      { status: 200 }
    )
  } catch (err) {
    console.error('API Error in POST /api/entitlements/[id]/freeze:', err)
    return handleApiError(err)
  }
}
