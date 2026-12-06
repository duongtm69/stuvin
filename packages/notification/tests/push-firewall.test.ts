import { describe, it, expect } from 'vitest'
import {
  PushTemplateType,
  renderSafePushFromTemplate,
  assertNoProhibitedKeysOrValues,
  PushFirewallViolationError,
} from '../src/push-firewall.ts'

describe('P0-3: Typed Push Payload Firewall & Template Registry Suite', () => {
  const orgId = 'org_firewall_123'

  // =========================================================================
  // 1. Tests for each of the 9 bounded transactional templates
  // =========================================================================

  it('1. BOOKING_CONFIRMED format valid payload', () => {
    const res = renderSafePushFromTemplate(PushTemplateType.BOOKING_CONFIRMED, {
      organizationId: orgId,
      classSessionId: 'sess_101',
      className: 'Vinyasa Flow Yoga',
      startsAtText: '18:00 Thứ 2 (24/08)',
    })

    expect(res.title).toBe('Đặt lịch thành công')
    expect(res.body).toContain('Vinyasa Flow Yoga')
    expect(res.data.route).toBe('CLASS_SESSION')
    expect(res.data.classSessionId).toBe('sess_101')
    expect(res.data.organizationId).toBe(orgId)
  })

  it('2. BOOKING_CANCELLED format valid payload', () => {
    const res = renderSafePushFromTemplate(PushTemplateType.BOOKING_CANCELLED, {
      organizationId: orgId,
      classSessionId: 'sess_102',
      className: 'Pilates Mat',
    })

    expect(res.title).toBe('Buổi học đã hủy')
    expect(res.body).toContain('Pilates Mat')
    expect(res.data.route).toBe('CLASS_SESSION')
  })

  it('3. CLASS_SESSION_CHANGED format valid payload', () => {
    const res = renderSafePushFromTemplate(PushTemplateType.CLASS_SESSION_CHANGED, {
      organizationId: orgId,
      classSessionId: 'sess_103',
      className: 'Hatha Yoga',
      newStartsAtText: '19:30 Thứ 4 (26/08)',
    })

    expect(res.title).toBe('Thay đổi lịch học')
    expect(res.body).toContain('19:30')
    expect(res.data.route).toBe('CLASS_SESSION')
  })

  it('4. APPOINTMENT_CONFIRMED format valid payload', () => {
    const res = renderSafePushFromTemplate(PushTemplateType.APPOINTMENT_CONFIRMED, {
      organizationId: orgId,
      appointmentId: 'appt_101',
      serviceName: '1-on-1 PT Consultation',
      scheduledAtText: '09:00 Thứ 3',
    })

    expect(res.title).toBe('Lịch hẹn đã xác nhận')
    expect(res.body).toContain('1-on-1 PT Consultation')
    expect(res.data.route).toBe('APPOINTMENT')
    expect(res.data.appointmentId).toBe('appt_101')
  })

  it('5. APPOINTMENT_CANCELLED format valid payload', () => {
    const res = renderSafePushFromTemplate(PushTemplateType.APPOINTMENT_CANCELLED, {
      organizationId: orgId,
      appointmentId: 'appt_102',
      serviceName: 'Massage Therapy',
    })

    expect(res.title).toBe('Lịch hẹn đã hủy')
    expect(res.body).toContain('Massage Therapy')
    expect(res.data.route).toBe('APPOINTMENT')
  })

  it('6. PAYMENT_RECEIVED never shows raw amounts on lock screen', () => {
    const res = renderSafePushFromTemplate(PushTemplateType.PAYMENT_RECEIVED, {
      organizationId: orgId,
      invoiceId: 'inv_101',
    })

    expect(res.title).toBe('Thanh toán thành công')
    expect(res.body).toBe('Hóa đơn của bạn đã được thanh toán thành công.')
    expect(res.data.route).toBe('INVOICE')
    expect(res.data.invoiceId).toBe('inv_101')
  })

  it('7. INVOICE_OVERDUE format valid payload without leaking financial amounts', () => {
    const res = renderSafePushFromTemplate(PushTemplateType.INVOICE_OVERDUE, {
      organizationId: orgId,
      invoiceId: 'inv_102',
      dueDateText: '20/08/2026',
    })

    expect(res.title).toBe('Hóa đơn cần thanh toán')
    expect(res.body).toContain('20/08/2026')
    expect(res.data.route).toBe('INVOICE')
    expect(res.data.invoiceId).toBe('inv_102')
  })

  it('8. MEMBERSHIP_EXPIRING format valid payload', () => {
    const res = renderSafePushFromTemplate(PushTemplateType.MEMBERSHIP_EXPIRING, {
      organizationId: orgId,
      membershipId: 'mem_101',
      offeringName: 'Gói Unlimited 1 Tháng',
      daysRemaining: 3,
    })

    expect(res.title).toBe('Gói hội viên sắp hết hạn')
    expect(res.body).toContain('3 ngày')
    expect(res.data.route).toBe('MEMBERSHIP')
    expect(res.data.membershipId).toBe('mem_101')
  })

  it('9. CREDITS_EXPIRING format valid payload', () => {
    const res = renderSafePushFromTemplate(PushTemplateType.CREDITS_EXPIRING, {
      organizationId: orgId,
      entitlementId: 'ent_101',
      remainingCredits: 5,
      expiresDateText: '30/08/2026',
    })

    expect(res.title).toBe('Số buổi sắp hết hạn')
    expect(res.body).toContain('5 buổi')
    expect(res.data.route).toBe('CREDIT')
    expect(res.data.entitlementId).toBe('ent_101')
  })

  it('Rejects arbitrary untyped template types', () => {
    expect(() =>
      renderSafePushFromTemplate('UNSUPPORTED_PROMOTIONAL_BLAST', {
        organizationId: orgId,
      }),
    ).toThrow(PushFirewallViolationError)
  })

  // =========================================================================
  // 2. Prohibited field class tests
  // =========================================================================

  it('Prohibits access/refresh/OTP tokens', () => {
    expect(() =>
      assertNoProhibitedKeysOrValues({
        organizationId: orgId,
        token: 'eyJhbGciOi...',
      }),
    ).toThrow(/Prohibited sensitive field key/i)

    expect(() =>
      assertNoProhibitedKeysOrValues({
        organizationId: orgId,
        otp: '123456',
      }),
    ).toThrow(/Prohibited sensitive field key/i)

    expect(() =>
      assertNoProhibitedKeysOrValues({
        organizationId: orgId,
        auth_token: 'xyz',
      }),
    ).toThrow(/Prohibited sensitive field key/i)
  })

  it('Prohibits invoice amounts and credit card numbers', () => {
    expect(() =>
      assertNoProhibitedKeysOrValues({
        organizationId: orgId,
        amount: 500000,
      }),
    ).toThrow(/Prohibited sensitive field key/i)

    expect(() =>
      assertNoProhibitedKeysOrValues({
        organizationId: orgId,
        card_number: '4532 0150 1234 5678',
      }),
    ).toThrow(/Prohibited sensitive field key/i)

    expect(() =>
      assertNoProhibitedKeysOrValues({
        note: '4532015012345678',
      }),
    ).toThrow(/Prohibited sensitive data pattern/i)
  })

  it('Prohibits medical notes and diagnosis fields', () => {
    expect(() =>
      assertNoProhibitedKeysOrValues({
        organizationId: orgId,
        medical_note: 'Khách bị chấn thương khớp gối',
      }),
    ).toThrow(/Prohibited sensitive field key/i)

    expect(() =>
      assertNoProhibitedKeysOrValues({
        organizationId: orgId,
        diagnosis: 'Thoát vị đĩa đệm',
      }),
    ).toThrow(/Prohibited sensitive field key/i)
  })

  it('Prohibits full customer national ID / passport fields', () => {
    expect(() =>
      assertNoProhibitedKeysOrValues({
        organizationId: orgId,
        national_id: '001234567890',
      }),
    ).toThrow(/Prohibited sensitive field key/i)

    expect(() =>
      assertNoProhibitedKeysOrValues({
        organizationId: orgId,
        passport: 'C1234567',
      }),
    ).toThrow(/Prohibited sensitive field key/i)
  })

  it('Prohibits raw Inbox / message bodies', () => {
    expect(() =>
      assertNoProhibitedKeysOrValues({
        organizationId: orgId,
        inbox_body: 'Nội dung tin nhắn riêng tư từ khách hàng...',
      }),
    ).toThrow(/Prohibited sensitive field key/i)
  })

  it('Prohibits signed media URLs', () => {
    expect(() =>
      assertNoProhibitedKeysOrValues({
        organizationId: orgId,
        url: 'https://s3.amazonaws.com/bucket/video.mp4?X-Amz-Signature=abcdef123456',
      }),
    ).toThrow(/Prohibited sensitive data pattern/i)
  })

  it('Prohibits arbitrary HTML / script tags', () => {
    expect(() =>
      assertNoProhibitedKeysOrValues({
        organizationId: orgId,
        text: '<script>alert("xss")</script>',
      }),
    ).toThrow(/Prohibited sensitive data pattern/i)

    expect(() =>
      assertNoProhibitedKeysOrValues({
        organizationId: orgId,
        text: '<b>Bold text injection</b>',
      }),
    ).toThrow(/Prohibited sensitive data pattern/i)
  })

  it('Prohibits tenant internal secrets', () => {
    expect(() =>
      assertNoProhibitedKeysOrValues({
        organizationId: orgId,
        secretKey: 'stuvin_live_secret_key_1234567890abcdef',
      }),
    ).toThrow(/Prohibited sensitive data pattern|Prohibited sensitive field key/i)
  })
})
