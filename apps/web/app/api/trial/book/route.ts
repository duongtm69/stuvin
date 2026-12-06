/**
 * POST /api/trial/book
 *
 * Đăng ký tập thử (Trial Booking & CRM Conversion)
 * Tạo Lead, Shadow Student, Enrollment không trừ thẻ, và tự động giao việc Follow-up cho Sales.
 */

import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions, requirePermission } from '@stuvin/auth'
import { createTrialBookingService } from '@/lib/service-factory'
import type { BookTrialPayload } from '@stuvin/marketing'

const bookTrialBodySchema = z.object({
  fullName: z.string().min(2, 'Họ và tên phải từ 2 ký tự trở lên').max(100),
  phoneNumber: z.string().regex(/^(0[3|5|7|8|9])+([0-9]{8})\b/, 'Số điện thoại không hợp lệ (định dạng Việt Nam)'),
  classSessionId: z.string().min(1, 'classSessionId is required'),
  trialSource: z.enum(['ZALO_ADS', 'FACEBOOK_ADS', 'TIKTOK_ADS', 'REFERRAL', 'WALK_IN', 'DIRECT']).optional(),
  note: z.string().max(500).optional(),
})

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })

    // Nếu người dùng đã đăng nhập (Staff/Admin thao tác trên Dashboard) -> Kiểm tra quyền marketing.write
    if (session) {
      await requirePermission(session.user.id, webCtx.organizationId, 'marketing.write')
    }

    const userId = session?.user?.id ?? 'public_lead'
    const permissions = session?.user?.id
      ? await getUserPermissions(session.user.id, webCtx.organizationId)
      : []

    const ctx = {
      organizationId: webCtx.organizationId,
      userId,
      role: (session?.user as { role?: string })?.role ?? 'GUEST',
      permissions,
    }

    const json = await req.json()
    const body = bookTrialBodySchema.parse(json)
    const payload: BookTrialPayload = {
      fullName: body.fullName,
      phoneNumber: body.phoneNumber,
      classSessionId: body.classSessionId,
      ...(body.trialSource ? { trialSource: body.trialSource } : {}),
      ...(body.note ? { note: body.note } : {}),
    }

    const service = createTrialBookingService(webCtx.organizationId)
    const result = await service.bookTrialClass(ctx, payload)

    return Response.json({ success: true, data: result }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
