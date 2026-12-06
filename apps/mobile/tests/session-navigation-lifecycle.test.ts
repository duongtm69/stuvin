import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as Linking from 'expo-linking'
import App from '../src/App'
import { authService } from '../src/services/auth'
import { deepLinkService } from '../src/services/deep-link'

// Render the actual App navigation/auth lifecycle. Screen bodies are declared
// host doubles so these tests do not exercise APIs, image assets or native UI.
vi.mock('../src/screens/StartAppScreen', () => ({ StartAppScreen: 'StartAppScreen' }))
vi.mock('../src/screens/LoginScreen', () => ({ LoginScreen: 'LoginScreen' }))
vi.mock('../src/screens/SignUpScreen', () => ({ SignUpScreen: 'SignUpScreen' }))
vi.mock('../src/screens/ForgotPasswordScreen', () => ({ ForgotPasswordScreen: 'ForgotPasswordScreen' }))
vi.mock('../src/screens/TenantSwitchScreen', () => ({ TenantSwitchScreen: 'TenantSwitchScreen' }))
vi.mock('../src/screens/UnauthorizedScreen', () => ({ UnauthorizedScreen: 'UnauthorizedScreen' }))
vi.mock('../src/screens/NotFoundScreen', () => ({ NotFoundScreen: 'NotFoundScreen' }))
vi.mock('../src/screens/CustomerHomeScreen', () => ({ CustomerHomeScreen: 'CustomerHomeScreen' }))
vi.mock('../src/screens/DiscoverStudiosScreen', () => ({ DiscoverStudiosScreen: 'DiscoverStudiosScreen' }))
vi.mock('../src/screens/StudioDetailScreen', () => ({ StudioDetailScreen: 'StudioDetailScreen' }))
vi.mock('../src/screens/ClassesScheduleScreen', () => ({ ClassesScheduleScreen: 'ClassesScheduleScreen' }))
vi.mock('../src/screens/ClassDetailModal', () => ({ ClassDetailModal: 'ClassDetailModal' }))
vi.mock('../src/screens/AppointmentBookingModal', () => ({ AppointmentBookingModal: 'AppointmentBookingModal' }))
vi.mock('../src/screens/CustomerBookingsScreen', () => ({ CustomerBookingsScreen: 'CustomerBookingsScreen' }))
vi.mock('../src/screens/MembershipsScreen', () => ({ MembershipsScreen: 'MembershipsScreen' }))
vi.mock('../src/screens/PaymentCheckoutModal', () => ({ PaymentCheckoutModal: 'PaymentCheckoutModal' }))
vi.mock('../src/screens/CustomerInboxScreen', () => ({ CustomerInboxScreen: 'CustomerInboxScreen' }))
vi.mock('../src/screens/ConversationDetailScreen', () => ({ ConversationDetailScreen: 'ConversationDetailScreen' }))
vi.mock('../src/screens/CustomerCommunityScreen', () => ({ CustomerCommunityScreen: 'CustomerCommunityScreen' }))
vi.mock('../src/screens/CustomerPostDetailScreen', () => ({ CustomerPostDetailScreen: 'CustomerPostDetailScreen' }))
vi.mock('../src/screens/ReferralScreen', () => ({ ReferralScreen: 'ReferralScreen' }))
vi.mock('../src/screens/ProductsCatalogScreen', () => ({ ProductsCatalogScreen: 'ProductsCatalogScreen' }))
vi.mock('../src/screens/GiftCardsScreen', () => ({ GiftCardsScreen: 'GiftCardsScreen' }))
vi.mock('../src/screens/QrCheckInModal', () => ({ QrCheckInModal: 'QrCheckInModal' }))
vi.mock('../src/screens/CustomerQrScannerScreen', () => ({ CustomerQrScannerScreen: 'CustomerQrScannerScreen' }))
vi.mock('../src/screens/NotificationsCenterScreen', () => ({ NotificationsCenterScreen: 'NotificationsCenterScreen' }))
vi.mock('../src/screens/CustomerProfileScreen', () => ({ CustomerProfileScreen: 'CustomerProfileScreen' }))

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(yes => { resolve = yes })
  return { promise, resolve }
}
const memberships = [
  { id: 'org_a', slug: 'studio-a', name: 'STUVIN A', role: 'MEMBER', featureFlags: { feature_inbox_enabled: true } },
  { id: 'org_b', slug: 'studio-b', name: 'STUVIN B', role: 'MEMBER', featureFlags: { feature_inbox_enabled: false } },
]
const session = (id = 'account_a') => authService.setSessionForTest({
  id, email: `${id}@example.invalid`, name: 'STUVIN member', role: 'MEMBER', permissions: [],
  featureFlags: memberships[0]!.featureFlags,
}, memberships)
type UrlListener = (event: { url: string }) => void
let tree: ReactTestRenderer | undefined
let restoring: ReturnType<typeof deferred<boolean>>, initial: ReturnType<typeof deferred<string | null>>
let listeners: Set<UrlListener>
const screen = (name: string) => tree!.root.findAll(node => String(node.type) === name)
const hasScreen = (name: string) => screen(name).length > 0
async function mount() {
  await act(async () => { tree = create(createElement(App)) })
}
async function finishRestore() {
  await act(async () => { restoring.resolve(true); await restoring.promise })
}
const emit = (url: string) => { for (const listener of listeners) listener({ url }) }

beforeEach(() => {
  authService.incrementGeneration(); session()
  restoring = deferred<boolean>(); initial = deferred<string | null>(); listeners = new Set()
  vi.spyOn(authService, 'restoreSession').mockReturnValue(restoring.promise)
  vi.spyOn(Linking, 'getInitialURL').mockReturnValue(initial.promise)
  vi.spyOn(Linking, 'addEventListener').mockImplementation((_event, listener) => {
    listeners.add(listener)
    // The Node Expo host double exposes only the removal operation used by App.
    return { remove: () => { listeners.delete(listener) } } as ReturnType<typeof Linking.addEventListener>
  })
})
afterEach(async () => {
  await act(async () => { tree?.unmount(); tree = undefined })
  authService.setSessionForTest(null); vi.restoreAllMocks()
})

describe('Actual App session and deep-link lifecycle with declared Expo transport doubles', () => {
  it('uses live session flags even when a saved navigation callback runs before React re-renders', async () => {
    await mount(); await finishRestore()
    const navigate = screen('CustomerHomeScreen')[0]!.props.onNavigate
    await act(async () => {
      authService.setActiveTenantId('org_b')
      navigate('CustomerInbox')
    })
    expect(hasScreen('UnauthorizedScreen')).toBe(true)
    expect(hasScreen('CustomerInboxScreen')).toBe(false)
  })

  it('uses live flags for an existing URL listener in the same tick as a tenant change', async () => {
    await mount(); await finishRestore()
    await act(async () => {
      authService.setActiveTenantId('org_b')
      emit('stuvin://inbox')
    })
    expect(hasScreen('UnauthorizedScreen')).toBe(true)
  })

  it('waits for restoration and consumes the launch URL once without replay on auth updates', async () => {
    await mount()
    expect(Linking.getInitialURL).not.toHaveBeenCalled()
    await finishRestore()
    await act(async () => { initial.resolve('stuvin://bookings'); await initial.promise })
    expect(hasScreen('CustomerBookingsScreen')).toBe(true)
    await act(async () => { authService.setActiveTenantId('org_b') })
    expect(Linking.getInitialURL).toHaveBeenCalledTimes(1)
    expect(hasScreen('CustomerHomeScreen')).toBe(true)
    expect(listeners.size).toBe(1)
  })

  it.each(['logout', 'account', 'tenant', 'generation'] as const)('discards a late launch URL after a %s change', async change => {
    await mount(); await finishRestore()
    await act(async () => {
      if (change === 'logout') authService.setSessionForTest(null)
      else if (change === 'account') session('account_b')
      else if (change === 'tenant') authService.setActiveTenantId('org_b')
      else authService.incrementGeneration()
    })
    await act(async () => { initial.resolve('stuvin://signup'); await initial.promise })
    expect(hasScreen('SignUpScreen')).toBe(false)
    expect(hasScreen(change === 'logout' ? 'StartAppScreen' : 'CustomerHomeScreen')).toBe(true)
  })

  it('ignores a late launch URL after App unmounts', async () => {
    await mount(); await finishRestore()
    const parse = vi.spyOn(deepLinkService, 'parseDeepLink')
    await act(async () => { tree!.unmount(); tree = undefined })
    await act(async () => { initial.resolve('stuvin://bookings'); await initial.promise })
    expect(parse).not.toHaveBeenCalled()
    expect(listeners.size).toBe(0)
  })

  it('keeps a newer URL event when the launch URL resolves later', async () => {
    await mount(); await finishRestore()
    await act(async () => { emit('stuvin://memberships') })
    expect(hasScreen('MembershipsScreen')).toBe(true)
    await act(async () => { initial.resolve('stuvin://bookings'); await initial.promise })
    expect(hasScreen('MembershipsScreen')).toBe(true)
  })

  it('retains a URL event received during restoration for the restored session', async () => {
    await mount()
    await act(async () => { emit('stuvin://bookings') })
    await finishRestore()
    expect(hasScreen('CustomerBookingsScreen')).toBe(true)
    await act(async () => { initial.resolve('stuvin://memberships'); await initial.promise })
    expect(hasScreen('CustomerBookingsScreen')).toBe(true)
  })

  it('opens the cold launch link using the session adopted during restoration', async () => {
    authService.setSessionForTest(null)
    await mount()
    await act(async () => { session(); restoring.resolve(true); await restoring.promise })
    await act(async () => { initial.resolve('stuvin://bookings'); await initial.promise })
    expect(hasScreen('CustomerBookingsScreen')).toBe(true)
    expect(Linking.getInitialURL).toHaveBeenCalledTimes(1)
  })

  it('does not overwrite a newer user navigation with a delayed launch URL', async () => {
    await mount(); await finishRestore()
    await act(async () => { screen('CustomerHomeScreen')[0]!.props.onNavigate('Memberships') })
    await act(async () => { initial.resolve('stuvin://bookings'); await initial.promise })
    expect(hasScreen('MembershipsScreen')).toBe(true)
  })

  it('keeps the app usable when the platform cannot read its launch URL', async () => {
    vi.mocked(Linking.getInitialURL).mockRejectedValue(new Error('Declared Expo launch URL read failure'))
    await mount(); await finishRestore()
    expect(hasScreen('CustomerHomeScreen')).toBe(true)
    await act(async () => { emit('stuvin://bookings') })
    expect(hasScreen('CustomerBookingsScreen')).toBe(true)
  })
})
