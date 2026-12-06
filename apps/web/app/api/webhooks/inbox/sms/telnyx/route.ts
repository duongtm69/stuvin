/**
 * apps/web/app/api/webhooks/inbox/sms/telnyx/route.ts
 *
 * Telnyx Inbound SMS Webhook — Nhận tin nhắn từ khách
 * Signature: Ed25519 trên timestamp và raw body bằng Telnyx public key.
 *
 * Docs: https://developers.telnyx.com/docs/messaging/webhooks
 */

import { NextRequest, NextResponse } from 'next/server'
import { platformPrisma as prisma } from '@stuvin/db'
import { processInboundSms } from '@/lib/process-inbound-sms'
import {
  isTelnyxPublicKey,
  verifyTelnyxWebhookSignature,
} from '@/lib/telnyx-webhook-signature'

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text()

    // 1. Parse body để lấy toNumber (số của Studio) → tìm org
    let payload: Record<string, unknown>
    try {
      const outer = JSON.parse(rawBody) as {
        data?: { payload?: Record<string, unknown> }
      }
      payload = outer.data?.payload ?? {}
    } catch {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
    }

    // Telnyx webhook payload structure:
    // data.payload.to[0].phone_number = số của Studio
    // data.payload.from.phone_number = số người gửi
    // data.payload.text = nội dung

    const toNumbers =
      (payload.to as Array<{ phone_number?: string }> | undefined) ?? []
    const toNumber = toNumbers[0]?.phone_number
    const fromNumber = (payload.from as { phone_number?: string } | undefined)
      ?.phone_number
    const messageText = (payload.text as string | undefined) ?? ''
    const providerMessageId = (payload.id as string | undefined) ?? ''

    if (!toNumber || !fromNumber) {
      return NextResponse.json(
        { error: 'Missing phone numbers' },
        { status: 400 },
      )
    }

    // 2. Tìm org theo số điện thoại Telnyx
    const configs = await prisma.orgMessagingConfig.findMany({
      where: { telnyxPhoneNumber: toNumber, telnyxEnabled: true },
      take: 2,
    })

    if (configs.length > 1) {
      console.error(`[Telnyx Webhook] Ambiguous studio number: ${toNumber}`)
      return NextResponse.json(
        { error: 'Ambiguous studio number' },
        { status: 409 },
      )
    }
    const config = configs[0]

    if (!config) {
      console.warn(`[Telnyx Webhook] No org found for number: ${toNumber}`)
      // Vẫn trả 200 để Telnyx không retry
      return NextResponse.json({ received: true })
    }

    // 3. Xác thực signature (fail-closed)
    if (!isTelnyxPublicKey(config.telnyxWebhookSecret)) {
      console.warn(
        `[Telnyx Webhook] Organization ${config.organizationId} missing valid signing public key`,
      )
      return NextResponse.json(
        { error: 'Missing valid Telnyx public key configuration' },
        { status: 401 },
      )
    }

    const signature = req.headers.get('telnyx-signature-ed25519')
    const timestamp = req.headers.get('telnyx-timestamp')
    if (!signature || !timestamp) {
      return NextResponse.json(
        { error: 'Missing Telnyx signature or timestamp' },
        { status: 401 },
      )
    }
    if (
      !verifyTelnyxWebhookSignature({
        rawBody,
        signature,
        timestamp,
        publicKey: config.telnyxWebhookSecret,
      })
    ) {
      return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
    }

    // 4. Xử lý tin nhắn inbound
    await processInboundSms({
      organizationId: config.organizationId,
      fromPhone: fromNumber,
      toPhone: toNumber,
      body: messageText,
      providerMessageId,
      provider: 'TELNYX',
    })

    return NextResponse.json({ received: true })
  } catch (err) {
    console.error('[Telnyx Webhook] Error:', err)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
