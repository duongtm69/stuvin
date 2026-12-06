import { describe, it, expect } from 'vitest'
import {
  renderPlatformEmail,
  type StuvinPlatformEmailVariables,
} from '../src/templates/platform-templates.ts'

describe('STUVIN Platform Official Email Suite (B2B SaaS & Platform-wide)', () => {
  // 1. platform_plan_upgraded
  describe('1. platform_plan_upgraded', () => {
    const vars: StuvinPlatformEmailVariables['platform_plan_upgraded'] = {
      studioOwnerName: 'Nguyen Van A',
      studioName: 'Pilot Dance Academy',
      planTier: 'PRO',
      billingCycle: 'yearly',
      amount: '12,000,000',
      currency: 'VND',
      effectiveDate: '01/10/2026',
      featuresUnlocked: [
        'Không giới hạn chi nhánh & phòng học',
        'Tích hợp Cổng thanh toán VietQR tự động',
        'Phân quyền nhân sự nâng cao & Báo cáo tài chính',
      ],
      dashboardUrl: 'https://pilotdance.stuvin.com/dashboard',
      invoiceUrl: 'https://stuvin.com/invoices/INV-STV-2026-001',
    }

    it('renders Vietnamese platform email correctly with branding', () => {
      const email = renderPlatformEmail({
        templateKey: 'platform_plan_upgraded',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toContain('Chúc mừng Pilot Dance Academy đã nâng cấp thành công gói PRO!')
      expect(email.html).toContain('STUVIN')
      expect(email.html).toContain('Platform')
      expect(email.html).toContain('Kính gửi Nguyen Van A,')
      expect(email.html).toContain('12,000,000 VND')
      expect(email.html).toContain('Không giới hạn chi nhánh &amp; phòng học')
      expect(email.html).toContain('STUVIN Technologies Vietnam')
      expect(email.text).toContain('Kính gửi Nguyen Van A,')
    })

    it('renders English platform email correctly', () => {
      const email = renderPlatformEmail({
        templateKey: 'platform_plan_upgraded',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toContain('Congratulations! Pilot Dance Academy has upgraded to the PRO Plan')
      expect(email.html).toContain('Dear Nguyen Van A,')
      expect(email.html).toContain('Annual Billing')
      expect(email.html).toContain('Go to Studio Dashboard')
    })

    it('throws error when required variable is missing', () => {
      expect(() => {
        renderPlatformEmail({
          templateKey: 'platform_plan_upgraded',
          locale: 'vi',
          variables: { ...vars, planTier: '' },
        })
      }).toThrow('Missing required variables')
    })
  })

  // 2. platform_saas_invoice_receipt
  describe('2. platform_saas_invoice_receipt', () => {
    const vars: StuvinPlatformEmailVariables['platform_saas_invoice_receipt'] = {
      studioOwnerName: 'Tran Thi B',
      studioName: 'Saigon Yoga Hub',
      invoiceNumber: 'INV-2026-8991',
      planTier: 'ENTERPRISE',
      periodStart: '01/09/2026',
      periodEnd: '30/09/2026',
      amount: '2,500,000',
      currency: 'VND',
      paymentMethod: 'VietQR Corporate Banking',
      paidAt: '01/09/2026 09:30',
      receiptUrl: 'https://stuvin.com/receipts/INV-2026-8991.pdf',
      dashboardBillingUrl: 'https://saigon-yoga.stuvin.com/settings/billing',
    }

    it('renders Vietnamese receipt email with invoice details', () => {
      const email = renderPlatformEmail({
        templateKey: 'platform_saas_invoice_receipt',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toContain('Hóa đơn thanh toán phí nền tảng #INV-2026-8991')
      expect(email.html).toContain('INV-2026-8991')
      expect(email.html).toContain('2,500,000 VND')
      expect(email.html).toContain('Tải Hóa Đơn Điện Tử (PDF)')
    })

    it('renders English receipt email', () => {
      const email = renderPlatformEmail({
        templateKey: 'platform_saas_invoice_receipt',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toContain('Platform SaaS Invoice #INV-2026-8991')
      expect(email.html).toContain('Download PDF Invoice')
      expect(email.html).toContain('Manage billing history')
    })
  })

  // 3. platform_subscription_renewal_reminder
  describe('3. platform_subscription_renewal_reminder', () => {
    const vars: StuvinPlatformEmailVariables['platform_subscription_renewal_reminder'] = {
      studioOwnerName: 'Le Van C',
      studioName: 'FitBox Boxing Club',
      planTier: 'STARTER',
      renewalDate: '15/09/2026',
      amount: '990,000',
      currency: 'VND',
      paymentMethodMasked: 'Visa ending in •••• 4242',
      manageBillingUrl: 'https://fitbox.stuvin.com/settings/billing',
    }

    it('renders renewal reminder in Vietnamese and English', () => {
      const viEmail = renderPlatformEmail({
        templateKey: 'platform_subscription_renewal_reminder',
        locale: 'vi',
        variables: vars,
      })
      expect(viEmail.subject).toContain('Gói phần mềm FitBox Boxing Club sẽ gia hạn')
      expect(viEmail.html).toContain('990,000 VND')

      const enEmail = renderPlatformEmail({
        templateKey: 'platform_subscription_renewal_reminder',
        locale: 'en',
        variables: vars,
      })
      expect(enEmail.subject).toContain('Upcoming subscription renewal for FitBox Boxing Club')
      expect(enEmail.html).toContain('Manage Billing Settings')
    })
  })

  // 4. platform_payment_failed_dunning
  describe('4. platform_payment_failed_dunning', () => {
    const vars: StuvinPlatformEmailVariables['platform_payment_failed_dunning'] = {
      studioOwnerName: 'Pham Van D',
      studioName: 'Elite Martial Arts',
      planTier: 'PRO',
      amount: '1,890,000',
      currency: 'VND',
      attemptCount: 2,
      gracePeriodEndDate: '22/09/2026',
      retryPaymentUrl: 'https://elitema.stuvin.com/billing/retry',
      failureReason: 'Thẻ thanh toán quốc tế bị từ chối do quá hạn mức giao dịch',
    }

    it('renders urgent payment failed dunning notice in both languages', () => {
      const viEmail = renderPlatformEmail({
        templateKey: 'platform_payment_failed_dunning',
        locale: 'vi',
        variables: vars,
      })
      expect(viEmail.subject).toContain('[STUVIN Khẩn cấp]')
      expect(viEmail.html).toContain('thời gian ân hạn đến ngày 22/09/2026')
      expect(viEmail.html).toContain('Thanh Toán Lại Ngay Bây Giờ')

      const enEmail = renderPlatformEmail({
        templateKey: 'platform_payment_failed_dunning',
        locale: 'en',
        variables: vars,
      })
      expect(enEmail.subject).toContain('[STUVIN Urgent] Payment failed')
      expect(enEmail.html).toContain('grace period until 22/09/2026')
      expect(enEmail.html).toContain('Update Payment Method &amp; Retry')
    })
  })

  // 5. platform_subscription_downgraded_cancelled
  describe('5. platform_subscription_downgraded_cancelled', () => {
    const vars: StuvinPlatformEmailVariables['platform_subscription_downgraded_cancelled'] = {
      studioOwnerName: 'Hoang Van E',
      studioName: 'Zen Garden Studio',
      previousTier: 'PRO',
      newTier: 'FREE',
      effectiveDate: '01/10/2026',
      reactivateUrl: 'https://zengarden.stuvin.com/upgrade',
    }

    it('renders downgrade confirmation in Vietnamese & English', () => {
      const viEmail = renderPlatformEmail({
        templateKey: 'platform_subscription_downgraded_cancelled',
        locale: 'vi',
        variables: vars,
      })
      expect(viEmail.subject).toContain('Xác nhận thay đổi gói dịch vụ')
      expect(viEmail.html).toContain('chuyển từ <strong>PRO</strong> sang <strong>FREE</strong>')

      const enEmail = renderPlatformEmail({
        templateKey: 'platform_subscription_downgraded_cancelled',
        locale: 'en',
        variables: vars,
      })
      expect(enEmail.subject).toContain('Subscription change confirmation')
    })
  })

  // 6. platform_kyc_approved
  describe('6. platform_kyc_approved', () => {
    const vars: StuvinPlatformEmailVariables['platform_kyc_approved'] = {
      studioOwnerName: 'Dang Thi F',
      studioName: 'Lotus Pilates',
      bankName: 'Vietcombank',
      bankAccountNumberMasked: '•••• •••• 9888',
      approvedAt: '05/09/2026 14:20',
      payoutSettingsUrl: 'https://lotuspilates.stuvin.com/settings/payouts',
    }

    it('renders KYC approved email in Vietnamese & English', () => {
      const viEmail = renderPlatformEmail({
        templateKey: 'platform_kyc_approved',
        locale: 'vi',
        variables: vars,
      })
      expect(viEmail.subject).toContain('Tài khoản nhận tiền và thanh toán của Lotus Pilates đã được phê duyệt!')
      expect(viEmail.html).toContain('ĐÃ PHÊ DUYỆT (ACTIVE)')
      expect(viEmail.html).toContain('Vietcombank')

      const enEmail = renderPlatformEmail({
        templateKey: 'platform_kyc_approved',
        locale: 'en',
        variables: vars,
      })
      expect(enEmail.subject).toContain('Merchant verification approved for Lotus Pilates!')
      expect(enEmail.html).toContain('APPROVED (ACTIVE)')
    })
  })

  // 7. platform_kyc_action_required
  describe('7. platform_kyc_action_required', () => {
    const vars: StuvinPlatformEmailVariables['platform_kyc_action_required'] = {
      studioOwnerName: 'Vu Van G',
      studioName: 'CrossFit Saigon',
      requiredAction: 'Cung cấp Giấy phép Đăng ký Kinh doanh (ĐKKD) có công chứng',
      reasons: [
        'Tên pháp nhân trên tài khoản ngân hàng không khớp với tên cá nhân đăng ký',
        'Hình chụp CCCD của người đại diện bị mờ góc trên',
      ],
      submissionDeadline: '12/09/2026',
      updateUrl: 'https://crossfitsaigon.stuvin.com/settings/kyc',
    }

    it('renders KYC action required email in Vietnamese & English', () => {
      const viEmail = renderPlatformEmail({
        templateKey: 'platform_kyc_action_required',
        locale: 'vi',
        variables: vars,
      })
      expect(viEmail.subject).toContain('[STUVIN Hành động cần thiết]')
      expect(viEmail.html).toContain('Giấy phép Đăng ký Kinh doanh')

      const enEmail = renderPlatformEmail({
        templateKey: 'platform_kyc_action_required',
        locale: 'en',
        variables: vars,
      })
      expect(enEmail.subject).toContain('[STUVIN Action Required]')
      expect(enEmail.html).toContain('Update Verification Details')
    })
  })

  // 8. platform_payout_settlement
  describe('8. platform_payout_settlement', () => {
    const vars: StuvinPlatformEmailVariables['platform_payout_settlement'] = {
      studioOwnerName: 'Bui Thi H',
      studioName: 'AeroDance Vietnam',
      payoutAmount: '45,200,000',
      currency: 'VND',
      payoutReference: 'PAYOUT-2026-W36-0091',
      bankName: 'Techcombank',
      accountNumberMasked: '•••• 1903',
      periodSummary: 'Tuần 36 (31/08/2026 - 06/09/2026)',
      statementUrl: 'https://aerodance.stuvin.com/payouts/PAYOUT-2026-W36-0091',
    }

    it('renders payout settlement notification in Vietnamese & English', () => {
      const viEmail = renderPlatformEmail({
        templateKey: 'platform_payout_settlement',
        locale: 'vi',
        variables: vars,
      })
      expect(viEmail.subject).toContain('Quyết toán doanh thu 45,200,000 VND đã được chuyển tới AeroDance Vietnam')
      expect(viEmail.html).toContain('PAYOUT-2026-W36-0091')
      expect(viEmail.html).toContain('Techcombank')

      const enEmail = renderPlatformEmail({
        templateKey: 'platform_payout_settlement',
        locale: 'en',
        variables: vars,
      })
      expect(enEmail.subject).toContain('Payout of 45,200,000 VND initiated for AeroDance Vietnam')
    })
  })

  // 9. platform_system_maintenance
  describe('9. platform_system_maintenance', () => {
    const vars: StuvinPlatformEmailVariables['platform_system_maintenance'] = {
      recipientName: 'Quý Đối Tác',
      maintenanceWindow: '02:00 – 04:00 AM (Chủ Nhật, 13/09/2026)',
      expectedDowntime: 'Khoảng 15-20 phút',
      affectedServices: [
        'Cổng thông tin đặt lớp học viên (Web & Mobile app)',
        'Đồng bộ hóa lịch Google Calendar',
      ],
      statusPageUrl: 'https://status.stuvin.com',
    }

    it('renders system maintenance notification in Vietnamese & English', () => {
      const viEmail = renderPlatformEmail({
        templateKey: 'platform_system_maintenance',
        locale: 'vi',
        variables: vars,
      })
      expect(viEmail.subject).toContain('Thông báo lịch bảo trì & nâng cấp hệ thống định kỳ')
      expect(viEmail.html).toContain('Khoảng 15-20 phút')

      const enEmail = renderPlatformEmail({
        templateKey: 'platform_system_maintenance',
        locale: 'en',
        variables: vars,
      })
      expect(enEmail.subject).toContain('Scheduled Maintenance Notice')
    })
  })

  // 10. platform_terms_policy_update
  describe('10. platform_terms_policy_update', () => {
    const vars: StuvinPlatformEmailVariables['platform_terms_policy_update'] = {
      recipientName: 'Studio Owner',
      effectiveDate: '01/10/2026',
      keyChangesSummary: [
        'Bổ sung quy định về đối soát tự động qua mã thanh toán VietQR',
        'Cập nhật chính sách lưu trữ bảo mật dữ liệu khách hàng theo Nghị định 13/2023/NĐ-CP',
      ],
      termsUrl: 'https://stuvin.com/terms',
      privacyUrl: 'https://stuvin.com/privacy',
    }

    it('renders policy update email in Vietnamese & English', () => {
      const viEmail = renderPlatformEmail({
        templateKey: 'platform_terms_policy_update',
        locale: 'vi',
        variables: vars,
      })
      expect(viEmail.subject).toContain('Cập nhật Điều khoản Dịch vụ & Chính sách Bảo mật')
      expect(viEmail.html).toContain('Nghị định 13/2023/NĐ-CP')

      const enEmail = renderPlatformEmail({
        templateKey: 'platform_terms_policy_update',
        locale: 'en',
        variables: vars,
      })
      expect(enEmail.subject).toContain('Updates to our Terms of Service & Privacy Policy')
    })
  })

  // 11. platform_support_ticket_update
  describe('11. platform_support_ticket_update', () => {
    const vars: StuvinPlatformEmailVariables['platform_support_ticket_update'] = {
      recipientName: 'Studio Manager',
      ticketId: 'STV-9801',
      ticketSubject: 'Hỗ trợ kết nối máy in hóa đơn nhiệt qua Bluetooth',
      status: 'RESOLVED',
      messageExcerpt: 'Kỹ thuật viên đã cấu hình xong cổng ESC/POS cho máy in của bạn. Vui lòng kiểm tra lại.',
      ticketUrl: 'https://stuvin.com/support/tickets/STV-9801',
    }

    it('renders support ticket update in Vietnamese & English', () => {
      const viEmail = renderPlatformEmail({
        templateKey: 'platform_support_ticket_update',
        locale: 'vi',
        variables: vars,
      })
      expect(viEmail.subject).toContain('[STUVIN Hỗ trợ #STV-9801]')
      expect(viEmail.html).toContain('RESOLVED')

      const enEmail = renderPlatformEmail({
        templateKey: 'platform_support_ticket_update',
        locale: 'en',
        variables: vars,
      })
      expect(enEmail.subject).toContain('[STUVIN Support #STV-9801]')
      expect(enEmail.html).toContain('View &amp; Reply to Ticket')
    })
  })

  // 12. platform_admin_new_studio_alert
  describe('12. platform_admin_new_studio_alert', () => {
    const vars: StuvinPlatformEmailVariables['platform_admin_new_studio_alert'] = {
      adminName: 'Superadmin',
      studioName: 'Pulse Movement Club',
      ownerEmail: 'founder@pulsemovement.vn',
      ownerPhone: '0901234567',
      planTier: 'PRO',
      registeredAt: '06/09/2026 02:40',
      adminConsoleUrl: 'https://admin.stuvin.com/studios/pulse-movement',
    }

    it('renders internal admin alert correctly', () => {
      const email = renderPlatformEmail({
        templateKey: 'platform_admin_new_studio_alert',
        locale: 'en',
        variables: vars,
      })
      expect(email.subject).toBe('[STUVIN Internal] New Studio Registered: Pulse Movement Club (PRO)')
      expect(email.html).toContain('founder@pulsemovement.vn')
      expect(email.html).toContain('Open Superadmin Console')
    })
  })

  // 13. platform_admin_high_risk_dispute
  describe('13. platform_admin_high_risk_dispute', () => {
    const vars: StuvinPlatformEmailVariables['platform_admin_high_risk_dispute'] = {
      adminName: 'Compliance Officer',
      studioName: 'Test Studio Fake',
      transactionId: 'TXN-9988-RISK',
      amount: '50,000,000',
      currency: 'VND',
      riskScore: 92,
      disputeReason: 'Suspicious card velocity test pattern detected across 12 cards in 5 minutes',
      investigateUrl: 'https://admin.stuvin.com/risk/TXN-9988-RISK',
    }

    it('renders high-risk dispute security alert correctly', () => {
      const email = renderPlatformEmail({
        templateKey: 'platform_admin_high_risk_dispute',
        locale: 'en',
        variables: vars,
      })
      expect(email.subject).toContain('[STUVIN Risk Alert] High-Risk Dispute / Fraud Alert')
      expect(email.html).toContain('92')
      expect(email.html).toContain('Investigate in Risk Portal')
    })
  })

  // Security & escaping test
  describe('Security & XSS Escaping in Platform Templates', () => {
    it('escapes dangerous tags in studio and user inputs', () => {
      const email = renderPlatformEmail({
        templateKey: 'platform_plan_upgraded',
        locale: 'vi',
        variables: {
          studioOwnerName: '<script>alert("xss")</script>',
          studioName: 'Studio & Co "Hack"',
          planTier: 'PRO',
          billingCycle: 'monthly',
          amount: '1,000,000',
          currency: 'VND',
          effectiveDate: '01/01/2026',
          featuresUnlocked: ['<img src=x onerror=alert(1)> Feature 1'],
          dashboardUrl: 'https://stuvin.com',
        },
      })

      expect(email.html).not.toContain('<script>')
      expect(email.html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;')
      expect(email.html).toContain('Studio &amp; Co &quot;Hack&quot;')
      expect(email.html).not.toContain('<img src=x')
    })
  })
})
