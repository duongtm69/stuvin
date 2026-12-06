import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError, stripUndefined } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createPortalCheckoutService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { hasSameRequestOrigin } from '@/lib/request-origin'
import { PortalDomainError } from '@stuvin/portal'

const ConfirmCheckoutSessionSchema = z.object({
  paymentProvider: z.enum(['SEPAY', 'CASH', 'CARD', 'BANK_TRANSFER', 'GIFT_CARD']).default('SEPAY'),
  providerReference: z.string().optional(),
  idempotencyKey: z.string().optional(),
})

async function buildCtx(organizationId: string) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  const permissions = await getUserPermissions(session.user.id, organizationId)
  return {
    organizationId,
    userId: session.user.id,
    sessionId: session.session.id,
    role: (session.user as { role?: string }).role ?? 'MEMBER',
    permissions,
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    if (!hasSameRequestOrigin(req)) return Response.json({ error: 'Origin không hợp lệ.' }, { status: 403 })
    const { id } = await params
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_customer_portal_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const service = createPortalCheckoutService(webCtx.organizationId)

    const rawBody = await req.text()
    const body = rawBody.trim() ? JSON.parse(rawBody) : {}
    const parsed = ConfirmCheckoutSessionSchema.parse(body)

    const session = await service.confirmCheckoutSession(ctx, {
      sessionId: id,
      ...stripUndefined(parsed),
    } as never)
    return Response.json({ data: session }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    if (err instanceof PortalDomainError) return Response.json({ error: err.message, code: err.code }, { status: err.statusCode, headers: { 'Cache-Control': 'private, no-store' } })
    if (err instanceof SyntaxError) return Response.json({ error: 'Nội dung JSON không hợp lệ.', code: 'INVALID_CHECKOUT_BODY' }, { status: 400 })
    return handleApiError(err)
  }
}
