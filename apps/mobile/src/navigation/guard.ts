/**
 * Navigation Guard & Capability Resolver for STUVIN Native Customer Mobile App
 *
 * Security Invariants:
 * 1. Mobile app is CUSTOMER EXPERIENCE ONLY.
 * 2. Unauthenticated users are strictly directed to Login.
 * 3. Feature flags dynamically gate modules.
 * 4. Staff screen deep links are blocked for non-staff with Unauthorized.
 */

import { type UserSession } from '../services/auth'
import { type AppScreen, type NavigationTarget } from './routes'

export function canAccessScreen(
  user: UserSession | null,
  screen: AppScreen,
  featureFlags: Record<string, boolean> = user?.featureFlags ?? {},
): boolean {
  if (
    screen === 'Login' ||
    screen === 'StartApp' ||
    screen === 'SignUp' ||
    screen === 'ForgotPassword'
  ) {
    return true
  }

  if (!user) {
    return false
  }

  if (screen === 'TenantSwitch' || screen === 'Unauthorized' || screen === 'NotFound') {
    return true
  }

  const isStaffUser = user.role === 'OWNER' || user.role === 'ADMIN' || user.role === 'TEACHER'

  // Staff screens require staff credentials
  if (screen.startsWith('Staff')) {
    if (!isStaffUser) return false
    if (screen === 'StaffInbox' && featureFlags['feature_inbox_enabled'] === false) return false
    return true
  }

  // Customer Portal Feature flag check
  if (featureFlags['feature_customer_portal_enabled'] === false) {
    return false
  }
  if ((screen === 'QrCheckInModal' || screen === 'CustomerQrScanner') && featureFlags['feature_mobile_qr_attendance_enabled'] !== true) return false

  if (screen === 'CustomerFeed' || screen === 'CustomerPostDetail') {
    if (featureFlags['feature_community_enabled'] === false) {
      return false
    }
  }

  if (screen === 'CustomerInbox' || screen === 'ConversationDetail') {
    if (featureFlags['feature_inbox_enabled'] === false) {
      return false
    }
  }

  return true
}

export function resolveAuthorizedTarget(
  user: UserSession | null,
  target: NavigationTarget,
  featureFlags: Record<string, boolean> = user?.featureFlags ?? {},
): NavigationTarget {
  if (!user) {
    if (
      target.screen === 'StartApp' ||
      target.screen === 'SignUp' ||
      target.screen === 'ForgotPassword'
    ) {
      return target
    }
    return { screen: 'Login' }
  }

  if (!canAccessScreen(user, target.screen, featureFlags)) {
    return { screen: 'Unauthorized' }
  }

  return target
}
