/**
 * POST /api/developer/webhooks/deliveries/[id]/replay
 * 
 * Phát lại (Replay) thủ công sự kiện Webhook cho nhà phát triển với chữ ký HMAC-SHA256.
 * Bắt buộc quyền Quản trị viên (developer.manage hoặc team.write) và ghi log kiểm toán.
 */

import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, auth } from '@stuvin/auth'
import { WebhookDeliveryService } from '@stuvin/notification'

const paramsSchema = z.object({
  id: z.string().min(1),
})

const bodySchema = z.object({
  targetUrl: z.string().url(),
  secret: z.string().min(8),
  eventType: z.string().min(1),
  payload: z.record(z.unknown()),
})

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const rawParams = await params
    const { id } = paramsSchema.parse(rawParams)
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    await requirePermission(session.user.id, webCtx.organizationId, 'org.settings.write')

    const json = await req.json()
    const body = bodySchema.parse(json)

    const deliveryPayload = {
      id,
      organizationId: webCtx.organizationId,
      eventId: `evt_${id}`,
      eventType: body.eventType,
      targetUrl: body.targetUrl,
      secret: body.secret,
      payload: body.payload,
    }

    const result = await WebhookDeliveryService.replayDelivery(
      webCtx.organizationId,
      deliveryPayload,
      session.user.id,
    )

    return Response.json({
      success: result.status === 'DELIVERED',
      data: result,
      message:
        result.status === 'DELIVERED'
          ? `Gửi lại Webhook thành công (HTTP ${result.httpStatusCode})`
          : `Gửi lại Webhook thất bại: ${result.errorMessage || 'Lỗi kết nối'}`,
    })
  } catch (err) {
    return handleApiError(err)
  }
}
