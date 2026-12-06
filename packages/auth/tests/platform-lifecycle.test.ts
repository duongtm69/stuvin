/**
 * packages/auth/tests/platform-lifecycle.test.ts
 *
 * P2.1 Studio Subscription Lifecycle & Suspension Invariant Test Suite
 */
import { describe, it, expect } from 'vitest'
import { evaluateStudioLifecycle } from '../src/platform-lifecycle'

describe('P2.1 Studio Subscription Lifecycle & Suspension Matrix', () => {
  it('1. ACTIVE studio permits all operational and customer portal actions', () => {
    expect(evaluateStudioLifecycle('ACTIVE', 'staffLogin')).toBe(true)
    expect(evaluateStudioLifecycle('ACTIVE', 'dataRead')).toBe(true)
    expect(evaluateStudioLifecycle('ACTIVE', 'studentCheckin')).toBe(true)
    expect(evaluateStudioLifecycle('ACTIVE', 'classCreation')).toBe(true)
    expect(evaluateStudioLifecycle('ACTIVE', 'customerPortalBooking')).toBe(true)
    expect(evaluateStudioLifecycle('ACTIVE', 'billingCenterAccess')).toBe(true)
    expect(evaluateStudioLifecycle('ACTIVE', 'dataExport')).toBe(true)
  })

  it('2. TRIAL / TRIALING studio permits full access during evaluation', () => {
    expect(evaluateStudioLifecycle('TRIAL', 'staffLogin')).toBe(true)
    expect(evaluateStudioLifecycle('TRIAL', 'studentCheckin')).toBe(true)
    expect(evaluateStudioLifecycle('TRIAL', 'customerPortalBooking')).toBe(true)
    expect(evaluateStudioLifecycle('TRIALING', 'classCreation')).toBe(true)
  })

  it('3. PAST_DUE studio retains operations while alerting staff', () => {
    expect(evaluateStudioLifecycle('PAST_DUE', 'staffLogin')).toBe(true)
    expect(evaluateStudioLifecycle('PAST_DUE', 'studentCheckin')).toBe(true)
    expect(evaluateStudioLifecycle('PAST_DUE', 'billingCenterAccess')).toBe(true)
  })

  it('4. GRACE_PERIOD disables customer portal bookings but allows internal operations & billing recovery', () => {
    expect(evaluateStudioLifecycle('GRACE_PERIOD', 'staffLogin')).toBe(true)
    expect(evaluateStudioLifecycle('GRACE_PERIOD', 'dataRead')).toBe(true)
    expect(evaluateStudioLifecycle('GRACE_PERIOD', 'customerPortalBooking')).toBe(false)
    expect(evaluateStudioLifecycle('GRACE_PERIOD', 'billingCenterAccess')).toBe(true)
  })

  it('5. RESTRICTED blocks class creation & check-in but preserves billing recovery & data export', () => {
    expect(evaluateStudioLifecycle('RESTRICTED', 'staffLogin')).toBe(true)
    expect(evaluateStudioLifecycle('RESTRICTED', 'classCreation')).toBe(false)
    expect(evaluateStudioLifecycle('RESTRICTED', 'studentCheckin')).toBe(false)
    expect(evaluateStudioLifecycle('RESTRICTED', 'customerPortalBooking')).toBe(false)
    expect(evaluateStudioLifecycle('RESTRICTED', 'billingCenterAccess')).toBe(true)
    expect(evaluateStudioLifecycle('RESTRICTED', 'dataExport')).toBe(true)
  })

  it('6. SUSPENDED studio blocks operational data reads & check-in, BUT retains staff login for billing recovery & data export', () => {
    expect(evaluateStudioLifecycle('SUSPENDED', 'staffLogin')).toBe(true) // Redirects to /billing/paywall
    expect(evaluateStudioLifecycle('SUSPENDED', 'dataRead')).toBe(false)
    expect(evaluateStudioLifecycle('SUSPENDED', 'studentCheckin')).toBe(false)
    expect(evaluateStudioLifecycle('SUSPENDED', 'classCreation')).toBe(false)
    expect(evaluateStudioLifecycle('SUSPENDED', 'customerPortalBooking')).toBe(false)
    expect(evaluateStudioLifecycle('SUSPENDED', 'billingCenterAccess')).toBe(true) // Can pay past due invoice
    expect(evaluateStudioLifecycle('SUSPENDED', 'dataExport')).toBe(true)          // Owner can export under policy
  })

  it('7. TRIAL_EXPIRED blocks operations but allows billing upgrade', () => {
    expect(evaluateStudioLifecycle('TRIAL_EXPIRED', 'dataRead')).toBe(false)
    expect(evaluateStudioLifecycle('TRIAL_EXPIRED', 'studentCheckin')).toBe(false)
    expect(evaluateStudioLifecycle('TRIAL_EXPIRED', 'billingCenterAccess')).toBe(true)
  })

  it('8. ARCHIVED shuts down all access completely', () => {
    expect(evaluateStudioLifecycle('ARCHIVED', 'staffLogin')).toBe(false)
    expect(evaluateStudioLifecycle('ARCHIVED', 'dataRead')).toBe(false)
    expect(evaluateStudioLifecycle('ARCHIVED', 'billingCenterAccess')).toBe(false)
  })
})
