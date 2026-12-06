import { describe, it, expect, vi, beforeEach } from 'vitest'
import { InstructorService } from '../src/instructor.service'
import { prisma } from '@stuvin/db'

vi.mock('@stuvin/db', () => ({
  prisma: {
    instructorProfile: { findFirst: vi.fn(), create: vi.fn() },
  },
  withTenantContext: vi.fn(async (_organizationId, cb) => cb(prisma)),
}))

describe('InstructorService - Legacy Bridge', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns existing InstructorProfile if it matches legacyTeacherId', async () => {
    const mockInstructor = { id: 'inst_1', legacyTeacherId: 'teacher_1' }
    vi.mocked(prisma.instructorProfile.findFirst).mockResolvedValueOnce(mockInstructor as any)

    const result = await InstructorService.getInstructorByLegacyId('org_1', 'teacher_1')

    expect(result).toEqual(mockInstructor)
    expect(prisma.instructorProfile.findFirst).toHaveBeenCalledWith({
      where: {
        organizationId: 'org_1',
        legacyTeacherId: 'teacher_1',
        deletedAt: null,
      },
    })
  })

  it('throws error when instructor with legacyTeacherId does not exist', async () => {
    vi.mocked(prisma.instructorProfile.findFirst).mockResolvedValueOnce(null)

    await expect(InstructorService.getInstructorByLegacyId('org_1', 'teacher_unknown')).rejects.toThrow(
      'Instructor not found for legacyTeacherId: teacher_unknown',
    )
  })
})

describe('InstructorService - Assignability and Eligibility', () => {
  const ctx = { organizationId: 'org_1' }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns NOT_FOUND when instructor does not exist', async () => {
    vi.mocked(prisma.instructorProfile.findFirst).mockResolvedValueOnce(null)
    const res = await InstructorService.isInstructorAssignable(ctx, 'inst_none')
    expect(res).toEqual({ assignable: false, reason: 'NOT_FOUND' })
  })

  it('returns INACTIVE when instructor status is INACTIVE', async () => {
    vi.mocked(prisma.instructorProfile.findFirst).mockResolvedValueOnce({
      id: 'inst_1',
      status: 'INACTIVE',
      staffProfile: null,
    } as any)
    const res = await InstructorService.isInstructorAssignable(ctx, 'inst_1')
    expect(res).toEqual({ assignable: false, reason: 'INACTIVE' })
  })

  it('returns ARCHIVED when instructor status is ARCHIVED', async () => {
    vi.mocked(prisma.instructorProfile.findFirst).mockResolvedValueOnce({
      id: 'inst_1',
      status: 'ARCHIVED',
      staffProfile: null,
    } as any)
    const res = await InstructorService.isInstructorAssignable(ctx, 'inst_1')
    expect(res).toEqual({ assignable: false, reason: 'ARCHIVED' })
  })

  it('returns INACTIVE when linked staff is INACTIVE', async () => {
    vi.mocked(prisma.instructorProfile.findFirst).mockResolvedValueOnce({
      id: 'inst_1',
      status: 'ACTIVE',
      staffProfile: { id: 'staff_1', status: 'INACTIVE', deletedAt: null },
    } as any)
    const res = await InstructorService.isInstructorAssignable(ctx, 'inst_1')
    expect(res).toEqual({ assignable: false, reason: 'INACTIVE' })
  })

  it('returns assignable: true when instructor and linked staff are ACTIVE', async () => {
    vi.mocked(prisma.instructorProfile.findFirst).mockResolvedValueOnce({
      id: 'inst_1',
      status: 'ACTIVE',
      staffProfile: { id: 'staff_1', status: 'ACTIVE', deletedAt: null },
    } as any)
    const res = await InstructorService.isInstructorAssignable(ctx, 'inst_1')
    expect(res).toEqual({ assignable: true })
  })
})
