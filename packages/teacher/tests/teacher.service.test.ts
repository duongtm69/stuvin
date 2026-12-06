/**
 * tests/teacher.service.test.ts
 *
 * Unit tests for TeacherService business logic.
 * Uses mocked repository, policies, and event publisher.
 * Covers: happy path + permission denied + status transition validation.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { TeacherService } from '../src/teacher.service.ts'
import type { TenantContext } from '../src/teacher.types.ts'

// ----------------------------------------------------------------
// Context fixtures
// ----------------------------------------------------------------

const adminCtx: TenantContext = {
  organizationId: 'org_test',
  userId: 'user_admin',
  role: 'ADMIN',
  permissions: ['teacher.read', 'teacher.write', 'teacher.delete'],
}

const teacherCtx: TenantContext = {
  organizationId: 'org_test',
  userId: 'user_teacher',
  role: 'TEACHER',
  permissions: ['student.read', 'attendance.read', 'attendance.write', 'class.read'],
  // teacher không có teacher.read/write/delete
}

// ----------------------------------------------------------------
// Mocks
// ----------------------------------------------------------------

const mockRepo = {
  findById: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  softDelete: vi.fn(),
  countByOrganization: vi.fn(),
}

const mockPolicies = {
  requireRead: vi.fn(),
  requireWrite: vi.fn(),
  requireDelete: vi.fn(),
  canDelete: vi.fn(),
  checkTeacherQuota: vi.fn(),
  isValidStatusTransition: vi.fn(),
}

const mockEvents = {
  publishCreated: vi.fn(),
  publishUpdated: vi.fn(),
  publishDeleted: vi.fn(),
  publishStatusChanged: vi.fn(),
}

// ----------------------------------------------------------------
// Tests
// ----------------------------------------------------------------

describe('TeacherService', () => {
  let service: TeacherService

  beforeEach(() => {
    vi.clearAllMocks()
    service = new TeacherService(mockRepo as any, mockPolicies as any, mockEvents as any)
  })

  // ----------------------------------------------------------------
  // createTeacher
  // ----------------------------------------------------------------
  describe('createTeacher()', () => {
    it('should create teacher and publish TeacherCreated event', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockPolicies.checkTeacherQuota.mockResolvedValue(undefined)
      mockRepo.countByOrganization.mockResolvedValue(3)
      mockRepo.create.mockResolvedValue({
        id: 'teacher_1',
        organizationId: 'org_test',
        fullName: 'Nguyen Thi B',
        createdAt: new Date(),
        status: 'ACTIVE',
      })
      mockEvents.publishCreated.mockResolvedValue(undefined)

      const result = await service.createTeacher(adminCtx, { fullName: 'Nguyen Thi B' })

      expect(result.id).toBe('teacher_1')
      expect(mockEvents.publishCreated).toHaveBeenCalledOnce()
      expect(mockEvents.publishCreated).toHaveBeenCalledWith(
        expect.objectContaining({
          teacherId: 'teacher_1',
          organizationId: 'org_test',
        }),
      )
    })

    it('should throw when user without teacher.write permission tries to create', async () => {
      mockPolicies.requireWrite.mockRejectedValue(
        new Error('Permission denied: teacher.write required'),
      )

      await expect(
        service.createTeacher(teacherCtx, { fullName: 'Nguyen Van C' }),
      ).rejects.toThrow('Permission denied')

      expect(mockRepo.create).not.toHaveBeenCalled()
      expect(mockEvents.publishCreated).not.toHaveBeenCalled()
    })

    it('should reject invalid input (empty fullName)', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockPolicies.checkTeacherQuota.mockResolvedValue(undefined)
      mockRepo.countByOrganization.mockResolvedValue(0)

      await expect(
        service.createTeacher(adminCtx, { fullName: '' }),
      ).rejects.toThrow() // Zod validation error

      expect(mockRepo.create).not.toHaveBeenCalled()
    })
  })

  // ----------------------------------------------------------------
  // updateTeacher — status transition
  // ----------------------------------------------------------------
  describe('updateTeacher() — status change', () => {
    it('should publish both TeacherUpdated AND TeacherStatusChanged when status changes', async () => {
      const before = { id: 'teacher_1', organizationId: 'org_test', fullName: 'Nguyen Thi B', status: 'ACTIVE' }
      const after = { ...before, status: 'ON_LEAVE' }

      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockPolicies.isValidStatusTransition.mockReturnValue(true)
      mockRepo.findById.mockResolvedValue(before)
      mockRepo.update.mockResolvedValue(after)
      mockEvents.publishUpdated.mockResolvedValue(undefined)
      mockEvents.publishStatusChanged.mockResolvedValue(undefined)

      await service.updateTeacher(adminCtx, 'teacher_1', { status: 'ON_LEAVE' })

      // Phải bắn CẢ HAI events
      expect(mockEvents.publishUpdated).toHaveBeenCalledOnce()
      expect(mockEvents.publishStatusChanged).toHaveBeenCalledOnce()
      expect(mockEvents.publishStatusChanged).toHaveBeenCalledWith(
        expect.objectContaining({
          teacherId: 'teacher_1',
          oldStatus: 'ACTIVE',
          newStatus: 'ON_LEAVE',
          changedBy: adminCtx.userId,
        }),
      )
    })

    it('should NOT publish TeacherStatusChanged when status is unchanged', async () => {
      const teacher = { id: 'teacher_1', organizationId: 'org_test', fullName: 'Nguyen Thi B', status: 'ACTIVE' }

      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockPolicies.isValidStatusTransition.mockReturnValue(true)
      mockRepo.findById.mockResolvedValue(teacher)
      mockRepo.update.mockResolvedValue({ ...teacher, fullName: 'Nguyen Thi B Updated' })
      mockEvents.publishUpdated.mockResolvedValue(undefined)

      await service.updateTeacher(adminCtx, 'teacher_1', { fullName: 'Nguyen Thi B Updated' })

      expect(mockEvents.publishUpdated).toHaveBeenCalledOnce()
      expect(mockEvents.publishStatusChanged).not.toHaveBeenCalled()
    })

    it('should throw on invalid status transition (INACTIVE → ON_LEAVE)', async () => {
      const teacher = { id: 'teacher_1', organizationId: 'org_test', status: 'INACTIVE' }

      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockPolicies.isValidStatusTransition.mockReturnValue(false)
      mockRepo.findById.mockResolvedValue(teacher)

      await expect(
        service.updateTeacher(adminCtx, 'teacher_1', { status: 'ON_LEAVE' }),
      ).rejects.toThrow('Invalid status transition')

      expect(mockRepo.update).not.toHaveBeenCalled()
      expect(mockEvents.publishStatusChanged).not.toHaveBeenCalled()
    })
  })

  // ----------------------------------------------------------------
  // deleteTeacher
  // ----------------------------------------------------------------
  describe('deleteTeacher()', () => {
    it('should soft-delete and publish TeacherDeleted event', async () => {
      const deletedAt = new Date()
      mockPolicies.requireDelete.mockResolvedValue(undefined)
      mockRepo.findById.mockResolvedValue({
        id: 'teacher_1',
        status: 'ACTIVE',
        organizationId: 'org_test',
        fullName: 'Nguyen Thi B',
      })
      mockPolicies.canDelete.mockResolvedValue({ allowed: true })
      mockRepo.softDelete.mockResolvedValue({
        id: 'teacher_1',
        organizationId: 'org_test',
        deletedAt,
        deletedBy: adminCtx.userId,
      })
      mockEvents.publishDeleted.mockResolvedValue(undefined)

      await service.deleteTeacher(adminCtx, 'teacher_1')

      expect(mockRepo.softDelete).toHaveBeenCalledWith(adminCtx, 'teacher_1')
      expect(mockEvents.publishDeleted).toHaveBeenCalledWith(
        expect.objectContaining({ teacherId: 'teacher_1' }),
      )
    })

    it('should throw when user without teacher.delete tries to delete', async () => {
      mockPolicies.requireDelete.mockRejectedValue(
        new Error('Permission denied: teacher.delete required'),
      )

      await expect(service.deleteTeacher(teacherCtx, 'teacher_1')).rejects.toThrow(
        'Permission denied',
      )

      expect(mockRepo.softDelete).not.toHaveBeenCalled()
    })
  })

  // ----------------------------------------------------------------
  // getTeacher
  // ----------------------------------------------------------------
  describe('getTeacher()', () => {
    it('should return teacher for authorized user', async () => {
      mockPolicies.requireRead.mockResolvedValue(undefined)
      mockRepo.findById.mockResolvedValue({
        id: 'teacher_1',
        fullName: 'Nguyen Thi B',
        organizationId: 'org_test',
      })

      const result = await service.getTeacher(adminCtx, 'teacher_1')
      expect(result.fullName).toBe('Nguyen Thi B')
    })

    it('should throw when teacher not found', async () => {
      mockPolicies.requireRead.mockResolvedValue(undefined)
      mockRepo.findById.mockResolvedValue(null)

      await expect(service.getTeacher(adminCtx, 'nonexistent')).rejects.toThrow(
        'Teacher not found',
      )
    })
  })
})

// ================================================================
// isTeacherAssignable — Public contract unit tests
// ================================================================
// These tests are isolated from class/ concerns.
// They verify that the discriminated union contract is correct
// so class/ can trust the result without re-testing teacher logic.
// ================================================================

import type { TeacherAssignability } from '../src/teacher.types.ts'

describe('TeacherService.isTeacherAssignable() — public contract', () => {
  let service: TeacherService

  // Local helper — redefine here to keep this suite self-contained
  const makeTeacher = (overrides: Record<string, unknown> = {}) => ({
    id: 'teacher_1',
    organizationId: 'org_test',
    fullName: 'Nguyen Thi B',
    status: 'ACTIVE',
    specialties: [],
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  })

  beforeEach(() => {
    vi.clearAllMocks()
    service = new TeacherService(mockRepo as any, mockPolicies as any, mockEvents as any)
  })

  it('returns { assignable: true } for ACTIVE teacher', async () => {
    mockRepo.findById.mockResolvedValue(makeTeacher({ status: 'ACTIVE' }))

    const result: TeacherAssignability = await service.isTeacherAssignable(adminCtx, 'teacher_1')

    expect(result.assignable).toBe(true)
    // TypeScript guard: if assignable is true, there is no reason field
    if (result.assignable) {
      // @ts-expect-error — reason should not exist on { assignable: true }
      expect(result.reason).toBeUndefined()
    }
  })

  it('returns { assignable: false, reason: NOT_FOUND } when teacher missing', async () => {
    mockRepo.findById.mockResolvedValue(null)

    const result = await service.isTeacherAssignable(adminCtx, 'ghost_teacher')

    expect(result.assignable).toBe(false)
    if (!result.assignable) {
      expect(result.reason).toBe('NOT_FOUND')
    }
  })

  it('returns { assignable: false, reason: INACTIVE } for INACTIVE teacher', async () => {
    mockRepo.findById.mockResolvedValue(makeTeacher({ status: 'INACTIVE' }))

    const result = await service.isTeacherAssignable(adminCtx, 'teacher_inactive')

    expect(result.assignable).toBe(false)
    if (!result.assignable) {
      expect(result.reason).toBe('INACTIVE')
      // Must NOT return ON_LEAVE for INACTIVE teacher
      expect(result.reason).not.toBe('ON_LEAVE')
    }
  })

  it('returns { assignable: false, reason: ON_LEAVE } for ON_LEAVE teacher', async () => {
    mockRepo.findById.mockResolvedValue(makeTeacher({ status: 'ON_LEAVE' }))

    const result = await service.isTeacherAssignable(adminCtx, 'teacher_on_leave')

    expect(result.assignable).toBe(false)
    if (!result.assignable) {
      expect(result.reason).toBe('ON_LEAVE')
      // Must NOT confuse ON_LEAVE with INACTIVE
      expect(result.reason).not.toBe('INACTIVE')
    }
  })

  it('does NOT call policies.requireRead — no permission gate on assignability check', async () => {
    // isTeacherAssignable is called by class/ with class/ permission context.
    // It must NOT check teacher.read permission — that would cause cross-domain permission confusion.
    mockRepo.findById.mockResolvedValue(makeTeacher({ status: 'ACTIVE' }))

    await service.isTeacherAssignable(adminCtx, 'teacher_1')

    expect(mockPolicies.requireRead).not.toHaveBeenCalled()
  })
})
