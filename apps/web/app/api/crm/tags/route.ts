import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { CustomerTagService } from '@stuvin/customer'
import { prisma } from '@stuvin/db'

export async function GET() {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const hasRead = await checkPermission(session.user.id, webCtx.organizationId, 'customer.read')
    if (!hasRead) {
      return NextResponse.json({ error: 'Permission denied: "customer.read" required' }, { status: 403 })
    }

    const tags = await prisma.customerTagDefinition.findMany({
      where: {
        organizationId: webCtx.organizationId,
        status: 'ACTIVE',
        deletedAt: null,
      },
      include: {
        _count: {
          select: { assignments: true },
        },
      },
      orderBy: { name: 'asc' },
    })

    const data = tags.map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      description: t.description,
      count: t._count.assignments,
    }))

    return NextResponse.json({ data })
  } catch (error: unknown) {
    const err = error as { message?: string; status?: number }
    return NextResponse.json(
      { error: err.message || 'Failed to list tags' },
      { status: err.status || 500 }
    )
  }
}

export async function POST(request: NextRequest) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const hasWrite = await checkPermission(session.user.id, webCtx.organizationId, 'customer.write')
    const hasManage = await checkPermission(session.user.id, webCtx.organizationId, 'customer.manage')
    const hasTagManage = await checkPermission(session.user.id, webCtx.organizationId, 'customer_tag.manage')
    if (!hasWrite && !hasManage && !hasTagManage) {
      return NextResponse.json({ error: 'Permission denied: "customer.write" required' }, { status: 403 })
    }

    const body = await request.json()
    if (!body.name || typeof body.name !== 'string' || !body.name.trim()) {
      return NextResponse.json({ error: 'Tên thẻ không được để trống' }, { status: 400 })
    }

    const tag = await CustomerTagService.createTagDefinition({
      organizationId: webCtx.organizationId,
      name: body.name.trim(),
      color: body.color || '#6366F1',
      description: body.description || undefined,
    })

    return NextResponse.json(tag, { status: 201 })
  } catch (error: unknown) {
    const err = error as { message?: string; status?: number }
    return NextResponse.json(
      { error: err.message || 'Failed to create tag definition' },
      { status: err.status || 500 }
    )
  }
}
