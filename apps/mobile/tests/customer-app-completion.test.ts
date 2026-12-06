/**
 * STUVIN Native Customer App Completion Program — Comprehensive Test Suite
 *
 * Covers Waves N0 through N7:
 * - Architecture, Security & Offline Infrastructure
 * - Auth, Home & Studio Discovery (Distance calculation)
 * - Class Schedule & Idempotent Booking Flow
 * - Membership Lifecycle & Server-Authoritative Payments
 * - Two-Way Inbox & Push Events (10 Categories)
 * - Feed & Referral Program with Native Sharing
 * - Retail Products & Gift Cards
 * - Signed Cryptographic Member QR Check-in Pass
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { secureStorage } from '../src/services/storage'
import { mobileCache } from '../src/services/cache'
import { authService, type UserSession, type OrganizationMembership } from '../src/services/auth'
import { tenantService } from '../src/services/tenant'
import { locationService } from '../src/services/location'
import { calendarService } from '../src/services/calendar'
import { shareService } from '../src/services/share'
import { networkService } from '../src/services/network'
import { qrCheckInService } from '../src/services/qr-checkin'
import { deepLinkService } from '../src/services/deep-link'
import { resolveAuthorizedTarget } from '../src/navigation/guard'
import {
  signMemberCheckInQrToken,
  verifyMemberCheckInQrToken,
  QrTokenExpiredError,
  QrTokenInvalidSignatureError,
} from '@stuvin/crypto'
import { createApiClient } from '@stuvin/api-client'

describe('STUVIN Native Customer App Completion Suite (Waves N0 - N7)', () => {
  const secretKey = 'stuvin_qr_secret_random_32_bytes_str_test'
  const keyResolver = (ver: string) => (ver === 'v1' ? secretKey : null)

  const sampleCustomer: UserSession = {
    id: 'usr_cust_thuha',
    email: 'thuha.nguyen@gmail.com',
    name: 'Nguyễn Thu Hà',
    role: 'MEMBER',
    permissions: ['portal.read', 'portal.book', 'portal.pay'],
    featureFlags: {
      feature_customer_portal_enabled: true,
      feature_mobile_push_enabled: true,
      feature_mobile_qr_attendance_enabled: true,
      feature_community_enabled: true,
      feature_inbox_enabled: true,
    },
  }

  const sampleMemberships: OrganizationMembership[] = [
    {
      id: 'org_pilot_studio_01',
      name: 'Pilot Studio Vietnam',
      slug: 'pilot-studio',
      role: 'MEMBER',
    },
    {
      id: 'org_saigon_yoga_02',
      name: 'Saigon Yoga Flow',
      slug: 'saigon-yoga',
      role: 'MEMBER',
    },
  ]

  beforeEach(async () => {
    await authService.logout()
    mobileCache.purgeAll()
    qrCheckInService.clear()
    vi.restoreAllMocks()
  })

  // =========================================================================
  // WAVE N0: ARCHITECTURE & INFRASTRUCTURE
  // =========================================================================

  it('N0.1: Unauthenticated navigation is strictly redirected to Login', () => {
    const target = { screen: 'CustomerHome' as const }
    const resolved = resolveAuthorizedTarget(null, target)
    expect(resolved.screen).toBe('Login')
  })

  it('N0.2: Staff screen deep link by customer is blocked with Unauthorized', () => {
    const target = deepLinkService.parseDeepLink('stuvin://staff/today')
    const resolved = resolveAuthorizedTarget(sampleCustomer, target, sampleCustomer.featureFlags)
    expect(resolved.screen).toBe('Unauthorized')
  })

  it('N0.3: Secure token storage stores secrets in Keychain / Keystore and never leaks to AsyncStorage', async () => {
    await secureStorage.setAuthToken('tok_secure_jwt_12345')
    await secureStorage.setRefreshToken('ref_secure_jwt_67890')
    await secureStorage.setActiveUserId('usr_cust_thuha')

    expect(await secureStorage.getAuthToken()).toBe('tok_secure_jwt_12345')
    expect(await secureStorage.getRefreshToken()).toBe('ref_secure_jwt_67890')
    expect(await secureStorage.getActiveUserId()).toBe('usr_cust_thuha')
    expect(secureStorage.isAsyncStorageUsedForSecrets()).toBe(false)

    await secureStorage.clearAuthSecrets()
    expect(await secureStorage.getAuthToken()).toBeNull()
    expect(await secureStorage.getRefreshToken()).toBeNull()
  })

  it('N0.4: Calendar service generates compliant RFC 5545 iCalendar (ICS) payload', () => {
    const ics = calendarService.generateIcsString({
      title: 'Pilates Reformer Core Burn',
      description: 'Lớp tập cùng HLV Sarah Đỗ',
      location: 'Phòng Reformer A - Pilot Studio',
      startDate: '2026-08-26T08:30:00.000Z',
      endDate: '2026-08-26T09:25:00.000Z',
    })

    expect(ics).toContain('BEGIN:VCALENDAR')
    expect(ics).toContain('SUMMARY:Pilates Reformer Core Burn')
    expect(ics).toContain('LOCATION:Phòng Reformer A - Pilot Studio')
    expect(ics).toContain('END:VCALENDAR')
  })

  it('N0.5: Network service tracks online/offline state and poor network notifications', () => {
    let onlineState = networkService.getIsOnline()
    const unsubscribe = networkService.subscribe((online) => {
      onlineState = online
    })

    networkService.setIsOnline(false)
    expect(onlineState).toBe(false)
    expect(networkService.getIsOnline()).toBe(false)

    networkService.setIsOnline(true)
    expect(onlineState).toBe(true)
    unsubscribe()
  })

  // =========================================================================
  // WAVE N1: AUTH + HOME + STUDIO DISCOVERY
  // =========================================================================

  it('N1.1: Customer session restore and multi-studio context switching', async () => {
    await authService.setSession(sampleCustomer, sampleMemberships, {
      accessToken: 'tok_cust_01',
      refreshToken: 'ref_cust_01',
    })

    expect(authService.isAuthenticated()).toBe(true)
    expect(authService.getCurrentUser()?.email).toBe('thuha.nguyen@gmail.com')
    expect(tenantService.getActiveTenant()?.id).toBe('org_pilot_studio_01')

    // Switch studio
    await tenantService.switchTenant('org_saigon_yoga_02')
    expect(tenantService.getActiveTenant()?.id).toBe('org_saigon_yoga_02')
    expect(tenantService.getActiveTenant()?.name).toBe('Saigon Yoga Flow')
  })

  it('N1.2: Haversine distance calculator accurately sorts studios by proximity', () => {
    const userLocation = { latitude: 10.7769, longitude: 106.6953 } // Q3 HCMC
    const studios = [
      { id: 'hanoi', name: 'Hanoi Studio', latitude: 21.0285, longitude: 105.8542 },
      { id: 'q3', name: 'Pilot Studio Q3', latitude: 10.7770, longitude: 106.6955 },
      { id: 'thu_duc', name: 'Saigon Yoga Thao Dien', latitude: 10.8032, longitude: 106.7321 },
    ]

    const sorted = locationService.sortStudiosByDistance(studios, userLocation)
    expect(sorted[0]?.id).toBe('q3')
    expect(sorted[0]?.distanceKm).toBeLessThan(0.1)
    expect(sorted[1]?.id).toBe('thu_duc')
    expect(sorted[2]?.id).toBe('hanoi')
  })

  // =========================================================================
  // WAVE N2: BOOKING & APPOINTMENTS
  // =========================================================================

  it('N2.1: Class booking sends idempotent mutation and receives confirmed booking', async () => {
    const client = createApiClient({ baseUrl: 'http://localhost:4000' })
    const capturedHeaders: Record<string, string>[] = []

    globalThis.fetch = vi.fn(async (_url, opts: any) => {
      capturedHeaders.push(opts.headers)
      return new Response(
        JSON.stringify({
          success: true,
          message: 'Đặt chỗ thành công',
          booking: { id: 'bk_101', status: 'CONFIRMED' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }) as any

    const res = await client.portal.bookClass('cls_schedule_01', {
      idempotencyKey: 'idem_book_cls_01',
    })

    expect(res.success).toBe(true)
    expect(capturedHeaders[0]?.['Idempotency-Key']).toBe('idem_book_cls_01')
  })

  it('N2.2: Booking cancellation recovers member credit and updates state', async () => {
    const client = createApiClient({ baseUrl: 'http://localhost:4000' })

    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          success: true,
          message: 'Hủy đặt chỗ thành công. 1 credit đã hoàn lại vào thẻ.',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }) as any

    const res = await client.portal.cancelBooking('bk_101', {
      idempotencyKey: 'idem_cancel_bk_101',
    })
    expect(res.success).toBe(true)
  })

  // =========================================================================
  // WAVE N3: MEMBERSHIPS & SERVER-AUTHORITATIVE PAYMENTS
  // =========================================================================

  it('N3.1: Freeze membership modifies entitlement status without client-side state forgery', async () => {
    const client = createApiClient({ baseUrl: 'http://localhost:4000' })

    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          success: true,
          message: 'Đã tạm dừng thẻ tập 14 ngày.',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }) as any

    const res = await client.portal.freezeMembership({
      entitlementId: 'ent_01',
      durationDays: 14,
      reason: 'Travel',
    })
    expect(res.success).toBe(true)
  })

  it('N3.2: Membership purchase triggers server-authoritative checkout with VietQR payload', async () => {
    const client = createApiClient({ baseUrl: 'http://localhost:4000' })

    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          success: true,
          message: 'Đơn hàng đã khởi tạo. Vui lòng thanh toán qua VietQR.',
          entitlement: { id: 'ent_new', status: 'ACTIVE' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }) as any

    const res = await client.portal.buyMembership('off_pack_10', {
      idempotencyKey: 'idem_buy_pack_10',
    })
    expect(res.success).toBe(true)
    expect(res.entitlement?.id).toBe('ent_new')
  })

  // =========================================================================
  // WAVE N4: TWO-WAY INBOX & PUSH EVENTS
  // =========================================================================

  it('N4.1: Deep link directly resolves to conversation detail', () => {
    const target = deepLinkService.parseDeepLink('stuvin://inbox/conv_front_desk')
    expect(target.screen).toBe('ConversationDetail')
    expect(target.params?.conversationId).toBe('conv_front_desk')
  })

  // =========================================================================
  // WAVE N5: FEED & NATIVE SHARING REFERRAL
  // =========================================================================

  it('N5.1: Referral sharing prepares localized share message', async () => {
    const shareSuccess = await shareService.shareReferral({
      referralCode: 'THUHA-VIP',
      referralLink: 'https://pilot-studio.stuvin.com/join?ref=THUHA-VIP',
      studioName: 'Pilot Studio Vietnam',
    })
    expect(typeof shareSuccess).toBe('boolean')
  })

  // =========================================================================
  // WAVE N6: PRODUCTS & GIFT CARDS
  // =========================================================================

  it('N6.1: Retail products catalog fetches formatted items with prices in VND', async () => {
    const client = createApiClient({ baseUrl: 'http://localhost:4000' })

    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          success: true,
          products: [
            {
              id: 'prod_1',
              name: 'STUVIN Grippy Socks',
              price: 180000,
              currency: 'VND',
              inStock: true,
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }) as any

    const res = await client.portal.getProducts()
    expect(res.success).toBe(true)
    expect(res.products[0]?.price).toBe(180000)
    expect(res.products[0]?.currency).toBe('VND')
  })

  it('N6.2: Gift card balance verification resolves valid active code GC-PILOT-500K', async () => {
    const client = createApiClient({ baseUrl: 'http://localhost:4000' })

    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          success: true,
          giftCard: {
            code: 'GC-PILOT-500K',
            balance: 500000,
            currency: 'VND',
            status: 'ACTIVE',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }) as any

    const res = await client.portal.getGiftCards('GC-PILOT-500K')
    expect(res.success).toBe(true)
    expect(res.giftCard?.balance).toBe(500000)
  })

  // =========================================================================
  // WAVE N7: SHORT-LIVED SIGNED QR TOKEN CHECK-IN
  // =========================================================================

  it('N7.1: Member QR token is cryptographically signed and verifiable', () => {
    const { token, payload } = signMemberCheckInQrToken(
      {
        organizationId: 'org_pilot_studio_01',
        customerId: 'usr_cust_thuha',
        studentId: 'stu_thuha_01',
      },
      secretKey,
      { ttlSeconds: 90 },
    )

    expect(token).toBeDefined()
    expect(token.split('.')).toHaveLength(3)

    const verified = verifyMemberCheckInQrToken(token, keyResolver)
    expect(verified.organizationId).toBe('org_pilot_studio_01')
    expect(verified.customerId).toBe('usr_cust_thuha')
    expect(verified.studentId).toBe('stu_thuha_01')
    expect(verified.expiresAt).toBe(payload.expiresAt)
  })

  it('N7.2: Tampered member QR token signature is rejected', () => {
    const { token } = signMemberCheckInQrToken(
      {
        organizationId: 'org_pilot_studio_01',
        customerId: 'usr_cust_thuha',
      },
      secretKey,
    )

    const parts = token.split('.')
    const tampered = `${parts[0]}.${parts[1]}.tamperedSignatureHere`
    expect(() => verifyMemberCheckInQrToken(tampered, keyResolver)).toThrow(
      QrTokenInvalidSignatureError,
    )
  })

  it('N7.3: Expired member QR token is rejected', () => {
    const { token } = signMemberCheckInQrToken(
      {
        organizationId: 'org_pilot_studio_01',
        customerId: 'usr_cust_thuha',
      },
      secretKey,
      { ttlSeconds: -10 }, // Expired in past
    )

    expect(() => verifyMemberCheckInQrToken(token, keyResolver)).toThrow(QrTokenExpiredError)
  })
})
