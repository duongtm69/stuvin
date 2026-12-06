/**
 * apps/web/app/api/webhooks/inbox/sms/android/route.ts
 *
 * Android SMS Gateway Inbound Webhook
 * Đơn giản nhất trong 3 providers — xác thực bằng Bearer API Key tĩnh
 *
 * Android app gọi endpoint này khi nhận được SMS reply từ khách
 */

import { NextRequest, NextResponse } from 'next/server'
import { platformPrisma as prisma } from '@stuvin/db'
import { decryptField } from '@stuvin/inbox'
import { processInboundSms } from '@/lib/process-inbound-sms'

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') ?? ''
    const apiKey = authHeader.replace('Bearer ', '').trim()

    if (!apiKey) {
      return NextResponse.json({ error: 'Missing API key' }, { status: 401 })
    }

    const rawBody = await req.json() as {
      id?: string
      message?: string
      phoneNumber?: string
      simNumber?: number
      receivedAt?: string
    }

    const fromNumber = rawBody.phoneNumber ?? ''
    const messageBody = rawBody.message ?? ''
    const messageId = rawBody.id ?? ''

    if (!fromNumber || !messageBody) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }

    // Tìm org theo API key (cần decrypt và so sánh)
    // Hiệu năng: có thể cache hoặc thêm index sau
    const configs = await prisma.orgMessagingConfig.findMany({
      where: { androidGwEnabled: true },
      select: {
        organizationId: true,
        androidGwApiKeyEnc: true,
        androidGwPhoneNumber: true,
      },
    })

    let matchedOrgId: string | null = null
    for (const config of configs) {
      if (!config.androidGwApiKeyEnc) continue
      const decrypted = decryptField(config.androidGwApiKeyEnc)
      if (decrypted === apiKey) {
        matchedOrgId = config.organizationId
        break
      }
    }

    if (!matchedOrgId) {
      return NextResponse.json({ error: 'Invalid API key' }, { status: 401 })
    }

    const matchedConfig = configs.find((c) => c.organizationId === matchedOrgId)
    await processInboundSms({
      organizationId: matchedOrgId,
      fromPhone: fromNumber,
      toPhone: matchedConfig?.androidGwPhoneNumber ?? '',
      body: messageBody,
      providerMessageId: messageId,
      provider: 'ANDROID_GW',
    })

    return NextResponse.json({ received: true })
  } catch (err) {
    console.error('[Android GW Webhook] Error:', err)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
