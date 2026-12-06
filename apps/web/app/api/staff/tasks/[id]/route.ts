import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    const tenant = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const body = await request.json()
    if (body.status !== 'TODO' && body.status !== 'DONE') {
      return NextResponse.json({ error: 'Invalid task status' }, { status: 400 })
    }

    const result = await withTenantContext(tenant.organizationId, async (tx) => {
      const staff = await tx.staffProfile.findFirst({
        where: {
          organizationId: tenant.organizationId,
          userId: session.user.id,
          status: 'ACTIVE',
          deletedAt: null,
        },
        select: { id: true },
      })
      if (!staff) return { outcome: 'not_found' as const }

      const existing = await tx.staffTask.findFirst({
        where: {
          id,
          organizationId: tenant.organizationId,
          deletedAt: null,
          status: { not: 'CANCELED' },
          OR: [{ assigneeId: staff.id }, { assigneeId: null }],
        },
        select: { id: true, status: true, assigneeId: true },
      })
      if (!existing) return { outcome: 'not_found' as const }
      if (existing.status === body.status) return { outcome: 'ok' as const, task: existing }

      const changed = await tx.staffTask.updateMany({
        where: {
          id: existing.id,
          organizationId: tenant.organizationId,
          deletedAt: null,
          status: existing.status,
          assigneeId: existing.assigneeId,
        },
        data: { status: body.status },
      })
      if (changed.count !== 1) return { outcome: 'conflict' as const }

      await tx.auditLogBusiness.create({
        data: {
          entity: 'StaffTask',
          entityId: existing.id,
          action: 'task_status_changed',
          actorId: session.user.id,
          organizationId: tenant.organizationId,
          before: { status: existing.status },
          after: { status: body.status },
          metadata: { previousStatus: existing.status, newStatus: body.status },
        },
      })

      return { outcome: 'ok' as const, task: { ...existing, status: body.status } }
    })

    if (result.outcome === 'not_found') return NextResponse.json({ error: 'Task not found' }, { status: 404 })
    if (result.outcome === 'conflict') return NextResponse.json({ error: 'Task changed; reload and retry' }, { status: 409 })
    return NextResponse.json({ task: result.task })
  } catch (error) {
    return handleApiError(error)
  }
}
