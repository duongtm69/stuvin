import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { authService, type OrganizationMembership, type UserSession } from '../src/services/auth'
import { deepLinkService } from '../src/services/deep-link'
import { canAccessScreen, resolveAuthorizedTarget } from '../src/navigation/guard'

const user: UserSession = {
  id: 'deep_link_member', email: 'deep-link@example.invalid', name: 'STUVIN member',
  role: 'MEMBER', permissions: [],
}
const memberships: OrganizationMembership[] = [
  { id: 'org_a', slug: 'studio-a', name: 'STUVIN studio A', role: 'MEMBER' },
  { id: 'org_b', slug: 'studio-b', name: 'STUVIN studio B', role: 'MEMBER' },
]

describe('Mobile deep links retain their trusted origin and active tenant', () => {
  beforeEach(() => authService.setSessionForTest(user, memberships))
  afterEach(() => authService.setSessionForTest(null))

  it('accepts active-studio HTTPS links and ordinary application links', () => {
    expect(deepLinkService.parseDeepLink('https://studio-a.stuvin.com/inbox/thread_a'))
      .toEqual({ screen: 'ConversationDetail', params: { conversationId: 'thread_a' } })
    expect(deepLinkService.parseDeepLink('stuvin://classes/class_a'))
      .toEqual({ screen: 'ClassDetailModal', params: { classScheduleId: 'class_a' } })
  })

  it('does not open another permitted studio using the currently active studio context', () => {
    const generation = authService.getActiveGeneration()
    expect(deepLinkService.parseDeepLink('https://studio-b.stuvin.com/inbox/thread_b'))
      .toEqual({ screen: 'NotFound' })
    expect(authService.getActiveTenantId()).toBe('org_a')
    expect(authService.getActiveGeneration()).toBe(generation)
    authService.setActiveTenantId('org_b')
    expect(deepLinkService.parseDeepLink('https://studio-b.stuvin.com/inbox/thread_b'))
      .toEqual({ screen: 'ConversationDetail', params: { conversationId: 'thread_b' } })
  })

  it('accepts canonical platform links without treating the apex domain as a studio slug', () => {
    expect(deepLinkService.parseDeepLink('https://stuvin.com/bookings')).toEqual({ screen: 'CustomerBookings' })
    expect(deepLinkService.parseDeepLink('https://www.stuvin.com/bookings')).toEqual({ screen: 'CustomerBookings' })
  })

  it.each([
    'https://studio-a.example.invalid/inbox/thread_a',
    'https://studio-a.stuvin.com.example.invalid/inbox/thread_a',
    'ftp://studio-a.stuvin.com/inbox/thread_a',
    'https://username:password@studio-a.stuvin.com/inbox/thread_a',
  ])('rejects untrusted origins or credentials: %s', url => {
    expect(deepLinkService.parseDeepLink(url)).toEqual({ screen: 'NotFound' })
  })

  it.each([
    'stuvin://signup?%74oken=private_session',
    'stuvin://signup?playback%5Furl=https%3A%2F%2Fmedia.example.invalid',
    'https://studio-a.stuvin.com/bookings?%73ignature=private_signature',
  ])('rejects encoded secret-bearing parameters: %s', url => {
    expect(deepLinkService.parseDeepLink(url)).toEqual({ screen: 'NotFound' })
  })

  it('honors session feature flags when the caller does not supply a separate snapshot', () => {
    const disabledUser = { ...user, featureFlags: { feature_customer_portal_enabled: false } }
    expect(canAccessScreen(disabledUser, 'CustomerHome')).toBe(false)
    expect(resolveAuthorizedTarget(disabledUser, { screen: 'CustomerHome' }))
      .toEqual({ screen: 'Unauthorized' })
    const inboxDisabled = { ...user, featureFlags: { feature_inbox_enabled: false } }
    expect(canAccessScreen(inboxDisabled, 'ConversationDetail')).toBe(false)
    expect(resolveAuthorizedTarget(inboxDisabled, { screen: 'ConversationDetail', params: { conversationId: 'thread_a' } }))
      .toEqual({ screen: 'Unauthorized' })
  })
})
