import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { auth } from '@stuvin/auth'
import { platformPrisma } from '@stuvin/db'
import { CustomerPlanChangeService, MemberSubscriptionDomainError } from '@stuvin/finance'
import { checkRateLimit, RateLimitUnavailableError } from '@stuvin/redis'
import { handleApiError } from '@/lib/api-response'

const schema = z.object({
  entitlementId: z.string().trim().min(1).max(200),
  targetOfferingId: z.string().trim().min(1).max(200),
  targetPriceId: z.string().trim().min(1).max(200),
  acknowledgedAmount: z.string().regex(/^\d{1,12}(\.\d{1,4})?$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
  quoteHash: z.string().regex(/^[a-f0-9]{64}$/),
  effectiveWhen: z.enum(['PERIOD_END', 'IMMEDIATE']),
}).strict()
const responseHeaders = { 'Cache-Control': 'private, no-store' }
const errorResponse = (error: unknown) => error instanceof RateLimitUnavailableError
  ? Response.json({ error: 'Dịch vụ kiểm soát yêu cầu tạm thời chưa sẵn sàng. Vui lòng thử lại cùng yêu cầu.', code: error.code }, { status: 503, headers: { ...responseHeaders, 'Retry-After': '5' } })
  : error instanceof MemberSubscriptionDomainError
  ? Response.json({ error: error.message, code: error.code }, { status: error.statusCode, headers: responseHeaders })
  : handleApiError(error)

async function tenantOf(entitlementId: string) {
  // Discovery only; the domain service authorizes the owner/guardian under tenant RLS.
  const target = await platformPrisma.entitlement.findFirst({ where: { id: entitlementId, deletedAt: null }, select: { organizationId: true } })
  if (!target) throw new MemberSubscriptionDomainError('Membership not found', 'ENTITLEMENT_NOT_FOUND', 404)
  return target.organizationId
}

export async function GET(req: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const entitlementId = z.string().trim().min(1).max(200).parse(req.nextUrl.searchParams.get('entitlementId'))
    const result = await new CustomerPlanChangeService().options({ organizationId: await tenantOf(entitlementId), userId: session.user.id, entitlementId })
    return Response.json(result, { headers: responseHeaders })
  } catch (error) { return errorResponse(error) }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const reader = req.body?.getReader()
    if (!reader) return Response.json({ error: 'A confirmed plan request is required' }, { status: 400 })
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > 8192) { await reader.cancel(); return Response.json({ error: 'Plan request is too large' }, { status: 413 }) }
        chunks.push(value)
      }
    } finally { reader.releaseLock() }
    let json: unknown
    try { json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))) }
    catch { return Response.json({ error: 'Invalid JSON' }, { status: 400 }) }
    const input = schema.parse(json)
    const businessOperationId = z.string().regex(/^[A-Za-z0-9:_-]{8,160}$/).parse(req.headers.get('idempotency-key'))
    const organizationId = await tenantOf(input.entitlementId)
    if (!await checkRateLimit({ ip: `${organizationId}:${session.user.id}`, endpoint: 'customer-plan-change', limit: 20, windowMs: 60_000, requireRedis: true })) return Response.json({ error: 'Too many requests' }, { status: 429 })
    const result = await new CustomerPlanChangeService().schedule({ ...input, organizationId, userId: session.user.id, businessOperationId })
    return Response.json({
      ...result,
      message: result.status === 'APPLIED' ? 'Thay đổi gói đã có hiệu lực.'
        : result.status === 'CANCELED' ? 'Yêu cầu đổi gói này không còn hiệu lực.'
          : result.status === 'RECONCILIATION_REQUIRED' ? 'Yêu cầu đổi gói cần studio đối soát trước khi tiếp tục.'
          : 'Đã lên lịch đổi gói. Quyền lợi mới chỉ có hiệu lực khi kỳ mới đã thanh toán và đến ngày bắt đầu.',
    }, { status: result.duplicate ? 200 : 202, headers: responseHeaders })
  } catch (error) { return errorResponse(error) }
}
