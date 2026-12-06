/**
 * apps/web/app/api/notifications/route.ts
 *
 * STUVIN P1.5 — Multi-Role Notification Center API
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { discoverNotificationScope, listPersonalNotifications, notificationApiError, requestedNotificationOrganization } from '@/lib/notification-inbox'
import { createPersonalNotification, createNotificationSchema } from '@/lib/notification-create'
import { handleApiError } from '@/lib/api-response'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', notifications: [] }, { status: 401 })
    }

    const scope = await discoverNotificationScope(session.user.id, req)
    const { notifications, unreadCount } = await listPersonalNotifications(scope, 30)

    return Response.json({
      success: true,
      unreadCount,
      notifications: notifications.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        read: !!n.readAt,
        readAt: n.readAt,
        createdAt: n.createdAt,
      })),
    })
  } catch (err) {
    return notificationApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const parsed = createNotificationSchema.safeParse(await req.json().catch(() => null))
    const operationId = req.headers.get('idempotency-key')?.trim()
    if (!parsed.success || !operationId || operationId.length > 160) {
      return Response.json({ error: 'A valid notification and Idempotency-Key header are required' }, { status: 400 })
    }
    const selected = requestedNotificationOrganization(req)
    if (selected && selected !== parsed.data.organizationId) return Response.json({ error: 'Studio selection does not match notification' }, { status: 400 })
    const result = await createPersonalNotification(session.user.id, parsed.data, operationId)
    const { id, type, title, body, createdAt, readAt } = result.notification
    return Response.json({ success: true, created: result.created, notification: { id, type, title, body, createdAt, readAt } }, { status: result.created ? 201 : 200 })
  } catch (err) {
    if (err instanceof Error && 'status' in err) return notificationApiError(err)
    return handleApiError(err)
  }
}
