import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { RoomService } from '@stuvin/location'

import { withTenantContext } from '@stuvin/db'

const createRoomSchema = z.object({
  locationId: z.string().min(1),
  name: z.string().trim().min(1).max(160),
  code: z.string().trim().min(1).max(50).optional(),
  capacity: z.number().int().min(1).max(100000).optional(),
}).strict()

export async function GET(): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    await requirePermission(session.user.id, webCtx.organizationId, 'room.read')

    const rooms = await withTenantContext(webCtx.organizationId, (tx) =>
      tx.room.findMany({
        where: {
          organizationId: webCtx.organizationId,
          deletedAt: null,
        },
        include: {
          location: {
            select: { id: true, name: true },
          },
        },
        orderBy: { name: 'asc' },
      }),
    )

    return Response.json({ data: rooms }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    
    await requirePermission(session.user.id, webCtx.organizationId, 'room.manage')
    
    const body = createRoomSchema.parse(await req.json().catch(() => null))
    const room = await RoomService.createRoom(webCtx.organizationId, body.locationId, body)
    
    return Response.json({ data: room }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
