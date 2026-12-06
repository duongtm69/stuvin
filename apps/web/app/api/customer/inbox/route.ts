/**
 * Customer Inbox API.
 *
 * A customer can have profiles at several studios. The platform client only
 * discovers those profile-to-studio links; every Inbox operation runs inside
 * the selected studio's transaction-local RLS context.
 */
import crypto from 'node:crypto'
import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { platformPrisma, withTenantContext } from '@stuvin/db'

export const dynamic = 'force-dynamic'

type Studio = { id: string; name: string; slug: string; logo: string | null }

export async function GET(_req: NextRequest): Promise<Response> {
  try {
    void _req
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized', conversations: [], availableStudios: [] }, { status: 401 })
    }

    // An app-role connection cannot discover profiles across studios before a
    // tenant is selected. This is the sole privileged discovery operation.
    const profiles = await platformPrisma.customerProfile.findMany({
      where: { userId: session.user.id, deletedAt: null },
      select: { id: true, organizationId: true },
      orderBy: { organizationId: 'asc' },
    })
    if (profiles.length === 0) {
      return NextResponse.json({ success: true, conversations: [], availableStudios: [] })
    }

    const organizationIds = Array.from(new Set(profiles.map((profile) => profile.organizationId)))
    const studios = await platformPrisma.organization.findMany({
      where: { id: { in: organizationIds }, deletedAt: null },
      select: { id: true, name: true, slug: true, logo: true },
      orderBy: { name: 'asc' },
    }) as Studio[]
    const studioMap = new Map(studios.map((studio) => [studio.id, studio]))

    const groupedConversations = await Promise.all(profiles.map((profile) =>
      withTenantContext(profile.organizationId, async (tx) => {
        const conversations = await tx.inboxConversation.findMany({
          where: {
            deletedAt: null,
            status: { not: 'ARCHIVED' },
            OR: [
              { subjectType: 'CUSTOMER', subjectId: profile.id },
              { participants: { some: { participantType: 'CUSTOMER', participantId: profile.id, status: 'ACTIVE' } } },
            ],
            AND: [{ OR: [
              { channel: 'IN_APP' },
              { messages: { some: { channel: 'IN_APP', redactedAt: null } } },
            ] }],
          },
          include: {
            messages: {
              where: { redactedAt: null, channel: 'IN_APP', direction: { in: ['INBOUND', 'OUTBOUND'] } },
              orderBy: { sentAt: 'desc' },
              take: 1,
              select: {
                id: true, body: true, bodyPreview: true, direction: true,
                senderType: true, sentAt: true, createdAt: true,
              },
            },
            readCursors: { where: { actorUserId: session.user.id }, select: { lastReadAt: true } },
          },
          orderBy: { latestMessageAt: 'desc' },
        })

        return Promise.all(conversations.map(async (conversation) => {
          const lastReadAt = conversation.readCursors[0]?.lastReadAt ?? new Date(0)
          const unreadCount = await tx.inboxMessage.count({
            where: {
              conversationId: conversation.id,
              channel: 'IN_APP',
              direction: 'OUTBOUND',
              redactedAt: null,
              sentAt: { gt: lastReadAt },
            },
          })
          const lastMessage = conversation.messages[0]
          const latestMessageAt = lastMessage?.sentAt || lastMessage?.createdAt || conversation.latestMessageAt || conversation.createdAt
          const studio = studioMap.get(profile.organizationId)
          return {
            id: conversation.id,
            organizationId: conversation.organizationId,
            studioName: studio?.name || 'Studio',
            studioSlug: studio?.slug || '',
            studioLogo: studio?.logo || null,
            status: conversation.status,
            latestMessageAt,
            lastMessage: lastMessage ? {
              id: lastMessage.id,
              body: lastMessage.bodyPreview || lastMessage.body,
              direction: lastMessage.direction,
              senderType: lastMessage.senderType,
              sentAt: lastMessage.sentAt || lastMessage.createdAt,
            } : null,
            unreadCount,
          }
        }))
      }),
    ))
    const conversations = groupedConversations.flat()
    conversations.sort((a, b) => new Date(b.latestMessageAt).getTime() - new Date(a.latestMessageAt).getTime())

    return NextResponse.json({
      success: true,
      conversations,
      availableStudios: studios.map((studio) => ({
        ...studio,
        isEnrolled: true,
        hasExistingConversation: conversations.some((conversation) => conversation.organizationId === studio.id),
      })),
    })
  } catch (error) {
    console.error('[API /api/customer/inbox GET Error]:', error)
    return NextResponse.json({ error: 'Internal server error', conversations: [] }, { status: 500 })
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return NextResponse.json({ error: 'Vui lòng đăng nhập' }, { status: 401 })

    const body = await req.json().catch(() => ({}))
    const messageText = body.message
    if (!messageText || typeof messageText !== 'string' || !messageText.trim()) {
      return NextResponse.json({ error: 'Nội dung tin nhắn không được để trống' }, { status: 400 })
    }

    const requestedConversationId = typeof body.conversationId === 'string' && body.conversationId ? body.conversationId : null
    let organizationId = typeof body.organizationId === 'string' && body.organizationId ? body.organizationId : null
    if (requestedConversationId) {
      // Locate only the tenant boundary. All content and access checks below
      // are executed by the app-role tenant transaction.
      const locator = await platformPrisma.inboxConversation.findFirst({
        where: { id: requestedConversationId, subjectType: 'CUSTOMER', deletedAt: null },
        select: { organizationId: true },
      })
      if (!locator) return NextResponse.json({ error: 'Cuộc trò chuyện không tồn tại' }, { status: 404 })
      if (organizationId && organizationId !== locator.organizationId) {
        return NextResponse.json({ error: 'Studio không khớp với cuộc trò chuyện' }, { status: 400 })
      }
      organizationId = locator.organizationId
    }
    if (!organizationId) {
      const profile = await platformPrisma.customerProfile.findFirst({
        where: { userId: session.user.id, deletedAt: null },
        select: { organizationId: true },
        orderBy: { organizationId: 'asc' },
      })
      organizationId = profile?.organizationId || null
    }
    if (!organizationId) return NextResponse.json({ error: 'Không tìm thấy studio khả dụng' }, { status: 400 })

    const rawContent = messageText.trim()
    const now = new Date()
    const suppliedIdempotencyKey = typeof body.idempotencyKey === 'string' && body.idempotencyKey ? body.idempotencyKey : null
    const outcome = await withTenantContext(organizationId, async (tx) => {
      const customerProfile = await tx.customerProfile.findFirst({
        where: { userId: session.user.id, deletedAt: null },
      })
      if (!customerProfile) return { kind: 'forbidden' as const }

      const requestedConversation = requestedConversationId ? await tx.inboxConversation.findFirst({
        where: { id: requestedConversationId, subjectType: 'CUSTOMER', deletedAt: null },
        include: { messages: { where: { channel: 'IN_APP', redactedAt: null }, take: 1 } },
      }) : null
      if (requestedConversationId && !requestedConversation) return { kind: 'not-found' as const }
      if (requestedConversation && !(requestedConversation.channel === 'IN_APP' || requestedConversation.messages.length > 0)) {
        return { kind: 'not-found' as const }
      }
      if (requestedConversation && requestedConversation.subjectId !== customerProfile.id) {
        return { kind: 'forbidden-conversation' as const }
      }
      if (requestedConversation && ['CLOSED', 'ARCHIVED'].includes(requestedConversation.status)) {
        return { kind: 'closed' as const }
      }

      let conversationId = requestedConversation?.id
      if (!conversationId) {
        const existingConversation = await tx.inboxConversation.findFirst({
          where: {
            subjectType: 'CUSTOMER',
            subjectId: customerProfile.id,
            deletedAt: null,
            status: { not: 'ARCHIVED' },
            AND: [{ OR: [
              { channel: 'IN_APP' },
              { messages: { some: { channel: 'IN_APP', redactedAt: null } } },
            ] }],
          },
        })
        conversationId = existingConversation?.id
      }
      if (!conversationId) {
        const createdConversation = await tx.inboxConversation.create({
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
            conversationId: createdConversation.id,
            participantType: 'CUSTOMER',
            participantId: customerProfile.id,
            role: 'CUSTOMER_PARTICIPANT',
            status: 'ACTIVE',
          },
        })
        await tx.inboxConversationEvent.create({
          data: {
            organizationId,
            conversationId: createdConversation.id,
            type: 'CREATED',
            actorId: session.user.id,
            payload: { channel: 'IN_APP', initiatedBy: 'CUSTOMER' },
          },
        })
        conversationId = createdConversation.id
      }

      const idempotencyKey = suppliedIdempotencyKey || `msg_inbound_${customerProfile.id}_${crypto.randomUUID()}`
      const duplicate = await tx.inboxMessage.findFirst({ where: { idempotencyKey } })
      if (duplicate) return { kind: 'duplicate' as const, conversationId, message: duplicate }

      const payloadHash = crypto.createHash('sha256')
        .update(`${conversationId}:${rawContent}:${idempotencyKey}`)
        .digest('hex')
      const message = await tx.inboxMessage.create({
        data: {
          organizationId,
          conversationId,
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
        where: { id: conversationId },
        data: { latestMessageAt: now, status: 'OPEN', version: { increment: 1 } },
      })
      await tx.inboxConversationEvent.create({
        data: {
          organizationId,
          conversationId,
          type: 'MESSAGE_RECEIVED',
          actorId: session.user.id,
          payload: { messageId: message.id, senderType: 'CUSTOMER' },
        },
      })
      await tx.inboxReadCursor.upsert({
        where: {
          organizationId_conversationId_actorUserId: {
            organizationId,
            conversationId,
            actorUserId: session.user.id,
          },
        },
        update: { lastReadMessageId: message.id, lastReadAt: now },
        create: {
          organizationId,
          conversationId,
          actorUserId: session.user.id,
          lastReadMessageId: message.id,
          lastReadAt: now,
        },
      })
      return { kind: 'created' as const, conversationId, message }
    })

    if (outcome.kind === 'forbidden') {
      return NextResponse.json({ error: 'Tài khoản chưa có hồ sơ khách hàng tại studio này' }, { status: 403 })
    }
    if (outcome.kind === 'forbidden-conversation') {
      return NextResponse.json({ error: 'Cuộc trò chuyện không thuộc hồ sơ khách hàng này' }, { status: 403 })
    }
    if (outcome.kind === 'not-found') return NextResponse.json({ error: 'Cuộc trò chuyện không tồn tại' }, { status: 404 })
    if (outcome.kind === 'closed') return NextResponse.json({ error: 'Cuộc trò chuyện đã đóng' }, { status: 409 })
    if (outcome.kind === 'duplicate') {
      return NextResponse.json({
        success: true,
        isDuplicate: true,
        conversationId: outcome.conversationId,
        message: {
          id: outcome.message.id,
          conversationId: outcome.message.conversationId,
          body: outcome.message.body,
          direction: outcome.message.direction,
          sentAt: outcome.message.sentAt,
        },
      })
    }

    try {
      const { executeAiAutoReply } = await import('@/lib/ai-agent-engine')
      await executeAiAutoReply(organizationId, {
        conversationId: outcome.conversationId,
        incomingMessageId: outcome.message.id,
        incomingMessageText: rawContent,
        ...(session.user.name ? { customerName: session.user.name } : {}),
      })
    } catch (error) {
      console.warn('[AI Support Agent Auto-Reply Warn]:', error)
    }
    return NextResponse.json({
      success: true,
      conversationId: outcome.conversationId,
      message: {
        id: outcome.message.id,
        conversationId: outcome.message.conversationId,
        body: outcome.message.body,
        direction: outcome.message.direction,
        sentAt: outcome.message.sentAt,
      },
    }, { status: 201 })
  } catch (error) {
    console.error('[API /api/customer/inbox POST Error]:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
