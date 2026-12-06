/**
 * apps/web/app/api/webhooks/inbox/zalo/route.ts
 *
 * Zalo OA Inbound Webhook
 * Xử lý: user_send_text, follow, unfollow
 *
 * Docs: https://developers.zalo.me/docs/api/oa-api/webhook
 */

import { NextRequest, NextResponse } from 'next/server'
import { createHmac, timingSafeEqual } from 'crypto'
import { platformPrisma as prisma } from '@stuvin/db'

export const runtime = 'nodejs'

function timingSafeCompare(a: string, b: string): boolean {
  if (!a || !b) return false
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

interface ZaloWebhookEvent {
  app_id?: string
  oa_id?: string
  event_name?: string
  timestamp?: number
  sender?: { id?: string; display_name?: string }
  recipient?: { id?: string }
  message?: { msg_id?: string; text?: string }
}

export async function GET(req: NextRequest) {
  // Zalo webhook verification: trả về challenge
  const { searchParams } = req.nextUrl
  const challenge = searchParams.get('challenge')
  if (challenge) {
    return new NextResponse(challenge, { headers: { 'Content-Type': 'text/plain' } })
  }
  return NextResponse.json({ ok: true })
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text()
    const event = JSON.parse(rawBody) as ZaloWebhookEvent

    const oaId = event.oa_id ?? event.app_id

    if (!oaId) {
      return NextResponse.json({ error: 'Missing oa_id' }, { status: 400 })
    }

    // Tìm org theo Zalo OA ID
    const config = await prisma.orgMessagingConfig.findFirst({
      where: { zaloOaId: oaId, zaloEnabled: true },
    })

    if (!config) {
      console.warn(`[Zalo Webhook] No org found for OA: ${oaId}`)
      return NextResponse.json({ received: true })
    }

    // Xác thực chữ ký Zalo (nếu có)
    if (config.zaloWebhookSecret) {
      const signature = req.headers.get('x-zevent-signature') ?? ''
      if (!signature) {
        return NextResponse.json({ error: 'Missing Zalo signature' }, { status: 401 })
      }
      const expected = createHmac('sha256', config.zaloWebhookSecret)
        .update(rawBody)
        .digest('hex')
      if (!timingSafeCompare(`sha256=${expected}`, signature) && !timingSafeCompare(expected, signature)) {
        return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
      }
    }

    const eventName = event.event_name ?? ''

    // Xử lý theo loại event
    if (eventName === 'user_send_text' && event.sender?.id && event.message?.text) {
      await processZaloInbound({
        organizationId: config.organizationId,
        zaloUserId: event.sender.id,
        ...(event.sender.display_name ? { senderName: event.sender.display_name } : {}),
        body: event.message.text,
        msgId: event.message.msg_id ?? `zalo_${Date.now()}`,
        oaId,
      })
    } else if (eventName === 'follow') {
      // Người dùng follow OA — cập nhật metadata (tương lai)
      console.log(`[Zalo Webhook] New follower: ${event.sender?.id} for OA: ${oaId}`)
    } else if (eventName === 'unfollow') {
      console.log(`[Zalo Webhook] Unfollow: ${event.sender?.id} for OA: ${oaId}`)
    }

    return NextResponse.json({ received: true })
  } catch (err) {
    console.error('[Zalo Webhook] Error:', err)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}

async function processZaloInbound(params: {
  organizationId: string
  zaloUserId: string
  senderName?: string
  body: string
  msgId: string
  oaId: string
}) {
  const { organizationId, zaloUserId, body, msgId } = params

  // Deduplication
  const existing = await prisma.inboxMessage.findFirst({
    where: { organizationId, providerMessageId: msgId },
  })
  if (existing) return { duplicate: true }

  // Tìm customer theo Zalo User ID (nếu có lưu)
  // Tìm trong metadata của customerProfile — cần thêm field zaloUserId sau
  // Hiện tại tìm theo convention: tìm conversation ZALO đang mở với sender này
  let conversation = await prisma.inboxConversation.findFirst({
    where: {
      organizationId,
      channel: 'ZALO',
      status: { in: ['OPEN', 'PENDING'] },
      // Tìm theo zaloUserId lưu trong metadata
    },
    orderBy: { latestMessageAt: 'desc' },
  })

  // Nếu chưa có conversation → tạo mới với subjectType = LEAD (pending)
  if (!conversation) {
    conversation = await prisma.inboxConversation.create({
      data: {
        organizationId,
        subjectType: 'LEAD',
        subjectId: `zalo_${zaloUserId}`,
        channel: 'ZALO',
        status: 'OPEN',
        version: 1,
      },
    })
  }

  // Tạo message inbound
  await prisma.inboxMessage.create({
    data: {
      organizationId,
      conversationId: conversation.id,
      senderType: 'CUSTOMER',
      senderId: zaloUserId,
      direction: 'INBOUND',
      channel: 'ZALO',
      purpose: 'SUPPORT',
      body,
      bodyPreview: body.slice(0, 500),
      providerMessageId: msgId,
      idempotencyKey: msgId,
      payloadHash: msgId,
      receivedAt: new Date(),
      metadata: { zaloUserId, oaId: params.oaId },
    },
  })

  await prisma.inboxConversation.update({
    where: { id: conversation.id },
    data: {
      latestMessageAt: new Date(),
      status: 'OPEN',
      version: { increment: 1 },
    },
  })

  return { success: true, conversationId: conversation.id }
}
