import { describe, it, expect, vi } from 'vitest'
import { ClassRepository } from '../src/class.repository.ts'
import type { TenantContext } from '../src/class.types.ts'

describe('ClassSchedule Counts (studentCount & sessionCount)', () => {
  const ctx: TenantContext = {
    organizationId: 'org_counts_test',
    userId: 'user_test',
    role: 'ADMIN',
    permissions: ['class.read', 'class.write'],
  }

  it('correctly calculates ACTIVE studentCount, non-CANCELLED sessionCount, and teacherName', async () => {
    const mockDb = {
      classSchedule: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'cls_1',
            organizationId: 'org_counts_test',
            name: 'Lớp Yoga Sáng T2-T4-T6',
            teacherId: 'tch_1',
            status: 'ONGOING',
          },
        ]),
        count: vi.fn().mockResolvedValue(1),
      },
      enrollment: {
        groupBy: vi.fn().mockResolvedValue([
          { classScheduleId: 'cls_1', _count: { id: 5 } }, // 5 ACTIVE enrollments
        ]),
      },
      classSession: {
        groupBy: vi.fn().mockResolvedValue([
          { classScheduleId: 'cls_1', _count: { id: 12 } }, // 12 non-CANCELLED sessions
        ]),
      },
      teacher: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'tch_1', fullName: 'Nguyễn Văn Minh' },
        ]),
      },
    }

    const repo = new ClassRepository(mockDb as unknown as import('@stuvin/db').TenantPrismaClient)
    const result = await repo.findManySchedules(ctx, {})

    expect(result.items.length).toBe(1)
    const cls = result.items[0]!
    expect(cls.studentCount).toBe(5)
    expect(cls.sessionCount).toBe(12)
    expect(cls.teacherName).toBe('Nguyễn Văn Minh')

    // Verify enrollment groupBy query filtered strictly by status: 'ACTIVE' and deletedAt: null
    expect(mockDb.enrollment.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          classScheduleId: { in: ['cls_1'] },
          organizationId: 'org_counts_test',
          status: 'ACTIVE',
          deletedAt: null,
        }),
      }),
    )

    // Verify session groupBy query filtered strictly by status: { not: 'CANCELLED' } and deletedAt: null
    expect(mockDb.classSession.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          classScheduleId: { in: ['cls_1'] },
          organizationId: 'org_counts_test',
          status: { not: 'CANCELLED' },
          deletedAt: null,
        }),
      }),
    )
  })
})
