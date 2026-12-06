import { describe, expect, it, vi } from 'vitest'
import { StudentRepository } from '../src/student.repository.ts'
import type { TenantContext } from '../src/student.types.ts'

const context: TenantContext = {
  organizationId: 'org_a',
  userId: 'user_a',
  role: 'ADMIN',
  permissions: ['student.write', 'student.delete'],
}

describe('StudentRepository CustomerProfile compatibility', () => {
  it('archives a soft-deleted profile and limits the write to a live tenant record', async () => {
    const update = vi.fn().mockResolvedValue({
      id: 'profile_a',
      organizationId: context.organizationId,
      fullName: 'A',
      status: 'ARCHIVED',
      deletedAt: new Date(),
    })
    const repository = new StudentRepository({ customerProfile: { update } } as never)

    const student = await repository.softDelete(context, 'profile_a')

    expect(update).toHaveBeenCalledWith({
      where: { id: 'profile_a', organizationId: context.organizationId, deletedAt: null },
      data: {
        status: 'ARCHIVED',
        deletedAt: expect.any(Date),
        deletedBy: context.userId,
      },
    })
    expect(student.status).toBe('INACTIVE')
  })

  it('cannot update a profile already soft-deleted', async () => {
    const update = vi.fn().mockRejectedValue(new Error('Record not found'))
    const repository = new StudentRepository({ customerProfile: { update } } as never)

    await expect(repository.update(context, 'profile_a', { status: 'ACTIVE' })).rejects.toThrow('Record not found')
    expect(update).toHaveBeenCalledWith({
      where: { id: 'profile_a', organizationId: context.organizationId, deletedAt: null },
      data: { status: 'ACTIVE' },
    })
  })
})
