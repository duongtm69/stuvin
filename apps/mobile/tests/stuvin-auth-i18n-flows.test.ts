import { describe, it, expect, vi, beforeEach } from 'vitest'
import { translations } from '../src/i18n'
import { canAccessScreen, resolveAuthorizedTarget } from '../src/navigation/guard'
import { type UserSession } from '../src/services/auth'

describe('STUVIN Mobile — STUVIN Auth & Internationalization Flow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('1. Provides complete 1:1 translation keys for both Vietnamese and English', () => {
    const viKeys = Object.keys(translations.vi).sort()
    const enKeys = Object.keys(translations.en).sort()
    expect(viKeys).toEqual(enKeys)
    expect(viKeys.length).toBeGreaterThan(40)

    // Key assertions for requested screens
    expect(translations.vi.brandName).toBe('STUVIN')
    expect(translations.en.brandName).toBe('STUVIN')
    expect(translations.vi.tagline).toBe('Chuyển động. Kết nối. Truyền cảm hứng.')
    expect(translations.en.tagline).toBe('Move. Connect. Inspire.')

    expect(translations.vi.startSignUp).toBe('Đăng ký')
    expect(translations.en.startSignUp).toBe('Sign Up')
    expect(translations.vi.startLogIn).toBe('Đăng nhập')
    expect(translations.en.startLogIn).toBe('Log In')
    expect(translations.vi.forgotTitle).toBe('Quên mật khẩu?')
    expect(translations.en.forgotTitle).toBe('Forgot your password?')

    expect(translations.vi.signUpStep1Title).toBe('Nhập email của bạn')
    expect(translations.en.signUpStep1Title).toBe('Enter your email')
    expect(translations.vi.signUpStep6HostsTitle).toBe('Studio quanh bạn')
    expect(translations.en.signUpStep6HostsTitle).toBe('Hosts around you')
  })

  it('2. Navigation Guard allows public access to StartApp, Login, SignUp, and ForgotPassword without session', () => {
    expect(canAccessScreen(null, 'StartApp')).toBe(true)
    expect(canAccessScreen(null, 'Login')).toBe(true)
    expect(canAccessScreen(null, 'SignUp')).toBe(true)
    expect(canAccessScreen(null, 'ForgotPassword')).toBe(true)

    // Protected screens require session
    expect(canAccessScreen(null, 'CustomerHome')).toBe(false)
    expect(canAccessScreen(null, 'ClassesSchedule')).toBe(false)
    expect(canAccessScreen(null, 'Memberships')).toBe(false)
  })

  it('3. Navigation Resolver retains unauthenticated target if public (SignUp, ForgotPassword, StartApp)', () => {
    expect(resolveAuthorizedTarget(null, { screen: 'SignUp' }).screen).toBe('SignUp')
    expect(resolveAuthorizedTarget(null, { screen: 'ForgotPassword' }).screen).toBe('ForgotPassword')
    expect(resolveAuthorizedTarget(null, { screen: 'StartApp' }).screen).toBe('StartApp')

    // Protected target without user defaults to Login
    expect(resolveAuthorizedTarget(null, { screen: 'CustomerHome' }).screen).toBe('Login')
  })

  it('4. Authenticated user can access protected customer screens', () => {
    const customerUser: UserSession = {
      id: 'usr_test_member',
      email: 'member@stuvin.com',
      name: 'Yen Nguyen',
      role: 'MEMBER',
      permissions: ['portal.read'],
      featureFlags: { feature_customer_portal_enabled: true },
    }

    expect(canAccessScreen(customerUser, 'CustomerHome', customerUser.featureFlags)).toBe(true)
    expect(canAccessScreen(customerUser, 'ClassesSchedule', customerUser.featureFlags)).toBe(true)
    expect(canAccessScreen(customerUser, 'CustomerAccount', customerUser.featureFlags)).toBe(true)
  })

  it('5. Brand rule verification: STUVIN must always be written in ALL CAPS', () => {
    expect(translations.vi.brandName).toBe('STUVIN')
    expect(translations.en.brandName).toBe('STUVIN')
    expect(translations.vi.brandName).not.toBe('Stuvin')
    expect(translations.en.brandName).not.toBe('Stuvin')
  })
})
