/**
 * apps/web/app/api/customer/messages/route.ts
 *
 * STUVIN Parity — Two-Way Customer Inbox & Direct Studio Chat Engine
 *
 * Enables real-time two-way communication between customer and studio staff:
 * 1. GET: Fetch conversation and message history with target studio
 * 2. POST: Send an inbound message to the studio (shows up immediately in Studio Inbox)
 */

import crypto from 'node:crypto'
import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { platformPrisma as prisma } from '@stuvin/db'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return NextResponse.json({ error: 'Vui lòng đăng nhập' }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    let organizationId = searchParams.get('organizationId')

    const userCustomerProfiles = await prisma.customerProfile.findMany({
      where: { userId: session.user.id, deletedAt: null },
      select: { organizationId: true },
    })
    const enrolledOrgIds = Array.from(new Set(userCustomerProfiles.map((p) => p.organizationId)))

    if (organizationId && !enrolledOrgIds.includes(organizationId)) {
      return NextResponse.json(
        { error: 'Bạn không có quyền truy cập studio này', code: 'STUDIO_ACCESS_DENIED' },
        { status: 403 },
      )
    }

    if (!organizationId) {
      organizationId = enrolledOrgIds[0] || null
      if (!organizationId) {
        return NextResponse.json({ success: true, messages: [] })
      }
    }

    // Resolve CustomerProfile
    const customerProfile = await prisma.customerProfile.findFirst({
      where: {
        organizationId,
        userId: session.user.id,
        deletedAt: null,
      },
    })

    if (!customerProfile) {
      return NextResponse.json({
        success: true,
        conversation: null,
        messages: [],
      })
    }

    // Resolve Conversation
    const conversation = await prisma.inboxConversation.findFirst({
      where: {
        organizationId,
        subjectType: 'CUSTOMER',
        subjectId: customerProfile.id,
        deletedAt: null,
      },
      include: {
        messages: {
          where: { redactedAt: null },
          orderBy: { createdAt: 'asc' },
          take: 100,
        },
      },
    })

    if (!conversation) {
      return NextResponse.json({
        success: true,
        conversation: null,
        messages: [],
      })
    }

    return NextResponse.json({
      success: true,
      conversation: {
        id: conversation.id,
        status: conversation.status,
        channel: conversation.channel,
        latestMessageAt: conversation.latestMessageAt,
      },
      messages: conversation.messages.map((m) => ({
        id: m.id,
        senderType: m.senderType,
        direction: m.direction,
        body: m.body,
        sentAt: m.sentAt || m.createdAt,
        isFromCustomer: m.direction === 'INBOUND',
      })),
    })
  } catch (error) {
    console.error('[API /api/customer/messages GET Error]:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return NextResponse.json({ error: 'Vui lòng đăng nhập' }, { status: 401 })
    }

    const body = await req.json().catch(() => ({}))
    const {
      organizationId: reqOrgId,
      message: messageText,
      idempotencyKey: clientIdempotencyKey,
      clientMessageId,
    } = body

    if (!messageText || typeof messageText !== 'string' || !messageText.trim()) {
      return NextResponse.json({ error: 'Nội dung tin nhắn không được để trống' }, { status: 400 })
    }

    const userCustomerProfiles = await prisma.customerProfile.findMany({
      where: { userId: session.user.id, deletedAt: null },
      select: { organizationId: true },
    })
    const enrolledOrgIds = Array.from(new Set(userCustomerProfiles.map((p) => p.organizationId)))

    if (reqOrgId && !enrolledOrgIds.includes(reqOrgId)) {
      return NextResponse.json(
        { error: 'Bạn không có quyền truy cập studio này', code: 'STUDIO_ACCESS_DENIED' },
        { status: 403 },
      )
    }

    let organizationId = reqOrgId
    if (!organizationId) {
      organizationId = enrolledOrgIds[0] || null
      if (!organizationId) {
        return NextResponse.json(
          { error: 'Bạn chưa có hồ sơ khách hàng tại studio nào', code: 'NO_ENROLLED_STUDIO' },
          { status: 400 },
        )
      }
    }

    // Resolve or create CustomerProfile
    let customerProfile = await prisma.customerProfile.findFirst({
      where: {
        organizationId,
        userId: session.user.id,
        deletedAt: null,
      },
    })

    if (!customerProfile) {
      customerProfile = await prisma.customerProfile.create({
        data: {
          organizationId,
          userId: session.user.id,
          fullName: session.user.name || 'Khách hàng',
          email: session.user.email || `customer_${session.user.id}@stuvin.local`,
          phone: '0900000000',
          status: 'ACTIVE',
        },
      })
    }

    // Resolve or create Conversation
    let conversation = await prisma.inboxConversation.findFirst({
      where: {
        organizationId,
        subjectType: 'CUSTOMER',
        subjectId: customerProfile.id,
        deletedAt: null,
      },
    })

    if (!conversation) {
      conversation = await prisma.$transaction(async (tx) => {
        const conv = await tx.inboxConversation.create({
          data: {
            organizationId,
            subjectType: 'CUSTOMER',
            subjectId: customerProfile.id,
            channel: 'IN_APP',
            status: 'OPEN',
            version: 1,
          },
        })

        await tx.inboxParticipant.create({
          data: {
            organizationId,
            conversationId: conv.id,
            participantType: 'CUSTOMER',
            participantId: customerProfile.id,
            role: 'CUSTOMER_PARTICIPANT',
            status: 'ACTIVE',
          },
        })

        await tx.inboxConversationEvent.create({
          data: {
            organizationId,
            conversationId: conv.id,
            type: 'CREATED',
            actorId: session.user.id,
            payload: { channel: 'IN_APP', initiatedBy: 'CUSTOMER' },
          },
        })

        return conv
      })
    }

    // Create Inbound Message in Transaction with deterministic deduplication
    const now = new Date()
    const rawContent = messageText.trim()
    const windowBucket = Math.floor(now.getTime() / 15000)
    const fallbackHash = crypto
      .createHash('sha256')
      .update(`${customerProfile.id}:${rawContent}:${windowBucket}`)
      .digest('hex')

    const idempotencyKey =
      (clientIdempotencyKey as string | undefined) ||
      (clientMessageId as string | undefined) ||
      `msg_inbound_${customerProfile.id}_${fallbackHash}`

    const payloadHash = crypto
      .createHash('sha256')
      .update(`${conversation.id}:${rawContent}:${windowBucket}`)
      .digest('hex')

    // Check if message with this idempotencyKey was already created
    const existingMessage = await prisma.inboxMessage.findFirst({
      where: {
        organizationId,
        idempotencyKey,
      },
    })

    if (existingMessage) {
      return NextResponse.json(
        {
          success: true,
          isDuplicate: true,
          message: {
            id: existingMessage.id,
            conversationId: existingMessage.conversationId,
            body: existingMessage.body,
            direction: existingMessage.direction,
            sentAt: existingMessage.sentAt,
          },
        },
        { status: 200 },
      )
    }

    let message
    try {
      message = await prisma.$transaction(async (tx) => {
        const msg = await tx.inboxMessage.create({
          data: {
            organizationId,
            conversationId: conversation.id,
            senderType: 'CUSTOMER',
            senderId: customerProfile.id,
            direction: 'INBOUND',
            channel: 'IN_APP',
            purpose: 'SUPPORT',
            body: rawContent,
            bodyPreview: rawContent.slice(0, 500),
            idempotencyKey,
            payloadHash,
            sentAt: now,
          },
        })

        await tx.inboxConversation.update({
          where: { id: conversation.id },
          data: {
            latestMessageAt: now,
            status: 'OPEN',
            version: { increment: 1 },
          },
        })

        await tx.inboxConversationEvent.create({
          data: {
            organizationId,
            conversationId: conversation.id,
            type: 'MESSAGE_RECEIVED',
            actorId: session.user.id,
            payload: { messageId: msg.id, senderType: 'CUSTOMER' },
          },
        })

        return msg
      })
    } catch (createErr: unknown) {
      const errorWithCode = createErr as { code?: string } | null
      if (errorWithCode?.code === 'P2002') {
        const raceExisting = await prisma.inboxMessage.findFirst({
          where: {
            organizationId,
            idempotencyKey,
          },
        })
        if (raceExisting) {
          return NextResponse.json(
            {
              success: true,
              isDuplicate: true,
              message: {
                id: raceExisting.id,
                conversationId: raceExisting.conversationId,
                body: raceExisting.body,
                direction: raceExisting.direction,
                sentAt: raceExisting.sentAt,
              },
            },
            { status: 200 },
          )
        }
      }
      throw createErr
    }

    return NextResponse.json(
      {
        success: true,
        message: {
          id: message.id,
          conversationId: message.conversationId,
          body: message.body,
          direction: message.direction,
          sentAt: message.sentAt,
        },
      },
      { status: 201 },
    )
  } catch (error) {
    console.error('[API /api/customer/messages POST Error]:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
