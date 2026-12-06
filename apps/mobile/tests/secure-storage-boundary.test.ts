import { afterEach, describe, expect, it, vi } from 'vitest'
import * as SecureStore from 'expo-secure-store'
import { secureStorage } from '../src/services/storage'

afterEach(async () => {
  vi.restoreAllMocks()
  await secureStorage.clearAuthSecrets()
})

describe('Native secure storage boundary', () => {
  it.each(['getAuthToken', 'getRefreshToken', 'getActiveUserId'] as const)('rejects %s when platform storage is unavailable', async method => {
    vi.spyOn(SecureStore, 'isAvailableAsync').mockResolvedValue(false)
    await expect(secureStorage[method]()).rejects.toThrow('Secure storage is unavailable')
  })
  it.each(['setAuthToken', 'setRefreshToken', 'setActiveUserId'] as const)('does not pretend to persist %s in an in-memory fallback', async method => {
    vi.spyOn(SecureStore, 'isAvailableAsync').mockResolvedValue(false)
    await expect(secureStorage[method]('isolated-boundary-value')).rejects.toThrow('Secure storage is unavailable')
  })
  it('reports a native deletion failure and still attempts to delete every credential', async () => {
    const remove = vi.spyOn(SecureStore, 'deleteItemAsync').mockRejectedValueOnce(new Error('Keychain deletion failed'))
    await expect(secureStorage.clearAuthSecrets()).rejects.toThrow('Keychain deletion failed')
    expect(remove.mock.calls.map(args => args[0]).sort()).toEqual(['stuvin_secure_auth_token', 'stuvin_secure_refresh_token', 'stuvin_secure_user_id'])
  })
})
