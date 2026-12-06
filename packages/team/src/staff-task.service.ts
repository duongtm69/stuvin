import { prisma, withTenantContext, TaskStatus } from '@stuvin/db'

export class StaffTaskService {
  static async listTasks(organizationId: string) {
    return withTenantContext(
      organizationId,
      (tx) =>
        tx.staffTask.findMany({
          where: { organizationId, deletedAt: null },
          orderBy: [{ status: 'asc' }, { dueDate: 'asc' }, { createdAt: 'desc' }],
        }),
      prisma,
    )
  }

  static async createTask(
    organizationId: string,
    data: {
      title: string
      description?: string | null | undefined
      dueDate?: Date | null | undefined
      assigneeId?: string | null | undefined
      classId?: string | null | undefined
      studentId?: string | null | undefined
      customerProfileId?: string | null | undefined
      sendReminder?: boolean | undefined
    },
    actorUserId?: string,
  ) {
    if (!data.title?.trim()) {
      throw new Error('INVALID_REQUEST: Tiêu đề công việc không được để trống')
    }

    return withTenantContext(
      organizationId,
      async (tx) => {
        if (data.classId) {
          const classSchedule = await tx.classSchedule.findFirst({
            where: { id: data.classId, organizationId, deletedAt: null },
          })
          if (!classSchedule) throw new Error('ClassSchedule not found or does not belong to this organization')
        }

        let resolvedCustomerProfileId = data.customerProfileId ?? null
        const targetId = data.customerProfileId ?? data.studentId
        if (targetId) {
          const profile = await tx.customerProfile.findFirst({
            where: { id: targetId, organizationId, deletedAt: null },
          })
          if (!profile) throw new Error('CustomerProfile not found or does not belong to this organization')
          resolvedCustomerProfileId = profile.id
        }

        if (data.assigneeId) {
          const assignee = await tx.staffProfile.findFirst({
            where: { id: data.assigneeId, organizationId, deletedAt: null },
          })
          if (!assignee) throw new Error('Assignee StaffProfile not found or does not belong to this organization')
        }

        const created = await tx.staffTask.create({
          data: {
            organizationId,
            title: data.title.trim(),
            description: data.description?.trim() || null,
            dueDate: data.dueDate ?? null,
            ...(data.assigneeId ? { assignee: { connect: { id: data.assigneeId } } } : {}),
            classId: data.classId ?? null,
            customerProfileId: resolvedCustomerProfileId,
            sendReminder: data.sendReminder ?? false,
            status: 'TODO',
          },
        })
        await tx.auditLogBusiness.create({
          data: {
            entity: 'StaffTask',
            entityId: created.id,
            action: 'task_created',
            actorId: actorUserId || 'SYSTEM',
            organizationId,
            after: { title: created.title, status: created.status },
          },
        })
        return created
      },
      prisma,
    )
  }

  static async updateTask(
    organizationId: string,
    id: string,
    data: { status?: TaskStatus | undefined; title?: string | undefined },
    actorUserId?: string,
  ) {
    return withTenantContext(
      organizationId,
      async (tx) => {
        const existingTask = await tx.staffTask.findFirst({
          where: { id, organizationId, deletedAt: null },
        })
        if (!existingTask) return null

        const updated = await tx.staffTask.update({
          where: { id: existingTask.id },
          data: {
            ...(data.status ? { status: data.status } : {}),
            ...(data.title ? { title: data.title.trim() } : {}),
          },
        })
        if (data.status && data.status !== existingTask.status) {
          await tx.auditLogBusiness.create({
            data: {
              entity: 'StaffTask',
              entityId: existingTask.id,
              action: 'task_status_changed',
              actorId: actorUserId || 'SYSTEM',
              organizationId,
              before: { status: existingTask.status },
              after: { status: data.status },
              metadata: {
                previousStatus: existingTask.status,
                newStatus: data.status,
              },
            },
          })
        }
        return updated
      },
      prisma,
    )
  }

  static async deleteTask(organizationId: string, id: string, actorUserId?: string): Promise<boolean> {
    return withTenantContext(
      organizationId,
      async (tx) => {
        const existingTask = await tx.staffTask.findFirst({
          where: { id, organizationId, deletedAt: null },
        })
        if (!existingTask) return false

        const deletedAt = new Date()
        await tx.staffTask.update({
          where: { id: existingTask.id },
          data: { deletedAt },
        })
        await tx.auditLogBusiness.create({
          data: {
            entity: 'StaffTask',
            entityId: existingTask.id,
            action: 'task_deleted',
            actorId: actorUserId || 'SYSTEM',
            organizationId,
            before: { title: existingTask.title, status: existingTask.status },
            after: { deletedAt: deletedAt.toISOString() },
          },
        })
        return true
      },
      prisma,
    )
  }

  static async updateTaskStatus(organizationId: string, id: string, status: TaskStatus, actorUserId?: string) {
    const updated = await this.updateTask(organizationId, id, { status }, actorUserId)
    if (!updated) throw new Error('Task not found or access denied')
    return updated
  }
}
