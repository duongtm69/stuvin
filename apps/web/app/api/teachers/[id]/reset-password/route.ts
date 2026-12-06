import type { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { auth, requirePermission } from '@stuvin/auth'
import { requireTenant } from '@/lib/tenant'
import { createPasswordResetIssuer } from '@/lib/password-reset-issuer'
import { assertPasswordResetOrigin, canonicalPasswordResetOrigin, passwordResetRequestSource, readPasswordResetRequest, resetRequestFailure, resetRequestJson } from '@/lib/password-reset-request'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    assertPasswordResetOrigin(request)
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return resetRequestJson({ error: 'Unauthorized' }, 401)
    const tenant = await requireTenant()
    if (request.headers.get('x-stuvin-expected-organization-id') !== tenant.organizationId
      || request.headers.get('x-stuvin-expected-user-id') !== session.user.id
      || request.headers.get('x-stuvin-expected-session-id') !== session.session.id) {
      return resetRequestJson({ error: 'Studio hoặc phiên làm việc đã thay đổi. Vui lòng tải lại.', code: 'STUDIO_CONTEXT_CHANGED' }, 409)
    }
    await requirePermission(session.user.id, tenant.organizationId, 'org.members.manage')
    await readPasswordResetRequest(request, z.object({}).strict(), true)
    const { id } = await params
    if (!/^[A-Za-z0-9_-]{1,200}$/.test(id)) return resetRequestJson({ error: 'Giáo viên không hợp lệ.' }, 400)
    const result = await createPasswordResetIssuer(canonicalPasswordResetOrigin()).request({
      kind: 'TEACHER', actorId: session.user.id, sessionId: session.session.id, organizationId: tenant.organizationId, teacherId: id,
    }, passwordResetRequestSource(request))
    if (result.outcome === 'NOT_FOUND') return resetRequestJson({ error: 'Giáo viên chưa liên kết với tài khoản nhân sự còn hiệu lực.', code: 'TEACHER_RESET_ACCOUNT_UNAVAILABLE' }, 404)
    // This acknowledges a durable request or an existing rate-limited request, never delivery.
    return resetRequestJson({ success: true, message: 'Yêu cầu đặt lại mật khẩu đã được tiếp nhận. Vui lòng kiểm tra hộp thư của tài khoản liên kết.' })
  } catch (error) {
    return resetRequestFailure(error)
  }
}
