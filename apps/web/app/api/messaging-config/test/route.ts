/**
 * apps/web/app/api/messaging-config/test/route.ts
 *
 * POST — Gửi tin nhắn test để kiểm tra kết nối provider
 * Body: { provider: 'TELNYX' | 'TWILIO' | 'ANDROID_GW' | 'ZALO', phoneNumber: string }
 */

import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { prisma } from '@stuvin/db'
import {
  decryptField,
  TelnyxSmsProvider,
  TwilioSmsProvider,
  AndroidGatewayProvider,
  ZaloOaProvider,
  type InboxDeliveryResult,
} from '@stuvin/inbox'
import { requireTenant } from '@/lib/tenant'
import { auth, requirePermission } from '@stuvin/auth'
import { handleApiError } from '@/lib/api-response'

export const runtime = 'nodejs'

const TEST_MESSAGE = 'Đây là tin nhắn kiểm tra kết nối từ STUVIN Studio. Vui lòng bỏ qua.'

export async function POST(req: NextRequest) {
  try {
    const { organizationId } = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    await requirePermission(session.user.id, organizationId, 'org.settings.write')

    const body = (await req.json()) as {
      provider: 'TELNYX' | 'TWILIO' | 'ANDROID_GW' | 'ZALO'
      phoneNumber: string
    }

    if (!body.provider || !body.phoneNumber) {
      return NextResponse.json({ error: 'Missing provider or phoneNumber' }, { status: 400 })
    }

    const config = await prisma.orgMessagingConfig.findUnique({
      where: { organizationId },
    })

    if (!config) {
      return NextResponse.json({ error: 'Messaging not configured' }, { status: 404 })
    }

    let result: InboxDeliveryResult

    const testInput = {
      deliveryId: `test_${Date.now()}`,
      idempotencyKey: `test_${Date.now()}`,
      recipientId: 'test-recipient',
      recipientPhone: body.phoneNumber,
      body: TEST_MESSAGE,
      organizationId,
      conversationId: 'test-conversation',
      messageId: `test_msg_${Date.now()}`,
    }

    switch (body.provider) {
      case 'TELNYX': {
        if (!config.telnyxApiKeyEnc || !config.telnyxPhoneNumber) {
          return NextResponse.json({ error: 'Telnyx not configured' }, { status: 400 })
        }
        const apiKey = decryptField(config.telnyxApiKeyEnc)
        const provider = new TelnyxSmsProvider(apiKey, config.telnyxPhoneNumber)
        result = await provider.sendSms(testInput)
        break
      }

      case 'TWILIO': {
        if (!config.twilioAccountSid || !config.twilioAuthTokenEnc || !config.twilioPhoneNumber) {
          return NextResponse.json({ error: 'Twilio not configured' }, { status: 400 })
        }
        const authToken = decryptField(config.twilioAuthTokenEnc)
        const provider = new TwilioSmsProvider(
          config.twilioAccountSid,
          authToken,
          config.twilioPhoneNumber,
        )
        result = await provider.sendSms(testInput)
        break
      }

      case 'ANDROID_GW': {
        if (!config.androidGwUrl || !config.androidGwApiKeyEnc) {
          return NextResponse.json({ error: 'Android Gateway not configured' }, { status: 400 })
        }
        const apiKey = decryptField(config.androidGwApiKeyEnc)
        const provider = new AndroidGatewayProvider(config.androidGwUrl, apiKey)
        result = await provider.sendSms(testInput)
        break
      }

      case 'ZALO': {
        if (!config.zaloOaId || !config.zaloAccessTokenEnc) {
          return NextResponse.json({ error: 'Zalo OA not configured' }, { status: 400 })
        }
        const accessToken = decryptField(config.zaloAccessTokenEnc)
        const provider = new ZaloOaProvider()
        result = await provider.sendZaloMessage({
          ...testInput,
          oaId: config.zaloOaId,
          accessToken,
        })
        break
      }

      default:
        return NextResponse.json({ error: 'Unknown provider' }, { status: 400 })
    }

    return NextResponse.json({
      success: result.success,
      provider: result.provider,
      ...(result.providerMessageId ? { providerMessageId: result.providerMessageId } : {}),
      ...(result.errorCode ? { errorCode: result.errorCode } : {}),
      ...(result.errorCategory ? { errorCategory: result.errorCategory } : {}),
      testedAt: new Date().toISOString(),
    })
  } catch (err) {
    return handleApiError(err)
  }
}
