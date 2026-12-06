import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { z } from 'zod'
import {
  discoverNotificationScope, listPersonalNotifications, markPersonalNotificationsRead, notificationApiError,
} from '@/lib/notification-inbox'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const scope = await discoverNotificationScope(session.user.id, req, true)
    return Response.json(await listPersonalNotifications(scope, 100))
  } catch (error) { return notificationApiError(error) }
}

const inputSchema = z.object({
  notificationId: z.string().trim().min(1).max(200).optional(), markAll: z.literal(true).optional(),
}).strict().refine(body => Boolean(body.notificationId) !== (body.markAll === true))
export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const parsed = inputSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return Response.json({ error: 'notificationId or markAll is required' }, { status: 400 })
    const scope = await discoverNotificationScope(session.user.id, req, true)
    return Response.json({ success: true, updated: await markPersonalNotificationsRead(scope, parsed.data.notificationId) })
  } catch (error) { return notificationApiError(error) }
}
