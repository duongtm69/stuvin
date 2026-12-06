import { NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const tenant = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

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
      if (!staff) return { staffLinked: false, tasks: [] }

      const tasks = await tx.staffTask.findMany({
        where: {
          organizationId: tenant.organizationId,
          deletedAt: null,
          status: { not: 'CANCELED' },
          OR: [{ assigneeId: staff.id }, { assigneeId: null }],
        },
        select: { id: true, title: true, description: true, dueDate: true, status: true, assigneeId: true },
        orderBy: [{ status: 'asc' }, { dueDate: 'asc' }, { createdAt: 'desc' }],
        take: 100,
      })
      return { staffLinked: true, tasks }
    })

    return NextResponse.json(result)
  } catch (error) {
    return handleApiError(error)
  }
}
