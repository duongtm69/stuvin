import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, requirePermission } from '@stuvin/auth'
import { StudioSubscriptionService } from '@stuvin/organization'
import { handleApiError } from '@/lib/api-response'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, tenantCtx.organizationId, 'org.settings.write')

    const body = await request.json()

    // STRICT PCI-DSS INVARIANT: Reject raw card data fail-closed
    if (
      body.cardNumber !== undefined ||
      body.pan !== undefined ||
      body.cvv !== undefined ||
      body.cvc !== undefined ||
      body.securityCode !== undefined
    ) {
      return NextResponse.json(
        {
          error: 'RAW_CARD_DATA_FORBIDDEN',
          message: 'Raw card details must never be sent to server. Use tokenized paymentMethodId.',
        },
        { status: 400 },
      )
    }

    const { paymentMethodId, last4, expMonth, expYear, cardholderName, brand = 'Visa' } = body

    if (!paymentMethodId || typeof paymentMethodId !== 'string' || !paymentMethodId.trim()) {
      return NextResponse.json(
        { error: 'Missing or invalid paymentMethodId', code: 'INVALID_PAYMENT_METHOD_ID' },
        { status: 400 },
      )
    }

    if (!last4 || typeof last4 !== 'string' || last4.trim().length < 4) {
      return NextResponse.json(
        { error: 'Missing or invalid last4 digits', code: 'INVALID_LAST4' },
        { status: 400 },
      )
    }

    if (!expMonth || !expYear) {
      return NextResponse.json(
        { error: 'Missing expiration month or year', code: 'INVALID_EXPIRY' },
        { status: 400 },
      )
    }

    // R3-5: Server-side Stripe payment method ownership verification
    if (process.env.STRIPE_SECRET_KEY && !process.env.STRIPE_SECRET_KEY.includes('placeholder')) {
      try {
        const { StripeCustomerService, getStripeClient } = await import('@stuvin/finance')
        const stripeCustomerService = new StripeCustomerService()
        const customer = await stripeCustomerService.getOrCreatePlatformCustomer({
          organizationId: tenantCtx.organizationId,
          ownerEmail: session.user.email || undefined,
        })
        const stripe = getStripeClient()
        const pm = await stripe.paymentMethods.retrieve(paymentMethodId.trim())
        if (pm.customer && pm.customer !== customer.externalCustomerId) {
          return NextResponse.json(
            {
              error: 'CROSS_TENANT_PAYMENT_METHOD_FORBIDDEN',
              message: 'Payment method belongs to another customer',
            },
            { status: 403 },
          )
        }
        if (!pm.customer) {
          await stripe.paymentMethods.attach(paymentMethodId.trim(), {
            customer: customer.externalCustomerId,
          })
        }
      } catch (err: unknown) {
        if (err && typeof err === 'object' && 'name' in err && err.name === 'CrossTenantStripeResourceError') {
          return NextResponse.json(
            { error: 'CROSS_TENANT_PAYMENT_METHOD_FORBIDDEN', message: (err as Error).message },
            { status: 403 },
          )
        }
        console.warn('[BillingCard] Stripe payment method verification notice:', err)
      }
    }

    const card = await StudioSubscriptionService.saveCardOnFile(tenantCtx.organizationId, {
      paymentMethodId: paymentMethodId.trim(),
      last4: last4.trim().slice(-4),
      expMonth,
      expYear,
      cardholderName: cardholderName ? String(cardholderName).trim() : undefined,
      brand,
    })

    if (!card) {
      return NextResponse.json({ error: 'Organization not found', code: 'ORGANIZATION_NOT_FOUND' }, { status: 404 })
    }

    return NextResponse.json({ success: true, card }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function DELETE(_request: NextRequest): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, tenantCtx.organizationId, 'org.settings.write')

    const removed = await StudioSubscriptionService.removeCardOnFile(tenantCtx.organizationId)

    if (!removed) {
      return NextResponse.json({ error: 'Organization not found', code: 'ORGANIZATION_NOT_FOUND' }, { status: 404 })
    }

    return NextResponse.json({ success: true }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

