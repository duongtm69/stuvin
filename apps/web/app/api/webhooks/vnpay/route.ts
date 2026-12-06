/**
 * GET / POST /api/webhooks/vnpay — Production VNPay 2.1.0 IPN Webhook
 *
 * Verifies HMAC-SHA512 vnp_SecureHash (constant-time), validates exact VND amount,
 * settles STUVIN PlatformInvoice idempotently, and responds with official VNPay IPN codes.
 */
import { NextRequest, NextResponse } from 'next/server'
import { platformPrisma, Prisma } from '@stuvin/db'
import { VNPayPlatformGateway } from '@stuvin/finance'
import { resolvePlatformBillingConfig, StudioSubscriptionService } from '@stuvin/organization'

export const dynamic = 'force-dynamic'

async function handleVNPayIpn(params: Record<string, string>): Promise<Response> {
  const billingConfig = await resolvePlatformBillingConfig()
  const hashSecret =
    billingConfig.vnpayConfig?.hashSecret ?? process.env.VNPAY_HASH_SECRET?.trim() ?? ''

  if (!hashSecret) {
    return NextResponse.json({ RspCode: '99', Message: 'VNPay not configured' }, { status: 200 })
  }

  if (!VNPayPlatformGateway.verifySignature(params, hashSecret)) {
    return NextResponse.json({ RspCode: '97', Message: 'Invalid Checksum' }, { status: 200 })
  }

  const txnRef = params.vnp_TxnRef?.trim()
  const vnpAmountRaw = Number(params.vnp_Amount)
  const responseCode = params.vnp_ResponseCode?.trim()
  const transactionStatus = params.vnp_TransactionStatus?.trim()
  const transactionNo = params.vnp_TransactionNo?.trim() || `${txnRef}_${params.vnp_PayDate || Date.now()}`

  if (!txnRef || !Number.isFinite(vnpAmountRaw) || vnpAmountRaw <= 0) {
    return NextResponse.json({ RspCode: '04', Message: 'Invalid Amount' }, { status: 200 })
  }

  const invoice = await platformPrisma.platformInvoice.findFirst({
    where: {
      OR: [{ paymentCode: txnRef }, { id: txnRef }],
      provider: 'VNPAY',
    },
    orderBy: { createdAt: 'desc' },
  })

  if (!invoice) {
    return NextResponse.json({ RspCode: '01', Message: 'Order Not Found' }, { status: 200 })
  }

  const paidVND = Math.round(vnpAmountRaw / 100)
  const expectedVND = Math.round(Number(invoice.amount))
  if (paidVND !== expectedVND) {
    return NextResponse.json({ RspCode: '04', Message: 'Invalid Amount' }, { status: 200 })
  }

  if (invoice.status === 'PAID') {
    return NextResponse.json({ RspCode: '02', Message: 'Order already confirmed' }, { status: 200 })
  }

  if (responseCode !== '00' || (transactionStatus && transactionStatus !== '00')) {
    return NextResponse.json({ RspCode: '00', Message: 'Confirm Success' }, { status: 200 })
  }

  try {
    await StudioSubscriptionService.settlePlatformInvoice({
      invoiceId: invoice.id,
      paidAmount: paidVND,
      currency: 'VND',
      provider: 'VNPAY',
      transactionRef: transactionNo,
      paymentDate: new Date(),
      providerPayload: params as unknown as Prisma.InputJsonValue,
      actorId: 'webhook:VNPAY',
      activationRule: 'EXACT_BALANCE',
    })
    return NextResponse.json({ RspCode: '00', Message: 'Confirm Success' }, { status: 200 })
  } catch (err) {
    console.error('[VNPay IPN Settlement Error]:', err)
    return NextResponse.json({ RspCode: '99', Message: 'Unknown error' }, { status: 200 })
  }
}

export async function GET(request: NextRequest): Promise<Response> {
  const params: Record<string, string> = {}
  request.nextUrl.searchParams.forEach((value, key) => {
    params[key] = value
  })
  return handleVNPayIpn(params)
}

export async function POST(request: NextRequest): Promise<Response> {
  const params: Record<string, string> = {}
  request.nextUrl.searchParams.forEach((value, key) => {
    params[key] = value
  })
  try {
    const contentType = request.headers.get('content-type') || ''
    if (contentType.includes('application/json')) {
      const body = (await request.json()) as Record<string, unknown>
      for (const [k, v] of Object.entries(body)) {
        if (typeof v === 'string' || typeof v === 'number') params[k] = String(v)
      }
    } else if (contentType.includes('application/x-www-form-urlencoded')) {
      const form = await request.formData()
      form.forEach((v, k) => {
        if (typeof v === 'string') params[k] = v
      })
    }
  } catch {
    // Query params already extracted
  }
  return handleVNPayIpn(params)
}
