import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth, getUserPermissions } from '@stuvin/auth'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { createAttendanceService } from '@/lib/service-factory'
import { z } from 'zod'

const selfCheckInSchema = z.object({
  qrToken: z.string().min(1),
  idempotencyKey: z.string().optional(),
})

export async function POST(req: NextRequest) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user?.id) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await req.json()
    const input = selfCheckInSchema.parse(body)

    const userPermissions = await getUserPermissions(session.user.id, webCtx.organizationId)
    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'CUSTOMER',
      permissions: userPermissions,
    }

    const service = createAttendanceService(ctx.userId, ctx.organizationId)
    const result = await service.selfCheckIn(ctx, {
      qrToken: input.qrToken,
      idempotencyKey: input.idempotencyKey,
    })

    if (!result.success) {
      const reasonToStatusMap: Record<string, number> = {
        SESSION_NOT_FOUND: 404,
        CROSS_TENANT_REJECTED: 404,
        SESSION_CANCELLED: 400,
        SESSION_COMPLETED: 400,
        SESSION_VERSION_MISMATCH: 400,
        NOT_ENROLLED: 403,
        NO_AUTHORIZED_STUDENT: 403,
        STUDENT_NOT_AUTHORIZED: 403,
        FEATURE_FLAG_DISABLED: 403,
        CHECK_IN_TOO_EARLY: 400,
        CHECK_IN_TOO_LATE: 400,
        QR_TOKEN_INVALID: 400,
        QR_TOKEN_EXPIRED: 400,
        RECORD_LOCKED: 409,
        IDEMPOTENCY_CONFLICT: 409,
      }

      const reasonToMessageMap: Record<string, string> = {
        SESSION_NOT_FOUND: 'Buổi học không tồn tại',
        CROSS_TENANT_REJECTED: 'Buổi học không tồn tại trong studio hiện tại',
        SESSION_CANCELLED: 'Buổi học đã bị hủy, không thể điểm danh',
        SESSION_COMPLETED: 'Buổi học đã kết thúc',
        SESSION_VERSION_MISMATCH: 'Thông tin buổi học đã thay đổi, vui lòng quét lại mã QR mới nhất',
        NOT_ENROLLED: 'Học viên chưa đăng ký hoặc chưa được xếp lớp này',
        NO_AUTHORIZED_STUDENT: 'Tài khoản không liên kết với học viên hợp lệ',
        STUDENT_NOT_AUTHORIZED: 'Tài khoản không được ủy quyền điểm danh cho học viên này',
        FEATURE_FLAG_DISABLED: 'Tính năng quét QR điểm danh chưa được kích hoạt cho studio này',
        CHECK_IN_TOO_EARLY: 'Chưa đến thời gian mở điểm danh (trước giờ học 30 phút)',
        CHECK_IN_TOO_LATE: 'Đã hết thời gian điểm danh cho buổi học này',
        QR_TOKEN_INVALID: 'Mã QR không hợp lệ hoặc đã bị thay đổi',
        QR_TOKEN_EXPIRED: 'Mã QR đã hết hạn, vui lòng quét lại mã mới từ màn hình giáo viên',
        RECORD_LOCKED: 'Bản ghi điểm danh đã được khóa sau khi xử lý tính lương',
        IDEMPOTENCY_CONFLICT: 'Idempotency key đã được sử dụng cho một yêu cầu điểm danh khác',
      }

      const status = reasonToStatusMap[result.reason] ?? 400
      const message = reasonToMessageMap[result.reason] ?? result.reason

      return Response.json(
        {
          error: message,
          code: result.reason,
        },
        { status },
      )
    }

    return Response.json({
      success: true,
      record: result.record,
      statusChanged: result.statusChanged,
    })
  } catch (error) {
    return handleApiError(error)
  }
}
