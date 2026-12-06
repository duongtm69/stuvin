import type { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { prisma } from '@stuvin/db'
import {
  TuitionRefundObligationError,
  TuitionRefundObligationService,
  assertTuitionObligationScope,
  readTuitionObligationExpectedHeaders,
  type TuitionObligationScope,
} from '@stuvin/finance'
import { requireTenant } from '@/lib/tenant'
import { hasSameRequestOrigin } from '@/lib/request-origin'

export const tuitionRefundObligationService = new TuitionRefundObligationService(prisma)

export function tuitionObligationJson(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}

export function tuitionObligationErrorResponse(error: unknown) {
  const controlled = error instanceof TuitionRefundObligationError
  const status = controlled ? error.status : 503
  return tuitionObligationJson(
    {
      code: controlled ? error.code : 'TUITION_OBLIGATION_UNAVAILABLE',
      error:
        status >= 500
          ? 'Chưa xác nhận được kết quả xử lý nghĩa vụ học phí STUVIN. Vui lòng kiểm tra yêu cầu gốc đã lưu.'
          : controlled
            ? error.message
            : 'Không thể thực hiện xử lý nghĩa vụ học phí STUVIN trong phạm vi hoặc trạng thái hiện tại.',
    },
    status,
  )
}

export async function tuitionObligationSessionScope(): Promise<TuitionObligationScope> {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user.id || !session.session.id) {
    throw new TuitionRefundObligationError('TUITION_OBLIGATION_SESSION_UNAVAILABLE', 401)
  }
  const tenant = await requireTenant()
  return {
    organizationId: tenant.organizationId,
    actorId: session.user.id,
    sessionId: session.session.id,
  }
}

export async function tuitionObligationAuthority(request: NextRequest): Promise<TuitionObligationScope> {
  const authority = await tuitionObligationSessionScope()
  try {
    assertTuitionObligationScope(authority, readTuitionObligationExpectedHeaders(request.headers))
  } catch {
    throw new TuitionRefundObligationError('TUITION_OBLIGATION_CONTEXT_CHANGED', 409)
  }
  return authority
}

export function tuitionObligationRequest(request: NextRequest, mutation = false) {
  if (new URL(request.url).search) throw new TuitionRefundObligationError()
  if (mutation && !hasSameRequestOrigin(request)) {
    throw new TuitionRefundObligationError('TUITION_OBLIGATION_ORIGIN_REQUIRED', 403)
  }
}
