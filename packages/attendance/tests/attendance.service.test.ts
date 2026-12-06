/**
 * tests/attendance.service.test.ts
 *
 * Unit tests cho AttendanceService business logic.
 *
 * Covers:
 *   - Permission denied (requireWrite)
 *   - recordAttendance() 6-step flow
 *   - Administrative lock: SESSION_CANCELLED, SESSION_COMPLETED, SESSION_NOT_FOUND
 *   - Enrollment checks: NOT_ENROLLED, WAITLISTED, CANCELLED
 *   - Financial lock: RECORD_LOCKED (lockedAt !== null)
 *   - Idempotency: không publish event khi status không đổi
 *   - No permission gate trong isSessionValid/isStudentEnrolled (ARCHITECTURE.md § 12)
 *   - bulkPrepareSession: idempotent, chỉ tạo record chưa có
 *   - lockSessionAttendance: publish event, trả về lockedCount
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AttendanceService } from '../src/attendance.service.ts'
import type { TenantContext, RecordAttendanceInput } from '../src/attendance.types.ts'
import { prisma } from '@stuvin/db'

vi.mock('@stuvin/db', () => {
  const txMock = {
    enrollment: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn().mockImplementation((args: { where: { id: string }; data: Record<string, unknown> }) =>
        Promise.resolve({ id: args.where.id, ...args.data })
      ),
      create: vi.fn().mockImplementation((args: { data: Record<string, unknown> }) =>
        Promise.resolve({ id: 'enr_created_1', ...args.data })
      ),
      count: vi.fn(),
    },
    attendanceRecord: {
      findFirst: vi.fn(),
      create: vi.fn().mockImplementation((args: { data: Record<string, unknown> }) =>
        Promise.resolve({ id: 'att_created_1', ...args.data })
      ),
      update: vi.fn().mockImplementation((args: { where: { id: string }; data: Record<string, unknown> }) =>
        Promise.resolve({ id: args.where.id, ...args.data })
      ),
    },
    classSession: {
      findFirst: vi.fn(),
    },
    classSchedule: {
      findFirst: vi.fn(),
    },
    customerProfile: {
      findFirst: vi.fn(),
    },
    entitlement: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    creditLedgerEntry: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation((args: any) => Promise.resolve({ id: 'cle_mock_1', ...args.data })),
    },
    auditLogBusiness: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation((args: any) => Promise.resolve({ id: 'audit_mock_1', ...args.data })),
    },
  }

  return {
    prisma: {
      $transaction: vi.fn((callback: (tx: typeof txMock) => unknown) => callback(txMock)),
      ...txMock,
    },
  }
})

// ----------------------------------------------------------------
// Context fixtures
// ----------------------------------------------------------------

const adminCtx: TenantContext = {
  organizationId: 'org_test',
  userId: 'user_admin',
  role: 'ADMIN',
  permissions: ['attendance.read', 'attendance.write', 'attendance.lock'],
}

const receptionCtx: TenantContext = {
  organizationId: 'org_test',
  userId: 'user_reception',
  role: 'STAFF',
  permissions: ['attendance.read', 'attendance.write'],
}

const viewerCtx: TenantContext = {
  organizationId: 'org_test',
  userId: 'user_viewer',
  role: 'VIEWER',
  permissions: ['attendance.read'],
}

// ----------------------------------------------------------------
// Helper factories
// ----------------------------------------------------------------

const makeRecord = (overrides: Record<string, unknown> = {}) => ({
  id: 'record_1',
  organizationId: 'org_test',
  classSessionId: 'session_1',
  studentId: 'student_1',
  status: 'PENDING',
  note: null,
  recordedBy: 'user_reception',
  lastModifiedBy: null,
  lockedAt: null,
  lockedBy: null,
  deletedAt: null,
  deletedBy: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
})

const defaultInput: RecordAttendanceInput = {
  classSessionId: 'session_1',
  classScheduleId: 'schedule_1',
  studentId: 'student_1',
  status: 'PRESENT',
}

// ----------------------------------------------------------------
// Mocks
// ----------------------------------------------------------------

const mockRepo = {
  findById: vi.fn(),
  findExistingRecord: vi.fn(),
  findIncludingDeletedForRestore: vi.fn(),
  findSessionAttendance: vi.fn(),
  findStudentAttendance: vi.fn(),
  createRecord: vi.fn(),
  updateRecord: vi.fn(),
  restoreRecord: vi.fn(),
  lockRecord: vi.fn(),
  lockSessionRecords: vi.fn(),
  softDelete: vi.fn(),
}

const mockPolicies = {
  requireRead: vi.fn(),
  requireWrite: vi.fn(),
  requireLock: vi.fn(),
  canModifyRecord: vi.fn(),
  isAlreadyLocked: vi.fn(),
}

const mockEvents = {
  publishAttendanceRecorded: vi.fn(),
  publishAttendanceLocked: vi.fn(),
}

const mockClassService = {
  isSessionValid: vi.fn(),
  isStudentEnrolled: vi.fn(),
  enrollStudent: vi.fn(),
  cancelEnrollment: vi.fn(),
  getSession: vi.fn(),
  listSessions: vi.fn(),
  createSession: vi.fn(),
  updateSession: vi.fn(),
  cancelSession: vi.fn(),
}

// ----------------------------------------------------------------
// Setup
// ----------------------------------------------------------------

let service: AttendanceService

beforeEach(() => {
  vi.clearAllMocks()
  service = new AttendanceService(
    mockRepo as any,
    mockPolicies as any,
    mockEvents as any,
    mockClassService as any,
  )

  // Declared unit fixture: each queried participant has a current active profile.
  vi.mocked(prisma.customerProfile.findFirst).mockImplementation((args: any) => Promise.resolve({
    id: args.where.id,
    organizationId: args.where.organizationId,
    status: 'ACTIVE',
    deletedAt: null,
    archivedAt: null,
  }) as never)

  // Happy-path defaults
  mockPolicies.requireWrite.mockReturnValue(undefined)
  mockPolicies.requireRead.mockReturnValue(undefined)
  mockPolicies.requireLock.mockReturnValue(undefined)
  mockPolicies.canModifyRecord.mockReturnValue({ modifiable: true })
  mockClassService.isSessionValid.mockResolvedValue({ valid: true })
  mockClassService.isStudentEnrolled.mockResolvedValue({ enrolled: true })
  mockClassService.enrollStudent.mockResolvedValue({
    id: 'enr_mock_created',
    organizationId: 'org_test',
    customerProfileId: 'cust_prof_1',
    classScheduleId: 'schedule_1',
    classSessionId: 'session_walkin',
    status: 'ACTIVE',
    entitlementId: 'ent_walkin',
  })
  mockClassService.cancelEnrollment.mockResolvedValue({})
  mockRepo.findIncludingDeletedForRestore.mockImplementation((...args: any[]) => mockRepo.findExistingRecord(...args))
  mockRepo.findExistingRecord.mockResolvedValue(null) // no existing record
  mockRepo.createRecord.mockResolvedValue(makeRecord({ status: 'PRESENT' }))
  mockRepo.updateRecord.mockResolvedValue(makeRecord({ status: 'PRESENT' }))
  mockEvents.publishAttendanceRecorded.mockResolvedValue(undefined)
  mockEvents.publishAttendanceLocked.mockResolvedValue(undefined)
})

// ================================================================
// recordAttendance() — Happy path
// ================================================================

describe('recordAttendance() — happy path', () => {
  it('creates new record when no existing record', async () => {
    mockRepo.findExistingRecord.mockResolvedValue(null)
    mockRepo.createRecord.mockResolvedValue(makeRecord({ status: 'PRESENT' }))

    const result = await service.recordAttendance(adminCtx, defaultInput)

    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.record.status).toBe('PRESENT')
      expect(result.statusChanged).toBe(true) // null → PRESENT
    }
    expect(mockRepo.createRecord).toHaveBeenCalledOnce()
    expect(mockRepo.updateRecord).not.toHaveBeenCalled()
  })

  it('updates existing PENDING record', async () => {
    mockRepo.findExistingRecord.mockResolvedValue({ id: 'record_1', status: 'PENDING', lockedAt: null, lockedBy: null, deletedAt: null })
    mockRepo.updateRecord.mockResolvedValue(makeRecord({ status: 'PRESENT' }))

    const result = await service.recordAttendance(adminCtx, defaultInput)

    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.statusChanged).toBe(true) // PENDING → PRESENT
    }
    expect(mockRepo.updateRecord).toHaveBeenCalledOnce()
    expect(mockRepo.restoreRecord).not.toHaveBeenCalled()
    expect(mockRepo.createRecord).not.toHaveBeenCalled()
  })

  it('publishes event when status changes', async () => {
    mockRepo.findExistingRecord.mockResolvedValue(null)
    mockRepo.createRecord.mockResolvedValue(makeRecord({ status: 'PRESENT' }))

    await service.recordAttendance(adminCtx, defaultInput)

    expect(mockEvents.publishAttendanceRecorded).toHaveBeenCalledOnce()
    const eventPayload = mockEvents.publishAttendanceRecorded.mock.calls[0]![0]
    expect(eventPayload.oldStatus).toBeNull()
    expect(eventPayload.newStatus).toBe('PRESENT')
    expect(eventPayload.classSessionId).toBe('session_1')
    expect(eventPayload.studentId).toBe('student_1')
  })

  it('permission check called before any domain logic', async () => {
    await service.recordAttendance(adminCtx, defaultInput)
    expect(mockPolicies.requireWrite).toHaveBeenCalledOnce()
  })
})

// ================================================================
// recordAttendance() — Idempotency
// ================================================================

describe('recordAttendance() — idempotency (status không đổi → không publish)', () => {
  it('does NOT publish event when status is unchanged (PRESENT → PRESENT)', async () => {
    mockRepo.findExistingRecord.mockResolvedValue({
      id: 'record_1', status: 'PRESENT', lockedAt: null, lockedBy: null, deletedAt: null,
    })
    mockRepo.updateRecord.mockResolvedValue(makeRecord({ status: 'PRESENT' }))

    const result = await service.recordAttendance(adminCtx, { ...defaultInput, status: 'PRESENT' })

    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.statusChanged).toBe(false)
    }
    // QUAN TRỌNG: không publish event — tránh tính lương trùng
    expect(mockEvents.publishAttendanceRecorded).not.toHaveBeenCalled()
    // Nhưng vẫn write (idempotent write — note có thể thay đổi dù status không đổi)
    expect(mockRepo.updateRecord).toHaveBeenCalledOnce()
    expect(mockRepo.restoreRecord).not.toHaveBeenCalled()
  })
})

// ================================================================
// recordAttendance() — Administrative lock (class domain)
// Hai loại lock phải cho ra reason codes KHÁC NHAU
// ================================================================

describe('recordAttendance() — administrative lock (SESSION_*, từ class/)', () => {
  it('returns SESSION_NOT_FOUND when session does not exist', async () => {
    mockClassService.isSessionValid.mockResolvedValue({ valid: false, reason: 'NOT_FOUND' })

    const result = await service.recordAttendance(adminCtx, defaultInput)
    expect(result).toEqual({ success: false, reason: 'SESSION_NOT_FOUND' })
    expect(mockRepo.findExistingRecord).not.toHaveBeenCalled()
  })

  it('returns SESSION_CANCELLED when session is administratively cancelled', async () => {
    mockClassService.isSessionValid.mockResolvedValue({ valid: false, reason: 'CANCELLED' })

    const result = await service.recordAttendance(adminCtx, defaultInput)
    expect(result).toEqual({ success: false, reason: 'SESSION_CANCELLED' })
    expect(mockRepo.createRecord).not.toHaveBeenCalled()
  })

  it('returns SESSION_COMPLETED when session is administratively completed', async () => {
    mockClassService.isSessionValid.mockResolvedValue({ valid: false, reason: 'COMPLETED' })

    const result = await service.recordAttendance(adminCtx, defaultInput)
    expect(result).toEqual({ success: false, reason: 'SESSION_COMPLETED' })
    expect(mockRepo.createRecord).not.toHaveBeenCalled()
  })
})

// ================================================================
// recordAttendance() — Enrollment checks
// ================================================================

describe('recordAttendance() — enrollment checks', () => {
  it('returns NOT_ENROLLED when student has no enrollment', async () => {
    mockClassService.isStudentEnrolled.mockResolvedValue({ enrolled: false, reason: 'NOT_FOUND' })

    const result = await service.recordAttendance(adminCtx, defaultInput)
    expect(result).toEqual({ success: false, reason: 'NOT_ENROLLED' })
    expect(mockRepo.findExistingRecord).not.toHaveBeenCalled()
  })

  it('returns WAITLISTED — chưa chính thức trong lớp', async () => {
    mockClassService.isStudentEnrolled.mockResolvedValue({ enrolled: false, reason: 'WAITLISTED' })

    const result = await service.recordAttendance(adminCtx, defaultInput)
    expect(result).toEqual({ success: false, reason: 'WAITLISTED' })
  })

  it('returns ENROLLMENT_CANCELLED', async () => {
    mockClassService.isStudentEnrolled.mockResolvedValue({ enrolled: false, reason: 'CANCELLED' })

    const result = await service.recordAttendance(adminCtx, defaultInput)
    expect(result).toEqual({ success: false, reason: 'ENROLLMENT_CANCELLED' })
  })
})

// ================================================================
// recordAttendance() — Financial lock (attendance domain)
// KHÁC với administrative lock — đây là khóa tài chính
// ================================================================

describe('recordAttendance() — financial lock (RECORD_LOCKED, từ attendance/)', () => {
  it('returns RECORD_LOCKED when record has lockedAt — không cho sửa sau khi payroll tính', async () => {
    const lockedRecord = {
      id: 'record_1',
      status: 'PRESENT',
      lockedAt: new Date('2026-08-01T00:00:00Z'),
      lockedBy: 'payroll_system',
    }
    mockRepo.findExistingRecord.mockResolvedValue(lockedRecord)
    mockPolicies.canModifyRecord.mockReturnValue({
      modifiable: false,
      reason: 'FINANCIAL_LOCK',
      lockedAt: lockedRecord.lockedAt,
      lockedBy: lockedRecord.lockedBy,
    })

    const result = await service.recordAttendance(adminCtx, defaultInput)
    expect(result).toEqual({ success: false, reason: 'RECORD_LOCKED' })
    // Quan trọng: không được write sau khi check lock
    expect(mockRepo.updateRecord).not.toHaveBeenCalled()
    expect(mockRepo.createRecord).not.toHaveBeenCalled()
    expect(mockEvents.publishAttendanceRecorded).not.toHaveBeenCalled()
  })

  it('FINANCIAL_LOCK ≠ SESSION_CANCELLED — 2 lý do hoàn toàn khác nhau', async () => {
    // Scenario: session vẫn ONGOING, nhưng record đã bị lock bởi payroll
    mockClassService.isSessionValid.mockResolvedValue({ valid: true }) // session OK
    const lockedRecord = { id: 'r1', status: 'PRESENT', lockedAt: new Date(), lockedBy: 'payroll' }
    mockRepo.findExistingRecord.mockResolvedValue(lockedRecord)
    mockPolicies.canModifyRecord.mockReturnValue({
      modifiable: false, reason: 'FINANCIAL_LOCK', lockedAt: lockedRecord.lockedAt, lockedBy: 'payroll',
    })

    const result = await service.recordAttendance(adminCtx, defaultInput)

    // Phải là RECORD_LOCKED, không phải SESSION_CANCELLED
    expect(result).toEqual({ success: false, reason: 'RECORD_LOCKED' })
    expect(result).not.toEqual({ success: false, reason: 'SESSION_CANCELLED' })
  })
})

// ================================================================
// Permission checks
// ================================================================

describe('Permission checks', () => {
  it('throws if ctx lacks attendance.write', async () => {
    mockPolicies.requireWrite.mockImplementation(() => {
      throw new Error("Permission denied: 'attendance.write' required")
    })

    await expect(service.recordAttendance(viewerCtx, defaultInput)).rejects.toThrow(
      'attendance.write',
    )
    expect(mockClassService.isSessionValid).not.toHaveBeenCalled()
  })

  it('throws on lockSessionAttendance without attendance.lock', async () => {
    mockPolicies.requireLock.mockImplementation(() => {
      throw new Error("Permission denied: 'attendance.lock' required")
    })

    await expect(
      service.lockSessionAttendance(receptionCtx, {
        classSessionId: 'session_1',
        lockedBy: 'system',
      }),
    ).rejects.toThrow('attendance.lock')
  })
})

// ================================================================
// lockSessionAttendance() — payroll lock
// ================================================================

describe('lockSessionAttendance()', () => {
  it('locks all records and publishes event', async () => {
    mockRepo.lockSessionRecords.mockResolvedValue(5)

    const result = await service.lockSessionAttendance(adminCtx, {
      classSessionId: 'session_1',
      lockedBy: 'payroll_system',
    })

    expect(result).toEqual({ lockedCount: 5 })
    expect(mockRepo.lockSessionRecords).toHaveBeenCalledWith(
      adminCtx,
      'session_1',
      expect.any(Date),
      'payroll_system',
    )
    expect(mockEvents.publishAttendanceLocked).toHaveBeenCalledOnce()
    const payload = mockEvents.publishAttendanceLocked.mock.calls[0]![0]
    expect(payload.recordCount).toBe(5)
    expect(payload.classSessionId).toBe('session_1')
  })

  it('is idempotent: returns 0 lockedCount when all records already locked', async () => {
    mockRepo.lockSessionRecords.mockResolvedValue(0)

    const result = await service.lockSessionAttendance(adminCtx, {
      classSessionId: 'session_1',
      lockedBy: 'payroll_system',
    })

    expect(result).toEqual({ lockedCount: 0 })
    expect(mockEvents.publishAttendanceLocked).toHaveBeenCalledOnce() // vẫn publish, payload có count=0
  })
})

// ================================================================
// deleteRecord() — delete guard (quan trọng: xóa còn nguy hiểm hơn update)
// ================================================================

describe('deleteRecord() — lock guard prevents deletion of locked records', () => {
  it('throws with financial lock message when record is locked — cannot bypass via delete', async () => {
    const lockedRecord = makeRecord({
      id: 'record_locked',
      status: 'PRESENT',
      lockedAt: new Date('2026-08-01T00:00:00Z'),
      lockedBy: 'system:payroll-worker',
    })
    mockRepo.findById.mockResolvedValue(lockedRecord)
    mockPolicies.canModifyRecord.mockReturnValue({
      modifiable: false,
      reason: 'FINANCIAL_LOCK',
      lockedAt: lockedRecord.lockedAt,
      lockedBy: 'system:payroll-worker',
    })

    await expect(service.deleteRecord(adminCtx, 'record_locked')).rejects.toThrow(
      'financially locked',
    )
    // Không được softDelete khi đã lock
    expect(mockRepo.softDelete).not.toHaveBeenCalled()
  })

  it('allows deletion of unlocked record', async () => {
    const unlockedRecord = makeRecord({ id: 'record_unlocked', status: 'PENDING', lockedAt: null })
    mockRepo.findById.mockResolvedValue(unlockedRecord)
    mockPolicies.canModifyRecord.mockReturnValue({ modifiable: true })
    mockRepo.softDelete = vi.fn().mockResolvedValue(undefined)

    await service.deleteRecord(adminCtx, 'record_unlocked')

    expect(mockRepo.softDelete).toHaveBeenCalledWith(adminCtx, 'record_unlocked')
  })

  it('throws NOT_FOUND when record does not exist', async () => {
    mockRepo.findById.mockResolvedValue(null)

    await expect(service.deleteRecord(adminCtx, 'nonexistent')).rejects.toThrow(
      'AttendanceRecord not found',
    )
    expect(mockRepo.softDelete).not.toHaveBeenCalled()
  })
})

// ================================================================
// P0 — REGRESSION: RE-ENROLLMENT & WAITLIST ELIGIBILITY GATES
// ================================================================

describe('P0 Eligibility Gates — Re-Enrollment & Waitlist Hardening', () => {
  it('allows attendance when student has historical CANCELLED enrollment but current ACTIVE enrollment', async () => {
    mockClassService.isSessionValid.mockResolvedValue({ valid: true })
    mockClassService.isStudentEnrolled.mockResolvedValue({ enrolled: true }) // Active enrollment prioritized
    mockRepo.findExistingRecord.mockResolvedValue(null)
    mockRepo.createRecord.mockResolvedValue(makeRecord({ id: 'rec_active', status: 'PRESENT' }))

    const result = await service.recordAttendance(receptionCtx, {
      classSessionId: 'session_1',
      classScheduleId: 'schedule_1',
      studentId: 'student_reenrolled',
      status: 'PRESENT',
    })

    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.record.id).toBe('rec_active')
    }
    expect(mockEvents.publishAttendanceRecorded).toHaveBeenCalledOnce()
  })

  it('rejects attendance when current enrollment is WAITLISTED (even if historical CANCELLED exists)', async () => {
    mockClassService.isSessionValid.mockResolvedValue({ valid: true })
    mockClassService.isStudentEnrolled.mockResolvedValue({ enrolled: false, reason: 'WAITLISTED' })

    const result = await service.recordAttendance(receptionCtx, {
      classSessionId: 'session_1',
      classScheduleId: 'schedule_1',
      studentId: 'student_waitlisted',
      status: 'PRESENT',
    })

    expect(result).toEqual({ success: false, reason: 'WAITLISTED' })
    expect(mockRepo.createRecord).not.toHaveBeenCalled()
    expect(mockEvents.publishAttendanceRecorded).not.toHaveBeenCalled()
  })
})

// ================================================================
// SANITY CHECKS — RESTORE EVENT SEMANTICS & LOCK SAFETY
// ================================================================

describe('Sanity Checks — Restore Event Semantics & Lock Safety', () => {
  it('restores soft-deleted PRESENT record with exactly ONE event, and second call produces NO duplicate event', async () => {
    mockClassService.isSessionValid.mockResolvedValue({ valid: true })
    mockClassService.isStudentEnrolled.mockResolvedValue({ enrolled: true })

    // 1. Soft-deleted record in DB
    const softDeletedRecord = makeRecord({
      id: 'rec_soft_deleted',
      status: 'PRESENT',
      deletedAt: new Date('2026-08-09T00:00:00Z'),
      deletedBy: 'user_a',
    })
    mockRepo.findExistingRecord.mockResolvedValue(softDeletedRecord)
    mockRepo.restoreRecord.mockResolvedValue(makeRecord({ id: 'rec_soft_deleted', status: 'PRESENT', deletedAt: null, deletedBy: null }))

    // First call: recordAttendance(PRESENT) on soft-deleted record
    const result1 = await service.recordAttendance(receptionCtx, defaultInput)

    expect(result1.success).toBe(true)
    if (result1.success) {
      expect(result1.statusChanged).toBe(true)
    }
    expect(mockRepo.restoreRecord).toHaveBeenCalledOnce()
    expect(mockEvents.publishAttendanceRecorded).toHaveBeenCalledOnce()

    vi.clearAllMocks()

    // Second call: immediate recordAttendance(PRESENT) on now-active record
    const activeRecord = makeRecord({ id: 'rec_soft_deleted', status: 'PRESENT', deletedAt: null, deletedBy: null })
    mockRepo.findExistingRecord.mockResolvedValue(activeRecord)
    mockRepo.updateRecord.mockResolvedValue(activeRecord)

    const result2 = await service.recordAttendance(receptionCtx, defaultInput)

    expect(result2.success).toBe(true)
    if (result2.success) {
      expect(result2.statusChanged).toBe(false)
    }
    expect(mockRepo.updateRecord).toHaveBeenCalledOnce()
    expect(mockRepo.restoreRecord).not.toHaveBeenCalled()
    expect(mockEvents.publishAttendanceRecorded).not.toHaveBeenCalled()
  })

  it('lock safety: cannot resurrect or modify a financially locked soft-deleted record', async () => {
    mockClassService.isSessionValid.mockResolvedValue({ valid: true })
    mockClassService.isStudentEnrolled.mockResolvedValue({ enrolled: true })

    const lockedSoftDeletedRecord = makeRecord({
      id: 'rec_locked_deleted',
      status: 'PRESENT',
      lockedAt: new Date('2026-08-01T00:00:00Z'),
      lockedBy: 'payroll_worker',
      deletedAt: new Date('2026-08-09T00:00:00Z'),
    })
    mockRepo.findExistingRecord.mockResolvedValue(lockedSoftDeletedRecord)
    mockPolicies.canModifyRecord.mockReturnValue({ modifiable: false, reason: 'RECORD_LOCKED' })

    const result = await service.recordAttendance(receptionCtx, defaultInput)

    expect(result).toEqual({ success: false, reason: 'RECORD_LOCKED' })
    expect(mockRepo.restoreRecord).not.toHaveBeenCalled()
    expect(mockRepo.createRecord).not.toHaveBeenCalled()
  })

  // ----------------------------------------------------------------
  // markAttendance() & quickWalkInBooking() tests
  // ----------------------------------------------------------------
  describe('markAttendance() & quickWalkInBooking()', () => {
    it('markAttendance: marks enrollment as ATTENDED and creates AttendanceRecord with checkInMethod MANUAL', async () => {
      mockPolicies.requireWrite.mockReturnValue(undefined)

      const mockEnrollment = {
        id: 'enr_1',
        organizationId: 'org_test',
        customerProfileId: 'student_1',
        classScheduleId: 'schedule_1',
        classSessionId: 'session_1',
        status: 'BOOKED',
      }

      vi.mocked(prisma.enrollment.findUnique).mockResolvedValue(mockEnrollment as never)
      vi.mocked(prisma.attendanceRecord.findFirst).mockResolvedValue(null)

      const result = await service.markAttendance(receptionCtx, 'enr_1', 'ATTENDED', 'user_reception', {
        note: 'Check-in đúng giờ',
        checkInMethod: 'MANUAL',
      })

      expect(result.success).toBe(true)
      expect(result.enrollment).toBeDefined()
      expect(result.attendanceRecord).toBeDefined()
      expect(mockEvents.publishAttendanceRecorded).toHaveBeenCalledOnce()
    })

    it('markAttendance: marks enrollment as NO_SHOW and records status ABSENT', async () => {
      mockPolicies.requireWrite.mockReturnValue(undefined)

      const mockEnrollment = {
        id: 'enr_2',
        organizationId: 'org_test',
        customerProfileId: 'student_2',
        classScheduleId: 'schedule_1',
        classSessionId: 'session_1',
        status: 'ACTIVE',
      }

      vi.mocked(prisma.enrollment.findUnique).mockResolvedValue(mockEnrollment as never)
      vi.mocked(prisma.attendanceRecord.findFirst).mockResolvedValue(null)

      const result = await service.markAttendance(receptionCtx, 'enr_2', 'NO_SHOW', 'user_reception', {
        note: 'Khách không đến',
      })

      expect(result.success).toBe(true)
      expect(result.enrollment).toBeDefined()
      expect(result.attendanceRecord).toBeDefined()
      expect(mockEvents.publishAttendanceRecorded).toHaveBeenCalledWith(
        expect.objectContaining({
          newStatus: 'ABSENT',
        })
      )
    })

    it('markAttendance: rejects an unavailable profile (including a filtered soft-deleted profile) before attendance, enrollment or event writes', async () => {
      vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({
        id: 'enr_blocked',
        organizationId: 'org_test',
        customerProfileId: 'student_1',
        classScheduleId: 'schedule_1',
        classSessionId: 'session_1',
        status: 'BOOKED',
      } as never)
      vi.mocked(prisma.customerProfile.findFirst).mockResolvedValue(null)

      await expect(service.markAttendance(receptionCtx, 'enr_blocked', 'ATTENDED', 'user_reception', {
        checkInMethod: 'KIOSK',
      })).rejects.toThrow('CUSTOMER_INACTIVE_OR_DELETED')

      expect(prisma.attendanceRecord.create).not.toHaveBeenCalled()
      expect(prisma.attendanceRecord.update).not.toHaveBeenCalled()
      expect(prisma.enrollment.update).not.toHaveBeenCalled()
      expect(mockEvents.publishAttendanceRecorded).not.toHaveBeenCalled()
    })

    it('markAttendance: rejects an archived profile whose status is still ACTIVE before attendance, enrollment or event writes', async () => {
      vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({
        id: 'enr_blocked',
        organizationId: 'org_test',
        customerProfileId: 'student_1',
        classScheduleId: 'schedule_1',
        classSessionId: 'session_1',
        status: 'BOOKED',
      } as never)
      vi.mocked(prisma.customerProfile.findFirst).mockResolvedValue({ id: 'student_1', status: 'ACTIVE', deletedAt: null, archivedAt: new Date('2026-11-02T00:00:00.000Z') } as never)

      await expect(service.markAttendance(receptionCtx, 'enr_blocked', 'ATTENDED', 'user_reception', {
        checkInMethod: 'KIOSK',
      })).rejects.toThrow('CUSTOMER_INACTIVE_OR_DELETED')

      expect(prisma.attendanceRecord.create).not.toHaveBeenCalled()
      expect(prisma.attendanceRecord.update).not.toHaveBeenCalled()
      expect(prisma.enrollment.update).not.toHaveBeenCalled()
      expect(mockEvents.publishAttendanceRecorded).not.toHaveBeenCalled()
    })

    it('quickWalkInBooking: finds active entitlement, deducts 1 credit, creates ATTENDED enrollment & PRESENT attendance in 1 tx', async () => {
      mockPolicies.requireWrite.mockReturnValue(undefined)

      vi.mocked(prisma.classSession.findFirst).mockResolvedValue({
        id: 'session_walkin',
        classScheduleId: 'schedule_1',
        organizationId: 'org_test',
        status: 'SCHEDULED',
      } as never)

      vi.mocked(prisma.classSchedule.findFirst).mockResolvedValue({
        id: 'schedule_1',
        organizationId: 'org_test',
        maxCapacity: 20,
      } as never)

      vi.mocked(prisma.enrollment.count).mockResolvedValue(5)
      vi.mocked(prisma.enrollment.findFirst).mockResolvedValue(null)

      vi.mocked(prisma.customerProfile.findFirst).mockResolvedValue({
        id: 'cust_prof_1',
        status: 'ACTIVE',
        deletedAt: null,
        archivedAt: null,
      } as never)

      vi.mocked(prisma.entitlement.findFirst).mockResolvedValue({
        id: 'ent_walkin',
        organizationId: 'org_test',
        customerId: 'cust_prof_1',
        remainingCredits: 10,
        status: 'ACTIVE',
      } as never)

      vi.mocked(prisma.entitlement.findUnique).mockResolvedValue({
        id: 'ent_walkin',
        remainingCredits: 9,
      } as never)

      const result = await service.quickWalkInBooking(
        receptionCtx,
        'cust_prof_1',
        'session_walkin',
        'user_reception',
        {
          notes: 'Walk-in lễ tân quét thẻ',
        }
      )

      expect(result.success).toBe(true)
      expect(result.remainingCredits).toBe(9)
      expect(result.attendanceRecord).toBeDefined()
      expect(result.enrollment).toBeDefined()
      expect(mockEvents.publishAttendanceRecorded).toHaveBeenCalledWith(
        expect.objectContaining({
          newStatus: 'PRESENT',
        })
      )
    })

    it('soft attendance reversal: ACTIVE -> ATTENDED -> reversed -> restores ACTIVE', async () => {
      const record = makeRecord({
        id: 'att_active_reversal',
        status: 'PRESENT',
        enrollmentId: 'enr_canonical_active',
        note: 'Normal check-in',
      })
      mockRepo.findById.mockResolvedValue(record)
      mockPolicies.canModifyRecord.mockReturnValue({ modifiable: true })
      vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({
        id: 'enr_canonical_active',
        status: 'ATTENDED',
      } as never)

      await service.deleteRecord(adminCtx, 'att_active_reversal')

      expect(mockRepo.softDelete).toHaveBeenCalledWith(adminCtx, 'att_active_reversal')
      expect(prisma.enrollment.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'enr_canonical_active' },
          data: { status: 'ACTIVE' },
        })
      )
    })

    it('soft attendance reversal: legacy BOOKED -> ATTENDED -> reversed -> preserves legacy BOOKED via structured AuditLogBusiness', async () => {
      const record = makeRecord({
        id: 'att_legacy_reversal',
        status: 'PRESENT',
        enrollmentId: 'enr_legacy_booked',
        note: 'Legacy check-in without machine state tag',
      })
      mockRepo.findById.mockResolvedValue(record)
      mockPolicies.canModifyRecord.mockReturnValue({ modifiable: true })
      vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({
        id: 'enr_legacy_booked',
        status: 'ATTENDED',
      } as never)
      vi.mocked((prisma as any).auditLogBusiness.findFirst).mockResolvedValue({
        id: 'audit_provenance_1',
        entity: 'Enrollment',
        entityId: 'enr_legacy_booked',
        action: 'ATTENDANCE_LEGACY_PROVENANCE',
      } as never)

      await service.deleteRecord(adminCtx, 'att_legacy_reversal')

      expect(mockRepo.softDelete).toHaveBeenCalledWith(adminCtx, 'att_legacy_reversal')
      expect(prisma.enrollment.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'enr_legacy_booked' },
          data: { status: 'BOOKED' },
        })
      )
    })

    it('note mutation immunity: editing or deleting attendance note does NOT corrupt booking-state reversal', async () => {
      const mutatedRecord = makeRecord({
        id: 'att_mutated_note',
        status: 'PRESENT',
        enrollmentId: 'enr_legacy_mutated',
        note: 'Customer complained about AC temperature (user edited note completely)',
      })
      mockRepo.findById.mockResolvedValue(mutatedRecord)
      mockPolicies.canModifyRecord.mockReturnValue({ modifiable: true })
      vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({
        id: 'enr_legacy_mutated',
        status: 'ATTENDED',
      } as never)
      vi.mocked((prisma as any).auditLogBusiness.findFirst).mockResolvedValue({
        id: 'audit_provenance_2',
        entity: 'Enrollment',
        entityId: 'enr_legacy_mutated',
        action: 'ATTENDANCE_LEGACY_PROVENANCE',
      } as never)

      await service.deleteRecord(adminCtx, 'att_mutated_note')

      // Verifies restoration to BOOKED succeeded purely via structured AuditLogBusiness despite free-text note mutation
      expect(prisma.enrollment.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'enr_legacy_mutated' },
          data: { status: 'BOOKED' },
        })
      )
    })
  })
})
