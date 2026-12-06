import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as SecureStore from 'expo-secure-store'

const ports = vi.hoisted(() => ({ device: vi.fn(), register: vi.fn(), subscribe: vi.fn(), revoke: vi.fn() }))
vi.mock('../src/services/native-push-device', () => ({ requestNativePushRegistration: ports.device }))
vi.mock('../src/services/api', () => ({ getApiClient: () => ({ mobile: { registerInstallation: ports.register, registerPushSubscription: ports.subscribe, revokeInstallation: ports.revoke } }) }))

import { PushNotificationService } from '../src/services/push'
import { authService } from '../src/services/auth'

const member = { id: 'push-unit-member', email: 'member@example.invalid', name: 'STUVIN Member', role: 'MEMBER' as const, permissions: ['portal.read'] }
const studio = { id: 'push-unit-studio', name: 'STUVIN Studio', slug: 'push-unit-studio', role: 'MEMBER' }
let push: PushNotificationService
beforeEach(async () => {
  ports.revoke.mockResolvedValue({ success: true })
  await authService.logout()
  await SecureStore.deleteItemAsync('stuvin_secure_push_registry')
  vi.clearAllMocks()
  ports.device.mockResolvedValue({ granted: true, token: 'ExponentPushToken[device_supplied_token]', platform: 'IOS', appVersion: '1.0.0', deviceModel: 'Physical Device' })
  ports.register.mockResolvedValue({ installation: { id: 'server-installation', status: 'ACTIVE' } })
  ports.subscribe.mockResolvedValue({ subscription: { id: 'server-subscription', status: 'ACTIVE' } })
  ports.revoke.mockResolvedValue({ success: true })
  push = new PushNotificationService()
  await authService.setSession(member, [studio], { accessToken: 'isolated-unit-session' })
})
afterEach(async () => {
  ports.revoke.mockResolvedValue({ success: true })
  await authService.logout()
  await SecureStore.deleteItemAsync('stuvin_secure_push_registry')
})

describe('Native push registration with explicit device and API doubles', () => {
  it('does not register when native permission is denied', async () => {
    ports.device.mockResolvedValue({ granted: false, platform: 'IOS', appVersion: '1.0.0' })
    expect(await push.requestPermissionAndRegister()).toEqual({ granted: false, registered: false })
    expect(ports.register).not.toHaveBeenCalled()
    expect(push.getActiveTokenUserId()).toBeNull()
  })
  it('registers only the device-issued token and returns only the server installation ID', async () => {
    expect(await push.requestPermissionAndRegister()).toEqual({ granted: true, registered: true, installationId: 'server-installation' })
    expect(ports.subscribe).toHaveBeenCalledWith({ installationId: 'server-installation', providerToken: 'ExponentPushToken[device_supplied_token]', provider: 'EXPO_PUSH' })
    expect(push.getActiveTokenUserId()).toBe(member.id)
    expect(await SecureStore.getItemAsync('stuvin_secure_push_registry')).not.toContain('device_supplied_token')
  })
  it('surfaces a native token failure and never fabricates a token or installation', async () => {
    ports.device.mockRejectedValue(new Error('Native registration unavailable'))
    await expect(push.requestPermissionAndRegister()).rejects.toThrow('Native registration unavailable')
    expect(ports.register).not.toHaveBeenCalled()
  })
  it('does not claim registration success when the installation or subscription API fails', async () => {
    ports.register.mockRejectedValueOnce(new Error('DB unavailable'))
    await expect(push.requestPermissionAndRegister()).rejects.toThrow('Chưa đăng ký được')
    expect(push.getActiveTokenUserId()).toBeNull()
    ports.subscribe.mockRejectedValueOnce(new Error('DB unavailable'))
    await expect(push.requestPermissionAndRegister()).rejects.toThrow('Chưa đăng ký được')
    expect(push.getActiveTokenUserId()).toBeNull()
    await push.requestPermissionAndRegister()
    expect(ports.register.mock.calls.at(-1)?.[0]).toMatchObject({ installationId: 'server-installation' })
  })
  it('keeps failed revocation durable across service restart and removes it only after server confirmation', async () => {
    await push.requestPermissionAndRegister()
    ports.revoke.mockRejectedValue(new Error('offline'))
    await push.revokeCurrentInstallation()
    expect(push.getActiveTokenUserId()).toBeNull()
    expect(push.isPermissionGranted()).toBe(false)
    expect(JSON.parse((await SecureStore.getItemAsync('stuvin_secure_push_registry'))!)).toMatchObject({ current: null, pending: [{ installationId: 'server-installation', userId: member.id }] })
    ports.revoke.mockResolvedValue({ success: true })
    await new PushNotificationService().flushPendingRevocations()
    expect(JSON.parse((await SecureStore.getItemAsync('stuvin_secure_push_registry'))!).pending).toEqual([])
  })
  it('does not retry another user revocation using the current account credentials', async () => {
    await push.requestPermissionAndRegister()
    ports.revoke.mockRejectedValue(new Error('offline'))
    await push.revokeCurrentInstallation()
    await authService.setSession({ ...member, id: 'different-member' }, [studio], { accessToken: 'different-unit-session' })
    ports.revoke.mockClear()
    await new PushNotificationService().flushPendingRevocations()
    expect(ports.revoke).not.toHaveBeenCalled()
  })
  it('shares concurrent registration and discards permission responses after logout', async () => {
    let release!: (value: unknown) => void, started!: () => void
    const inFlight = new Promise<void>(resolve => { started = resolve })
    ports.device.mockImplementation(() => { started(); return new Promise(resolve => { release = resolve }) })
    const first = push.requestPermissionAndRegister(), second = push.requestPermissionAndRegister()
    await inFlight
    await authService.logout()
    release({ granted: true, token: 'ExponentPushToken[device_supplied_token]', platform: 'IOS', appVersion: '1.0.0' })
    expect(await Promise.all([first, second])).toEqual([{ granted: true, registered: false }, { granted: true, registered: false }])
    expect(ports.device).toHaveBeenCalledTimes(1)
    expect(ports.register).not.toHaveBeenCalled()
  })
})
