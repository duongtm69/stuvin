/**
 * Deep Link Handler for STUVIN Native Customer Mobile App
 *
 * Security Invariants:
 * 1. Supports stuvin:// and HTTPS links.
 * 2. Only strictly registered, typed routes are accepted.
 * 3. Malformed parameters or unknown paths return NotFound without crashing.
 * 4. Cross-tenant deep links return generic not-found.
 * 5. Session secrets or signed playback URLs in deep links are rejected and stripped.
 */

import { type NavigationTarget } from '../navigation/routes'
import { authService } from './auth'
import { env } from '../config/env'

export class DeepLinkService {
  private static instance: DeepLinkService

  static getInstance(): DeepLinkService {
    if (!this.instance) {
      this.instance = new DeepLinkService()
    }
    return this.instance
  }

  parseDeepLink(urlStr: string): NavigationTarget {
    if (!urlStr || typeof urlStr !== 'string') {
      return { screen: 'NotFound' }
    }

    try {
      // Decode before checking so escaped parameter names cannot carry secrets.
      const lower = decodeURIComponent(urlStr).toLowerCase()
      if (
        lower.includes('token=') ||
        lower.includes('secret=') ||
        lower.includes('signature=') ||
        lower.includes('stream_url=') ||
        lower.includes('playback_url=')
      ) {
        return { screen: 'NotFound' }
      }

      let pathname = ''
      let tenantHostOrg: string | null = null
      const parsedUrl = new URL(urlStr)
      if (parsedUrl.username || parsedUrl.password) return { screen: 'NotFound' }

      if (urlStr.startsWith(`${env.APP_SCHEME}://`)) {
        const afterScheme = urlStr.slice(env.APP_SCHEME.length + 3)
        const parts = afterScheme.split('?')
        pathname = '/' + (parts[0] ?? '').replace(/^\/+/, '')
      } else if (urlStr.startsWith('exp://') || urlStr.startsWith('exps://')) {
        if (env.NODE_ENV === 'production') return { screen: 'NotFound' }
        pathname = parsedUrl.pathname
      } else {
        pathname = parsedUrl.pathname
        const hostname = parsedUrl.hostname
        const configuredDomain = (env.AUTH_DOMAIN || '')
          .replace(/^https?:\/\//, '')
          .split(':')[0]
          ?.toLowerCase()
        const platformDomain =
          configuredDomain && configuredDomain !== 'localhost' ? configuredDomain : 'stuvin.com'
        const escapedDomain = platformDomain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const tenantMatch = new RegExp(`^([a-z0-9-]+)\\.${escapedDomain}$`).exec(hostname)
        const isPlatformHost = hostname === platformDomain || hostname === `www.${platformDomain}`
        const isDevelopmentOrigin = env.NODE_ENV !== 'production'
          && parsedUrl.origin === new URL(env.API_BASE_URL).origin
        if (!(parsedUrl.protocol === 'https:' && !parsedUrl.port && (isPlatformHost || tenantMatch)) && !isDevelopmentOrigin) {
          return { screen: 'NotFound' }
        }
        if (!isPlatformHost && tenantMatch) tenantHostOrg = tenantMatch[1] ?? null
      }

      // Parsing does not switch tenant context. Even another membership must be
      // selected explicitly before its resource IDs can be opened safely.
      if (tenantHostOrg && authService.isAuthenticated()) {
        const activeMembership = authService.getMemberships().find(
          (m) => m.id === authService.getActiveTenantId(),
        )
        if (!activeMembership || (activeMembership.slug !== tenantHostOrg && activeMembership.id !== tenantHostOrg)) {
          return { screen: 'NotFound' }
        }
      }

      const cleanPath = pathname.replace(/\/+$/, '')

      // Route Matching
      if (cleanPath === '' || cleanPath === '/' || cleanPath === '/home') {
        return { screen: 'CustomerHome' }
      }
      if (cleanPath === '/discover') {
        return { screen: 'DiscoverStudios' }
      }
      if (cleanPath.startsWith('/studios/')) {
        const organizationId = cleanPath.replace('/studios/', '')
        if (!organizationId || !/^[a-zA-Z0-9_-]+$/.test(organizationId)) {
          return { screen: 'NotFound' }
        }
        return { screen: 'StudioDetail', params: { organizationId } }
      }
      if (cleanPath === '/classes' || cleanPath === '/schedule') {
        return { screen: 'ClassesSchedule' }
      }
      if (cleanPath.startsWith('/classes/')) {
        const classScheduleId = cleanPath.replace('/classes/', '')
        if (!classScheduleId || !/^[a-zA-Z0-9_-]+$/.test(classScheduleId)) {
          return { screen: 'NotFound' }
        }
        return { screen: 'ClassDetailModal', params: { classScheduleId } }
      }
      if (cleanPath === '/bookings') {
        return { screen: 'CustomerBookings' }
      }
      if (cleanPath === '/memberships') {
        return { screen: 'Memberships' }
      }
      if (cleanPath === '/inbox') {
        return { screen: 'CustomerInbox' }
      }
      if (cleanPath.startsWith('/inbox/')) {
        const conversationId = cleanPath.replace('/inbox/', '')
        if (!conversationId || !/^[a-zA-Z0-9_-]+$/.test(conversationId)) {
          return { screen: 'NotFound' }
        }
        return { screen: 'ConversationDetail', params: { conversationId } }
      }
      if (cleanPath === '/feed' || cleanPath === '/community') {
        return { screen: 'CustomerFeed' }
      }
      if (cleanPath.startsWith('/feed/') || cleanPath.startsWith('/community/')) {
        const postId = cleanPath.replace(/^\/(feed|community)\//, '')
        if (!postId || !/^[a-zA-Z0-9_-]+$/.test(postId)) {
          return { screen: 'NotFound' }
        }
        return { screen: 'CustomerPostDetail', params: { postId } }
      }
      if (cleanPath === '/referral') {
        return { screen: 'Referral' }
      }
      if (cleanPath === '/products') {
        return { screen: 'ProductsCatalog' }
      }
      if (cleanPath === '/gift-cards') {
        return { screen: 'GiftCards' }
      }
      if (cleanPath === '/qr-pass' || cleanPath === '/check-in-pass') {
        return { screen: 'QrCheckInModal' }
      }
      if (cleanPath === '/qr-scanner' || cleanPath === '/check-in') {
        return { screen: 'CustomerQrScanner' }
      }
      if (cleanPath === '/notifications') {
        return { screen: 'NotificationsCenter' }
      }
      if (cleanPath === '/account' || cleanPath === '/profile') {
        return { screen: 'CustomerAccount' }
      }
      if (cleanPath === '/switch-studio') {
        return { screen: 'TenantSwitch' }
      }
      if (cleanPath === '/login') {
        return { screen: 'Login' }
      }
      if (cleanPath === '/start' || cleanPath === '/intro') {
        return { screen: 'StartApp' }
      }
      if (cleanPath === '/signup' || cleanPath === '/sign-up' || cleanPath === '/register') {
        const queryIdx = urlStr.indexOf('?')
        let stepParam: string | null = null
        if (queryIdx !== -1) {
          const queryString = urlStr.substring(queryIdx + 1)
          const params = new URLSearchParams(queryString)
          stepParam = params.get('step')
        }
        return {
          screen: 'SignUp',
          params: stepParam ? { step: stepParam } : undefined,
        }
      }
      if (cleanPath === '/forgot-password' || cleanPath === '/reset-password') {
        return { screen: 'ForgotPassword' }
      }

      // Legacy Staff Deep Link Interceptions
      if (cleanPath === '/staff/today') {
        return { screen: 'StaffToday' }
      }
      if (cleanPath === '/staff/classes') {
        return { screen: 'StaffClasses' }
      }
      if (cleanPath.startsWith('/staff/sessions/') && cleanPath.endsWith('/qr')) {
        const sessionId = cleanPath.replace('/staff/sessions/', '').replace('/qr', '')
        if (!sessionId || !/^[a-zA-Z0-9_-]+$/.test(sessionId)) {
          return { screen: 'NotFound' }
        }
        return { screen: 'StaffSessionQr', params: { sessionId } }
      }
      if (cleanPath === '/staff/inbox') {
        return { screen: 'StaffInbox' }
      }
      if (cleanPath === '/staff/customers') {
        return { screen: 'StaffCustomers' }
      }
      if (cleanPath === '/staff/more') {
        return { screen: 'StaffMore' }
      }

      return { screen: 'NotFound' }
    } catch {
      return { screen: 'NotFound' }
    }
  }
}

export const deepLinkService = DeepLinkService.getInstance()
