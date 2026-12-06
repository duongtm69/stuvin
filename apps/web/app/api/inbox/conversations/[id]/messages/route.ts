import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createInboxMessageService, createInboxReadCursorService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'
import {
  SendMessageSchema,
  InboxPermissionDeniedError,
} from '@stuvin/inbox'

async function buildCtx(organizationId: string) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  const permissions = await getUserPermissions(session.user.id, organizationId)
  return {
    organizationId,
    userId: session.user.id,
    role: (session.user as { role?: string }).role ?? 'MEMBER',
    permissions,
  }
}

export async function POST(
  req: NextRequest,
  props: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await props.params
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_inbox_enabled')
    const ctx = await buildCtx(webCtx.organizationId)

    if (!ctx.permissions.includes('inbox.reply') && !ctx.permissions.includes('inbox.manage')) {
      throw new InboxPermissionDeniedError('inbox.reply')
    }

    const body = await req.json()
    const dto = SendMessageSchema.parse(body)
    const service = createInboxMessageService()
    const message = await service.sendMessage(ctx, id, dto)

    // Advance sender's read cursor
    const cursorService = createInboxReadCursorService()
    await cursorService.advanceReadCursor(ctx, id, { messageId: message.id }).catch(() => {})

    return Response.json(message, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
