import { describe, it, expect, beforeEach, vi } from 'vitest'
import { AttendanceService } from '../src/attendance.service.ts'
import { signSessionQrToken } from '@stuvin/crypto'
import type { TenantContext } from '../src/attendance.types.ts'

describe('QR Attendance Self Check-In Comprehensive Unit Tests', () => {
  const secretKey = 'test_secret_key_attendance_qr_token_32b'
  const keyResolver = (_ver: string) => secretKey

  const tenantCtx: TenantContext = {
    organizationId: 'org_studio1',
    userId: 'usr_student_parent',
    role: 'CUSTOMER',
    permissions: ['portal.read'],
  }

  const staffCtx: TenantContext = {
    organizationId: 'org_studio1',
    userId: 'usr_staff_admin',
    role: 'ADMIN',
    permissions: ['attendance.write'],
  }

  const mockRepo = {
    findById: vi.fn(),
    findSessionWithSchedule: vi.fn(),
    findCustomerStudentIds: vi.fn(),
    findExistingRecord: vi.fn(),
    createRecord: vi.fn(),
    updateRecord: vi.fn(),
    lockSessionRecords: vi.fn(),
    isFeatureFlagEnabled: vi.fn().mockResolvedValue(true),
    acquireAdvisoryLock: vi.fn().mockResolvedValue(undefined),
    withTransaction: vi.fn(async (callback) => callback(mockRepo, {})),
  } as any

  const mockPolicies = {
    requireWrite: vi.fn(),
    requireLock: vi.fn(),
    canModifyRecord: vi.fn((record) => {
      if (record.lockedAt) {
        return {
          modifiable: false,
          reason: 'FINANCIAL_LOCK',
          lockedAt: record.lockedAt,
          lockedBy: record.lockedBy,
        }
      }
      return { modifiable: true }
    }),
  } as any

  const mockEvents = {
    publishAttendanceRecorded: vi.fn(),
    publishAttendanceLocked: vi.fn(),
  } as any

  const mockClassService = {
    isSessionValid: vi.fn(),
    isStudentEnrolled: vi.fn(),
  } as any

  let service: AttendanceService

  beforeEach(() => {
    vi.clearAllMocks()
    service = new AttendanceService(mockRepo, mockPolicies, mockEvents, mockClassService)
  })

  it('generates a valid signed session QR token for staff', async () => {
    mockRepo.findSessionWithSchedule.mockResolvedValue({
      id: 'sess_1',
      classSchedule: { locationId: 'loc_main' },
    })

    const result = await service.generateSessionQr(staffCtx, 'sess_1', {
      secretKey,
      ttlSeconds: 60,
    })

    expect(result.token).toBeTypeOf('string')
    expect(result.payload.classSessionId).toBe('sess_1')
    expect(result.payload.organizationId).toBe('org_studio1')
    expect(result.payload.locationId).toBe('loc_main')
  })

  it('P0-11: rejects expired QR token', async () => {
    const { token } = signSessionQrToken(
      {
        organizationId: 'org_studio1',
        classSessionId: 'sess_1',
        locationId: 'loc_1',
        sessionVersion: 1,
      },
      secretKey,
      { ttlSeconds: -10 },
    )

    const res = await service.selfCheckIn(tenantCtx, { qrToken: token }, { keyResolver })
    expect(res).toEqual({ success: false, reason: 'QR_TOKEN_EXPIRED' })
  })

  it('P0-12: rejects tampered QR token signature', async () => {
    const { token } = signSessionQrToken(
      {
        organizationId: 'org_studio1',
        classSessionId: 'sess_1',
        locationId: 'loc_1',
        sessionVersion: 1,
      },
      secretKey,
    )

    const tampered = token.slice(0, -5) + 'xxxxx'
    const res = await service.selfCheckIn(tenantCtx, { qrToken: tampered }, { keyResolver })
    expect(res).toEqual({ success: false, reason: 'QR_TOKEN_INVALID' })
  })

  it('P0-13: rejects cross-tenant QR token', async () => {
    const { token } = signSessionQrToken(
      {
        organizationId: 'org_other_studio',
        classSessionId: 'sess_1',
        locationId: 'loc_1',
        sessionVersion: 1,
      },
      secretKey,
    )

    const res = await service.selfCheckIn(tenantCtx, { qrToken: token }, { keyResolver })
    expect(res).toEqual({ success: false, reason: 'CROSS_TENANT_REJECTED' })
  })

  it('P0-15: rejects non-enrolled student', async () => {
    const { token } = signSessionQrToken(
      {
        organizationId: 'org_studio1',
        classSessionId: 'sess_1',
        locationId: 'loc_1',
        sessionVersion: 1,
      },
      secretKey,
    )

    const startsAt = new Date(Date.now() + 5 * 60 * 1000)
    const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000)

    mockRepo.findSessionWithSchedule.mockResolvedValue({
      id: 'sess_1',
      classScheduleId: 'sch_1',
      status: 'SCHEDULED',
      startsAt,
      endsAt,
    })
    mockClassService.isSessionValid.mockResolvedValue({ valid: true })
    mockRepo.findCustomerStudentIds.mockResolvedValue(['stu_child1'])
    mockClassService.isStudentEnrolled.mockResolvedValue({ enrolled: false, reason: 'NOT_FOUND' })

    const res = await service.selfCheckIn(tenantCtx, { qrToken: token }, { keyResolver })
    expect(res).toEqual({ success: false, reason: 'NOT_ENROLLED' })
  })

  it('P0-16: rejects unauthorized user without associated student relationship', async () => {
    const { token } = signSessionQrToken(
      {
        organizationId: 'org_studio1',
        classSessionId: 'sess_1',
        locationId: 'loc_1',
        sessionVersion: 1,
      },
      secretKey,
    )

    mockRepo.findSessionWithSchedule.mockResolvedValue({
      id: 'sess_1',
      classScheduleId: 'sch_1',
      status: 'SCHEDULED',
      startsAt: new Date(),
      endsAt: new Date(Date.now() + 3600000),
    })
    mockClassService.isSessionValid.mockResolvedValue({ valid: true })
    mockRepo.findCustomerStudentIds.mockResolvedValue([]) // zero students linked

    const res = await service.selfCheckIn(tenantCtx, { qrToken: token }, { keyResolver })
    expect(res).toEqual({ success: false, reason: 'NO_AUTHORIZED_STUDENT' })
  })

  it('P0-17: rejects check-in outside server time window (too early / too late)', async () => {
    const { token } = signSessionQrToken(
      {
        organizationId: 'org_studio1',
        classSessionId: 'sess_1',
        locationId: 'loc_1',
        sessionVersion: 1,
      },
      secretKey,
    )

    const baseSession = {
      id: 'sess_1',
      classScheduleId: 'sch_1',
      status: 'SCHEDULED',
      startsAt: new Date('2026-08-20T10:00:00Z'),
      endsAt: new Date('2026-08-20T11:00:00Z'),
    }

    mockRepo.findSessionWithSchedule.mockResolvedValue(baseSession)
    mockClassService.isSessionValid.mockResolvedValue({ valid: true })
    mockRepo.findCustomerStudentIds.mockResolvedValue(['stu_1'])
    mockClassService.isStudentEnrolled.mockResolvedValue({ enrolled: true })

    // Too early: 45 minutes before start (cutoff is 30 mins)
    const tooEarly = new Date('2026-08-20T09:15:00Z')
    const resEarly = await service.selfCheckIn(
      tenantCtx,
      { qrToken: token },
      { keyResolver, now: tooEarly },
    )
    expect(resEarly).toEqual({ success: false, reason: 'CHECK_IN_TOO_EARLY' })

    // Too late: 30 minutes after end (cutoff is 15 mins)
    const tooLate = new Date('2026-08-20T11:30:00Z')
    const resLate = await service.selfCheckIn(
      tenantCtx,
      { qrToken: token },
      { keyResolver, now: tooLate },
    )
    expect(resLate).toEqual({ success: false, reason: 'CHECK_IN_TOO_LATE' })
  })

  it('P0-18: rejects cancelled or completed sessions', async () => {
    const { token } = signSessionQrToken(
      {
        organizationId: 'org_studio1',
        classSessionId: 'sess_1',
        locationId: 'loc_1',
        sessionVersion: 1,
      },
      secretKey,
    )

    mockRepo.findSessionWithSchedule.mockResolvedValue({
      id: 'sess_1',
      classScheduleId: 'sch_1',
      status: 'CANCELLED',
      startsAt: new Date(),
      endsAt: new Date(Date.now() + 3600000),
    })

    const res = await service.selfCheckIn(tenantCtx, { qrToken: token }, { keyResolver })
    expect(res).toEqual({ success: false, reason: 'SESSION_CANCELLED' })
  })

  it('P0-19: rejects check-in for payroll/financially locked attendance records', async () => {
    const { token } = signSessionQrToken(
      {
        organizationId: 'org_studio1',
        classSessionId: 'sess_1',
        locationId: 'loc_1',
        sessionVersion: 1,
      },
      secretKey,
    )

    const now = new Date('2026-08-20T10:05:00Z')
    mockRepo.findSessionWithSchedule.mockResolvedValue({
      id: 'sess_1',
      classScheduleId: 'sch_1',
      status: 'ONGOING',
      startsAt: new Date('2026-08-20T10:00:00Z'),
      endsAt: new Date('2026-08-20T11:00:00Z'),
    })
    mockClassService.isSessionValid.mockResolvedValue({ valid: true })
    mockRepo.findCustomerStudentIds.mockResolvedValue(['stu_1'])
    mockClassService.isStudentEnrolled.mockResolvedValue({ enrolled: true })

    mockRepo.findExistingRecord.mockResolvedValue({
      id: 'att_locked',
      status: 'PRESENT',
      lockedAt: new Date('2026-08-20T09:00:00Z'),
      lockedBy: 'usr_payroll_admin',
    })

    const res = await service.selfCheckIn(
      tenantCtx,
      { qrToken: token },
      { keyResolver, now },
    )
    expect(res).toEqual({ success: false, reason: 'RECORD_LOCKED' })
  })

  it('P0-20: duplicate scan returns existing canonical record idempotently', async () => {
    const { token } = signSessionQrToken(
      {
        organizationId: 'org_studio1',
        classSessionId: 'sess_1',
        locationId: 'loc_1',
        sessionVersion: 1,
      },
      secretKey,
    )

    const now = new Date('2026-08-20T10:05:00Z')
    mockRepo.findSessionWithSchedule.mockResolvedValue({
      id: 'sess_1',
      classScheduleId: 'sch_1',
      status: 'ONGOING',
      startsAt: new Date('2026-08-20T10:00:00Z'),
      endsAt: new Date('2026-08-20T11:00:00Z'),
    })
    mockClassService.isSessionValid.mockResolvedValue({ valid: true })
    mockRepo.findCustomerStudentIds.mockResolvedValue(['stu_1'])
    mockClassService.isStudentEnrolled.mockResolvedValue({ enrolled: true })

    mockRepo.findExistingRecord.mockResolvedValue({
      id: 'att_existing',
      status: 'PRESENT',
      lockedAt: null,
    })
    mockRepo.findById.mockResolvedValue({
      id: 'att_existing',
      status: 'PRESENT',
      classSessionId: 'sess_1',
      studentId: 'stu_1',
    })

    const res = await service.selfCheckIn(
      tenantCtx,
      { qrToken: token },
      { keyResolver, now },
    )

    expect(res.success).toBe(true)
    if (res.success) {
      expect(res.statusChanged).toBe(false)
      expect(res.record.id).toBe('att_existing')
    }
  })
})
