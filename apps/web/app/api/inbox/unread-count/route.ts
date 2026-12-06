import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const conversations = await withTenantContext(webCtx.organizationId, async (tx) => {
      return tx.inboxConversation.findMany({
        where: {
          organizationId: webCtx.organizationId,
          status: 'OPEN',
          deletedAt: null,
        },
        select: {
          id: true,
          latestMessageAt: true,
          readCursors: {
            where: { actorUserId: session.user.id },
            select: { lastReadAt: true },
          },
          messages: {
            orderBy: { receivedAt: 'desc' },
            take: 1,
            select: { direction: true },
          },
        },
      })
    })

    const unreadCount = (conversations || []).filter((conv) => {
      if (!conv.latestMessageAt) return false
      const cursor = conv.readCursors?.[0]
      if (!cursor) return true
      if (conv.latestMessageAt > cursor.lastReadAt) {
        const lastMsg = conv.messages?.[0]
        return lastMsg ? lastMsg.direction === 'INBOUND' : false
      }
      return false
    }).length

    return Response.json({
      success: true,
      unreadCount,
    })
  } catch (err) {
    return handleApiError(err)
  }
}
