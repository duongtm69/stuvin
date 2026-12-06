import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { auth } from '@stuvin/auth'
import { setAccountFeedEmailEnabled, setHostEmailPreference } from '@/lib/account-notification-settings'
import { notificationApiError, requestedNotificationOrganization } from '@/lib/notification-inbox'

export const dynamic = 'force-dynamic'
const inputSchema = z.union([
  z.object({ feedNotification: z.boolean() }).strict(),
  z.object({
    organizationId: z.string().trim().min(1).max(200),
    notificationType: z.enum(['MARKETING', 'TRANSACTIONAL', 'FEED_NEW_POST']),
    enabled: z.boolean(),
  }).strict(),
])

export async function PUT(request: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const parsed = inputSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return Response.json({ error: 'Dữ liệu tùy chọn thông báo không hợp lệ' }, { status: 400 })
    if ('feedNotification' in parsed.data) {
      await setAccountFeedEmailEnabled(session.user.id, parsed.data.feedNotification)
    } else {
      const selected = requestedNotificationOrganization(request)
      if (selected && selected !== parsed.data.organizationId) return Response.json({ error: 'Studio selection does not match preference' }, { status: 400 })
      await setHostEmailPreference(session.user.id, parsed.data.organizationId, parsed.data.notificationType, parsed.data.enabled)
    }
    return Response.json({ success: true, message: 'Đã lưu tùy chọn thông báo' })
  } catch (error) { return notificationApiError(error) }
}
