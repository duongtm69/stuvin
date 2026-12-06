import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError, stripUndefined } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createPortalBookingService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'

const BookClassSchema = z.object({
  customerProfileId: z.string().min(1, 'customerProfileId is required'),
  participantCustomerProfileId: z.string().optional(),
  studentId: z.string().optional(),
  classScheduleId: z.string().min(1, 'classScheduleId is required'),
  useCredit: z.boolean().optional(),
  idempotencyKey: z.string().optional(),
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
    await requireFeatureFlag(webCtx.organizationId, 'feature_customer_portal_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const service = createPortalBookingService(webCtx.organizationId)

    const body = await req.json()
    const parsed = BookClassSchema.parse(body)

    const enrollment = await service.bookClass(ctx, stripUndefined(parsed) as never)
    return Response.json({ data: enrollment }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
