import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { platformPrisma, withTenantContext } from '@stuvin/db'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest): Promise<Response> {
  try {
    void _req
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return NextResponse.json({ success: true, unreadCount: 0 })

    // Cross-studio profile discovery is the sole privileged query. All Inbox
    // records are read in the individual studio's RLS transaction.
    const profiles = await platformPrisma.customerProfile.findMany({
      where: { userId: session.user.id, deletedAt: null },
      select: { id: true, organizationId: true },
    })
    const counts = await Promise.all(profiles.map((profile) =>
      withTenantContext(profile.organizationId, async (tx) => {
        const conversations = await tx.inboxConversation.findMany({
          where: {
            deletedAt: null,
            status: { not: 'ARCHIVED' },
            AND: [{ OR: [
              { channel: 'IN_APP' },
              { messages: { some: { channel: 'IN_APP', redactedAt: null } } },
            ] }],
            OR: [
              { subjectType: 'CUSTOMER', subjectId: profile.id },
              { participants: { some: { participantType: 'CUSTOMER', participantId: profile.id, status: 'ACTIVE' } } },
            ],
          },
          select: {
            readCursors: { where: { actorUserId: session.user.id }, select: { lastReadAt: true } },
            messages: {
              where: { redactedAt: null, channel: 'IN_APP', direction: 'OUTBOUND' },
              orderBy: { sentAt: 'desc' },
              take: 1,
              select: { sentAt: true, createdAt: true },
            },
          },
        })
        return conversations.reduce((count, conversation) => {
          const lastOutbound = conversation.messages[0]
          if (!lastOutbound) return count
          const lastReadAt = conversation.readCursors[0]?.lastReadAt
          const sentAt = lastOutbound.sentAt || lastOutbound.createdAt
          return !lastReadAt || sentAt > lastReadAt ? count + 1 : count
        }, 0)
      }),
    ))
    return NextResponse.json({ success: true, unreadCount: counts.reduce((total, count) => total + count, 0) })
  } catch (error) {
    console.error('[API /api/customer/inbox/unread-count] Error:', error)
    return NextResponse.json({ success: false, unreadCount: 0 }, { status: 500 })
  }
}
