import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Platform } from 'react-native'
import Constants from 'expo-constants'
const native = vi.hoisted(() => ({ permissions: vi.fn(), request: vi.fn(), token: vi.fn(), channel: vi.fn(), isDevice: true }))
vi.mock('expo-notifications', () => ({ getPermissionsAsync: native.permissions, requestPermissionsAsync: native.request, getExpoPushTokenAsync: native.token, setNotificationChannelAsync: native.channel, AndroidImportance: { DEFAULT: 3 }, IosAuthorizationStatus: { PROVISIONAL: 3 } }))
vi.mock('expo-device', () => ({ get isDevice() { return native.isDevice }, modelName: 'Real SDK model', osVersion: 'Real SDK OS' }))
import { requestNativePushRegistration } from '../src/services/native-push-device'

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('EXPO_PUBLIC_EAS_PROJECT_ID', '00000000-0000-0000-0000-000000000001')
  native.isDevice = true
  native.permissions.mockResolvedValue({ granted: true, canAskAgain: true })
  native.request.mockResolvedValue({ granted: true, canAskAgain: true })
  native.token.mockResolvedValue({ data: 'ExponentPushToken[explicit_sdk_response]' })
})
afterEach(() => { vi.unstubAllEnvs(); Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true }); Object.assign(Constants, { easConfig: null }) })

describe('Expo SDK push adapter through explicit native module doubles', () => {
  it('returns the native token and real device metadata without prompting a granted permission', async () => {
    expect(await requestNativePushRegistration()).toEqual({ granted: true, token: 'ExponentPushToken[explicit_sdk_response]', platform: 'IOS', appVersion: '1.0.0', deviceModel: 'Real SDK model', osVersion: 'Real SDK OS' })
    expect(native.request).not.toHaveBeenCalled()
    expect(native.token).toHaveBeenCalledWith({ projectId: '00000000-0000-0000-0000-000000000001' })
  })
  it('prompts only when permission can be requested and creates the Android channel first', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true })
    native.permissions.mockResolvedValue({ granted: false, canAskAgain: true })
    expect((await requestNativePushRegistration()).platform).toBe('ANDROID')
    expect(native.request).toHaveBeenCalledTimes(1)
    expect(native.channel).toHaveBeenCalledWith('default', { name: 'STUVIN', importance: 3 })
  })
  it('respects permanent permission denial and does not request a token', async () => {
    native.permissions.mockResolvedValue({ granted: false, canAskAgain: false })
    expect(await requestNativePushRegistration()).toMatchObject({ granted: false })
    expect(native.request).not.toHaveBeenCalled()
    expect(native.token).not.toHaveBeenCalled()
  })
  it('accepts iOS provisional permission without displaying another prompt', async () => {
    native.permissions.mockResolvedValue({ granted: false, canAskAgain: true, ios: { status: 3 } })
    expect(await requestNativePushRegistration()).toMatchObject({ granted: true })
    expect(native.request).not.toHaveBeenCalled()
  })
  it('rejects missing project configuration and nonphysical devices before requesting permissions', async () => {
    vi.stubEnv('EXPO_PUBLIC_EAS_PROJECT_ID', '')
    await expect(requestNativePushRegistration()).rejects.toThrow('chưa cấu hình')
    vi.stubEnv('EXPO_PUBLIC_EAS_PROJECT_ID', '00000000-0000-0000-0000-000000000001')
    native.isDevice = false
    await expect(requestNativePushRegistration()).rejects.toThrow('thiết bị thật')
    expect(native.permissions).not.toHaveBeenCalled()
  })
  it('sanitizes provider failures and rejects a malformed provider token', async () => {
    native.token.mockRejectedValueOnce(new Error('SDK error containing private_device_value'))
    await expect(requestNativePushRegistration()).rejects.toThrow('Không thể lấy địa chỉ')
    native.token.mockResolvedValueOnce({ data: 'generated_fake_token' })
    await expect(requestNativePushRegistration()).rejects.toThrow('Không thể lấy địa chỉ')
  })
  it('uses the EAS manifest project when the public environment variable is empty', async () => {
    vi.stubEnv('EXPO_PUBLIC_EAS_PROJECT_ID', '')
    Object.assign(Constants, { easConfig: { projectId: '00000000-0000-0000-0000-000000000002' } })
    await requestNativePushRegistration()
    expect(native.token).toHaveBeenCalledWith({ projectId: '00000000-0000-0000-0000-000000000002' })
  })
})
