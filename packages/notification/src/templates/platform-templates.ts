/**
 * packages/notification/src/templates/platform-templates.ts
 *
 * STUVIN Platform B2B & Platform-Wide Official Email Suite
 * Official STUVIN brand identity, authoritative SaaS communication,
 * dual-language (vi / en) support with plain-text fallback and audit readiness.
 */

export type StuvinPlatformEmailLocale = 'vi' | 'en'

export type StuvinPlatformEmailKey =
  | 'platform_plan_upgraded'
  | 'platform_saas_invoice_receipt'
  | 'platform_subscription_renewal_reminder'
  | 'platform_payment_failed_dunning'
  | 'platform_subscription_downgraded_cancelled'
  | 'platform_kyc_approved'
  | 'platform_kyc_action_required'
  | 'platform_payout_settlement'
  | 'platform_system_maintenance'
  | 'platform_terms_policy_update'
  | 'platform_support_ticket_update'
  | 'platform_admin_new_studio_alert'
  | 'platform_admin_high_risk_dispute'

export interface StuvinPlatformEmailVariables {
  platform_plan_upgraded: {
    studioOwnerName: string
    studioName: string
    planTier: string
    billingCycle: 'monthly' | 'yearly' | string
    amount: string
    currency: string
    effectiveDate: string
    featuresUnlocked: string[]
    dashboardUrl: string
    invoiceUrl?: string
  }
  platform_saas_invoice_receipt: {
    studioOwnerName: string
    studioName: string
    invoiceNumber: string
    planTier: string
    periodStart: string
    periodEnd: string
    amount: string
    currency: string
    paymentMethod: string
    paidAt: string
    receiptUrl: string
    dashboardBillingUrl: string
  }
  platform_subscription_renewal_reminder: {
    studioOwnerName: string
    studioName: string
    planTier: string
    renewalDate: string
    amount: string
    currency: string
    paymentMethodMasked: string
    manageBillingUrl: string
  }
  platform_payment_failed_dunning: {
    studioOwnerName: string
    studioName: string
    planTier: string
    amount: string
    currency: string
    attemptCount: number
    gracePeriodEndDate: string
    retryPaymentUrl: string
    failureReason?: string
  }
  platform_subscription_downgraded_cancelled: {
    studioOwnerName: string
    studioName: string
    previousTier: string
    newTier: string
    effectiveDate: string
    reactivateUrl: string
  }
  platform_kyc_approved: {
    studioOwnerName: string
    studioName: string
    bankName: string
    bankAccountNumberMasked: string
    approvedAt: string
    payoutSettingsUrl: string
  }
  platform_kyc_action_required: {
    studioOwnerName: string
    studioName: string
    requiredAction: string
    reasons: string[]
    submissionDeadline: string
    updateUrl: string
  }
  platform_payout_settlement: {
    studioOwnerName: string
    studioName: string
    payoutAmount: string
    currency: string
    payoutReference: string
    bankName: string
    accountNumberMasked: string
    periodSummary: string
    statementUrl: string
  }
  platform_system_maintenance: {
    recipientName: string
    maintenanceWindow: string
    expectedDowntime: string
    affectedServices: string[]
    statusPageUrl: string
  }
  platform_terms_policy_update: {
    recipientName: string
    effectiveDate: string
    keyChangesSummary: string[]
    termsUrl: string
    privacyUrl: string
  }
  platform_support_ticket_update: {
    recipientName: string
    ticketId: string
    ticketSubject: string
    status: 'OPEN' | 'RESOLVED' | 'PENDING_USER' | string
    messageExcerpt: string
    ticketUrl: string
  }
  platform_admin_new_studio_alert: {
    adminName: string
    studioName: string
    ownerEmail: string
    ownerPhone?: string
    planTier: string
    registeredAt: string
    adminConsoleUrl: string
  }
  platform_admin_high_risk_dispute: {
    adminName: string
    studioName: string
    transactionId: string
    amount: string
    currency: string
    riskScore: number | string
    disputeReason: string
    investigateUrl: string
  }
}

export interface RenderedPlatformEmail {
  subject: string
  html: string
  text: string
}

function escapeHtml(str: string): string {
  if (str === null || str === undefined) return ''
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

/**
 * Official STUVIN Platform Branded Email Container
 * Deep Indigo (#0F172A) header with teal pill, clean white content card,
 * branded CTA buttons (#0F172A / #4F46E5), and legal compliance footer.
 */
function wrapPlatformHtml(contentHtml: string, locale: StuvinPlatformEmailLocale): string {
  const isVi = locale === 'vi'

  return `<!DOCTYPE html>
<html lang="${isVi ? 'vi' : 'en'}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>STUVIN Platform</title>
</head>
<body style="margin: 0; padding: 24px 16px; background-color: #ffffff; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #111827; line-height: 1.6; -webkit-font-smoothing: antialiased;">
  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 580px; margin: 0 auto; background-color: #ffffff;">
    <!-- Minimal System Header -->
    <tr>
      <td style="padding: 0 0 16px 0; border-bottom: 1px solid #f3f4f6;">
        <span style="font-size: 16px; font-weight: 800; color: #111827; letter-spacing: -0.3px;">STUVIN</span>
        <span style="font-size: 11px; font-weight: 600; color: #6b7280; margin-left: 6px; text-transform: uppercase;">Platform</span>
      </td>
    </tr>

    <!-- Body Content -->
    <tr>
      <td style="padding: 24px 0; font-size: 15px; color: #111827; line-height: 1.65;">
        ${contentHtml}
      </td>
    </tr>

    <!-- Minimal Legal Footer -->
    <tr>
      <td style="padding: 20px 0 0 0; border-top: 1px solid #f3f4f6; font-size: 12px; color: #6b7280; line-height: 1.5;">
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
          <tr>
            <td style="margin: 0 0 4px 0; font-weight: 600; color: #374151;">
              STUVIN Technologies Vietnam
            </td>
          </tr>
          <tr>
            <td style="padding-top: 4px; color: #6b7280;">
              ${isVi ? 'Nền tảng Quản trị Studio &amp; Đặt lịch tập đa chi nhánh thế hệ mới.' : 'Next-Generation Studio Management &amp; Multi-Location Booking Platform.'}
            </td>
          </tr>
          <tr>
            <td style="padding-top: 10px;">
              <a href="https://stuvin.com/terms" style="color: #2563eb; text-decoration: underline; font-weight: 500; margin-right: 14px;">${isVi ? 'Điều khoản dịch vụ' : 'Terms of Service'}</a>
              <a href="https://stuvin.com/privacy" style="color: #2563eb; text-decoration: underline; font-weight: 500; margin-right: 14px;">${isVi ? 'Chính sách bảo mật' : 'Privacy Policy'}</a>
              <a href="mailto:support@stuvin.com" style="color: #2563eb; text-decoration: underline; font-weight: 500;">support@stuvin.com</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

export function renderPlatformEmail<T extends StuvinPlatformEmailKey>(options: {
  templateKey: T
  locale?: StuvinPlatformEmailLocale
  variables: StuvinPlatformEmailVariables[T]
}): RenderedPlatformEmail {
  const { templateKey, variables, locale = 'vi' } = options
  const isVi = locale === 'vi'

  switch (templateKey) {
    // 1. platform_plan_upgraded
    case 'platform_plan_upgraded': {
      const vars = variables as StuvinPlatformEmailVariables['platform_plan_upgraded']
      if (!vars.studioOwnerName || !vars.studioName || !vars.planTier || !vars.amount || !vars.dashboardUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `[STUVIN] Chúc mừng ${vars.studioName} đã nâng cấp thành công gói ${vars.planTier}!`
        : `[STUVIN] Congratulations! ${vars.studioName} has upgraded to the ${vars.planTier} Plan`

      const featuresHtml = vars.featuresUnlocked && vars.featuresUnlocked.length > 0
        ? `<div style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 16px 20px; margin: 20px 0;">
            <p style="margin: 0 0 10px 0; font-weight: 600; color: #0F172A; font-size: 14px;">${isVi ? 'Các tính năng &amp; hạn mức mới được mở khóa:' : 'New features &amp; limits unlocked:'}</p>
            <ul style="margin: 0; padding-left: 20px; color: #334155; font-size: 14px; line-height: 1.6;">
              ${vars.featuresUnlocked.map((f) => `<li style="margin-bottom: 4px;">${escapeHtml(f)}</li>`).join('')}
            </ul>
          </div>`
        : ''

      const featuresText = vars.featuresUnlocked && vars.featuresUnlocked.length > 0
        ? `\n\n${isVi ? 'Tính năng mới:' : 'New features:'}\n` + vars.featuresUnlocked.map((f) => `- ${f}`).join('\n')
        : ''

      const invoiceLinkHtml = vars.invoiceUrl
        ? `<p style="margin: 16px 0 0 0; font-size: 13px;"><a href="${escapeHtml(vars.invoiceUrl)}" style="color: #4F46E5; text-decoration: underline;">${isVi ? 'Xem hoặc tải hóa đơn điện tử' : 'View or download electronic invoice'}</a></p>`
        : ''

      const contentHtml = `
        <p style="margin: 0 0 16px 0; font-size: 16px;">${isVi ? `Kính gửi ${escapeHtml(vars.studioOwnerName)},` : `Dear ${escapeHtml(vars.studioOwnerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Cảm ơn bạn đã tin tưởng nâng cấp gói dịch vụ phần mềm cho <strong>${escapeHtml(vars.studioName)}</strong> lên gói <strong>${escapeHtml(vars.planTier)}</strong> (${vars.billingCycle === 'yearly' ? 'Thanh toán năm' : 'Thanh toán tháng'}).`
              : `Thank you for upgrading <strong>${escapeHtml(vars.studioName)}</strong> to the <strong>${escapeHtml(vars.planTier)}</strong> Plan (${vars.billingCycle === 'yearly' ? 'Annual Billing' : 'Monthly Billing'}).`
          }
        </p>
        <div style="background-color: #F1F5F9; border-left: 4px solid #4F46E5; padding: 14px 18px; margin: 16px 0; font-size: 14px; line-height: 1.65;">
          <div><strong>${isVi ? 'Gói dịch vụ' : 'Plan'}:</strong> STUVIN ${escapeHtml(vars.planTier)}</div>
          <div><strong>${isVi ? 'Số tiền thanh toán' : 'Amount'}:</strong> ${escapeHtml(vars.amount)} ${escapeHtml(vars.currency)}</div>
          <div><strong>${isVi ? 'Ngày hiệu lực' : 'Effective date'}:</strong> ${escapeHtml(vars.effectiveDate)}</div>
        </div>
        ${featuresHtml}
        <div style="margin: 28px 0 20px 0;">
          <a href="${escapeHtml(vars.dashboardUrl)}" style="background-color: #0F172A; color: #FFFFFF; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: 600; font-size: 14px; display: inline-block;">
            ${isVi ? 'Truy cập Studio Dashboard' : 'Go to Studio Dashboard'}
          </a>
        </div>
        ${invoiceLinkHtml}
        <p style="margin: 24px 0 0 0; color: #64748B; font-size: 14px;">
          ${isVi ? 'Nếu bạn cần hỗ trợ thiết lập tính năng mới, đội ngũ STUVIN luôn sẵn sàng trợ giúp.' : 'If you need assistance configuring your new capabilities, our team is always here to help.'}
        </p>
      `.trim()

      const text = `
${isVi ? `Kính gửi ${vars.studioOwnerName},` : `Dear ${vars.studioOwnerName},`}

${
  isVi
    ? `Cảm ơn bạn đã tin tưởng nâng cấp gói dịch vụ phần mềm cho ${vars.studioName} lên gói ${vars.planTier} (${vars.billingCycle === 'yearly' ? 'Thanh toán năm' : 'Thanh toán tháng'}).`
    : `Thank you for upgrading ${vars.studioName} to the ${vars.planTier} Plan (${vars.billingCycle === 'yearly' ? 'Annual Billing' : 'Monthly Billing'}).`
}

- ${isVi ? 'Gói dịch vụ' : 'Plan'}: STUVIN ${vars.planTier}
- ${isVi ? 'Số tiền thanh toán' : 'Amount'}: ${vars.amount} ${vars.currency}
- ${isVi ? 'Ngày hiệu lực' : 'Effective date'}: ${vars.effectiveDate}
${featuresText}

${isVi ? 'Truy cập Studio Dashboard tại:' : 'Access your dashboard at:'} ${vars.dashboardUrl}
${vars.invoiceUrl ? `${isVi ? 'Xem hóa đơn:' : 'View invoice:'} ${vars.invoiceUrl}\n` : ''}
- Đội ngũ STUVIN Platform
      `.trim()

      return {
        subject,
        html: wrapPlatformHtml(contentHtml, locale),
        text,
      }
    }

    // 2. platform_saas_invoice_receipt
    case 'platform_saas_invoice_receipt': {
      const vars = variables as StuvinPlatformEmailVariables['platform_saas_invoice_receipt']
      if (!vars.studioOwnerName || !vars.studioName || !vars.invoiceNumber || !vars.amount || !vars.receiptUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `[STUVIN] Hóa đơn thanh toán phí nền tảng #${vars.invoiceNumber} (${vars.studioName})`
        : `[STUVIN] Platform SaaS Invoice #${vars.invoiceNumber} for ${vars.studioName}`

      const contentHtml = `
        <p style="margin: 0 0 16px 0; font-size: 16px;">${isVi ? `Kính gửi ${escapeHtml(vars.studioOwnerName)},` : `Dear ${escapeHtml(vars.studioOwnerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Hóa đơn thu phí duy trì nền tảng STUVIN cho <strong>${escapeHtml(vars.studioName)}</strong> đã được thanh toán thành công.`
              : `Your STUVIN platform subscription invoice for <strong>${escapeHtml(vars.studioName)}</strong> has been successfully processed.`
          }
        </p>
        <div style="background-color: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 8px; padding: 18px 20px; margin: 20px 0; font-size: 14px; line-height: 1.7;">
          <div style="font-weight: 700; font-size: 16px; color: #0F172A; margin-bottom: 8px;">
            ${isVi ? 'Chi tiết hóa đơn điện tử' : 'Invoice Summary'}
          </div>
          <div><strong>${isVi ? 'Mã hóa đơn' : 'Invoice #'}:</strong> ${escapeHtml(vars.invoiceNumber)}</div>
          <div><strong>${isVi ? 'Gói giải pháp' : 'Plan'}:</strong> STUVIN ${escapeHtml(vars.planTier)}</div>
          <div><strong>${isVi ? 'Kỳ sử dụng' : 'Billing period'}:</strong> ${escapeHtml(vars.periodStart)} – ${escapeHtml(vars.periodEnd)}</div>
          <div><strong>${isVi ? 'Số tiền đã thanh toán' : 'Amount paid'}:</strong> <span style="color: #0D9488; font-weight: 700;">${escapeHtml(vars.amount)} ${escapeHtml(vars.currency)}</span></div>
          <div><strong>${isVi ? 'Phương thức' : 'Payment method'}:</strong> ${escapeHtml(vars.paymentMethod)}</div>
          <div><strong>${isVi ? 'Thời gian thanh toán' : 'Paid at'}:</strong> ${escapeHtml(vars.paidAt)}</div>
        </div>
        <div style="margin: 24px 0;">
          <a href="${escapeHtml(vars.receiptUrl)}" style="background-color: #0F172A; color: #FFFFFF; text-decoration: none; padding: 11px 22px; border-radius: 6px; font-weight: 600; font-size: 14px; display: inline-block;">
            ${isVi ? 'Tải Hóa Đơn Điện Tử (PDF)' : 'Download PDF Invoice'}
          </a>
          <a href="${escapeHtml(vars.dashboardBillingUrl)}" style="color: #4F46E5; text-decoration: underline; margin-left: 16px; font-size: 14px; font-weight: 500;">
            ${isVi ? 'Quản lý lịch sử thanh toán' : 'Manage billing history'}
          </a>
        </div>
      `.trim()

      const text = `
${isVi ? `Kính gửi ${vars.studioOwnerName},` : `Dear ${vars.studioOwnerName},`}

${
  isVi
    ? `Hóa đơn thu phí duy trì nền tảng STUVIN cho ${vars.studioName} đã được thanh toán thành công.`
    : `Your STUVIN platform subscription invoice for ${vars.studioName} has been successfully processed.`
}

- ${isVi ? 'Mã hóa đơn' : 'Invoice #'}: ${vars.invoiceNumber}
- ${isVi ? 'Gói giải pháp' : 'Plan'}: STUVIN ${vars.planTier}
- ${isVi ? 'Kỳ sử dụng' : 'Billing period'}: ${vars.periodStart} – ${vars.periodEnd}
- ${isVi ? 'Số tiền thanh toán' : 'Amount paid'}: ${vars.amount} ${vars.currency}
- ${isVi ? 'Phương thức' : 'Payment method'}: ${vars.paymentMethod}
- ${isVi ? 'Thời gian' : 'Paid at'}: ${vars.paidAt}

${isVi ? 'Xem và tải hóa đơn tại:' : 'Download invoice at:'} ${vars.receiptUrl}
${isVi ? 'Quản lý thanh toán:' : 'Manage billing:'} ${vars.dashboardBillingUrl}

- Đội ngũ Tài chính STUVIN Platform
      `.trim()

      return {
        subject,
        html: wrapPlatformHtml(contentHtml, locale),
        text,
      }
    }

    // 3. platform_subscription_renewal_reminder
    case 'platform_subscription_renewal_reminder': {
      const vars = variables as StuvinPlatformEmailVariables['platform_subscription_renewal_reminder']
      if (!vars.studioOwnerName || !vars.studioName || !vars.renewalDate || !vars.amount || !vars.manageBillingUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `[STUVIN] Nhắc nhở: Gói phần mềm ${vars.studioName} sẽ gia hạn vào ngày ${vars.renewalDate}`
        : `[STUVIN] Reminder: Upcoming subscription renewal for ${vars.studioName} on ${vars.renewalDate}`

      const contentHtml = `
        <p style="margin: 0 0 16px 0; font-size: 16px;">${isVi ? `Kính gửi ${escapeHtml(vars.studioOwnerName)},` : `Dear ${escapeHtml(vars.studioOwnerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Đây là thông báo nhắc nhở rằng gói phần mềm <strong>STUVIN ${escapeHtml(vars.planTier)}</strong> của <strong>${escapeHtml(vars.studioName)}</strong> dự kiến sẽ được tự động gia hạn vào ngày <strong>${escapeHtml(vars.renewalDate)}</strong>.`
              : `This is a friendly reminder that your <strong>STUVIN ${escapeHtml(vars.planTier)}</strong> subscription for <strong>${escapeHtml(vars.studioName)}</strong> is scheduled for renewal on <strong>${escapeHtml(vars.renewalDate)}</strong>.`
          }
        </p>
        <div style="background-color: #F8FAFC; border-left: 4px solid #0F172A; padding: 14px 18px; margin: 20px 0; font-size: 14px; line-height: 1.65;">
          <div><strong>${isVi ? 'Số tiền gia hạn' : 'Renewal amount'}:</strong> ${escapeHtml(vars.amount)} ${escapeHtml(vars.currency)}</div>
          <div><strong>${isVi ? 'Phương thức thanh toán' : 'Payment method'}:</strong> ${escapeHtml(vars.paymentMethodMasked)}</div>
          <div><strong>${isVi ? 'Ngày thanh toán' : 'Billing date'}:</strong> ${escapeHtml(vars.renewalDate)}</div>
        </div>
        <p style="margin: 0 0 20px 0; font-size: 14px; color: #475569;">
          ${
            isVi
              ? 'Vui lòng đảm bảo thông tin thẻ ngân hàng hoặc số dư thanh toán còn hiệu lực để duy trì dịch vụ liên tục không bị gián đoạn.'
              : 'Please ensure your payment method on file is active and valid to avoid any interruption to your studio operations.'
          }
        </p>
        <div>
          <a href="${escapeHtml(vars.manageBillingUrl)}" style="background-color: #0F172A; color: #FFFFFF; text-decoration: none; padding: 11px 22px; border-radius: 6px; font-weight: 600; font-size: 14px; display: inline-block;">
            ${isVi ? 'Cập Nhật Phương Thức Thanh Toán' : 'Manage Billing Settings'}
          </a>
        </div>
      `.trim()

      const text = `
${isVi ? `Kính gửi ${vars.studioOwnerName},` : `Dear ${vars.studioOwnerName},`}

${
  isVi
    ? `Gói phần mềm STUVIN ${vars.planTier} của ${vars.studioName} dự kiến sẽ được tự động gia hạn vào ngày ${vars.renewalDate}.`
    : `Your STUVIN ${vars.planTier} subscription for ${vars.studioName} is scheduled for renewal on ${vars.renewalDate}.`
}

- ${isVi ? 'Số tiền gia hạn' : 'Renewal amount'}: ${vars.amount} ${vars.currency}
- ${isVi ? 'Phương thức' : 'Payment method'}: ${vars.paymentMethodMasked}
- ${isVi ? 'Ngày gia hạn' : 'Renewal date'}: ${vars.renewalDate}

${isVi ? 'Quản lý thanh toán:' : 'Manage billing:'} ${vars.manageBillingUrl}

- Đội ngũ STUVIN Platform
      `.trim()

      return {
        subject,
        html: wrapPlatformHtml(contentHtml, locale),
        text,
      }
    }

    // 4. platform_payment_failed_dunning
    case 'platform_payment_failed_dunning': {
      const vars = variables as StuvinPlatformEmailVariables['platform_payment_failed_dunning']
      if (!vars.studioOwnerName || !vars.studioName || !vars.amount || !vars.gracePeriodEndDate || !vars.retryPaymentUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `[STUVIN Khẩn cấp] Thanh toán phí phần mềm cho ${vars.studioName} không thành công`
        : `[STUVIN Urgent] Payment failed for ${vars.studioName} platform subscription`

      const reasonHtml = vars.failureReason
        ? `<p style="margin: 0 0 10px 0; color: #DC2626; font-size: 14px;"><strong>${isVi ? 'Lý do' : 'Reason'}:</strong> ${escapeHtml(vars.failureReason)}</p>`
        : ''

      const contentHtml = `
        <p style="margin: 0 0 16px 0; font-size: 16px;">${isVi ? `Kính gửi ${escapeHtml(vars.studioOwnerName)},` : `Dear ${escapeHtml(vars.studioOwnerName)},`}</p>
        <div style="background-color: #FEF2F2; border-left: 4px solid #EF4444; padding: 14px 18px; margin: 16px 0; font-size: 14px; line-height: 1.6;">
          <p style="margin: 0 0 8px 0; font-weight: 700; color: #991B1B;">
            ${isVi ? 'Không thể xử lý thanh toán phí phần mềm STUVIN' : 'Unable to process your STUVIN subscription payment'}
          </p>
          <div><strong>${isVi ? 'Studio' : 'Studio'}:</strong> ${escapeHtml(vars.studioName)}</div>
          <div><strong>${isVi ? 'Số tiền' : 'Amount'}:</strong> ${escapeHtml(vars.amount)} ${escapeHtml(vars.currency)}</div>
          <div><strong>${isVi ? 'Lần thử' : 'Attempt'}:</strong> #${vars.attemptCount}</div>
          ${reasonHtml}
        </div>
        <p style="margin: 0 0 16px 0; font-size: 14px; color: #334155;">
          ${
            isVi
              ? `Hệ thống đã kích hoạt <strong>thời gian ân hạn đến ngày ${escapeHtml(vars.gracePeriodEndDate)}</strong>. Trong khoảng thời gian này, các hoạt động đặt lớp và quản lý học viên vẫn diễn ra bình thường. Sau thời hạn trên, Studio sẽ tự động chuyển về gói cơ bản (Free tier).`
              : `We have granted a <strong>grace period until ${escapeHtml(vars.gracePeriodEndDate)}</strong> to resolve this payment. Your booking and member management features remain active during this window. After this deadline, your account will revert to the Free tier.`
          }
        </p>
        <div style="margin: 24px 0;">
          <a href="${escapeHtml(vars.retryPaymentUrl)}" style="background-color: #DC2626; color: #FFFFFF; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: 600; font-size: 14px; display: inline-block;">
            ${isVi ? 'Thanh Toán Lại Ngay Bây Giờ' : 'Update Payment Method &amp; Retry'}
          </a>
        </div>
      `.trim()

      const text = `
${isVi ? `Kính gửi ${vars.studioOwnerName},` : `Dear ${vars.studioOwnerName},`}

${isVi ? 'Thanh toán phí phần mềm STUVIN cho Studio của bạn không thành công.' : 'Your STUVIN platform subscription payment could not be processed.'}

- Studio: ${vars.studioName}
- ${isVi ? 'Số tiền' : 'Amount'}: ${vars.amount} ${vars.currency}
- ${isVi ? 'Lần thử' : 'Attempt'}: #${vars.attemptCount}
${vars.failureReason ? `- ${isVi ? 'Lý do' : 'Reason'}: ${vars.failureReason}\n` : ''}

${
  isVi
    ? `Thời gian ân hạn kéo dài đến: ${vars.gracePeriodEndDate}. Vui lòng thanh toán sớm để duy trì dịch vụ.`
    : `Your grace period ends on ${vars.gracePeriodEndDate}. Please update your payment details immediately.`
}

${isVi ? 'Thanh toán lại tại:' : 'Retry payment at:'} ${vars.retryPaymentUrl}

- Đội ngũ Hỗ trợ Thanh toán STUVIN
      `.trim()

      return {
        subject,
        html: wrapPlatformHtml(contentHtml, locale),
        text,
      }
    }

    // 5. platform_subscription_downgraded_cancelled
    case 'platform_subscription_downgraded_cancelled': {
      const vars = variables as StuvinPlatformEmailVariables['platform_subscription_downgraded_cancelled']
      if (!vars.studioOwnerName || !vars.studioName || !vars.previousTier || !vars.newTier || !vars.effectiveDate) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `[STUVIN] Xác nhận thay đổi gói dịch vụ của ${vars.studioName}`
        : `[STUVIN] Subscription change confirmation for ${vars.studioName}`

      const contentHtml = `
        <p style="margin: 0 0 16px 0; font-size: 16px;">${isVi ? `Kính gửi ${escapeHtml(vars.studioOwnerName)},` : `Dear ${escapeHtml(vars.studioOwnerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Chúng tôi xác nhận gói phần mềm của <strong>${escapeHtml(vars.studioName)}</strong> đã được chuyển từ <strong>${escapeHtml(vars.previousTier)}</strong> sang <strong>${escapeHtml(vars.newTier)}</strong>, có hiệu lực từ ngày <strong>${escapeHtml(vars.effectiveDate)}</strong>.`
              : `We confirm that your subscription for <strong>${escapeHtml(vars.studioName)}</strong> has been updated from <strong>${escapeHtml(vars.previousTier)}</strong> to <strong>${escapeHtml(vars.newTier)}</strong>, effective <strong>${escapeHtml(vars.effectiveDate)}</strong>.`
          }
        </p>
        <p style="margin: 0 0 16px 0; font-size: 14px; color: #475569;">
          ${
            isVi
              ? 'Dữ liệu học viên, ca lớp và lịch sử giao dịch của Studio vẫn được bảo toàn nguyên vẹn trên hệ thống.'
              : 'All your student records, past schedules, and historical transaction logs remain securely preserved.'
          }
        </p>
        ${
          vars.reactivateUrl
            ? `<div style="margin: 24px 0;">
                <a href="${escapeHtml(vars.reactivateUrl)}" style="color: #4F46E5; text-decoration: underline; font-weight: 500; font-size: 14px;">
                  ${isVi ? 'Nâng cấp lại gói giải pháp bất cứ lúc nào' : 'Reactivate or upgrade your subscription anytime'}
                </a>
              </div>`
            : ''
        }
      `.trim()

      const text = `
${isVi ? `Kính gửi ${vars.studioOwnerName},` : `Dear ${vars.studioOwnerName},`}

${
  isVi
    ? `Gói phần mềm của ${vars.studioName} đã chuyển từ ${vars.previousTier} sang ${vars.newTier}, hiệu lực từ ${vars.effectiveDate}.`
    : `Your subscription for ${vars.studioName} has changed from ${vars.previousTier} to ${vars.newTier}, effective ${vars.effectiveDate}.`
}

- Đội ngũ STUVIN Platform
      `.trim()

      return {
        subject,
        html: wrapPlatformHtml(contentHtml, locale),
        text,
      }
    }

    // 6. platform_kyc_approved
    case 'platform_kyc_approved': {
      const vars = variables as StuvinPlatformEmailVariables['platform_kyc_approved']
      if (!vars.studioOwnerName || !vars.studioName || !vars.bankName || !vars.bankAccountNumberMasked || !vars.payoutSettingsUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `[STUVIN] Tài khoản nhận tiền và thanh toán của ${vars.studioName} đã được phê duyệt!`
        : `[STUVIN] Merchant verification approved for ${vars.studioName}!`

      const contentHtml = `
        <p style="margin: 0 0 16px 0; font-size: 16px;">${isVi ? `Kính gửi ${escapeHtml(vars.studioOwnerName)},` : `Dear ${escapeHtml(vars.studioOwnerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Chúc mừng! Hồ sơ định danh thanh toán và tài khoản thụ hưởng của <strong>${escapeHtml(vars.studioName)}</strong> đã được phê duyệt thành công bởi đội ngũ kiểm soát STUVIN.`
              : `Great news! The merchant payment verification and payout details for <strong>${escapeHtml(vars.studioName)}</strong> have been reviewed and approved.`
          }
        </p>
        <div style="background-color: #ECFDF5; border-left: 4px solid #10B981; padding: 14px 18px; margin: 20px 0; font-size: 14px; line-height: 1.65;">
          <div><strong>${isVi ? 'Trạng thái' : 'Status'}:</strong> <span style="color: #059669; font-weight: 700;">${isVi ? 'ĐÃ PHÊ DUYỆT (ACTIVE)' : 'APPROVED (ACTIVE)'}</span></div>
          <div><strong>${isVi ? 'Ngân hàng thụ hưởng' : 'Payout bank'}:</strong> ${escapeHtml(vars.bankName)}</div>
          <div><strong>${isVi ? 'Số tài khoản' : 'Account #'}:</strong> ${escapeHtml(vars.bankAccountNumberMasked)}</div>
          <div><strong>${isVi ? 'Thời gian duyệt' : 'Approved at'}:</strong> ${escapeHtml(vars.approvedAt)}</div>
        </div>
        <p style="margin: 0 0 20px 0; font-size: 14px; color: #334155;">
          ${
            isVi
              ? 'Studio của bạn hiện đã có thể kích hoạt cổng thanh toán VietQR tự động và tiếp nhận thanh toán thẻ từ học viên trực tuyến.'
              : 'Your studio is now fully enabled to accept instant automated VietQR and online payment passes from students.'
          }
        </p>
        <div>
          <a href="${escapeHtml(vars.payoutSettingsUrl)}" style="background-color: #0F172A; color: #FFFFFF; text-decoration: none; padding: 11px 22px; border-radius: 6px; font-weight: 600; font-size: 14px; display: inline-block;">
            ${isVi ? 'Xem Cài Đặt Quyết Toán &amp; VietQR' : 'View Payout &amp; Gateway Settings'}
          </a>
        </div>
      `.trim()

      const text = `
${isVi ? `Kính gửi ${vars.studioOwnerName},` : `Dear ${vars.studioOwnerName},`}

${
  isVi
    ? `Hồ sơ định danh thanh toán của ${vars.studioName} đã được duyệt thành công.`
    : `Merchant payment verification for ${vars.studioName} has been approved.`
}

- Ngân hàng: ${vars.bankName}
- Số tài khoản: ${vars.bankAccountNumberMasked}
- Thời gian duyệt: ${vars.approvedAt}

${isVi ? 'Cài đặt quyết toán:' : 'Payout settings:'} ${vars.payoutSettingsUrl}

- Đội ngũ STUVIN Merchant Operations
      `.trim()

      return {
        subject,
        html: wrapPlatformHtml(contentHtml, locale),
        text,
      }
    }

    // 7. platform_kyc_action_required
    case 'platform_kyc_action_required': {
      const vars = variables as StuvinPlatformEmailVariables['platform_kyc_action_required']
      if (!vars.studioOwnerName || !vars.studioName || !vars.requiredAction || !vars.updateUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `[STUVIN Hành động cần thiết] Bổ sung thông tin xác thực cho ${vars.studioName}`
        : `[STUVIN Action Required] Verification update needed for ${vars.studioName}`

      const reasonsHtml = vars.reasons && vars.reasons.length > 0
        ? `<ul style="margin: 8px 0; padding-left: 20px; font-size: 14px; color: #B45309;">
            ${vars.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}
          </ul>`
        : ''

      const contentHtml = `
        <p style="margin: 0 0 16px 0; font-size: 16px;">${isVi ? `Kính gửi ${escapeHtml(vars.studioOwnerName)},` : `Dear ${escapeHtml(vars.studioOwnerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Bộ phận kiểm soát tuân thủ của STUVIN cần thêm thông tin để hoàn tất xác minh tài khoản thanh toán cho <strong>${escapeHtml(vars.studioName)}</strong>.`
              : `STUVIN Compliance requires additional information to complete merchant verification for <strong>${escapeHtml(vars.studioName)}</strong>.`
          }
        </p>
        <div style="background-color: #FFFBEB; border-left: 4px solid #F59E0B; padding: 14px 18px; margin: 18px 0; font-size: 14px; line-height: 1.6;">
          <p style="margin: 0 0 6px 0; font-weight: 700; color: #92400E;">
            ${isVi ? 'Yêu cầu cần bổ sung:' : 'Required action:'} ${escapeHtml(vars.requiredAction)}
          </p>
          ${reasonsHtml}
          ${vars.submissionDeadline ? `<div><strong>${isVi ? 'Hạn hoàn thành' : 'Deadline'}:</strong> ${escapeHtml(vars.submissionDeadline)}</div>` : ''}
        </div>
        <div style="margin: 24px 0;">
          <a href="${escapeHtml(vars.updateUrl)}" style="background-color: #0F172A; color: #FFFFFF; text-decoration: none; padding: 11px 22px; border-radius: 6px; font-weight: 600; font-size: 14px; display: inline-block;">
            ${isVi ? 'Cập Nhật Hồ Sơ Xác Thực' : 'Update Verification Details'}
          </a>
        </div>
      `.trim()

      const text = `
${isVi ? `Kính gửi ${vars.studioOwnerName},` : `Dear ${vars.studioOwnerName},`}

${isVi ? 'STUVIN cần thêm thông tin xác minh cho Studio của bạn:' : 'STUVIN requires additional verification details:'}
${vars.requiredAction}

${vars.updateUrl}

- Đội ngũ STUVIN Compliance
      `.trim()

      return {
        subject,
        html: wrapPlatformHtml(contentHtml, locale),
        text,
      }
    }

    // 8. platform_payout_settlement
    case 'platform_payout_settlement': {
      const vars = variables as StuvinPlatformEmailVariables['platform_payout_settlement']
      if (!vars.studioOwnerName || !vars.studioName || !vars.payoutAmount || !vars.payoutReference || !vars.statementUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `[STUVIN] Quyết toán doanh thu ${vars.payoutAmount} ${vars.currency} đã được chuyển tới ${vars.studioName}`
        : `[STUVIN] Payout of ${vars.payoutAmount} ${vars.currency} initiated for ${vars.studioName}`

      const contentHtml = `
        <p style="margin: 0 0 16px 0; font-size: 16px;">${isVi ? `Kính gửi ${escapeHtml(vars.studioOwnerName)},` : `Dear ${escapeHtml(vars.studioOwnerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `STUVIN đã hoàn tất lệnh chuyển tiền quyết toán doanh thu bán vé/thẻ tập định kỳ cho <strong>${escapeHtml(vars.studioName)}</strong>.`
              : `STUVIN has completed the settlement payout transfer for <strong>${escapeHtml(vars.studioName)}</strong>.`
          }
        </p>
        <div style="background-color: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 8px; padding: 18px 20px; margin: 20px 0; font-size: 14px; line-height: 1.65;">
          <div><strong>${isVi ? 'Số tiền quyết toán' : 'Payout amount'}:</strong> <span style="color: #059669; font-weight: 700; font-size: 16px;">${escapeHtml(vars.payoutAmount)} ${escapeHtml(vars.currency)}</span></div>
          <div><strong>${isVi ? 'Mã giao dịch đối soát' : 'Payout reference'}:</strong> ${escapeHtml(vars.payoutReference)}</div>
          <div><strong>${isVi ? 'Ngân hàng nhận' : 'Bank'}:</strong> ${escapeHtml(vars.bankName)} (${escapeHtml(vars.accountNumberMasked)})</div>
          <div><strong>${isVi ? 'Kỳ quyết toán' : 'Period'}:</strong> ${escapeHtml(vars.periodSummary)}</div>
        </div>
        <p style="margin: 0 0 20px 0; font-size: 14px; color: #475569;">
          ${
            isVi
              ? 'Tiền thường ghi có vào tài khoản ngân hàng trong vòng vài phút đối với chuyển khoản nhanh NAPAS 247 hoặc 1-2 ngày làm việc tùy thuộc vào ngân hàng thụ hưởng.'
              : 'Funds typically reflect within minutes via instant transfer or 1-2 business days depending on your financial institution.'
          }
        </p>
        <div>
          <a href="${escapeHtml(vars.statementUrl)}" style="background-color: #0F172A; color: #FFFFFF; text-decoration: none; padding: 11px 22px; border-radius: 6px; font-weight: 600; font-size: 14px; display: inline-block;">
            ${isVi ? 'Xem Bảng Kê Đối Soát Chi Tiết' : 'View Detailed Settlement Statement'}
          </a>
        </div>
      `.trim()

      const text = `
${isVi ? `Kính gửi ${vars.studioOwnerName},` : `Dear ${vars.studioOwnerName},`}

${isVi ? `STUVIN đã chuyển tiền quyết toán doanh thu cho ${vars.studioName}.` : `STUVIN has initiated your payout for ${vars.studioName}.`}

- ${isVi ? 'Số tiền' : 'Amount'}: ${vars.payoutAmount} ${vars.currency}
- ${isVi ? 'Mã đối soát' : 'Reference'}: ${vars.payoutReference}
- ${isVi ? 'Tài khoản' : 'Bank'}: ${vars.bankName} (${vars.accountNumberMasked})
- ${isVi ? 'Kỳ đối soát' : 'Period'}: ${vars.periodSummary}

${isVi ? 'Xem bảng kê:' : 'Statement:'} ${vars.statementUrl}

- Đội ngũ Quyết toán STUVIN Platform
      `.trim()

      return {
        subject,
        html: wrapPlatformHtml(contentHtml, locale),
        text,
      }
    }

    // 9. platform_system_maintenance
    case 'platform_system_maintenance': {
      const vars = variables as StuvinPlatformEmailVariables['platform_system_maintenance']
      if (!vars.recipientName || !vars.maintenanceWindow || !vars.statusPageUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `[STUVIN] Thông báo lịch bảo trì & nâng cấp hệ thống định kỳ (${vars.maintenanceWindow})`
        : `[STUVIN] Scheduled Maintenance Notice (${vars.maintenanceWindow})`

      const servicesHtml = vars.affectedServices && vars.affectedServices.length > 0
        ? `<div style="margin: 14px 0;">
            <strong>${isVi ? 'Dịch vụ ảnh hưởng:' : 'Affected services:'}</strong>
            <ul style="margin: 6px 0; padding-left: 20px; font-size: 14px; color: #334155;">
              ${vars.affectedServices.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}
            </ul>
          </div>`
        : ''

      const contentHtml = `
        <p style="margin: 0 0 16px 0; font-size: 16px;">${isVi ? `Xin chào ${escapeHtml(vars.recipientName)},` : `Hello ${escapeHtml(vars.recipientName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? 'Để nâng cao tốc độ tải trang, tính ổn định và bổ sung các tính năng mới, đội ngũ kỹ thuật STUVIN sẽ tiến hành bảo trì hệ thống định kỳ.'
              : 'To ensure continuous performance, high reliability, and deploy platform improvements, STUVIN will be conducting scheduled system maintenance.'
          }
        </p>
        <div style="background-color: #F1F5F9; border-left: 4px solid #3B82F6; padding: 14px 18px; margin: 18px 0; font-size: 14px; line-height: 1.65;">
          <div><strong>${isVi ? 'Khung giờ bảo trì' : 'Maintenance window'}:</strong> ${escapeHtml(vars.maintenanceWindow)}</div>
          <div><strong>${isVi ? 'Thời gian gián đoạn dự kiến' : 'Estimated downtime'}:</strong> ${escapeHtml(vars.expectedDowntime)}</div>
          ${servicesHtml}
        </div>
        <p style="margin: 0 0 20px 0; font-size: 14px; color: #475569;">
          ${
            isVi
              ? 'Mọi dữ liệu học viên và lịch đặt chỗ đều được bảo vệ toàn vẹn. Bạn có thể theo dõi trạng thái hệ thống theo thời gian thực tại Status Page.'
              : 'All your data and customer bookings remain completely intact. You can follow real-time updates on our Status Page.'
          }
        </p>
        <div>
          <a href="${escapeHtml(vars.statusPageUrl)}" style="background-color: #0F172A; color: #FFFFFF; text-decoration: none; padding: 11px 22px; border-radius: 6px; font-weight: 600; font-size: 14px; display: inline-block;">
            ${isVi ? 'Theo Dõi Trạng Thái Hệ Thống' : 'View System Status Page'}
          </a>
        </div>
      `.trim()

      const text = `
${isVi ? `Xin chào ${vars.recipientName},` : `Hello ${vars.recipientName},`}

${isVi ? 'STUVIN sẽ tiến hành bảo trì định kỳ:' : 'STUVIN scheduled maintenance notice:'}
- ${isVi ? 'Thời gian' : 'Window'}: ${vars.maintenanceWindow}
- ${isVi ? 'Thời gian gián đoạn dự kiến' : 'Expected downtime'}: ${vars.expectedDowntime}

${isVi ? 'Trạng thái hệ thống:' : 'Status page:'} ${vars.statusPageUrl}

- Đội ngũ Kỹ thuật STUVIN Platform
      `.trim()

      return {
        subject,
        html: wrapPlatformHtml(contentHtml, locale),
        text,
      }
    }

    // 10. platform_terms_policy_update
    case 'platform_terms_policy_update': {
      const vars = variables as StuvinPlatformEmailVariables['platform_terms_policy_update']
      if (!vars.recipientName || !vars.effectiveDate || !vars.termsUrl || !vars.privacyUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `[STUVIN] Cập nhật Điều khoản Dịch vụ & Chính sách Bảo mật (Hiệu lực: ${vars.effectiveDate})`
        : `[STUVIN] Updates to our Terms of Service & Privacy Policy (Effective: ${vars.effectiveDate})`

      const changesHtml = vars.keyChangesSummary && vars.keyChangesSummary.length > 0
        ? `<div style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 14px 18px; margin: 16px 0;">
            <p style="margin: 0 0 8px 0; font-weight: 600; font-size: 14px; color: #0F172A;">${isVi ? 'Các điểm cập nhật trọng yếu:' : 'Key summary of changes:'}</p>
            <ul style="margin: 0; padding-left: 20px; font-size: 14px; color: #334155; line-height: 1.6;">
              ${vars.keyChangesSummary.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
            </ul>
          </div>`
        : ''

      const contentHtml = `
        <p style="margin: 0 0 16px 0; font-size: 16px;">${isVi ? `Kính gửi ${escapeHtml(vars.recipientName)},` : `Dear ${escapeHtml(vars.recipientName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Chúng tôi xin thông báo về việc cập nhật Điều khoản Dịch vụ và Chính sách Bảo mật của STUVIN, chính thức có hiệu lực từ ngày <strong>${escapeHtml(vars.effectiveDate)}</strong>.`
              : `We are writing to inform you of updates to the STUVIN Terms of Service and Privacy Policy, effective <strong>${escapeHtml(vars.effectiveDate)}</strong>.`
          }
        </p>
        ${changesHtml}
        <p style="margin: 16px 0 20px 0; font-size: 14px; color: #475569;">
          ${
            isVi
              ? 'Việc bạn tiếp tục sử dụng STUVIN sau ngày trên đồng nghĩa với việc bạn đồng ý với các điều khoản đã cập nhật.'
              : 'Your continued use of STUVIN on or after this date signifies your acceptance of these updated terms.'
          }
        </p>
        <div>
          <a href="${escapeHtml(vars.termsUrl)}" style="color: #4F46E5; text-decoration: underline; font-weight: 600; margin-right: 18px; font-size: 14px;">
            ${isVi ? 'Đọc toàn văn Điều khoản' : 'Read Full Terms'}
          </a>
          <a href="${escapeHtml(vars.privacyUrl)}" style="color: #4F46E5; text-decoration: underline; font-weight: 600; font-size: 14px;">
            ${isVi ? 'Chính sách Bảo mật' : 'Privacy Policy'}
          </a>
        </div>
      `.trim()

      const text = `
${isVi ? `Kính gửi ${vars.recipientName},` : `Dear ${vars.recipientName},`}

${isVi ? `STUVIN cập nhật Điều khoản Dịch vụ & Chính sách Bảo mật, hiệu lực từ ngày: ${vars.effectiveDate}.` : `STUVIN Terms of Service and Privacy Policy updates effective: ${vars.effectiveDate}.`}

${isVi ? 'Điều khoản:' : 'Terms:'} ${vars.termsUrl}
${isVi ? 'Bảo mật:' : 'Privacy:'} ${vars.privacyUrl}

- Đội ngũ Pháp chế STUVIN Platform
      `.trim()

      return {
        subject,
        html: wrapPlatformHtml(contentHtml, locale),
        text,
      }
    }

    // 11. platform_support_ticket_update
    case 'platform_support_ticket_update': {
      const vars = variables as StuvinPlatformEmailVariables['platform_support_ticket_update']
      if (!vars.recipientName || !vars.ticketId || !vars.ticketSubject || !vars.ticketUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `[STUVIN Hỗ trợ #${vars.ticketId}] Cập nhật: ${vars.ticketSubject}`
        : `[STUVIN Support #${vars.ticketId}] Update: ${vars.ticketSubject}`

      const contentHtml = `
        <p style="margin: 0 0 16px 0; font-size: 16px;">${isVi ? `Kính gửi ${escapeHtml(vars.recipientName)},` : `Dear ${escapeHtml(vars.recipientName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Yêu cầu hỗ trợ kỹ thuật <strong>#${escapeHtml(vars.ticketId)}</strong> ("${escapeHtml(vars.ticketSubject)}") vừa có phản hồi mới từ chuyên viên STUVIN.`
              : `Your support request <strong>#${escapeHtml(vars.ticketId)}</strong> ("${escapeHtml(vars.ticketSubject)}") has a new update from STUVIN Support.`
          }
        </p>
        <div style="background-color: #F8FAFC; border-left: 4px solid #4F46E5; padding: 14px 18px; margin: 18px 0; font-size: 14px;">
          <div style="font-weight: 600; color: #0F172A; margin-bottom: 6px;">${isVi ? 'Trạng thái ticket' : 'Status'}: ${escapeHtml(vars.status)}</div>
          <div style="color: #334155; white-space: pre-wrap; line-height: 1.6;">${escapeHtml(vars.messageExcerpt)}</div>
        </div>
        <div style="margin: 24px 0;">
          <a href="${escapeHtml(vars.ticketUrl)}" style="background-color: #0F172A; color: #FFFFFF; text-decoration: none; padding: 11px 22px; border-radius: 6px; font-weight: 600; font-size: 14px; display: inline-block;">
            ${isVi ? 'Xem &amp; Phản Hồi Ticket' : 'View &amp; Reply to Ticket'}
          </a>
        </div>
      `.trim()

      const text = `
${isVi ? `Kính gửi ${vars.recipientName},` : `Dear ${vars.recipientName},`}

${isVi ? `Ticket hỗ trợ #${vars.ticketId} (${vars.ticketSubject}) có phản hồi mới:` : `Support ticket #${vars.ticketId} has a new update:`}

${vars.messageExcerpt}

${isVi ? 'Xem ticket tại:' : 'View ticket:'} ${vars.ticketUrl}

- Đội ngũ CSKH STUVIN Help Center
      `.trim()

      return {
        subject,
        html: wrapPlatformHtml(contentHtml, locale),
        text,
      }
    }

    // 12. platform_admin_new_studio_alert
    case 'platform_admin_new_studio_alert': {
      const vars = variables as StuvinPlatformEmailVariables['platform_admin_new_studio_alert']
      if (!vars.adminName || !vars.studioName || !vars.ownerEmail || !vars.planTier || !vars.adminConsoleUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = `[STUVIN Internal] New Studio Registered: ${vars.studioName} (${vars.planTier})`

      const contentHtml = `
        <p style="margin: 0 0 16px 0; font-size: 16px;">Hey ${escapeHtml(vars.adminName)},</p>
        <p style="margin: 0 0 16px 0;">
          A new studio has just registered on the STUVIN Platform:
        </p>
        <div style="background-color: #F1F5F9; border-left: 4px solid #0F172A; padding: 14px 18px; margin: 18px 0; font-size: 14px; line-height: 1.65;">
          <div><strong>Studio:</strong> ${escapeHtml(vars.studioName)}</div>
          <div><strong>Owner:</strong> ${escapeHtml(vars.ownerEmail)} ${vars.ownerPhone ? `(${escapeHtml(vars.ownerPhone)})` : ''}</div>
          <div><strong>Plan Tier:</strong> ${escapeHtml(vars.planTier)}</div>
          <div><strong>Registered At:</strong> ${escapeHtml(vars.registeredAt)}</div>
        </div>
        <div style="margin: 24px 0;">
          <a href="${escapeHtml(vars.adminConsoleUrl)}" style="background-color: #0F172A; color: #FFFFFF; text-decoration: none; padding: 11px 22px; border-radius: 6px; font-weight: 600; font-size: 14px; display: inline-block;">
            Open Superadmin Console
          </a>
        </div>
      `.trim()

      const text = `
Hey ${vars.adminName},

New Studio registered:
- Studio: ${vars.studioName}
- Owner: ${vars.ownerEmail}
- Plan: ${vars.planTier}
- Date: ${vars.registeredAt}

Admin console: ${vars.adminConsoleUrl}
      `.trim()

      return {
        subject,
        html: wrapPlatformHtml(contentHtml, 'en'),
        text,
      }
    }

    // 13. platform_admin_high_risk_dispute
    case 'platform_admin_high_risk_dispute': {
      const vars = variables as StuvinPlatformEmailVariables['platform_admin_high_risk_dispute']
      if (!vars.adminName || !vars.studioName || !vars.transactionId || !vars.amount || !vars.investigateUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = `[STUVIN Risk Alert] High-Risk Dispute / Fraud Alert - ${vars.studioName}`

      const contentHtml = `
        <p style="margin: 0 0 16px 0; font-size: 16px;">Attention ${escapeHtml(vars.adminName)},</p>
        <div style="background-color: #FEF2F2; border-left: 4px solid #EF4444; padding: 14px 18px; margin: 16px 0; font-size: 14px; line-height: 1.65;">
          <p style="margin: 0 0 8px 0; font-weight: 700; color: #991B1B;">
            CRITICAL: High-Risk Transaction / Chargeback Flagged
          </p>
          <div><strong>Studio:</strong> ${escapeHtml(vars.studioName)}</div>
          <div><strong>TxID:</strong> ${escapeHtml(vars.transactionId)}</div>
          <div><strong>Amount:</strong> ${escapeHtml(vars.amount)} ${escapeHtml(vars.currency)}</div>
          <div><strong>Risk Score:</strong> <span style="color: #DC2626; font-weight: 700;">${escapeHtml(String(vars.riskScore))}</span></div>
          <div><strong>Reason:</strong> ${escapeHtml(vars.disputeReason)}</div>
        </div>
        <div style="margin: 24px 0;">
          <a href="${escapeHtml(vars.investigateUrl)}" style="background-color: #DC2626; color: #FFFFFF; text-decoration: none; padding: 11px 22px; border-radius: 6px; font-weight: 600; font-size: 14px; display: inline-block;">
            Investigate in Risk Portal
          </a>
        </div>
      `.trim()

      const text = `
Attention ${vars.adminName},

CRITICAL Risk Alert:
- Studio: ${vars.studioName}
- TxID: ${vars.transactionId}
- Amount: ${vars.amount} ${vars.currency}
- Risk Score: ${vars.riskScore}
- Reason: ${vars.disputeReason}

Investigate: ${vars.investigateUrl}
      `.trim()

      return {
        subject,
        html: wrapPlatformHtml(contentHtml, 'en'),
        text,
      }
    }

    default: {
      const exhaustiveCheck: never = templateKey
      throw new Error(`Unhandled platform template key: ${exhaustiveCheck}`)
    }
  }
}
