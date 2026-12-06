import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError, stripUndefined } from '@/lib/api-response'
import { requirePermission, auth } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { revalidateTag } from 'next/cache'
import { createClassService } from '@/lib/service-factory'
import { updateClassSessionSchema } from '@stuvin/class'
import type { UpdateClassSessionInput } from '@stuvin/class'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; sessionId: string }> }
): Promise<Response> {
  try {
    const { sessionId } = await params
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
    
    const classSession = await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = createClassService(ctx.userId, ctx.organizationId, tx)
      return service.getSession(ctx, sessionId)
    })
    
    return Response.json({ data: classSession })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; sessionId: string }> }
): Promise<Response> {
  try {
    const { sessionId } = await params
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
    const parsed = updateClassSessionSchema.parse(json)
    const input = stripUndefined(parsed) as UpdateClassSessionInput
    
    const classSession = await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = createClassService(ctx.userId, ctx.organizationId, tx)
      return service.updateSession(ctx, sessionId, input)
    })
    
    try {
      revalidateTag('public-schedule', { expire: 0 })
    } catch {
      // Ignored in non-edge/test runtimes
    }

    return Response.json({ data: classSession })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; sessionId: string }> }
): Promise<Response> {
  try {
    const { sessionId } = await params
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
    
    const result = await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = createClassService(ctx.userId, ctx.organizationId, tx)
      return service.cancelSession(ctx, sessionId)
    })
    
    try {
      revalidateTag('public-schedule', { expire: 0 })
    } catch {
      // Ignored in non-edge/test runtimes
    }

    return Response.json({ data: result }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
