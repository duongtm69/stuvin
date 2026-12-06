/**
 * POST /api/enrollments/:id/promote
 *
 * Explicit domain command: WAITLISTED → ACTIVE.
 *
 * Security:
 * - organizationId từ TenantContext (middleware, subdomain) — không trust client
 * - enrollmentId validated against tenant via ClassService (tenant-safe 404)
 * - Requires class.write permission
 *
 * Domain side effects (handled inside ClassService):
 * - WaitlistPromotedPayload event
 * - EnrollmentActivatedPayload event (triggers Finance invoice — idempotent via sourceKey)
 *
 * Idempotency:
 * - Duplicate calls fail cleanly: second call sees status = ACTIVE, returns 409
 * - Finance Invoice creation is idempotent via sourceKey constraint
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth } from '@stuvin/auth'
import { createClassService } from '@/lib/service-factory'

type Params = { params: Promise<{ id: string }> }

export async function POST(_req: NextRequest, { params }: Params): Promise<Response> {
  try {
    const { id: enrollmentId } = await params

    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions: [] as string[],
    }

    const service = createClassService(ctx.userId, ctx.organizationId)

    // promoteFromWaitlist validates:
    // - permission class.write (via ClassPolicies.requireWrite)
    // - enrollment exists in this org (cross-tenant safe 404)
    // - enrollment is WAITLISTED (not ACTIVE/CANCELLED/COMPLETED)
    // - capacity available (race-safe via Serializable transaction)
    const promoted = await service.promoteFromWaitlist(ctx, enrollmentId)

    return Response.json({ data: promoted }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
