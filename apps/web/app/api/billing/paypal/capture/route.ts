/**
 * POST /api/billing/paypal/capture — Server-side authoritative capture for PayPal Checkout return.
 *
 * Calls PayPal Orders v2 Capture API directly and settles the tenant's PlatformInvoice
 * ONLY when PayPal confirms capture status === 'COMPLETED'. Never trusts client claims.
 */
import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, requirePermission } from '@stuvin/auth'
import { platformPrisma, Prisma } from '@stuvin/db'
import { PayPalPlatformGateway } from '@stuvin/finance'
import { resolvePlatformBillingConfig, StudioSubscriptionService } from '@stuvin/organization'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    await requirePermission(session.user.id, tenantCtx.organizationId, 'org.settings.write')

    const body = (await request.json().catch(() => ({}))) as { orderId?: string; invoiceId?: string }
    const orderId = body.orderId?.trim()
    const invoiceId = body.invoiceId?.trim()
    if (!orderId || !invoiceId) {
      return NextResponse.json({ error: 'orderId and invoiceId are required' }, { status: 400 })
    }

    const billingConfig = await resolvePlatformBillingConfig()
    if (!billingConfig.paypalReady || !billingConfig.paypalConfig) {
      return NextResponse.json({ error: 'PayPal gateway is not configured' }, { status: 503 })
    }

    // Ensure invoice belongs strictly to this tenant
    const invoice = await platformPrisma.platformInvoice.findFirst({
      where: { id: invoiceId, organizationId: tenantCtx.organizationId },
    })
    if (!invoice) {
      return NextResponse.json({ error: 'Invoice not found' }, { status: 404 })
    }
    if (invoice.status === 'PAID') {
      return NextResponse.json({ success: true, alreadySettled: true })
    }

    const captured = await PayPalPlatformGateway.captureOrder(billingConfig.paypalConfig, orderId)
    if (captured.status !== 'COMPLETED' || !captured.captureId || !captured.amount || !captured.currency) {
      return NextResponse.json(
        { error: `PayPal payment not completed (status: ${captured.status || 'UNKNOWN'})` },
        { status: 409 },
      )
    }

    // Bind captured order to this exact invoice via custom_id
    if (captured.customId && captured.customId !== invoice.id) {
      return NextResponse.json({ error: 'PayPal order does not match invoice' }, { status: 409 })
    }

    const settled = await StudioSubscriptionService.settlePlatformInvoice({
      invoiceId: invoice.id,
      paidAmount: captured.amount,
      currency: captured.currency,
      provider: 'PAYPAL',
      transactionRef: captured.captureId,
      paymentDate: new Date(),
      providerPayload: captured.raw as unknown as Prisma.InputJsonValue,
      actorId: `paypal-capture:${session.user.id}`,
    })

    return NextResponse.json({
      success: true,
      settlementResult: settled.settlementResult,
      planTier: settled.effectivePlanTier,
    })
  } catch (err) {
    console.error('[PayPal Capture Error]:', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to capture PayPal order' },
      { status: 500 },
    )
  }
}
