import { describe, it, expect } from 'vitest'
import {
  ALL_STUDIO_PERMISSIONS,
  ADMIN_PERMISSIONS,
  OPERATOR_PERMISSIONS,
  FRONT_DESK_PERMISSIONS,
  INSTRUCTOR_PERMISSIONS,
  isSettingsPermission,
} from '../src/permission'

describe('MSG-R1-005: Permissions Catalog Completeness for Inbox Domain', () => {
  it('includes inbox.redact and inbox.reconcile in ALL_STUDIO_PERMISSIONS', () => {
    expect(ALL_STUDIO_PERMISSIONS).toContain('inbox.redact')
    expect(ALL_STUDIO_PERMISSIONS).toContain('inbox.reconcile')
  })

  it('ensures inbox.redact and inbox.reconcile are treated as operational permissions (not settings)', () => {
    expect(isSettingsPermission('inbox.redact')).toBe(false)
    expect(isSettingsPermission('inbox.reconcile')).toBe(false)
  })

  it('grants inbox.redact and inbox.reconcile to ADMIN and OPERATOR roles', () => {
    expect(ADMIN_PERMISSIONS).toContain('inbox.redact')
    expect(ADMIN_PERMISSIONS).toContain('inbox.reconcile')

    expect(OPERATOR_PERMISSIONS).toContain('inbox.redact')
    expect(OPERATOR_PERMISSIONS).toContain('inbox.reconcile')
  })

  it('strictly excludes inbox.redact and inbox.reconcile from restricted FRONT_DESK and INSTRUCTOR roles', () => {
    expect(FRONT_DESK_PERMISSIONS).not.toContain('inbox.redact')
    expect(FRONT_DESK_PERMISSIONS).not.toContain('inbox.reconcile')

    expect(INSTRUCTOR_PERMISSIONS).not.toContain('inbox.redact')
    expect(INSTRUCTOR_PERMISSIONS).not.toContain('inbox.reconcile')
  })
})
