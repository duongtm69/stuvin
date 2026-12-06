import { describe, it, expect, vi, beforeEach } from 'vitest'
import { StaffTaskService } from '../src/staff-task.service.ts'
import { prisma } from '@stuvin/db'

vi.mock('@stuvin/db', () => ({
  prisma: {
    classSchedule: { findFirst: vi.fn() },
    customerProfile: { findFirst: vi.fn() },
    staffProfile: { findFirst: vi.fn() },
    staffTask: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
    auditLogBusiness: {
      create: vi.fn(),
    },
  },
  withTenantContext: vi.fn(async (_organizationId, cb) => cb(prisma)),
}))

describe('P1.2-B Task B4 — Staff Task Service & Kanban Persistence Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('1. Throws an error if a linked ClassSchedule belongs to a different organization', async () => {
    vi.mocked(prisma.classSchedule.findFirst).mockResolvedValueOnce(null)

    await expect(
      StaffTaskService.createTask('org_A', {
        title: 'Task 1',
        classId: 'class_B',
      }),
    ).rejects.toThrow('ClassSchedule not found or does not belong to this organization')

    expect(prisma.classSchedule.findFirst).toHaveBeenCalledWith({
      where: { id: 'class_B', organizationId: 'org_A', deletedAt: null },
    })
    expect(prisma.staffTask.create).not.toHaveBeenCalled()
  })

  it('2. Creates a task successfully if linked entities belong to the organization', async () => {
    vi.mocked(prisma.classSchedule.findFirst).mockResolvedValueOnce({
      id: 'class_A',
    } as any)
    vi.mocked(prisma.customerProfile.findFirst).mockResolvedValueOnce({
      id: 'student_A',
    } as any)
    vi.mocked(prisma.staffTask.create).mockResolvedValueOnce({
      id: 'task_1',
      title: 'Task 1',
      status: 'TODO',
    } as any)
    vi.mocked(prisma.auditLogBusiness.create).mockResolvedValueOnce({
      id: 'audit_1',
    } as any)

    const created = await StaffTaskService.createTask(
      'org_A',
      {
        title: 'Task 1',
        classId: 'class_A',
        studentId: 'student_A',
      },
      'usr_1',
    )

    expect(created.id).toBe('task_1')
    expect(prisma.staffTask.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org_A',
        title: 'Task 1',
        classId: 'class_A',
        customerProfileId: 'student_A',
      }),
    })
    expect(prisma.auditLogBusiness.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'task_created',
        actorId: 'usr_1',
      }),
    })
  })

  it('3. Updates task status and records status transition in audit log', async () => {
    const existingTask = {
      id: 'task_1',
      organizationId: 'org_A',
      title: 'Fix equipment',
      status: 'TODO',
      deletedAt: null,
    }

    vi.mocked(prisma.staffTask.findFirst).mockResolvedValueOnce(existingTask as any)
    vi.mocked(prisma.staffTask.update).mockResolvedValueOnce({
      ...existingTask,
      status: 'IN_PROGRESS',
    } as any)
    vi.mocked(prisma.auditLogBusiness.create).mockResolvedValueOnce({
      id: 'audit_status',
    } as any)

    const updated = await StaffTaskService.updateTaskStatus('org_A', 'task_1', 'IN_PROGRESS' as any, 'usr_staff_1')

    expect(updated.status).toBe('IN_PROGRESS')
    expect(prisma.staffTask.update).toHaveBeenCalledWith({
      where: { id: 'task_1' },
      data: { status: 'IN_PROGRESS' },
    })
    expect(prisma.auditLogBusiness.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'task_status_changed',
        actorId: 'usr_staff_1',
        before: { status: 'TODO' },
        after: { status: 'IN_PROGRESS' },
      }),
    })
  })

  it('4. Rejects task update if task belongs to a different organization', async () => {
    vi.mocked(prisma.staffTask.findFirst).mockResolvedValueOnce(null) // Not found in org_B

    await expect(StaffTaskService.updateTaskStatus('org_B', 'task_1', 'DONE' as any, 'usr_staff_2')).rejects.toThrow(
      /Task not found or access denied/,
    )
  })
})
