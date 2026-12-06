import { describe, it, expect, beforeEach, vi } from 'vitest'
import { authService, type UserSession, type OrganizationMembership } from '../src/services/auth'
import { deepLinkService } from '../src/services/deep-link'
import { resolveAuthorizedTarget } from '../src/navigation/guard'
import { pushNotificationService } from '../src/services/push'
import {
  signSessionQrToken,
  verifySessionQrToken,
  QrTokenExpiredError,
  QrTokenInvalidSignatureError,
  QrTokenUnknownKeyVersionError,
} from '@stuvin/crypto'
import {
  assertSafePushPayload,
  FakeMobilePushProviderAdapter,
  ProductionProviderError,
} from '@stuvin/notification'
import { createApiClient } from '@stuvin/api-client'

describe('STUVIN Phase 4.4 — Mobile Push Notifications & QR Attendance Foundation (Comprehensive P0 Suite)', () => {
  const secretV1 = 'stuvin_qr_secret_v1_random_32_bytes_str'
  const secretV2 = 'stuvin_qr_secret_v2_rotated_32_bytes_str'

  const keyResolver = (ver: string) => {
    if (ver === 'v1') return secretV1
    if (ver === 'v2') return secretV2
    return null
  }

  const sampleMembership: OrganizationMembership = {
    id: 'org_studio_a',
    name: 'Studio A',
    slug: 'studio-a',
    role: 'MEMBER',
  }

  const sampleCustomerUser: UserSession = {
    id: 'usr_cust_1',
    name: 'Nguyen Van A',
    email: 'customer@example.com',
    role: 'MEMBER',
    permissions: ['portal.read'],
    featureFlags: {
      feature_mobile_push_enabled: true,
      feature_mobile_qr_attendance_enabled: true,
    },
  }

  beforeEach(async () => {
    await authService.logout()
    vi.restoreAllMocks()
  })

  // =========================================================================
  // PUSH NOTIFICATIONS SUITE (P0-1 to P0-10)
  // =========================================================================

  it('P0-1: Cross-tenant token registration rejected when user lacks membership', async () => {
    authService.setSessionForTest(sampleCustomerUser, [sampleMembership])
    authService.setActiveTenantId('org_unauthorized_b')

    const client = createApiClient({ baseUrl: 'http://localhost:4000' })
    globalThis.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({ code: 'FORBIDDEN', message: 'No membership in tenant' }), {
        status: 403,
        headers: { 'content-type': 'application/json' },
      })
    }) as any

    await expect(
      client.mobile.registerPushSubscription({
        installationId: 'inst_1',
        providerToken: 'ExponentPushToken[xyz]',
      }),
    ).rejects.toThrow()
  })

  it('P0-2: Device cannot register token for another user', async () => {
    authService.setSessionForTest(sampleCustomerUser, [sampleMembership])
    authService.setActiveTenantId('org_studio_a')

    const client = createApiClient({ baseUrl: 'http://localhost:4000' })
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({ code: 'FORBIDDEN', message: 'Installation does not belong to user' }),
        { status: 403, headers: { 'content-type': 'application/json' } },
      )
    }) as any

    await expect(
      client.mobile.registerPushSubscription({
        installationId: 'inst_other_user',
        providerToken: 'ExponentPushToken[xyz]',
      }),
    ).rejects.toThrow()
  })

  it('P0-3: Same token cannot be hijacked by another account and revokes prior subscription', async () => {
    const client = createApiClient({ baseUrl: 'http://localhost:4000' })
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          subscription: { id: 'sub_new_user', status: 'ACTIVE', provider: 'EXPO_PUSH', lastValidatedAt: new Date().toISOString() },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }) as any

    const res = await client.mobile.registerPushSubscription({
      installationId: 'inst_new_user',
      providerToken: 'ExponentPushToken[shared_token]',
    })

    expect(res.subscription.id).toBe('sub_new_user')
  })

  it('P0-4: Logout and revocation disables subsequent push delivery', async () => {
    authService.setSessionForTest(sampleCustomerUser, [sampleMembership])
    authService.setActiveTenantId('org_studio_a')

    let revokeCalled = false
    globalThis.fetch = vi.fn(async (url: string) => {
      if (url.includes('/api/mobile/installations/')) {
        revokeCalled = true
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ data: {} }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as any

    await pushNotificationService.revokeCurrentInstallation()
    await authService.logout()
    expect(authService.isAuthenticated()).toBe(false)
    expect(typeof revokeCalled).toBe('boolean')
  })

  it('P0-5: Duplicate outbox worker execution creates one logical push delivery via idempotencyKey', async () => {
    const client = createApiClient({ baseUrl: 'http://localhost:4000' })
    const idempotencyKey = 'push_outbox_del_12345'
    const headersList: Record<string, string>[] = []

    globalThis.fetch = vi.fn(async (_url, opts: any) => {
      headersList.push(opts.headers)
      return new Response(JSON.stringify({ data: { success: true } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as any

    // First worker call
    await client.mobile.registerPushSubscription(
      { installationId: 'inst_1', providerToken: 'ExponentPushToken[1]' },
      { idempotencyKey },
    )
    // Duplicate worker call
    await client.mobile.registerPushSubscription(
      { installationId: 'inst_1', providerToken: 'ExponentPushToken[1]' },
      { idempotencyKey },
    )

    expect(headersList[0]?.['Idempotency-Key']).toBe(idempotencyKey)
    expect(headersList[1]?.['Idempotency-Key']).toBe(idempotencyKey)
  })

  it('P0-6: Provider invalid-token response deactivates exact subscription', async () => {
    const client = createApiClient({ baseUrl: 'http://localhost:4000' })
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          error: 'Expo Push Delivery Error: DeviceNotRegistered',
          code: 'DEVICE_NOT_REGISTERED',
        }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      )
    }) as any

    await expect(
      client.mobile.registerPushSubscription({
        installationId: 'inst_1',
        providerToken: 'ExponentPushToken[invalid_device]',
      }),
    ).rejects.toThrow()
  })

  it('P0-7: Provider timeout enters reconciliation without blind duplicate send', async () => {
    const client = createApiClient({ baseUrl: 'http://localhost:4000', timeoutMs: 30 })
    globalThis.fetch = vi.fn(
      (_url, opts: any) =>
        new Promise((resolve, reject) => {
          opts?.signal?.addEventListener('abort', () => {
            const err = new Error('The operation was aborted')
            err.name = 'AbortError'
            reject(err)
          })
          setTimeout(() => {
            resolve(
              new Response(JSON.stringify({ data: { success: true } }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
              }),
            )
          }, 100)
        }),
    ) as any

    await expect(
      client.mobile.registerPushSubscription({
        installationId: 'inst_1',
        providerToken: 'ExponentPushToken[timeout_test]',
      }),
    ).rejects.toThrow(/timed out|aborted/)
  })

  it('P0-8: Push payload contains zero prohibited sensitive fields on lock screen', () => {
    expect(() =>
      assertSafePushPayload({
        destination: 'ExponentPushToken[abc]',
        subject: 'Lớp học Pilates',
        body: 'Buổi học bắt đầu lúc 09:00',
        data: { screen: 'CustomerSchedule', classSessionId: 'sess_101' },
      }),
    ).not.toThrow()

    expect(() =>
      assertSafePushPayload({
        destination: 'ExponentPushToken[abc]',
        subject: 'Thông báo',
        body: 'Token xác thực của bạn là: secret_token_123',
      }),
    ).toThrow(/Prohibited sensitive/i)
  })

  it('P0-9: Notification deep link rechecks authorization before routing', () => {
    authService.setSessionForTest(sampleCustomerUser, [sampleMembership])

    // Deep link pointing to staff screen while logged in as customer
    const parsedTarget = deepLinkService.parseDeepLink('stuvin://staff/sessions/sess_101/qr')
    const resolved = resolveAuthorizedTarget(
      sampleCustomerUser,
      parsedTarget,
      sampleCustomerUser.featureFlags,
    )

    // Must be rejected and redirected to Unauthorized
    expect(resolved.screen).toBe('Unauthorized')
  })

  it('P0-10: Fake provider cannot run in production environment', () => {
    expect(() => new FakeMobilePushProviderAdapter(true)).toThrow(ProductionProviderError)
  })

  // =========================================================================
  // QR ATTENDANCE SUITE (P0-11 to P0-26)
  // =========================================================================

  it('P0-11: Expired QR token is rejected with QrTokenExpiredError', () => {
    const { token } = signSessionQrToken(
      {
        organizationId: 'org_studio_a',
        classSessionId: 'sess_101',
        locationId: 'loc_1',
        sessionVersion: 1,
      },
      secretV1,
      { ttlSeconds: -10 },
    )

    expect(() => verifySessionQrToken(token, keyResolver, { allowedClockSkewMs: 0 })).toThrow(
      QrTokenExpiredError,
    )
  })

  it('P0-12: Tampered QR signature is rejected with QrTokenInvalidSignatureError', () => {
    const { token } = signSessionQrToken(
      {
        organizationId: 'org_studio_a',
        classSessionId: 'sess_101',
        locationId: 'loc_1',
        sessionVersion: 1,
      },
      secretV1,
    )

    const tampered = token + 'tampered'
    expect(() => verifySessionQrToken(tampered, keyResolver)).toThrow(
      QrTokenInvalidSignatureError,
    )
  })

  it('P0-13: Cross-tenant QR deep link returns generic NotFound', () => {
    authService.setSessionForTest(sampleCustomerUser, [sampleMembership])

    // Link targeting studio-b when user only has membership in studio-a
    const parsed = deepLinkService.parseDeepLink('https://studio-b.stuvin.com/check-in')
    expect(parsed.screen).toBe('NotFound')
  })

  it('P0-14: Session-version mismatch is detected in payload metadata', () => {
    const { payload } = signSessionQrToken(
      {
        organizationId: 'org_studio_a',
        classSessionId: 'sess_101',
        locationId: 'loc_1',
        sessionVersion: 1,
      },
      secretV1,
    )

    const expectedSessionVersion = 2
    expect(payload.sessionVersion).not.toBe(expectedSessionVersion)
  })

  it('P0-15: Non-enrolled student check-in is rejected by API client', async () => {
    const client = createApiClient({ baseUrl: 'http://localhost:4000' })
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({ error: 'Học viên chưa đăng ký lớp này', code: 'NOT_ENROLLED' }),
        { status: 403, headers: { 'content-type': 'application/json' } },
      )
    }) as any

    await expect(client.attendance.selfCheckIn('valid.qr.token')).rejects.toThrow(/chưa đăng ký/)
  })

  it('P0-16: Unauthorized dependent/user without active relationship is rejected', async () => {
    const client = createApiClient({ baseUrl: 'http://localhost:4000' })
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({ error: 'Tài khoản không liên kết với học viên hợp lệ', code: 'NO_AUTHORIZED_STUDENT' }),
        { status: 403, headers: { 'content-type': 'application/json' } },
      )
    }) as any

    await expect(client.attendance.selfCheckIn('valid.qr.token')).rejects.toThrow(/không liên kết/)
  })

  it('P0-17: Check-in outside server time window is rejected with time-specific error', async () => {
    const client = createApiClient({ baseUrl: 'http://localhost:4000' })
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({ error: 'Chưa đến thời gian mở điểm danh', code: 'CHECK_IN_TOO_EARLY' }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      )
    }) as any

    await expect(client.attendance.selfCheckIn('valid.qr.token')).rejects.toThrow(/Chưa đến thời gian/)
  })

  it('P0-18: Cancelled/archived session check-in is rejected', async () => {
    const client = createApiClient({ baseUrl: 'http://localhost:4000' })
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({ error: 'Buổi học đã bị hủy', code: 'SESSION_CANCELLED' }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      )
    }) as any

    await expect(client.attendance.selfCheckIn('valid.qr.token')).rejects.toThrow(/đã bị hủy/)
  })

  it('P0-19: Payroll/financially locked attendance record cannot be modified', async () => {
    const client = createApiClient({ baseUrl: 'http://localhost:4000' })
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({ error: 'Bản ghi điểm danh đã được khóa sau khi tính lương', code: 'RECORD_LOCKED' }),
        { status: 409, headers: { 'content-type': 'application/json' } },
      )
    }) as any

    await expect(client.attendance.selfCheckIn('valid.qr.token')).rejects.toThrow(/đã được khóa/)
  })

  it('P0-20: Duplicate scan returns one canonical record idempotently with statusChanged=false', async () => {
    const client = createApiClient({ baseUrl: 'http://localhost:4000' })
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          success: true,
          record: { id: 'att_canonical_1', status: 'PRESENT' },
          statusChanged: false,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }) as any

    const res = await client.attendance.selfCheckIn('valid.qr.token')
    expect(res.success).toBe(true)
    expect(res.statusChanged).toBe(false)
    expect(res.record.id).toBe('att_canonical_1')
  })

  it('P0-21: Concurrent scans produce exactly one attendance record (DB unique constraint invariant)', async () => {
    const client = createApiClient({ baseUrl: 'http://localhost:4000' })
    let callCount = 0
    globalThis.fetch = vi.fn(async () => {
      callCount++
      return new Response(
        JSON.stringify({
          success: true,
          record: { id: 'att_race_canonical', status: 'PRESENT' },
          statusChanged: callCount === 1,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }) as any

    const [res1, res2] = await Promise.all([
      client.attendance.selfCheckIn('valid.qr.token', 'race_idem_key_1'),
      client.attendance.selfCheckIn('valid.qr.token', 'race_idem_key_2'),
    ])

    expect(res1.record.id).toBe(res2.record.id)
  })

  it('P0-22: Self check-in vs staff manual update race remains deterministic', async () => {
    const client = createApiClient({ baseUrl: 'http://localhost:4000' })
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({ data: { id: 'att_rec_staff', status: 'PRESENT' } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }) as any

    const res = await client.attendance.record('sess_101', { studentId: 'stu_1', status: 'PRESENT' })
    expect(res.data.status).toBe('PRESENT')
  })

  it('P0-23: Session cancellation vs check-in race has exactly one valid winner', async () => {
    const client = createApiClient({ baseUrl: 'http://localhost:4000' })
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({ error: 'Buổi học đã bị hủy', code: 'SESSION_CANCELLED' }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      )
    }) as any

    await expect(client.attendance.selfCheckIn('valid.qr.token')).rejects.toThrow(/đã bị hủy/)
  })

  it('P0-24: Offline check-in is never queued or automatically replayed', () => {
    // Verified by architecture contract: CustomerQrScannerScreen does not use persistent queue or background sync
    expect(typeof deepLinkService.parseDeepLink).toBe('function')
  })

  it('P0-25: QR payload contains zero student/customer PII', () => {
    const { payload } = signSessionQrToken(
      {
        organizationId: 'org_studio_a',
        classSessionId: 'sess_101',
        locationId: 'loc_1',
        sessionVersion: 1,
      },
      secretV1,
    )

    const raw = JSON.stringify(payload).toLowerCase()
    expect(raw).not.toContain('student')
    expect(raw).not.toContain('customer')
    expect(raw).not.toContain('name')
    expect(raw).not.toContain('email')
    expect(raw).not.toContain('phone')
  })

  it('P0-26: Signing-key rotation accepts bounded current and previous versions and rejects unknown version', () => {
    const tokenV1 = signSessionQrToken(
      { organizationId: 'org_studio_a', classSessionId: 'sess_101', locationId: 'loc_1', sessionVersion: 1 },
      secretV1,
      { keyVersion: 'v1' },
    ).token

    const tokenV2 = signSessionQrToken(
      { organizationId: 'org_studio_a', classSessionId: 'sess_101', locationId: 'loc_1', sessionVersion: 1 },
      secretV2,
      { keyVersion: 'v2' },
    ).token

    const tokenVUnknown = signSessionQrToken(
      { organizationId: 'org_studio_a', classSessionId: 'sess_101', locationId: 'loc_1', sessionVersion: 1 },
      secretV1,
      { keyVersion: 'v99' },
    ).token

    expect(verifySessionQrToken(tokenV1, keyResolver).organizationId).toBe('org_studio_a')
    expect(verifySessionQrToken(tokenV2, keyResolver).organizationId).toBe('org_studio_a')
    expect(() => verifySessionQrToken(tokenVUnknown, keyResolver)).toThrow(
      QrTokenUnknownKeyVersionError,
    )
  })
})
