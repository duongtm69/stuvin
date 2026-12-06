/**
 * apps/web/app/api/webhooks/inbox/sms/twilio/route.ts
 *
 * Twilio Inbound SMS Webhook
 * Signature: X-Twilio-Signature (HMAC-SHA1 của URL + params)
 *
 * Docs: https://www.twilio.com/docs/usage/webhooks/webhooks-security
 */

import { NextRequest, NextResponse } from 'next/server'
import { createHmac, timingSafeEqual } from 'crypto'
import { platformPrisma as prisma } from '@stuvin/db'
import { processInboundSms } from '@/lib/process-inbound-sms'

export const runtime = 'nodejs'

function timingSafeCompare(a: string, b: string): boolean {
  if (!a || !b) return false
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

function verifyTwilioSignature(
  authToken: string,
  twilioSignature: string,
  url: string,
  params: Record<string, string>,
): boolean {
  // Sort params alphabetically, concatenate to URL
  const sortedKeys = Object.keys(params).sort()
  const paramsStr = sortedKeys.map((k) => `${k}${params[k]}`).join('')
  const expected = createHmac('sha1', authToken)
    .update(`${url}${paramsStr}`)
    .digest('base64')
  return timingSafeCompare(expected, twilioSignature)
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text()
    const params = Object.fromEntries(new URLSearchParams(rawBody))

    // Twilio sends form-encoded:
    // MessageSid, From, To, Body, NumMedia...
    const fromNumber = params.From ?? ''
    const toNumber = params.To ?? ''
    const messageBody = params.Body ?? ''
    const messageSid = params.MessageSid ?? ''

    if (!fromNumber || !toNumber) {
      return NextResponse.json({ error: 'Missing phone numbers' }, { status: 400 })
    }

    // Tìm org theo số điện thoại Twilio
    const configs = await prisma.orgMessagingConfig.findMany({
      where: { twilioPhoneNumber: toNumber, twilioEnabled: true },
      take: 2,
    })

    if (configs.length > 1) {
      console.error(`[Twilio Webhook] Ambiguous studio number: ${toNumber}`)
      return NextResponse.json({ error: 'Ambiguous studio number' }, { status: 409 })
    }
    const config = configs[0]

    if (!config) {
      return NextResponse.json({ received: true })
    }

    // Xác thực chữ ký Twilio (fail-closed)
    if (!config.twilioAuthTokenEnc) {
      console.warn(`[Twilio Webhook] Organization ${config.organizationId} missing twilioAuthTokenEnc`)
      return NextResponse.json({ error: 'Missing Twilio webhook auth configuration' }, { status: 401 })
    }

    const { decryptField } = await import('@stuvin/inbox')
    const authToken = decryptField(config.twilioAuthTokenEnc)
    const twilioSignature = req.headers.get('x-twilio-signature') ?? ''
    const fullUrl = req.url

    if (!twilioSignature || !verifyTwilioSignature(authToken, twilioSignature, fullUrl, params)) {
      return NextResponse.json({ error: 'Invalid Twilio signature' }, { status: 401 })
    }

    await processInboundSms({
      organizationId: config.organizationId,
      fromPhone: fromNumber,
      toPhone: toNumber,
      body: messageBody,
      providerMessageId: messageSid,
      provider: 'TWILIO',
    })

    // Twilio cần response TwiML (có thể để trống)
    return new NextResponse(
      '<?xml version="1.0" encoding="UTF-8"?><Response></Response>',
      { headers: { 'Content-Type': 'text/xml' } },
    )
  } catch (err) {
    console.error('[Twilio Webhook] Error:', err)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
