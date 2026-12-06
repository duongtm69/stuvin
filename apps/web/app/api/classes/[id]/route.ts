import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError, stripUndefined } from '@/lib/api-response'
import { requirePermission, auth, decrementUsage } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { createClassService } from '@/lib/service-factory'
import { updateClassScheduleSchema } from '@stuvin/class'
import type { UpdateClassScheduleInput } from '@stuvin/class'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const { id } = await params
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    
    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions: [] as string[],
    }
    
    await requirePermission(ctx.userId, ctx.organizationId, 'class.read')
    
    const classSchedule = await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = createClassService(ctx.userId, ctx.organizationId, tx)
      return service.getClassSchedule(ctx, id)
    })
    
    return Response.json({ data: classSchedule })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const { id } = await params
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    
    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions: [] as string[],
    }
    
    await requirePermission(ctx.userId, ctx.organizationId, 'class.write')
    
    const json = await req.json()
    const parsed = updateClassScheduleSchema.parse(json)
    const input = stripUndefined(parsed) as UpdateClassScheduleInput
    const classSchedule = await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = createClassService(ctx.userId, ctx.organizationId, tx)
      return service.updateClassSchedule(ctx, id, input)
    })
    
    return Response.json({ data: classSchedule })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const { id } = await params
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    
    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions: [] as string[],
    }
    
    await requirePermission(ctx.userId, ctx.organizationId, 'class.delete')
    
    await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = createClassService(ctx.userId, ctx.organizationId, tx)
      return service.deleteClassSchedule(ctx, id)
    })

    await decrementUsage(webCtx.organizationId, 'classes_per_month')

    return Response.json({ success: true })
  } catch (err) {
    return handleApiError(err)
  }
}
