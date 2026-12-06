import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, requirePermission } from '@stuvin/auth'
import { type PlatformPaymentProvider } from '@stuvin/db'
import { resolvePlatformBillingConfig, StudioSubscriptionService } from '@stuvin/organization'
import {
  buildPlanCycleKey,
  PayPalPlatformGateway,
  PolarPlatformGateway,
  VNPayPlatformGateway,
} from '@stuvin/finance'
import { handleApiError } from '@/lib/api-response'

export const dynamic = 'force-dynamic'

const VALID_PROVIDERS = new Set<PlatformPaymentProvider>([
  'STRIPE',
  'SEPAY',
  'VIETQR',
  'PAYPAL',
  'POLAR',
  'VNPAY',
  'MANUAL',
])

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
    const {
      planId,
      tier = 'STARTER',
      provider,
      billingCycle = 'MONTHLY',
      autoRenew = true,
      vietqrAccountId,
    } = body

    const preferredProvider: PlatformPaymentProvider | undefined =
      typeof provider === 'string' && VALID_PROVIDERS.has(provider as PlatformPaymentProvider)
        ? (provider as PlatformPaymentProvider)
        : undefined
    const normalizedCycle: 'MONTHLY' | 'YEARLY' =
      billingCycle === 'YEARLY' || billingCycle === 'ANNUAL' ? 'YEARLY' : 'MONTHLY'
    const useSubscriptionAutoRenew = autoRenew !== false

    if (!planId) {
      return NextResponse.json({ error: 'planId is required', code: 'INVALID_REQUEST' }, { status: 400 })
    }

    const result = await StudioSubscriptionService.processTierUpgrade(tenantCtx.organizationId, {
      planId,
      tier,
      billingCycle: normalizedCycle,
      ...(preferredProvider ? { preferredProvider } : {}),
      ...(typeof vietqrAccountId === 'string' && vietqrAccountId.trim()
        ? { vietqrAccountId: vietqrAccountId.trim() }
        : {}),
    })

    if (!result) {
      return NextResponse.json({ error: 'Organization not found', code: 'ORGANIZATION_NOT_FOUND' }, { status: 404 })
    }

    if (result.alreadyActive) {
      return NextResponse.json(
        {
          success: true,
          planTier: result.planTier,
          subscription: result.subscription,
          message: result.message,
        },
        { status: 200 },
      )
    }

    const origin =
      request.headers.get('origin') ||
      `${request.nextUrl.protocol}//${request.nextUrl.host}`

    let checkoutUrl: string | null = null
    let effectiveAutoRenew = false

    // 1. STRIPE (Hosted Checkout: Recurring Subscription or One-time Payment)
    if (result.invoice && result.provider === 'STRIPE') {
      try {
        const { getStripeClient } = await import('@stuvin/finance')
        const stripe = getStripeClient()

        const commonMetadata = {
          invoiceId: result.invoice.id,
          organizationId: tenantCtx.organizationId,
          planTier: result.pendingPlanTier ?? '',
          billingCycle: normalizedCycle,
          paymentCode: result.invoice.paymentCode ?? '',
        }

        const checkoutSessionParams = useSubscriptionAutoRenew
          ? {
              mode: 'subscription' as const,
              managed_payments: { enabled: false },
              ...(session.user.email ? { customer_email: session.user.email } : {}),
              line_items: [
                {
                  price_data: {
                    currency: 'vnd',
                    unit_amount: Math.round(result.invoice.amountVND),
                    recurring: {
                      interval: normalizedCycle === 'YEARLY' ? ('year' as const) : ('month' as const),
                    },
                    product_data: {
                      name: result.invoice.description,
                      tax_code: 'txcd_10103001',
                    },
                  },
                  quantity: 1,
                },
              ],
              metadata: commonMetadata,
              subscription_data: {
                metadata: commonMetadata,
              },
              success_url: `${origin}/billing?checkout=success&invoice=${encodeURIComponent(result.invoice.id)}&mode=subscription`,
              cancel_url: `${origin}/billing?checkout=cancelled&invoice=${encodeURIComponent(result.invoice.id)}`,
            }
          : {
              mode: 'payment' as const,
              managed_payments: { enabled: false },
              ...(session.user.email ? { customer_email: session.user.email } : {}),
              line_items: [
                {
                  price_data: {
                    currency: 'vnd',
                    unit_amount: Math.round(result.invoice.amountVND),
                    product_data: {
                      name: result.invoice.description,
                      tax_code: 'txcd_10103001',
                    },
                  },
                  quantity: 1,
                },
              ],
              metadata: commonMetadata,
              payment_intent_data: {
                metadata: commonMetadata,
              },
              invoice_creation: {
                enabled: true,
                invoice_data: {
                  metadata: {
                    invoiceId: result.invoice.id,
                    organizationId: tenantCtx.organizationId,
                  },
                },
              },
              success_url: `${origin}/billing?checkout=success&invoice=${encodeURIComponent(result.invoice.id)}&mode=payment`,
              cancel_url: `${origin}/billing?checkout=cancelled&invoice=${encodeURIComponent(result.invoice.id)}`,
            }

        const checkoutSession = await stripe.checkout.sessions.create(
          checkoutSessionParams as Parameters<typeof stripe.checkout.sessions.create>[0],
        )
        checkoutUrl = checkoutSession.url
        effectiveAutoRenew = useSubscriptionAutoRenew
      } catch (stripeErr) {
        console.error('[BillingUpgrade] Stripe Checkout session creation failed:', stripeErr)
        return NextResponse.json(
          {
            error: 'Không thể khởi tạo phiên thanh toán Stripe. Vui lòng thử lại hoặc chọn phương thức thanh toán khác.',
            code: 'STRIPE_CHECKOUT_UNAVAILABLE',
          },
          { status: 502 },
        )
      }
    }

    // 2. PAYPAL (Subscriptions API if autoRenew & planId mapped, else Orders v2 Checkout)
    if (result.invoice && result.provider === 'PAYPAL') {
      try {
        const billingConfig = await resolvePlatformBillingConfig()
        const paypalCfg = billingConfig.paypalConfig
        if (!paypalCfg) {
          return NextResponse.json(
            { error: 'Cổng PayPal chưa được cấu hình đầy đủ trên máy chủ.', code: 'PAYPAL_UNAVAILABLE' },
            { status: 503 },
          )
        }
        const planCycleKey = buildPlanCycleKey(result.pendingPlanTier ?? tier, normalizedCycle)
        const mappedPlanId = planCycleKey ? paypalCfg.planIds[planCycleKey] : undefined

        if (useSubscriptionAutoRenew && mappedPlanId) {
          const sub = await PayPalPlatformGateway.createSubscription(paypalCfg, {
            planId: mappedPlanId,
            invoiceId: result.invoice.id,
            subscriberEmail: session.user.email,
            returnUrl: `${origin}/billing?checkout=paypal_sub&invoice=${encodeURIComponent(result.invoice.id)}`,
            cancelUrl: `${origin}/billing?checkout=cancelled&invoice=${encodeURIComponent(result.invoice.id)}`,
          })
          checkoutUrl = sub.approveUrl
          effectiveAutoRenew = true
        } else {
          const order = await PayPalPlatformGateway.createOrder(paypalCfg, {
            invoiceId: result.invoice.id,
            amountUSD: result.invoice.amountUSD,
            description: result.invoice.description,
            returnUrl: `${origin}/billing?checkout=paypal&invoice=${encodeURIComponent(result.invoice.id)}`,
            cancelUrl: `${origin}/billing?checkout=cancelled&invoice=${encodeURIComponent(result.invoice.id)}`,
          })
          checkoutUrl = order.approveUrl
          effectiveAutoRenew = false
        }
      } catch (paypalErr) {
        console.error('[BillingUpgrade] PayPal checkout creation failed:', paypalErr)
        return NextResponse.json(
          {
            error: 'Không thể khởi tạo phiên thanh toán PayPal. Vui lòng kiểm tra cấu hình hoặc chọn cổng khác.',
            code: 'PAYPAL_CHECKOUT_UNAVAILABLE',
          },
          { status: 502 },
        )
      }
    }

    // 3. POLAR.SH (Merchant of Record Hosted Checkout)
    if (result.invoice && result.provider === 'POLAR') {
      try {
        const billingConfig = await resolvePlatformBillingConfig()
        const polarCfg = billingConfig.polarConfig
        const planCycleKey = buildPlanCycleKey(result.pendingPlanTier ?? tier, normalizedCycle)
        const productId = planCycleKey ? polarCfg?.productIds[planCycleKey] : undefined

        if (!polarCfg || !productId) {
          return NextResponse.json(
            {
              error: 'Gói và chu kỳ này chưa được ánh xạ Polar Product ID trên Admin Platform.',
              code: 'POLAR_PRODUCT_NOT_MAPPED',
            },
            { status: 400 },
          )
        }

        const polarSession = await PolarPlatformGateway.createCheckoutSession(polarCfg, {
          productId,
          successUrl: `${origin}/billing?checkout=success&invoice=${encodeURIComponent(result.invoice.id)}&provider=polar`,
          customerEmail: session.user.email,
          externalCustomerId: tenantCtx.organizationId,
          metadata: {
            invoiceId: result.invoice.id,
            organizationId: tenantCtx.organizationId,
            planTier: result.pendingPlanTier ?? '',
            billingCycle: normalizedCycle,
          },
        })
        checkoutUrl = polarSession.checkoutUrl
        effectiveAutoRenew = true
      } catch (polarErr) {
        console.error('[BillingUpgrade] Polar checkout creation failed:', polarErr)
        return NextResponse.json(
          {
            error: 'Không thể khởi tạo phiên thanh toán Polar. Vui lòng kiểm tra cấu hình hoặc chọn cổng khác.',
            code: 'POLAR_CHECKOUT_UNAVAILABLE',
          },
          { status: 502 },
        )
      }
    }

    // 4. VNPAY (2.1.0 HMAC-SHA512 Hosted Payment Redirect)
    if (result.invoice && result.provider === 'VNPAY') {
      try {
        const billingConfig = await resolvePlatformBillingConfig()
        const vnpayCfg = billingConfig.vnpayConfig
        if (!vnpayCfg) {
          return NextResponse.json(
            { error: 'Cổng VNPay chưa được cấu hình đầy đủ trên máy chủ.', code: 'VNPAY_UNAVAILABLE' },
            { status: 503 },
          )
        }
        const forwardedFor = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
        const ipAddr = forwardedFor && /^[0-9a-fA-F:.]+$/.test(forwardedFor) ? forwardedFor : '127.0.0.1'
        checkoutUrl = VNPayPlatformGateway.buildPaymentUrl(vnpayCfg, {
          txnRef: result.invoice.paymentCode ?? result.invoice.id,
          amountVND: result.invoice.amountVND,
          orderInfo: result.invoice.description,
          returnUrl: `${origin}/billing?checkout=vnpay&invoice=${encodeURIComponent(result.invoice.id)}`,
          ipAddress: ipAddr,
        })
        effectiveAutoRenew = false
      } catch (vnpayErr) {
        console.error('[BillingUpgrade] VNPay URL generation failed:', vnpayErr)
        return NextResponse.json(
          {
            error: 'Không thể tạo liên kết thanh toán VNPay. Vui lòng thử lại.',
            code: 'VNPAY_CHECKOUT_UNAVAILABLE',
          },
          { status: 502 },
        )
      }
    }

    // Communicate persisted invoice/subscription facts; pending payment does not activate a tier.
    try {
      const { sendEmailWithDeliveryLog, emailCommandKey } = await import('@/lib/email-delivery-service')
      const { withTenantContext } = await import('@stuvin/db')
      const studio = await withTenantContext(tenantCtx.organizationId, (tx) =>
        tx.organization.findUnique({
          where: { id: tenantCtx.organizationId },
          select: { name: true, locale: true },
        }),
      )
      if (session.user.email && studio) {
        const en = studio.locale.toLowerCase().startsWith('en')
        const invoice = result.invoice
        const pending = Boolean(result.pendingPlanTier)
        const amountLabel =
          invoice?.currency === 'USD'
            ? `$${invoice.amountUSD} USD`
            : `${invoice?.amountVND.toLocaleString(en ? 'en-US' : 'vi-VN') ?? 0} VND`
        const text =
          pending && invoice
            ? [
                en
                  ? `Upgrade request for ${studio.name}. Payment is pending.`
                  : `Yêu cầu nâng cấp cho ${studio.name}. Đang chờ thanh toán.`,
                `${en ? 'Invoice' : 'Hóa đơn'}: ${invoice.id}`,
                `${en ? 'Billing cycle' : 'Chu kỳ'}: ${normalizedCycle === 'YEARLY' ? (en ? 'Annual (-20%)' : 'Hàng năm (-20%)') : en ? 'Monthly' : 'Hàng tháng'}`,
                `${en ? 'Amount' : 'Số tiền'}: ${amountLabel}`,
                result.transferInstructions,
              ]
                .filter(Boolean)
                .join('\n')
            : [
                `${studio.name}: ${result.planTier}`,
                `${en ? 'Status' : 'Trạng thái'}: ${result.subscription.status}`,
                `${result.subscription.currentPeriodStart} — ${result.subscription.currentPeriodEnd}`,
              ].join('\n')
        await sendEmailWithDeliveryLog({
          authority: { kind: 'TENANT', organizationId: tenantCtx.organizationId },
          commandKey: emailCommandKey(
            'platform-plan-request',
            result.subscription.id,
            invoice?.id ?? result.subscription.currentPeriodStart,
          ),
          purpose: 'platform_plan_request',
          recipientEmail: session.user.email,
          subject: pending
            ? en
              ? 'STUVIN — Upgrade payment pending'
              : 'STUVIN — Yêu cầu nâng cấp đang chờ thanh toán'
            : en
              ? 'STUVIN — Subscription updated'
              : 'STUVIN — Cập nhật gói dịch vụ',
          bodyText: text,
        })
      }
    } catch (emailErr) {
      console.warn('[BillingUpgrade] Email pipeline error:', {
        type: emailErr instanceof Error ? emailErr.name : 'UnknownError',
      })
    }

    return NextResponse.json(
      {
        success: true,
        planTier: result.planTier,
        pendingPlanTier: result.pendingPlanTier,
        billingCycle: normalizedCycle,
        autoRenew: effectiveAutoRenew,
        provider: result.provider,
        checkoutUrl,
        subscription: result.subscription,
        invoice: result.invoice,
        qrImageUrl: result.qrImageUrl,
        transferInstructions: result.transferInstructions,
      },
      { status: 200 },
    )
  } catch (err) {
    return handleApiError(err)
  }
}
