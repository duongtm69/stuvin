/**
 * GET /api/class-sessions
 *
 * Cross-class session range query for weekly calendar rendering.
 *
 * Query params:
 *   from      ISO datetime (required) — range start, inclusive
 *   to        ISO datetime (required) — range end, inclusive
 *   teacherId filter to sessions taught by teacher (includes override teacher)
 *   status    filter by ClassSession status
 *   locationId filter by locationId from classSchedule
 *
 * Security:
 * - organizationId from TenantContext (middleware) — not from client
 * - Requires class.read permission
 * - No enrollment or finance data in response
 *
 * Response: { data: ClassSessionCalendarItem[] }
 * Sorted by startsAt asc.
 *
 * Performance:
 * - 2-query approach: sessions (with include) + enrollment groupBy
 * - No N+1 regardless of number of classes/sessions
 * - Recommended index: ClassSession(organizationId, startsAt)
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth } from '@stuvin/auth'
import { createClassService } from '@/lib/service-factory'
import { listSessionsByDateRangeSchema } from '@stuvin/class'
import type { ListSessionsByDateRangeInput } from '@stuvin/class'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions: [] as string[],
    }

    // Permission check delegated to ClassService.listSessionsByDateRange
    // which calls policies.requireRead(ctx) → requirePermission internally.

    // Parse + validate query params
    const searchParams = Object.fromEntries(req.nextUrl.searchParams)
    const parseResult = listSessionsByDateRangeSchema.safeParse(searchParams)
    if (!parseResult.success) {
      return Response.json(
        {
          error: 'Invalid query parameters',
          details: parseResult.error.flatten().fieldErrors,
        },
        { status: 400 },
      )
    }

    const input = parseResult.data as ListSessionsByDateRangeInput
    const service = createClassService(ctx.userId, ctx.organizationId)
    const sessions = await service.listSessionsByDateRange(ctx, input)

    return Response.json({ data: sessions })
  } catch (err) {
    return handleApiError(err)
  }
}
