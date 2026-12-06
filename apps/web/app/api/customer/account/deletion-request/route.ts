import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { auth } from '@stuvin/auth'
import { withUserContext } from '@stuvin/db'
import { checkRateLimit, RateLimitUnavailableError } from '@stuvin/redis'
import { handleApiError } from '@/lib/api-response'
import { latestDeletionRequest, privacyReceiptSelect } from '@/lib/native-profile'

export const dynamic = 'force-dynamic'
const input = z.object({ password: z.string().min(1).max(256), reason: z.string().trim().max(1000).optional() }).strict()

export async function POST(request: NextRequest) {
  try {
    const origin = request.headers.get('origin')
    if (origin !== 'stuvin://' && origin !== new URL(request.url).origin) return Response.json({ error: 'Origin not allowed' }, { status: 403 })
    const session = await auth.api.getSession({ headers: request.headers })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    let payload: unknown
    try { payload = await request.json() }
    catch { return Response.json({ error: 'Invalid JSON', code: 'VALIDATION_ERROR' }, { status: 400 }) }
    const body = input.parse(payload)
    if (!await checkRateLimit({ ip: session.user.id, endpoint: '/account/deletion-request', limit: 5, windowMs: 60_000, requireRedis: true })) return Response.json({ error: 'Vui lòng chờ trước khi thử lại.' }, { status: 429, headers: { 'retry-after': '60' } })
    try { await auth.api.verifyPassword({ headers: request.headers, body: { password: body.password } }) }
    catch (error) {
      const body = error && typeof error === 'object' && 'body' in error ? error.body as { code?: string } : undefined
      if (body?.code === 'INVALID_PASSWORD') return Response.json({ error: 'Mật khẩu không hợp lệ.', code: 'INVALID_PASSWORD' }, { status: 400 })
      if (body?.code === 'UNAUTHORIZED') return Response.json({ error: 'Phiên đăng nhập đã hết hạn.' }, { status: 401 })
      throw error
    }
    const result = await withUserContext(session.user.id, async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete-request:${session.user.id}`},0))`
      const user = await tx.user.findFirst({ where: { id: session.user.id, disabledAt: null }, select: { id: true } })
      if (!user) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
      const current = await tx.platformPrivacyRequest.findFirst({ where: { subjectUserId: user.id, organizationId: null, requestType: 'DELETE', status: { in: ['REQUESTED','IDENTITY_VERIFICATION','APPROVED','PROCESSING'] } }, select: privacyReceiptSelect })
      if (current) return { receipt: current, created: false }
      const receipt = await tx.platformPrivacyRequest.create({ data: { requestType: 'DELETE', status: 'REQUESTED', subjectUserId: user.id, requestedBy: user.id, organizationId: null, ...(body.reason ? { reason: body.reason } : {}), metadata: { source: 'CUSTOMER_SELF_SERVICE' } }, select: privacyReceiptSelect })
      return { receipt, created: true }
    })
    return Response.json({ success: true, data: result.receipt }, { status: result.created ? 201 : 200, headers: { 'cache-control': 'private, no-store' } })
  } catch (error) {
    if (error instanceof RateLimitUnavailableError) return Response.json({ error: 'Dịch vụ xác thực tạm thời chưa sẵn sàng. Vui lòng thử lại.', code: error.code }, { status: 503, headers: { 'retry-after': '5' } })
    return handleApiError(error)
  }
}

export async function GET(request: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: request.headers })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const receipt = await withUserContext(session.user.id, async tx => {
      if (!await tx.user.findFirst({ where: { id: session.user.id, disabledAt: null }, select: { id: true } })) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
      return latestDeletionRequest(tx, session.user.id)
    })
    return Response.json({ success: true, data: receipt }, { headers: { 'cache-control': 'private, no-store' } })
  } catch (error) { return handleApiError(error) }
}
