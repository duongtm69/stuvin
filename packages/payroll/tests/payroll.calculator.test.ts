/**
 * tests/payroll.calculator.test.ts
 *
 * Unit tests cho pure calculator functions — không cần mock DB, không cần DI.
 * Chạy trong milliseconds. Đây là điểm mạnh của việc tách payroll.calculator.ts riêng.
 */

import { describe, it, expect } from 'vitest'
import {
  resolveEffectiveTeacher,
  findRateForPeriod,
  calculateBaseSalary,
  calculatePerSession,
  sumComponents,
  buildPeriodLabel,
} from '../src/payroll.calculator'
import type { SessionForPayroll, PayConfigSnapshot } from '../src/payroll.types'

// ================================================================
// Test helpers
// ================================================================

function makeSession(overrides: Partial<SessionForPayroll> = {}): SessionForPayroll {
  return {
    id: 'session_1',
    startsAt: new Date('2026-08-10T09:00:00Z'),
    overrideTeacherId: null,
    scheduleTeacherId: 'teacher_A',
    ...overrides,
  }
}

const baseConfig: PayConfigSnapshot = {
  baseSalary: 5_000_000,
  ratePerSession: 150_000,
  currency: 'VND',
}

const periodStart = new Date('2026-08-01T00:00:00Z')

// ================================================================
// resolveEffectiveTeacher
// ================================================================

describe('resolveEffectiveTeacher()', () => {
  it('returns scheduleTeacherId when no override', () => {
    const session = makeSession({ overrideTeacherId: null, scheduleTeacherId: 'teacher_A' })
    expect(resolveEffectiveTeacher(session)).toBe('teacher_A')
  })

  it('returns overrideTeacherId when override is set — substitute teacher wins', () => {
    const session = makeSession({
      overrideTeacherId: 'teacher_B',
      scheduleTeacherId: 'teacher_A',
    })
    expect(resolveEffectiveTeacher(session)).toBe('teacher_B')
    // Giáo viên gốc (A) không nhận PER_SESSION buổi này
    expect(resolveEffectiveTeacher(session)).not.toBe('teacher_A')
  })

  it('handles mixed session list correctly', () => {
    const sessions = [
      makeSession({ id: 's1', overrideTeacherId: null, scheduleTeacherId: 'teacher_A' }),
      makeSession({ id: 's2', overrideTeacherId: 'teacher_B', scheduleTeacherId: 'teacher_A' }),
      makeSession({ id: 's3', overrideTeacherId: null, scheduleTeacherId: 'teacher_A' }),
    ]
    const teachers = sessions.map(resolveEffectiveTeacher)
    expect(teachers).toEqual(['teacher_A', 'teacher_B', 'teacher_A'])
  })
})

// ================================================================
// findRateForPeriod
// ================================================================

describe('findRateForPeriod()', () => {
  it('returns the most recent config with effectiveFrom <= periodStart', () => {
    const configs = [
      { baseSalary: 5_000_000, ratePerSession: 150_000, currency: 'VND', effectiveFrom: new Date('2026-06-01'), effectiveTo: new Date('2026-08-01') },
      { baseSalary: 6_000_000, ratePerSession: 200_000, currency: 'VND', effectiveFrom: new Date('2026-09-01'), effectiveTo: null },
    ]
    // period_start = 2026-08-01 → chỉ config tháng 6 hợp lệ (tháng 9 chưa hiệu lực)
    const snapshot = findRateForPeriod(configs, periodStart)
    expect(snapshot.baseSalary).toBe(5_000_000)
    expect(snapshot.ratePerSession).toBe(150_000)
  })

  it('if rate changes mid-month, uses rate at period_start — not the newer rate', () => {
    // Rate tăng vào 16/8, nhưng period_start là 1/8 → vẫn dùng rate cũ
    const configs = [
      { baseSalary: 5_000_000, ratePerSession: 150_000, currency: 'VND', effectiveFrom: new Date('2026-01-01'), effectiveTo: new Date('2026-08-16') },
      { baseSalary: 6_000_000, ratePerSession: 200_000, currency: 'VND', effectiveFrom: new Date('2026-08-16'), effectiveTo: null },
    ]
    const snapshot = findRateForPeriod(configs, periodStart) // periodStart = 2026-08-01
    // 2026-08-01 < 2026-08-16 → chỉ config tháng 1 hợp lệ
    expect(snapshot.baseSalary).toBe(5_000_000)
    expect(snapshot.ratePerSession).toBe(150_000)
  })

  it('throws when no config found at periodStart — clear error message', () => {
    const configs = [
      { baseSalary: 5_000_000, ratePerSession: 150_000, currency: 'VND', effectiveFrom: new Date('2026-09-01'), effectiveTo: null },
    ]
    expect(() => findRateForPeriod(configs, periodStart)).toThrow(
      'No TeacherPayConfig found',
    )
  })

  it('returns latest when multiple configs are valid', () => {
    const configs = [
      { baseSalary: 3_000_000, ratePerSession: 100_000, currency: 'VND', effectiveFrom: new Date('2025-01-01'), effectiveTo: new Date('2026-01-01') },
      { baseSalary: 5_000_000, ratePerSession: 150_000, currency: 'VND', effectiveFrom: new Date('2026-01-01'), effectiveTo: null },
    ]
    const snapshot = findRateForPeriod(configs, periodStart)
    expect(snapshot.baseSalary).toBe(5_000_000) // latest valid wins
  })
})

// ================================================================
// calculateBaseSalary
// ================================================================

describe('calculateBaseSalary()', () => {
  it('returns BASE_SALARY component with correct amount', () => {
    const comp = calculateBaseSalary(baseConfig, '8/2026')
    expect(comp).not.toBeNull()
    expect(comp!.type).toBe('BASE_SALARY')
    expect(comp!.amount).toBe(5_000_000)
    expect(comp!.description).toContain('8/2026')
  })

  it('returns null when baseSalary is null (PER_SESSION-only teacher)', () => {
    const config: PayConfigSnapshot = { baseSalary: null, ratePerSession: 150_000, currency: 'VND' }
    expect(calculateBaseSalary(config, '8/2026')).toBeNull()
  })

  it('returns null when baseSalary is 0', () => {
    const config: PayConfigSnapshot = { baseSalary: 0, ratePerSession: 150_000, currency: 'VND' }
    expect(calculateBaseSalary(config, '8/2026')).toBeNull()
  })
})

// ================================================================
// calculatePerSession
// ================================================================

describe('calculatePerSession()', () => {
  const sessions: SessionForPayroll[] = [
    makeSession({ id: 's1', overrideTeacherId: null, scheduleTeacherId: 'teacher_A' }),
    makeSession({ id: 's2', overrideTeacherId: null, scheduleTeacherId: 'teacher_A' }),
    makeSession({ id: 's3', overrideTeacherId: 'teacher_B', scheduleTeacherId: 'teacher_A' }),  // sub
    makeSession({ id: 's4', overrideTeacherId: null, scheduleTeacherId: 'teacher_B' }),
  ]

  it('counts only sessions where effective teacher = teacherId', () => {
    // teacher_A dạy s1, s2 (s3 do teacher_B thay)
    const comp = calculatePerSession(sessions, 'teacher_A', baseConfig, '8/2026')
    expect(comp).not.toBeNull()
    expect(comp!.sessionCount).toBe(2)
    expect(comp!.amount).toBe(2 * 150_000)
  })

  it('credits substitute teacher (overrideTeacherId) for replaced session', () => {
    // teacher_B dạy s3 (thay teacher_A) + s4 (lịch gốc)
    const comp = calculatePerSession(sessions, 'teacher_B', baseConfig, '8/2026')
    expect(comp).not.toBeNull()
    expect(comp!.sessionCount).toBe(2)
    expect(comp!.amount).toBe(2 * 150_000)
  })

  it('original teacher loses PER_SESSION for sessions they did not teach', () => {
    // teacher_A chỉ có 2 buổi (không phải 3), dù lịch gốc có 3 buổi
    const compA = calculatePerSession(sessions, 'teacher_A', baseConfig, '8/2026')
    expect(compA!.sessionCount).toBe(2) // không phải 3
  })

  it('snapshots rate from config — not recalculated later', () => {
    const comp = calculatePerSession(sessions, 'teacher_A', baseConfig, '8/2026')
    expect(comp!.ratePerSession).toBe(150_000) // snapshot tại tính
    expect(comp!.description).toContain('150') // rate visible trong description
  })

  it('returns null when ratePerSession is null (BASE_SALARY-only teacher)', () => {
    const config: PayConfigSnapshot = { baseSalary: 5_000_000, ratePerSession: null, currency: 'VND' }
    expect(calculatePerSession(sessions, 'teacher_A', config, '8/2026')).toBeNull()
  })

  it('returns null when teacher has no sessions in period', () => {
    const emptySessions: SessionForPayroll[] = []
    expect(calculatePerSession(emptySessions, 'teacher_A', baseConfig, '8/2026')).toBeNull()
  })
})

// ================================================================
// sumComponents
// ================================================================

describe('sumComponents()', () => {
  it('sums all component amounts correctly', () => {
    const components = [
      { type: 'BASE_SALARY' as const, amount: 5_000_000, description: 'Lương cứng' },
      { type: 'PER_SESSION' as const, amount: 300_000, sessionCount: 2, ratePerSession: 150_000, description: '2 buổi' },
      { type: 'ALLOWANCE' as const, amount: 500_000, description: 'Phụ cấp xăng' },
    ]
    expect(sumComponents(components)).toBe(5_800_000)
  })

  it('rounds to integer (VND — no decimal)', () => {
    const components = [
      { type: 'PER_SESSION' as const, amount: 150_000.7, sessionCount: 1, ratePerSession: 150_000.7, description: '' },
    ]
    expect(Number.isInteger(sumComponents(components))).toBe(true)
  })

  it('returns 0 for empty list', () => {
    expect(sumComponents([])).toBe(0)
  })
})

// ================================================================
// buildPeriodLabel
// ================================================================

describe('buildPeriodLabel()', () => {
  it('converts "2026-08" → "8/2026"', () => {
    expect(buildPeriodLabel('2026-08')).toBe('8/2026')
  })

  it('strips leading zero from month', () => {
    expect(buildPeriodLabel('2026-01')).toBe('1/2026')
  })
})
