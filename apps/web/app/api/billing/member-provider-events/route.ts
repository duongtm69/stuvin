import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth, requirePermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'

export async function GET(req: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session)
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const ctx = await requireTenant()
    await requirePermission(session.user.id, ctx.organizationId, 'finance.read')
    const cursor = req.nextUrl.searchParams.get('cursor')
    if (cursor && cursor.length > 200)
      return Response.json({ error: 'Invalid cursor' }, { status: 400 })
    const events = await withTenantContext(ctx.organizationId, (tx) =>
      tx.memberProviderWebhookEvent.findMany({
        where: { organizationId: ctx.organizationId },
        orderBy: { id: 'desc' },
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        take: 51,
        select: {
          id: true,
          providerEventId: true,
          eventType: true,
          processingStatus: true,
          outcome: true,
          lastErrorCode: true,
          createdAt: true,
          processedAt: true,
        },
      }),
    )
    return Response.json(
      {
        events: events.slice(0, 50),
        nextCursor: events.length > 50 ? events[49]!.id : null,
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (error) {
    return handleApiError(error)
  }
}
