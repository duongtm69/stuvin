import { type NextRequest } from 'next/server'
import { withTenantContext } from '@stuvin/db'
import { getClassInvoiceFulfillmentProjection } from '@stuvin/class'
import { CheckoutStatusConfigurationError, checkoutStatusSigningKey, verifyCheckoutStatus } from '@/lib/public-checkout-status-token'
import { getPublicClassPaymentInstructions } from '@/lib/public-class-payment-instructions'
import { getTenantContext } from '@/lib/tenant'

export const dynamic = 'force-dynamic'
const responseHeaders = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' }
export async function POST(req: NextRequest): Promise<Response> {
  try {
    const body = await req.json().catch(() => null)
    const claims = verifyCheckoutStatus(body?.token, checkoutStatusSigningKey())
    if (!claims || body.organizationId !== claims.organizationId || body.classSessionId !== claims.classSessionId || body.invoiceId !== claims.invoiceId) {
      return Response.json({ error: 'Liên kết kiểm tra không hợp lệ hoặc đã hết hạn', code: 'CHECKOUT_STATUS_UNAVAILABLE' }, { status: 403, headers: responseHeaders })
    }
    const tenant = await getTenantContext()
    if (tenant && tenant.organizationId !== claims.organizationId) return Response.json({ error: 'Liên kết kiểm tra không hợp lệ hoặc đã hết hạn', code: 'CHECKOUT_STATUS_UNAVAILABLE' }, { status: 403, headers: responseHeaders })
    const projection = await withTenantContext(claims.organizationId, async tx => {
      const projection = await getClassInvoiceFulfillmentProjection(tx, claims)
      return projection ? { ...projection, paymentInstructions: await getPublicClassPaymentInstructions(tx, claims.organizationId, projection) } : null
    })
    if (!projection) return Response.json({ error: 'Không tìm thấy đặt lớp', code: 'CHECKOUT_STATUS_UNAVAILABLE' }, { status: 404, headers: responseHeaders })
    return Response.json({ success: true, ...projection }, { headers: responseHeaders })
  } catch (error) {
    if (error instanceof CheckoutStatusConfigurationError) return Response.json({ error: 'Chưa thể kiểm tra đặt lớp' }, { status: 503, headers: responseHeaders })
    console.error('[Public checkout status] Could not read booking status')
    return Response.json({ error: 'Chưa thể kiểm tra đặt lớp' }, { status: 500, headers: responseHeaders })
  }
}
