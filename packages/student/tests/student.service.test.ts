/**
 * tests/student.service.test.ts
 *
 * Unit tests for StudentService business logic.
 * Uses mocked repository and event publisher.
 * Covers: happy path + permission denied cases.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { StudentService } from '../src/student.service.ts'
import type { TenantContext } from '../src/student.types.ts'

// ----------------------------------------------------------------
// Context fixtures
// ----------------------------------------------------------------

const adminCtx: TenantContext = {
  organizationId: 'org_test',
  userId: 'user_admin',
  role: 'ADMIN',
  permissions: ['student.read', 'student.write', 'student.delete'],
}

const teacherCtx: TenantContext = {
  organizationId: 'org_test',
  userId: 'user_teacher',
  role: 'TEACHER',
  permissions: ['student.read'], // teacher can read but NOT write/delete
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
  countActiveEnrollments: vi.fn(),
}


const mockPolicies = {
  requireRead: vi.fn(),
  requireWrite: vi.fn(),
  requireDelete: vi.fn(),
  canDelete: vi.fn(),
  checkEnrollmentQuota: vi.fn(),
}

const mockEvents = {
  publishEnrolled: vi.fn(),
  publishDeleted: vi.fn(),
  publishUpdated: vi.fn(),
}

// ----------------------------------------------------------------
// Tests
// ----------------------------------------------------------------

describe('StudentService', () => {
  let service: StudentService

  beforeEach(() => {
    vi.clearAllMocks()
    service = new StudentService(mockRepo as any, mockPolicies as any, mockEvents as any)
  })

  describe('enrollStudent()', () => {
    it('should create student and publish StudentEnrolled event', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockPolicies.checkEnrollmentQuota.mockResolvedValue(undefined)
      mockRepo.countByOrganization.mockResolvedValue(5)
      mockRepo.create.mockResolvedValue({
        id: 'student_1',
        organizationId: 'org_test',
        fullName: 'Nguyen Van A',
        createdAt: new Date(),
      })
      mockEvents.publishEnrolled.mockResolvedValue(undefined)

      const result = await service.enrollStudent(adminCtx, {
        fullName: 'Nguyen Van A',
      })

      expect(result.id).toBe('student_1')
      expect(mockEvents.publishEnrolled).toHaveBeenCalledOnce()
      expect(mockEvents.publishEnrolled).toHaveBeenCalledWith(
        expect.objectContaining({
          studentId: 'student_1',
          organizationId: 'org_test',
        }),
      )
    })

    it('should throw when teacher (without student.write) tries to enroll', async () => {
      mockPolicies.requireWrite.mockRejectedValue(
        new Error('Permission denied: student.write required'),
      )

      await expect(
        service.enrollStudent(teacherCtx, { fullName: 'Nguyen Van B' }),
      ).rejects.toThrow('Permission denied')

      expect(mockRepo.create).not.toHaveBeenCalled()
      expect(mockEvents.publishEnrolled).not.toHaveBeenCalled()
    })

    it('should reject invalid input (missing required fullName)', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockPolicies.checkEnrollmentQuota.mockResolvedValue(undefined)
      mockRepo.countByOrganization.mockResolvedValue(0)

      await expect(
        service.enrollStudent(adminCtx, { fullName: '' }), // empty string invalid
      ).rejects.toThrow() // Zod validation error

      expect(mockRepo.create).not.toHaveBeenCalled()
    })
  })

  describe('deleteStudent()', () => {
    it('should soft-delete and publish StudentDeleted event', async () => {
      const deletedAt = new Date()
      mockPolicies.requireDelete.mockResolvedValue(undefined)
      mockRepo.findById.mockResolvedValue({
        id: 'student_1',
        status: 'ACTIVE',
        organizationId: 'org_test',
        fullName: 'Nguyen Van A',
      })
      mockPolicies.canDelete.mockResolvedValue({ allowed: true })
      mockRepo.softDelete.mockResolvedValue({
        id: 'student_1',
        organizationId: 'org_test',
        deletedAt,
        deletedBy: adminCtx.userId,
      })
      mockEvents.publishDeleted.mockResolvedValue(undefined)

      await service.deleteStudent(adminCtx, 'student_1')

      expect(mockRepo.softDelete).toHaveBeenCalledWith(adminCtx, 'student_1')
      expect(mockEvents.publishDeleted).toHaveBeenCalledWith(
        expect.objectContaining({ studentId: 'student_1' }),
      )
    })

    it('should throw when receptionist (without student.delete) tries to delete', async () => {
      mockPolicies.requireDelete.mockRejectedValue(
        new Error('Permission denied: student.delete required'),
      )

      await expect(service.deleteStudent(teacherCtx, 'student_1')).rejects.toThrow(
        'Permission denied',
      )

      expect(mockRepo.softDelete).not.toHaveBeenCalled()
    })
  })

  describe('updateStudent()', () => {
    it('should update student details and publish StudentUpdated event', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockRepo.findById.mockResolvedValue({
        id: 'student_1',
        fullName: 'Nguyen Van A',
        email: 'old@gmail.com',
        status: 'ACTIVE',
        organizationId: 'org_test',
      })
      mockRepo.update.mockResolvedValue({
        id: 'student_1',
        fullName: 'Nguyen Van A Updated',
        email: 'new@gmail.com',
        status: 'ACTIVE',
        organizationId: 'org_test',
      })
      mockEvents.publishUpdated.mockResolvedValue(undefined)

      const result = await service.updateStudent(adminCtx, 'student_1', {
        fullName: 'Nguyen Van A Updated',
        email: 'new@gmail.com',
      })

      expect(result.fullName).toBe('Nguyen Van A Updated')
      expect(mockEvents.publishUpdated).toHaveBeenCalledOnce()
    })

    it('should reject deactivation if student has active or waitlisted class enrollments', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockRepo.findById.mockResolvedValue({
        id: 'student_1',
        status: 'ACTIVE',
        organizationId: 'org_test',
      })
      mockRepo.countActiveEnrollments = vi.fn().mockResolvedValue(2) // 2 active enrollments

      await expect(
        service.updateStudent(adminCtx, 'student_1', { status: 'INACTIVE' }),
      ).rejects.toThrow('Cannot deactivate student: student has 2 active or waitlisted class enrollment(s)')

      expect(mockRepo.update).not.toHaveBeenCalled()
    })

    it('should allow deactivation if student has 0 active enrollments', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockRepo.findById.mockResolvedValue({
        id: 'student_1',
        status: 'ACTIVE',
        organizationId: 'org_test',
      })
      mockRepo.countActiveEnrollments = vi.fn().mockResolvedValue(0)
      mockRepo.update.mockResolvedValue({
        id: 'student_1',
        status: 'INACTIVE',
        organizationId: 'org_test',
      })
      mockEvents.publishUpdated.mockResolvedValue(undefined)

      const result = await service.updateStudent(adminCtx, 'student_1', { status: 'INACTIVE' })
      expect(result.status).toBe('INACTIVE')
      expect(mockRepo.update).toHaveBeenCalledOnce()
    })

    it('should allow explicit reactivation INACTIVE → ACTIVE', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockRepo.findById.mockResolvedValue({
        id: 'student_1',
        status: 'INACTIVE',
        organizationId: 'org_test',
      })
      mockRepo.update.mockResolvedValue({
        id: 'student_1',
        status: 'ACTIVE',
        organizationId: 'org_test',
      })
      mockEvents.publishUpdated.mockResolvedValue(undefined)

      const result = await service.updateStudent(adminCtx, 'student_1', { status: 'ACTIVE' })
      expect(result.status).toBe('ACTIVE')
      expect(mockRepo.update).toHaveBeenCalledOnce()
    })

    it('should throw when user without student.write tries to update', async () => {

      mockPolicies.requireWrite.mockRejectedValue(
        new Error('Permission denied: student.write required'),
      )

      await expect(
        service.updateStudent(teacherCtx, 'student_1', { fullName: 'Hacker' }),
      ).rejects.toThrow('Permission denied')

      expect(mockRepo.update).not.toHaveBeenCalled()
    })
  })

  describe('getStudent()', () => {
    it('should return student for authorized user', async () => {
      mockPolicies.requireRead.mockResolvedValue(undefined)
      mockRepo.findById.mockResolvedValue({
        id: 'student_1',
        fullName: 'Nguyen Van A',
        organizationId: 'org_test',
      })

      const result = await service.getStudent(teacherCtx, 'student_1')
      expect(result.fullName).toBe('Nguyen Van A')
    })

    it('should throw when student not found', async () => {
      mockPolicies.requireRead.mockResolvedValue(undefined)
      mockRepo.findById.mockResolvedValue(null)

      await expect(service.getStudent(adminCtx, 'nonexistent')).rejects.toThrow(
        'Student not found',
      )
    })
  })
})

