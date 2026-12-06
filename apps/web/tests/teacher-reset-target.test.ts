import { describe, expect, it } from 'vitest'
import { teacherResetUserId, type TeacherResetTarget } from '../lib/teacher-reset-target'

// Declared account-link DTO cases only; these do not exercise auth, PostgreSQL or email delivery.
const teacher = (overrides: Partial<TeacherResetTarget> = {}): TeacherResetTarget => ({
  organizationId: 'org-a', userId: null, deletedAt: null, staffProfileId: 'staff-a',
  staffProfile: { id: 'staff-a', organizationId: 'org-a', userId: 'account-a', deletedAt: null }, ...overrides,
})

describe('Teacher password reset account identity', () => {
  it('uses an explicit staff account link and supports the same direct account', () => {
    expect(teacherResetUserId('org-a', teacher())).toBe('account-a')
    expect(teacherResetUserId('org-a', teacher({ userId: 'account-a' }))).toBe('account-a')
  })
  it('supports a legacy direct account when there is no linked staff profile', () => {
    expect(teacherResetUserId('org-a', teacher({ userId: 'account-a', staffProfileId: null, staffProfile: null }))).toBe('account-a')
  })
  it('does not choose between conflicting direct and staff accounts', () => {
    expect(teacherResetUserId('org-a', teacher({ userId: 'account-b' }))).toBeNull()
  })
  it('does not infer an account from contact information or an unlinked profile', () => {
    expect(teacherResetUserId('org-a', teacher({ staffProfile: { ...teacher().staffProfile!, userId: null } }))).toBeNull()
    expect(teacherResetUserId('org-a', teacher({ staffProfileId: null, staffProfile: null }))).toBeNull()
  })
  it('rejects a joined staff account without its actual foreign-key link', () => {
    expect(teacherResetUserId('org-a', teacher({ staffProfileId: null }))).toBeNull()
  })
  it('rejects missing, deleted and foreign teachers', () => {
    expect(teacherResetUserId('org-a', null)).toBeNull()
    expect(teacherResetUserId('org-a', teacher({ deletedAt: new Date() }))).toBeNull()
    expect(teacherResetUserId('org-b', teacher())).toBeNull()
  })
  it('rejects deleted, foreign, mismatched and missing staff links even if a direct account is present', () => {
    for (const staffProfile of [null, { ...teacher().staffProfile!, deletedAt: new Date() }, { ...teacher().staffProfile!, organizationId: 'org-b' }, { ...teacher().staffProfile!, id: 'other' }]) {
      expect(teacherResetUserId('org-a', teacher({ userId: 'account-a', staffProfile }))).toBeNull()
    }
  })
})
