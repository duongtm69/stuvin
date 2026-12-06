import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, requirePermission } from '@stuvin/auth'
import { StaffTaskService } from '@stuvin/team'
import { type TaskStatus } from '@stuvin/db'
import { handleApiError } from '@/lib/api-response'

export const dynamic = 'force-dynamic'

export async function GET(): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, tenantCtx.organizationId, 'team.read')

    const tasks = await StaffTaskService.listTasks(tenantCtx.organizationId)

    return NextResponse.json({ tasks }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, tenantCtx.organizationId, 'team.write')

    const body = await request.json()
    const { title, description, dueDate } = body

    if (!title || !title.trim()) {
      return NextResponse.json(
        {
          error: 'Tiêu đề công việc không được để trống',
          code: 'INVALID_REQUEST',
        },
        { status: 400 },
      )
    }

    const task = await StaffTaskService.createTask(
      tenantCtx.organizationId,
      {
        title,
        description,
        dueDate: dueDate ? new Date(dueDate) : null,
      },
      session.user.id,
    )

    return NextResponse.json({ success: true, task }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function PATCH(request: NextRequest): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, tenantCtx.organizationId, 'team.write')

    const body = await request.json()
    const id = body.id || body.taskId
    const rawStatus = body.status
    let status: TaskStatus | undefined

    if (rawStatus === 'COMPLETED' || rawStatus === 'DONE') status = 'DONE'
    if (rawStatus === 'PENDING' || rawStatus === 'TODO') status = 'TODO'
    if (rawStatus === 'IN_PROGRESS') status = 'IN_PROGRESS'
    if (rawStatus === 'CANCELED' || rawStatus === 'CANCELLED') status = 'CANCELED'

    if (!id) {
      return NextResponse.json({ error: 'ID công việc không hợp lệ', code: 'INVALID_REQUEST' }, { status: 400 })
    }

    const task = await StaffTaskService.updateTask(
      tenantCtx.organizationId,
      id,
      {
        status,
        title: body.title,
      },
      session.user.id,
    )

    if (!task) {
      return NextResponse.json({ error: 'Task not found', code: 'TASK_NOT_FOUND' }, { status: 404 })
    }

    return NextResponse.json({ success: true, task }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function DELETE(request: NextRequest): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, tenantCtx.organizationId, 'team.write')

    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json({ error: 'ID công việc không hợp lệ', code: 'INVALID_REQUEST' }, { status: 400 })
    }

    const deleted = await StaffTaskService.deleteTask(tenantCtx.organizationId, id, session.user.id)

    if (!deleted) {
      return NextResponse.json({ error: 'Task not found', code: 'TASK_NOT_FOUND' }, { status: 404 })
    }

    return NextResponse.json({ success: true }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
