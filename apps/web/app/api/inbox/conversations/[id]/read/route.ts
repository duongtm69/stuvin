import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createInboxReadCursorService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'
import {
  AdvanceReadCursorSchema,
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

    if (!ctx.permissions.includes('inbox.read')) {
      throw new InboxPermissionDeniedError('inbox.read')
    }

    const body = await req.json().catch(() => ({}))
    const service = createInboxReadCursorService()

    if (body.messageId) {
      const dto = AdvanceReadCursorSchema.parse(body)
      const cursor = await service.advanceReadCursor(ctx, id, dto)
      return Response.json(cursor)
    } else {
      const res = await service.markConversationAsRead(ctx, id)
      return Response.json(res)
    }
  } catch (err) {
    return handleApiError(err)
  }
}

export async function DELETE(
  _req: NextRequest,
  props: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await props.params
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_inbox_enabled')
    const ctx = await buildCtx(webCtx.organizationId)

    if (!ctx.permissions.includes('inbox.read')) {
      throw new InboxPermissionDeniedError('inbox.read')
    }

    const service = createInboxReadCursorService()
    const res = await service.markAsUnread(ctx, id)

    return Response.json(res)
  } catch (err) {
    return handleApiError(err)
  }
}
