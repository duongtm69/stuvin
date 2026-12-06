import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { RoomService } from '@stuvin/location'

const updateRoomSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  code: z.string().trim().min(1).max(50).optional(),
  capacity: z.number().int().min(1).max(100000).optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
}).strict().refine((value) => Object.keys(value).length > 0)

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id } = await params
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    
    await requirePermission(session.user.id, webCtx.organizationId, 'room.manage')
    
    const body = updateRoomSchema.parse(await req.json().catch(() => null))
    const room = await RoomService.updateRoom(webCtx.organizationId, id, body)
    
    return Response.json({ data: room })
  } catch (err) {
    return handleApiError(err)
  }
}
