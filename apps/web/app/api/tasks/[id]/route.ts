/**
 * apps/web/app/api/tasks/[id]/route.ts
 *
 * REST individual Task endpoint for StaffTask
 */
import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth, requirePermission } from '@stuvin/auth'
import { prisma, withTenantContext, type TaskStatus } from '@stuvin/db'
import { StaffTaskService } from '@stuvin/team'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id } = await props.params
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const organizationId = tenantCtx.organizationId
    await requirePermission(session.user.id, organizationId, 'team.read')

    const result = await withTenantContext(
      organizationId,
      async (tx) => {
        const task = await tx.staffTask.findFirst({
          where: { id, organizationId, deletedAt: null },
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
        if (!task) return null

        const [cls, customer] = await Promise.all([
          task.classId
            ? tx.classSchedule.findFirst({
                where: { id: task.classId, organizationId, deletedAt: null },
                select: { name: true },
              })
            : null,
          task.customerProfileId
            ? tx.customerProfile.findFirst({
                where: {
                  id: task.customerProfileId,
                  organizationId,
                  deletedAt: null,
                },
                select: { fullName: true },
              })
            : null,
        ])
        return {
          task,
          className: cls?.name || null,
          customerName: customer?.fullName || null,
        }
      },
      prisma,
    )

    if (!result) return NextResponse.json({ error: 'Task not found' }, { status: 404 })

    return NextResponse.json({
      success: true,
      task: {
        ...result.task,
        className: result.className,
        customerName: result.customerName,
      },
    })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id } = await props.params
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const organizationId = tenantCtx.organizationId
    await requirePermission(session.user.id, organizationId, 'team.write')

    const body = await req.json()
    let status: TaskStatus | undefined = undefined
    if (body.status) {
      const raw = String(body.status).toUpperCase()
      if (raw === 'DONE' || raw === 'COMPLETED') status = 'DONE'
      else if (raw === 'TODO' || raw === 'PENDING') status = 'TODO'
      else if (raw === 'IN_PROGRESS') status = 'IN_PROGRESS'
      else if (raw === 'CANCELED' || raw === 'CANCELLED') status = 'CANCELED'
    }

    const customerProfileId = body.customerProfileId || body.studentId || null
    const result = await withTenantContext(
      organizationId,
      async (tx) => {
        const existing = await tx.staffTask.findFirst({
          where: { id, organizationId, deletedAt: null },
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

        const updated = await tx.staffTask.update({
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
            entityId: updated.id,
            action: 'task_updated',
            actorId: session.user.id,
            before: {
              title: existing.title,
              status: existing.status,
              assigneeId: existing.assigneeId,
            },
            after: {
              title: updated.title,
              status: updated.status,
              assigneeId: updated.assigneeId,
            },
          },
        })

        const [cls, customer] = await Promise.all([
          updated.classId
            ? tx.classSchedule.findFirst({
                where: { id: updated.classId, organizationId, deletedAt: null },
                select: { name: true },
              })
            : null,
          updated.customerProfileId
            ? tx.customerProfile.findFirst({
                where: {
                  id: updated.customerProfileId,
                  organizationId,
                  deletedAt: null,
                },
                select: { fullName: true },
              })
            : null,
        ])
        return {
          updated,
          className: cls?.name || null,
          customerName: customer?.fullName || null,
        }
      },
      prisma,
    )
    if (!result) return NextResponse.json({ error: 'Task not found' }, { status: 404 })
    const { updated } = result

    // If send reminder is requested on update, dispatch email
    if (body.sendReminder && updated.assignee?.email) {
      try {
        const { sendEmailWithDeliveryLog, emailCommandKey } = await import('@/lib/email-delivery-service')
        const org = await withTenantContext(
          organizationId,
          (tx) =>
            tx.organization.findUnique({
              where: { id: organizationId },
              select: { name: true },
            }),
          prisma,
        )
        const orgName = org?.name || 'STUVIN Studio'
        const formattedDueDate = updated.dueDate
          ? new Date(updated.dueDate).toLocaleString('vi-VN', {
              weekday: 'long',
              year: 'numeric',
              month: 'long',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })
          : 'Không có thời hạn'

        await sendEmailWithDeliveryLog({
          authority: { kind: 'TENANT', organizationId },
          commandKey: emailCommandKey('staff-task-updated', updated.id, updated.updatedAt.toISOString()),
          purpose: 'staff_task_updated',
          recipientEmail: updated.assignee.email,
          subject: `[${orgName}] Cập nhật việc cần làm: ${updated.title}`,
          bodyHtml: `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #E2E8F0; border-radius: 12px; background-color: #FFFFFF;">
              <h2 style="color: #4F46E5; margin-top: 0; font-size: 20px;">Cập nhật việc cần làm</h2>
              <p style="font-size: 14px; color: #334155; line-height: 1.5;">Xin chào <strong>${updated.assignee.fullName}</strong>,</p>
              <p style="font-size: 14px; color: #334155; line-height: 1.5;">Công việc của bạn tại <strong>${orgName}</strong> vừa có cập nhật:</p>
              
              <div style="background-color: #F8FAFC; border-left: 4px solid #4F46E5; padding: 16px; margin: 20px 0; border-radius: 0 8px 8px 0;">
                <p style="margin: 0 0 8px 0; font-size: 16px; font-weight: bold; color: #0F172A;">${updated.title}</p>
                ${updated.description ? `<p style="margin: 0 0 12px 0; color: #475569; font-size: 14px; line-height: 1.5;">${updated.description}</p>` : ''}
                <p style="margin: 0; font-size: 13px; color: #64748B;">
                  <strong>Hạn chót:</strong> ${formattedDueDate}
                </p>
              </div>

              <p style="font-size: 13px; color: #64748B; margin-top: 24px;">Vui lòng kiểm tra trên STUVIN Studio.</p>
            </div>
          `,
          bodyText: `Cập nhật công việc: ${updated.title} tại ${orgName}. Hạn chót: ${formattedDueDate}.`,
        })
      } catch (emailErr) {
        console.error('[TasksAPI] Failed to dispatch reminder email on update:', emailErr)
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Cập nhật tác vụ thành công!',
      task: {
        ...updated,
        className: result.className,
        customerName: result.customerName,
      },
    })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id } = await props.params
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const organizationId = tenantCtx.organizationId
    await requirePermission(session.user.id, organizationId, 'team.write')

    const deleted = await StaffTaskService.deleteTask(organizationId, id, session.user.id)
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
