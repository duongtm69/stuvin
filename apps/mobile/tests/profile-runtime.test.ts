import { afterEach, describe, expect, it, vi } from 'vitest'
import { mobileApiClient } from '../src/services/api'
import { loadCustomerProfile, requestCustomerAccountDeletion, hasActiveDeletionRequest } from '../src/services/profile'

const receipt = { id: 'server-receipt', requestType: 'DELETE' as const, status: 'REQUESTED' as const, createdAt: '2026-10-17T00:00:00.000Z', updatedAt: '2026-10-17T00:00:00.000Z', completedAt: null }
const profile = { user: { id: 'server-user', name: 'STUVIN Member', email: 'member@example.invalid', image: null }, studio: null, statistics: null, contact: null, deletionRequest: receipt }
afterEach(() => vi.restoreAllMocks())

describe('Mobile profile with explicit API contract doubles', () => {
  it('preserves unavailable studio data and reloads the actual deletion receipt', async () => {
    vi.spyOn(mobileApiClient.mobile, 'profileSummary').mockResolvedValue({ success: true, data: profile })
    expect(await loadCustomerProfile()).toEqual(profile)
    expect(hasActiveDeletionRequest((await loadCustomerProfile()).deletionRequest)).toBe(true)
  })
  it('does not fabricate zero statistics or a receipt when a response is incomplete', async () => {
    vi.spyOn(mobileApiClient.mobile, 'profileSummary').mockResolvedValue({ success: true, data: { user: profile.user } } as never)
    await expect(loadCustomerProfile()).rejects.toThrow()
  })
  it('requires server success and a complete receipt before acknowledging a deletion request', async () => {
    const send = vi.spyOn(mobileApiClient.mobile, 'requestAccountDeletion')
    send.mockResolvedValueOnce({ success: true, data: receipt })
    expect(await requestCustomerAccountDeletion('supplied-password')).toEqual(receipt)
    expect(send).toHaveBeenCalledWith('supplied-password')
    send.mockResolvedValueOnce({ success: false, data: receipt })
    await expect(requestCustomerAccountDeletion('supplied-password')).rejects.toThrow()
    send.mockResolvedValueOnce({ success: true, data: { status: 'REQUESTED' } } as never)
    await expect(requestCustomerAccountDeletion('supplied-password')).rejects.toThrow()
    send.mockRejectedValueOnce(new Error('Network unavailable'))
    await expect(requestCustomerAccountDeletion('supplied-password')).rejects.toThrow('Network unavailable')
  })
  it('distinguishes active requests from failed, rejected and completed requests', () => {
    expect(hasActiveDeletionRequest(null)).toBe(false)
    for (const status of ['REQUESTED', 'IDENTITY_VERIFICATION', 'APPROVED', 'PROCESSING'] as const) expect(hasActiveDeletionRequest({ ...receipt, status })).toBe(true)
    for (const status of ['COMPLETED', 'REJECTED', 'FAILED'] as const) expect(hasActiveDeletionRequest({ ...receipt, status })).toBe(false)
  })
})
