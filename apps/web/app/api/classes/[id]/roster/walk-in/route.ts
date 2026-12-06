/**
 * POST /api/classes/[id]/roster/walk-in
 *
 * Điểm danh Nhanh cho Khách Walk-in (Sát giờ học tại Studio)
 * Tự động tìm thẻ tập hợp lệ, trừ lượt, tạo Enrollment ATTENDED và AttendanceRecord PRESENT.
 */

import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, getUserPermissions, auth } from '@stuvin/auth'
import { createAttendanceService } from '@/lib/service-factory'
import { withTenantContext } from '@stuvin/db'

const paramsSchema = z.object({
  id: z.string().min(1),
})

const walkInBodySchema = z.object({
  studentId: z.string().optional(),
  customerProfileId: z.string().optional(),
  entitlementId: z.string().optional(),
  notes: z.string().optional(),
}).refine((data) => !!(data.customerProfileId || data.studentId), {
  message: 'customerProfileId or studentId is required',
})

export async function POST(
  req: NextRequest,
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

    await requirePermission(ctx.userId, ctx.organizationId, 'attendance.write')

    const json = await req.json()
    const body = walkInBodySchema.parse(json)
    const options = {
      ...(body.entitlementId ? { entitlementId: body.entitlementId } : {}),
      ...(body.notes ? { notes: body.notes } : {}),
    }

    const participantId = body.customerProfileId || body.studentId!

    // Resolve and validate participant customerProfile under tenant RLS
    const customer = await withTenantContext(ctx.organizationId, async (tx) => {
      return tx.customerProfile.findFirst({
        where: {
          organizationId: ctx.organizationId,
          id: participantId,
        },
        select: { id: true, status: true, deletedAt: true },
      })
    })

    if (!customer) {
      return Response.json(
        { error: 'Hồ sơ khách hàng không tồn tại trong studio.' },
        { status: 400 },
      )
    }

    if (customer.status !== 'ACTIVE' || customer.deletedAt !== null) {
      return Response.json(
        { error: `Hồ sơ khách hàng không ở trạng thái hoạt động (${customer.status}) hoặc đã bị xóa.` },
        { status: 400 },
      )
    }
    const effectiveParticipantId = customer.id

    const service = createAttendanceService(ctx.userId, ctx.organizationId)
    const result = await service.quickWalkInBooking(
      ctx,
      effectiveParticipantId,
      sessionId,
      ctx.userId,
      options,
    )

    return Response.json({
      success: true,
      enrollment: result.enrollment,
      attendanceRecord: result.attendanceRecord,
      remainingCredits: result.remainingCredits,
    })
  } catch (err) {
    return handleApiError(err)
  }
}
