/**
 * Detailed customer Inbox thread and read cursor API.
 *
 * A minimal platform lookup finds the tenant boundary for a global
 * conversation ID. The thread, its access check, senders and cursor stay
 * inside the corresponding app-role RLS transaction.
 */
import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { platformPrisma, withTenantContext, type Prisma } from '@stuvin/db'

export const dynamic = 'force-dynamic'

async function canAccessConversation(
  tx: Prisma.TransactionClient,
  userId: string,
  conversation: { id: string; subjectType: string; subjectId: string },
): Promise<boolean> {
  const profiles = await tx.customerProfile.findMany({
    where: { userId, deletedAt: null },
    select: { id: true },
  })
  const profileIds = profiles.map((profile) => profile.id)
  if (conversation.subjectType === 'CUSTOMER' && profileIds.includes(conversation.subjectId)) return true
  if (profileIds.length === 0) return false

  return (await tx.inboxParticipant.findFirst({
    where: {
      conversationId: conversation.id,
      participantType: 'CUSTOMER',
      participantId: { in: profileIds },
      status: 'ACTIVE',
    },
    select: { id: true },
  })) !== null
}

async function locateOrganization(conversationId: string): Promise<string | null> {
  const locator = await platformPrisma.inboxConversation.findUnique({
    where: { id: conversationId },
    select: { organizationId: true },
  })
  return locator?.organizationId ?? null
}

export async function GET(
  _req: NextRequest,
  props: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    void _req
    const { id } = await props.params
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const organizationId = await locateOrganization(id)
    if (!organizationId) return NextResponse.json({ error: 'Không tìm thấy cuộc trò chuyện' }, { status: 404 })

    const result = await withTenantContext(organizationId, async (tx) => {
      const conversation = await tx.inboxConversation.findUnique({
        where: { id, deletedAt: null },
        include: {
          messages: {
            where: {
              redactedAt: null,
              channel: 'IN_APP',
              direction: { in: ['INBOUND', 'OUTBOUND'] },
            },
            orderBy: { sentAt: 'asc' },
            take: 200,
          },
        },
      })
      const isEligible = conversation && (conversation.channel === 'IN_APP' || conversation.messages.length > 0)
      if (!conversation || !isEligible || !(await canAccessConversation(tx, session.user.id, conversation))) return null

      const studio = await tx.organization.findUnique({
        where: { id: organizationId },
        select: { id: true, name: true, slug: true, logo: true },
      })
      const staffSenderIds = Array.from(new Set(
        conversation.messages
          .filter((message) => message.direction === 'OUTBOUND' && message.senderType === 'STAFF' && message.senderId)
          .map((message) => message.senderId as string),
      ))
      const staffProfiles = staffSenderIds.length > 0
        ? await tx.staffProfile.findMany({
            where: { OR: [{ id: { in: staffSenderIds } }, { userId: { in: staffSenderIds } }] },
            select: {
              id: true,
              userId: true,
              fullName: true,
              avatarUrl: true,
              user: { select: { image: true, name: true } },
            },
          })
        : []
      const staffMap = new Map<string, (typeof staffProfiles)[number]>()
      for (const staff of staffProfiles) {
        staffMap.set(staff.id, staff)
        if (staff.userId) staffMap.set(staff.userId, staff)
      }

      const lastMessage = conversation.messages.at(-1)
      if (lastMessage) {
        await tx.inboxReadCursor.upsert({
          where: {
            organizationId_conversationId_actorUserId: {
              organizationId,
              conversationId: conversation.id,
              actorUserId: session.user.id,
            },
          },
          update: { lastReadMessageId: lastMessage.id, lastReadAt: new Date() },
          create: {
            organizationId,
            conversationId: conversation.id,
            actorUserId: session.user.id,
            lastReadMessageId: lastMessage.id,
            lastReadAt: new Date(),
          },
        })
      }

      return {
        conversation: {
          id: conversation.id,
          organizationId: conversation.organizationId,
          status: conversation.status,
          latestMessageAt: conversation.latestMessageAt,
        },
        studio,
        messages: conversation.messages.map((message) => {
          let senderName = 'Khách hàng'
          let senderAvatar: string | null = null
          if (message.direction === 'INBOUND') {
            senderName = session.user.name || 'Bạn'
            senderAvatar = session.user.image || null
          } else if (message.senderType === 'STAFF') {
            const staff = message.senderId ? staffMap.get(message.senderId) : null
            senderName = staff?.fullName || staff?.user?.name || studio?.name || 'Studio Staff'
            senderAvatar = staff?.avatarUrl || staff?.user?.image || studio?.logo || null
          } else if (message.senderType === 'SYSTEM') {
            senderName = 'STUVIN'
            senderAvatar = '/logo-icon.png'
          }
          return {
            id: message.id,
            direction: message.direction,
            senderType: message.senderType,
            senderName,
            senderAvatar,
            body: message.body,
            sentAt: message.sentAt || message.createdAt,
            channel: message.channel,
            isFromCustomer: message.direction === 'INBOUND',
          }
        }),
      }
    })
    if (!result) return NextResponse.json({ error: 'Không tìm thấy cuộc trò chuyện' }, { status: 404 })
    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    console.error('[API /api/customer/inbox/[id] GET Error]:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(
  _req: NextRequest,
  props: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    void _req
    const { id } = await props.params
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const organizationId = await locateOrganization(id)
    if (!organizationId) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const updated = await withTenantContext(organizationId, async (tx) => {
      const conversation = await tx.inboxConversation.findUnique({
        where: { id, deletedAt: null },
        include: {
          messages: {
            where: {
              redactedAt: null,
              channel: 'IN_APP',
              direction: { in: ['INBOUND', 'OUTBOUND'] },
            },
            orderBy: { sentAt: 'desc' },
            take: 1,
            select: { id: true },
          },
        },
      })
      const isEligible = conversation && (conversation.channel === 'IN_APP' || conversation.messages.length > 0)
      if (!conversation || !isEligible || !(await canAccessConversation(tx, session.user.id, conversation))) return false

      const lastMessageId = conversation.messages[0]?.id || 'latest'
      await tx.inboxReadCursor.upsert({
        where: {
          organizationId_conversationId_actorUserId: {
            organizationId,
            conversationId: conversation.id,
            actorUserId: session.user.id,
          },
        },
        update: { lastReadMessageId: lastMessageId, lastReadAt: new Date() },
        create: {
          organizationId,
          conversationId: conversation.id,
          actorUserId: session.user.id,
          lastReadMessageId: lastMessageId,
          lastReadAt: new Date(),
        },
      })
      return true
    })
    if (!updated) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('[API /api/customer/inbox/[id] POST Error]:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
