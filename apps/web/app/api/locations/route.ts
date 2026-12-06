import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { auth, requirePermission, getEffectiveQuotaLimit } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { LocationService } from '@stuvin/location'
import { handleApiError } from '@/lib/api-response'

const createLocationSchema = z.object({
  name: z.string().trim().min(1).max(160),
  code: z.string().trim().min(1).max(50).optional(),
  address: z.string().trim().max(500).optional(),
  timezone: z.string().trim().min(1).max(100).optional(),
}).strict()

export async function GET() {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    await requirePermission(session.user.id, webCtx.organizationId, 'location.read')
    await requirePermission(session.user.id, webCtx.organizationId, 'room.read')

    const locations = await withTenantContext(webCtx.organizationId, async (tx) => {
      return tx.location.findMany({
        where: {
          organizationId: webCtx.organizationId,
          deletedAt: null,
        },
        include: {
          rooms: {
            where: { organizationId: webCtx.organizationId, deletedAt: null },
            orderBy: { name: 'asc' },
          },
        },
        orderBy: { name: 'asc' },
      })
    })

    return NextResponse.json({ data: locations })
  } catch (error) {
    return handleApiError(error)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    await requirePermission(session.user.id, webCtx.organizationId, 'location.manage')

    const body = createLocationSchema.parse(await req.json().catch(() => null))
    const quotaLimit = await getEffectiveQuotaLimit(webCtx.organizationId, 'locations')
    const location = await LocationService.createLocation(webCtx.organizationId, body, quotaLimit)

    return NextResponse.json({ data: location }, { status: 201 })
  } catch (error) {
    return handleApiError(error)
  }
}
