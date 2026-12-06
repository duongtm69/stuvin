/**
 * PATCH /api/classes/enrollments/[enrollmentId]/cancel
 *
 * Hủy Booking / Lịch học (Cancellation Policy - STUVIN Pattern)
 * Tự động tính toán Early/Late cancellation window, hoàn credit nếu đúng hạn và cập nhật audit.
 */

import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, auth } from '@stuvin/auth'
import { createClassService } from '@/lib/service-factory'

const paramsSchema = z.object({
  enrollmentId: z.string().min(1),
})

const cancelBookingBodySchema = z.object({
  reason: z.string().optional(),
  canceledByRule: z.enum(['STUDENT', 'STUDIO']).default('STUDENT'),
})

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ enrollmentId: string }> },
): Promise<Response> {
  try {
    const rawParams = await params
    const { enrollmentId } = paramsSchema.parse(rawParams)
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions: [] as string[],
    }

    await requirePermission(ctx.userId, ctx.organizationId, 'class.write')

    let reason: string | undefined = undefined
    let canceledByRule: 'STUDIO' | 'STUDENT' = 'STUDENT'
    try {
      const json = await req.json()
      const body = cancelBookingBodySchema.parse(json)
      reason = body.reason
      canceledByRule = body.canceledByRule
    } catch {
      // Body is optional, default values apply
    }

    const options = {
      ...(reason ? { reason } : {}),
      canceledByRule,
    }

    const service = createClassService(ctx.userId, ctx.organizationId)
    const result = await service.cancelBooking(ctx, enrollmentId, options)

    return Response.json({
      success: true,
      data: {
        enrollment: result.enrollment,
        cancellationType: result.cancellationType,
        creditRefunded: result.creditRefunded,
        hoursUntilClass: result.hoursUntilClass,
      },
    })
  } catch (err) {
    return handleApiError(err)
  }
}
