import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { z } from 'zod'
import { discoverNotificationScope, markPersonalNotificationsRead, notificationApiError } from '@/lib/notification-inbox'

const inputSchema = z.object({ notificationId: z.string().trim().min(1).max(200).optional(), markAll: z.boolean().optional() }).strict()
export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const parsed = inputSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success || (parsed.data.notificationId && parsed.data.markAll === true) || parsed.data.markAll === false) {
      return Response.json({ error: 'Invalid notification read request' }, { status: 400 })
    }
    const scope = await discoverNotificationScope(session.user.id, req)
    const updated = await markPersonalNotificationsRead(scope, parsed.data.notificationId)
    return Response.json({ success: true, updated, message: 'Đã đánh dấu đã đọc' })
  } catch (error) { return notificationApiError(error) }
}
