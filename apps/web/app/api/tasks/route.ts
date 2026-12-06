/**
 * apps/web/app/api/tasks/route.ts
 *
 * STUVIN Studio Tasks API — Backed by StaffTask Domain Model
 * Single source of truth for both /tasks and /dashboard
 */
import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth, requirePermission } from '@stuvin/auth'
import { prisma, withTenantContext, type TaskStatus } from '@stuvin/db'
import { StaffTaskService } from '@stuvin/team'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json(
        {
          error: 'Unauthorized',
          tasks: [],
          summary: { total: 0, pending: 0, inProgress: 0, completed: 0 },
        },
        { status: 401 },
      )
    }

    const organizationId = tenantCtx.organizationId
    await requirePermission(session.user.id, organizationId, 'team.read')

    const { searchParams } = new URL(req.url)
    const statusParam = searchParams.get('status')
    const searchParam = searchParams.get('q')

    // Map status filter
    let statusFilter: TaskStatus | undefined = undefined
    if (statusParam === 'PENDING' || statusParam === 'TODO') statusFilter = 'TODO'
    else if (statusParam === 'IN_PROGRESS') statusFilter = 'IN_PROGRESS'
    else if (statusParam === 'COMPLETED' || statusParam === 'DONE') statusFilter = 'DONE'

    const { allTasks, filteredTasks, staffMembers, classes, customerProfiles } = await withTenantContext(
      organizationId,
      async (tx) => {
        const [allTasks, filteredTasks, staffMembers, classes, customerProfiles] = await Promise.all([
          tx.staffTask.findMany({
            where: { organizationId, deletedAt: null },
            select: { id: true, status: true },
          }),
          tx.staffTask.findMany({
            where: {
              organizationId,
              deletedAt: null,
              ...(statusFilter ? { status: statusFilter } : {}),
              ...(searchParam
                ? {
                    OR: [
                      {
                        title: { contains: searchParam, mode: 'insensitive' },
                      },
                      {
                        description: {
                          contains: searchParam,
                          mode: 'insensitive',
                        },
                      },
                    ],
                  }
                : {}),
            },
            include: {
              assignee: {
                select: {
                  id: true,
                  fullName: true,
                  avatarUrl: true,
                  email: true,
                  phone: true,
                },
              },
            },
            orderBy: [{ status: 'asc' }, { dueDate: 'asc' }, { createdAt: 'desc' }],
          }),
          tx.staffProfile.findMany({
            where: { organizationId, deletedAt: null, status: 'ACTIVE' },
            select: {
              id: true,
              fullName: true,
              avatarUrl: true,
              email: true,
              phone: true,
            },
            orderBy: { fullName: 'asc' },
          }),
          tx.classSchedule.findMany({
            where: {
              organizationId,
              deletedAt: null,
              status: { not: 'CANCELLED' },
            },
            select: { id: true, name: true, startAt: true },
            orderBy: { name: 'asc' },
            take: 100,
          }),
          tx.customerProfile.findMany({
            where: { organizationId, deletedAt: null },
            select: { id: true, fullName: true, email: true, phone: true },
            orderBy: { fullName: 'asc' },
            take: 200,
          }),
        ])
        return {
          allTasks,
          filteredTasks,
          staffMembers,
          classes,
          customerProfiles,
        }
      },
      prisma,
    )

    const summary = {
      total: allTasks.length,
      pending: allTasks.filter((t) => t.status === 'TODO').length,
      inProgress: allTasks.filter((t) => t.status === 'IN_PROGRESS').length,
      completed: allTasks.filter((t) => t.status === 'DONE').length,
    }

    const customerMapObj = new Map<string, string>()
    for (const c of customerProfiles) {
      if (c.id && c.fullName) customerMapObj.set(c.id, c.fullName)
    }

    const customerMap = new Map<
      string,
      {
        id: string
        fullName: string
        email?: string | null
        phone?: string | null
      }
    >()
    for (const c of customerProfiles) {
      if (c.id && c.fullName && !customerMap.has(c.id)) {
        customerMap.set(c.id, c)
      }
    }
    const mergedCustomers = Array.from(customerMap.values()).sort((a, b) => a.fullName.localeCompare(b.fullName))
    const classMap = new Map(classes.map((c) => [c.id, c.name]))

    const tasksWithDetails = filteredTasks.map((t) => ({
      ...t,
      className: t.classId ? classMap.get(t.classId) || null : null,
      customerName: t.customerProfileId ? customerMapObj.get(t.customerProfileId) || null : null,
    }))

    return NextResponse.json({
      success: true,
      summary,
      tasks: tasksWithDetails,
      staffMembers,
      classes,
      students: mergedCustomers,
    })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const organizationId = tenantCtx.organizationId
    await requirePermission(session.user.id, organizationId, 'team.write')

    const body = await req.json()
    const { title, description, dueDate, assigneeId, classId, studentId, customerProfileId, sendReminder } = body
    const effectiveCustomerId = customerProfileId || studentId || null

    if (!title || typeof title !== 'string' || !title.trim()) {
      return NextResponse.json({ error: 'Tiêu đề công việc là bắt buộc' }, { status: 400 })
    }

    const task = await StaffTaskService.createTask(
      organizationId,
      {
        title: title.trim(),
        description: description?.trim() || null,
        dueDate: dueDate ? new Date(dueDate) : null,
        assigneeId: assigneeId || null,
        classId: classId || null,
        customerProfileId: effectiveCustomerId,
        studentId: effectiveCustomerId,
        sendReminder: !!sendReminder,
      },
      session.user.id,
    )

    // If send reminder is selected, automatically send a STUVIN-parity email notification to the assigned staff member
    if (sendReminder && assigneeId) {
      try {
        const { staff, org } = await withTenantContext(
          organizationId,
          async (tx) => {
            const [staff, org] = await Promise.all([
              tx.staffProfile.findFirst({
                where: { id: assigneeId, organizationId, deletedAt: null },
                select: { fullName: true, email: true },
              }),
              tx.organization.findUnique({
                where: { id: organizationId },
                select: { name: true, slug: true },
              }),
            ])
            return { staff, org }
          },
          prisma,
        )

        if (staff?.email) {
          const { sendStuvinEmail, emailCommandKey } = await import('@/lib/email-delivery-service')
          const orgName = org?.name || 'STUVIN Studio'
          const dashboardUrl = `http://${org?.slug || 'studio'}.localhost:4000/dashboard/tasks`

          if (dueDate) {
            const formattedDueDate = new Date(dueDate).toLocaleString('vi-VN', {
              dateStyle: 'full',
              timeStyle: 'short',
            })
            await sendStuvinEmail({
              authority: { kind: 'TENANT', organizationId },
              commandKey: emailCommandKey('staff-task-created', task.id),
              templateKey: 'staff_task_due_reminder',
              to: staff.email,
              locale: 'vi',
              variables: {
                assigneeName: staff.fullName,
                taskTitle: title.trim(),
                dueDateTime: formattedDueDate,
                taskDescription: description ? description.trim() : title.trim(),
                dashboardUrl,
                studioName: orgName,
                unsubscribeUrl: `http://${org?.slug || 'studio'}.localhost:4000/settings`,
              },
            })
          } else {
            await sendStuvinEmail({
              authority: { kind: 'TENANT', organizationId },
              commandKey: emailCommandKey('staff-task-created', task.id),
              templateKey: 'staff_task_created',
              to: staff.email,
              locale: 'vi',
              variables: {
                assigneeName: staff.fullName,
                taskTitle: title.trim(),
                dashboardUrl,
              },
            })
          }
        }
      } catch (emailErr) {
        console.error('[TasksAPI] Failed to dispatch reminder email:', emailErr)
      }
    }

    return NextResponse.json(
      {
        success: true,
        message: 'Đã tạo việc cần làm thành công!',
        task,
      },
      { status: 201 },
    )
  } catch (err) {
    return handleApiError(err)
  }
}

export async function PATCH(req: NextRequest): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const organizationId = tenantCtx.organizationId
    await requirePermission(session.user.id, organizationId, 'team.write')

    const body = await req.json()
    const taskId = body.taskId || body.id
    if (!taskId) {
      return NextResponse.json({ error: 'Missing taskId' }, { status: 400 })
    }

    let status: TaskStatus | undefined = undefined
    if (body.status) {
      const raw = String(body.status).toUpperCase()
      if (raw === 'DONE' || raw === 'COMPLETED') status = 'DONE'
      else if (raw === 'TODO' || raw === 'PENDING') status = 'TODO'
      else if (raw === 'IN_PROGRESS') status = 'IN_PROGRESS'
      else if (raw === 'CANCELED' || raw === 'CANCELLED') status = 'CANCELED'
    }

    const customerProfileId = body.customerProfileId || body.studentId || null
    const updated = await withTenantContext(
      organizationId,
      async (tx) => {
        const existing = await tx.staffTask.findFirst({
          where: { id: taskId, organizationId, deletedAt: null },
        })
        if (!existing) return null
        if (body.title !== undefined && !String(body.title).trim()) {
          throw new Error('INVALID_REQUEST: Tiêu đề công việc không được để trống')
        }

        if (body.assigneeId) {
          const assignee = await tx.staffProfile.findFirst({
            where: { id: body.assigneeId, organizationId, deletedAt: null },
          })
          if (!assignee) throw new Error('Assignee StaffProfile not found or does not belong to this organization')
        }
        if (body.classId) {
          const classSchedule = await tx.classSchedule.findFirst({
            where: { id: body.classId, organizationId, deletedAt: null },
          })
          if (!classSchedule) throw new Error('ClassSchedule not found or does not belong to this organization')
        }
        if (customerProfileId) {
          const customer = await tx.customerProfile.findFirst({
            where: { id: customerProfileId, organizationId, deletedAt: null },
          })
          if (!customer) throw new Error('CustomerProfile not found or does not belong to this organization')
        }

        const task = await tx.staffTask.update({
          where: { id: existing.id },
          data: {
            ...(status ? { status } : {}),
            ...(body.title !== undefined ? { title: String(body.title).trim() } : {}),
            ...(body.description !== undefined ? { description: body.description?.trim() || null } : {}),
            ...(body.dueDate !== undefined ? { dueDate: body.dueDate ? new Date(body.dueDate) : null } : {}),
            ...(body.assigneeId !== undefined ? { assigneeId: body.assigneeId || null } : {}),
            ...(body.classId !== undefined ? { classId: body.classId || null } : {}),
            ...(body.customerProfileId !== undefined || body.studentId !== undefined ? { customerProfileId } : {}),
            ...(body.sendReminder !== undefined ? { sendReminder: Boolean(body.sendReminder) } : {}),
          },
          include: {
            assignee: {
              select: {
                id: true,
                fullName: true,
                avatarUrl: true,
                email: true,
              },
            },
          },
        })
        await tx.auditLogBusiness.create({
          data: {
            organizationId,
            entity: 'StaffTask',
            entityId: task.id,
            action: 'task_updated',
            actorId: session.user.id,
            before: {
              title: existing.title,
              status: existing.status,
              assigneeId: existing.assigneeId,
              classId: existing.classId,
              customerProfileId: existing.customerProfileId,
            },
            after: {
              title: task.title,
              status: task.status,
              assigneeId: task.assigneeId,
              classId: task.classId,
              customerProfileId: task.customerProfileId,
            },
          },
        })
        return task
      },
      prisma,
    )
    if (!updated) return NextResponse.json({ error: 'Task not found' }, { status: 404 })

    // If send reminder is explicitly requested on update, dispatch STUVIN-parity email
    if (body.sendReminder && updated.assignee?.email) {
      try {
        const { sendStuvinEmail, emailCommandKey } = await import('@/lib/email-delivery-service')
        const org = await withTenantContext(
          organizationId,
          (tx) =>
            tx.organization.findUnique({
              where: { id: organizationId },
              select: { name: true, slug: true },
            }),
          prisma,
        )
        const orgName = org?.name || 'STUVIN Studio'
        const dashboardUrl = `http://${org?.slug || 'studio'}.localhost:4000/dashboard/tasks`

        if (updated.dueDate) {
          const formattedDueDate = new Date(updated.dueDate).toLocaleString('vi-VN', {
            dateStyle: 'full',
            timeStyle: 'short',
          })
          await sendStuvinEmail({
            authority: { kind: 'TENANT', organizationId },
            commandKey: emailCommandKey('staff-task-updated', updated.id, updated.updatedAt.toISOString()),
            templateKey: 'staff_task_due_reminder',
            to: updated.assignee.email,
            locale: 'vi',
            variables: {
              assigneeName: updated.assignee.fullName,
              taskTitle: updated.title,
              dueDateTime: formattedDueDate,
              taskDescription: updated.description || updated.title,
              dashboardUrl,
              studioName: orgName,
              unsubscribeUrl: `http://${org?.slug || 'studio'}.localhost:4000/settings`,
            },
          })
        } else {
          await sendStuvinEmail({
            authority: { kind: 'TENANT', organizationId },
            commandKey: emailCommandKey('staff-task-updated', updated.id, updated.updatedAt.toISOString()),
            templateKey: 'staff_task_created',
            to: updated.assignee.email,
            locale: 'vi',
            variables: {
              assigneeName: updated.assignee.fullName,
              taskTitle: updated.title,
              dashboardUrl,
            },
          })
        }
      } catch (emailErr) {
        console.error('[TasksAPI] Failed to dispatch reminder email on update:', emailErr)
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Cập nhật tác vụ thành công!',
      task: updated,
    })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function DELETE(req: NextRequest): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const organizationId = tenantCtx.organizationId
    await requirePermission(session.user.id, organizationId, 'team.write')

    const { searchParams } = new URL(req.url)
    const taskId = searchParams.get('id') || searchParams.get('taskId')
    if (!taskId) {
      return NextResponse.json({ error: 'Missing taskId' }, { status: 400 })
    }

    const deleted = await StaffTaskService.deleteTask(organizationId, taskId, session.user.id)
    if (!deleted) {
      return NextResponse.json({ error: 'Task not found' }, { status: 404 })
    }

    return NextResponse.json({
      success: true,
      message: 'Đã xóa tác vụ thành công!',
    })
  } catch (err) {
    return handleApiError(err)
  }
}
