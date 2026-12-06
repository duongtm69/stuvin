/**
 * packages/notification/src/templates/stuvin-templates.ts
 *
 * STUVIN Production Email System — STUVIN Parity (Full 20-Template Suite)
 *
 * Minimalist, text-first, non-overpowering HTML & plain-text templates.
 * Designed to preserve Studio brand autonomy while providing high deliverability,
 * zero spam flags, and bilingual (English + Vietnamese) support.
 */

export type StuvinEmailLocale = 'en' | 'vi'

export type StuvinEmailTemplateKey =
  | 'class_booking_confirmation'
  | 'customer_account_created'
  | 'host_new_booking_notification'
  | 'customer_registration_confirmation'
  | 'teacher_assigned_to_class'
  | 'security_new_login'
  | 'studio_access_granted'
  | 'verify_email_address'
  | 'verify_email_otp'
  | 'password_reset_request'
  | 'teacher_account_created'
  | 'welcome_studio_onboarding'
  | 'staff_task_due_reminder'
  | 'staff_task_created'
  | 'class_cancellation_customer'
  | 'waitlist_spot_opened'
  | 'appointment_booking_confirmation'
  | 'payment_receipt'
  | 'membership_welcome'
  | 'subscription_renewal_reminder'
  | 'class_reminder_upcoming'
  | 'waitlist_joined_confirmation'
  | 'class_schedule_changed'
  | 'appointment_cancellation'
  | 'membership_expiring_soon'

export interface StuvinEmailVariables {
  verify_email_otp: {
    userName?: string
    code: string
  }
  class_booking_confirmation: {
    customerName: string
    className: string
    classDateTime: string
    calendarUrl?: string
    studioName: string
    unsubscribeUrl?: string
  }
  customer_account_created: {
    customerName: string
    studioName: string
    email: string
    setPasswordUrl: string
    iosAppUrl?: string
    androidAppUrl?: string
  }
  host_new_booking_notification: {
    recipientName?: string
    customerName: string
    className: string
    classDateTime: string
    locationName: string
    teacherName: string
    dashboardUrl: string
  }
  customer_registration_confirmation: {
    customerName: string
    loginUrl: string
  }
  teacher_assigned_to_class: {
    teacherName: string
    studioName: string
    className: string
    classDateTime: string
    classLink: string
    dashboardUrl?: string
    unsubscribeUrl?: string
  }
  security_new_login: {
    userName: string
    ipAddress: string
    location: string
    device: string
    dateTime: string
    resetPasswordUrl?: string
  }
  studio_access_granted: {
    userName: string
    studioName: string
    loginUrl: string
  }
  verify_email_address: {
    userName: string
    verificationUrl: string
    expirationHours?: number | string
  }
  password_reset_request: {
    userName: string
    resetUrl: string
    requestedBy?: string
    expirationHours?: number | string
  }
  teacher_account_created: {
    teacherName: string
    studioName: string
    email: string
    createPasswordUrl: string
  }
  welcome_studio_onboarding: {
    studioName: string
    loginUrl: string
  }
  staff_task_due_reminder: {
    assigneeName: string
    taskTitle: string
    dueDateTime: string
    taskDescription: string
    dashboardUrl: string
    studioName: string
    unsubscribeUrl?: string
  }
  staff_task_created: {
    assigneeName: string
    taskTitle: string
    dashboardUrl: string
  }
  class_cancellation_customer: {
    customerName: string
    className: string
    classDateTime: string
    reason?: string
    refundNote?: string
    studioName: string
    scheduleUrl?: string
    unsubscribeUrl?: string
  }
  waitlist_spot_opened: {
    customerName: string
    className: string
    classDateTime: string
    studioName: string
    calendarUrl?: string
    classLink?: string
    unsubscribeUrl?: string
  }
  appointment_booking_confirmation: {
    customerName: string
    serviceName: string
    teacherName: string
    appointmentDateTime: string
    locationName: string
    studioName: string
    calendarUrl?: string
    unsubscribeUrl?: string
  }
  payment_receipt: {
    customerName: string
    amount: string
    itemName: string
    receiptNumber: string
    paymentMethod: string
    studioName: string
    receiptUrl?: string
    unsubscribeUrl?: string
  }
  membership_welcome: {
    customerName: string
    membershipName: string
    studioName: string
    startDate: string
    benefitsSummary?: string
    portalUrl: string
    unsubscribeUrl?: string
  }
  subscription_renewal_reminder: {
    customerName: string
    membershipName: string
    studioName: string
    renewalDate: string
    amount: string
    manageUrl: string
    unsubscribeUrl?: string
  }
  class_reminder_upcoming: {
    customerName: string
    className: string
    classDateTime: string
    studioName: string
    locationAddress: string
    teacherName: string
    calendarUrl?: string
    cancelUrl?: string
    unsubscribeUrl?: string
  }
  waitlist_joined_confirmation: {
    customerName: string
    className: string
    classDateTime: string
    studioName: string
    waitlistPosition?: number
    portalUrl?: string
    unsubscribeUrl?: string
  }
  class_schedule_changed: {
    customerName: string
    className: string
    originalDateTime: string
    newDateTime: string
    locationName: string
    teacherName: string
    studioName: string
    reason?: string
    calendarUrl?: string
    unsubscribeUrl?: string
  }
  appointment_cancellation: {
    customerName: string
    serviceName: string
    appointmentDateTime: string
    teacherName: string
    studioName: string
    reason?: string
    refundNote?: string
    scheduleUrl?: string
    unsubscribeUrl?: string
  }
  membership_expiring_soon: {
    customerName: string
    membershipName: string
    studioName: string
    expiryDate: string
    remainingCredits?: number | string
    renewUrl: string
    unsubscribeUrl?: string
  }
}

export interface RenderedEmail {
  subject: string
  html: string
  text: string
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Archetype A: System / Platform Email container.
 * Minimalist, text-first, NO LOGO, pure white background (#ffffff), zero card borders.
 * Matches STUVIN system emails (OTP verification, registration confirmation, password reset).
 */
export function wrapSystemHtml(contentHtml: string, title: string = 'STUVIN'): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin: 0; padding: 24px 16px; background-color: #ffffff; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #111827; line-height: 1.6; -webkit-font-smoothing: antialiased;">
  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 580px; margin: 0 auto; background-color: #ffffff;">
    <tr>
      <td style="padding: 16px 0;">
        <div style="font-size: 15px; color: #111827; line-height: 1.65;">
          ${contentHtml}
        </div>
      </td>
    </tr>
  </table>
</body>
</html>`.trim()
}

/**
 * Archetype B: Studio / Tenant Email container.
 * Clean layout with optional studio banner/logo at top, content,
 * optional CTA button, studio contact block, "Powered by STUVIN", and CAN-SPAM unsubscribe link.
 */
export function wrapStudioHtml(params: {
  contentHtml: string
  studioName?: string
  bannerUrl?: string
  logoUrl?: string
  footerHtml?: string
}): string {
  const { contentHtml, studioName, bannerUrl, logoUrl, footerHtml } = params
  const headerImage = bannerUrl
    ? `<tr><td style="padding: 0 0 20px 0;"><img src="${escapeHtml(bannerUrl)}" alt="${escapeHtml(studioName || '')}" style="width: 100%; max-height: 200px; object-fit: cover; border-radius: 8px; display: block;" /></td></tr>`
    : logoUrl
    ? `<tr><td style="padding: 0 0 20px 0; text-align: center;"><img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(studioName || '')}" style="max-height: 60px; max-width: 200px; display: inline-block;" /></td></tr>`
    : ''

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(studioName || 'STUVIN')}</title>
</head>
<body style="margin: 0; padding: 24px 16px; background-color: #f9fafb; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #111827; line-height: 1.6; -webkit-font-smoothing: antialiased;">
  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 580px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden;">
    ${headerImage}
    <tr>
      <td style="padding: 32px 28px 24px 28px;">
        <div style="font-size: 15px; color: #111827; line-height: 1.65;">
          ${contentHtml}
        </div>
        ${
          footerHtml
            ? `<div style="margin-top: 32px; padding-top: 20px; border-top: 1px solid #f3f4f6; font-size: 13px; color: #6b7280; line-height: 1.5;">
                ${footerHtml}
              </div>`
            : ''
        }
      </td>
    </tr>
  </table>
</body>
</html>`.trim()
}

/**
 * Minimalist text-first HTML container matching STUVIN layout.
 * When footerHtml is provided, renders Archetype B (Studio email).
 * When footerHtml is absent, renders Archetype A (System email, pure white, no card border, zero logos).
 */
export function wrapMinimalistHtml(contentHtml: string, footerHtml?: string): string {
  if (footerHtml) {
    return wrapStudioHtml({ contentHtml, footerHtml })
  }
  return wrapSystemHtml(contentHtml)
}

/**
 * Standard STUVIN Footer generator
 */
function renderFooter(studioName?: string, unsubscribeUrl?: string, locale: StuvinEmailLocale = 'en'): { html: string; text: string } {
  const isVi = locale === 'vi'
  const poweredBy = isVi ? 'Được hỗ trợ bởi STUVIN' : 'Powered by STUVIN'
  const escapedStudio = studioName ? escapeHtml(studioName) : ''
  const unsubTextHtml = studioName
    ? isVi
      ? `Bạn muốn hủy nhận email giao dịch từ ${escapedStudio}?`
      : `Want to unsubscribe from ${escapedStudio}'s transactional emails?`
    : ''
  const unsubTextRaw = studioName
    ? isVi
      ? `Bạn muốn hủy nhận email giao dịch từ ${studioName}?`
      : `Want to unsubscribe from ${studioName}'s transactional emails?`
    : ''
  const unsubAction = isVi ? 'Hủy đăng ký' : 'Unsubscribe'
  const finalUnsubUrl = unsubscribeUrl || '#'

  const html = `
    <div style="color: #4b5563; margin-bottom: 8px;">${poweredBy}</div>
    ${
      studioName
        ? `<div style="color: #9ca3af; font-size: 12px;">
            ${unsubTextHtml}<br>
            <a href="${escapeHtml(finalUnsubUrl)}" style="color: #6b7280; text-decoration: underline;">${unsubAction}</a>
           </div>`
        : ''
    }
  `.trim()

  const text = `
\n\n---\n${poweredBy}
${studioName ? `${unsubTextRaw}\n${unsubAction}: ${finalUnsubUrl}` : ''}
  `.trim()

  return { html, text }
}

export function renderStuvinEmail<T extends StuvinEmailTemplateKey>(params: {
  templateKey: T
  locale?: StuvinEmailLocale
  variables: StuvinEmailVariables[T]
}): RenderedEmail {
  const { templateKey, variables } = params
  const locale = params.locale === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  switch (templateKey) {
    case 'verify_email_otp': {
      const vars = variables as StuvinEmailVariables['verify_email_otp']
      if (!vars.code) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi ? 'Xác thực email của bạn' : 'Verify your email'

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? 'Xin chào,' : 'Hello,'}</p>
        <p style="margin: 0 0 20px 0;">
          ${isVi ? 'Đây là mã xác thực của bạn:' : 'Here is your verification code:'}
        </p>
        <div style="font-size: 32px; font-weight: 800; letter-spacing: 4px; color: #111827; margin: 24px 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
          ${escapeHtml(vars.code)}
        </div>
        <p style="margin: 24px 0 0 0;">
          - ${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}
        </p>
      `.trim()

      const text = `
${isVi ? 'Xin chào,' : 'Hello,'}

${isVi ? 'Đây là mã xác thực của bạn:' : 'Here is your verification code:'}

${vars.code}

- ${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}
      `.trim()

      return {
        subject,
        html: wrapSystemHtml(contentHtml, isVi ? 'Xác thực email' : 'Verify your email'),
        text,
      }
    }

    case 'class_booking_confirmation': {
      const vars = variables as StuvinEmailVariables['class_booking_confirmation']
      if (!vars.customerName || !vars.className || !vars.classDateTime || !vars.studioName) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `${vars.studioName} - Xác nhận đăng ký lớp ${vars.className}`
        : `Thank you for signing up for ${vars.className}`

      const gcalLinkHtml = vars.calendarUrl
        ? ` <a href="${escapeHtml(vars.calendarUrl)}" style="color: #2563eb; text-decoration: underline; font-weight: 500;">${isVi ? 'Thêm vào Google Lịch' : 'Add to GCal'}</a>`
        : ''
      const gcalLinkText = vars.calendarUrl ? ` (${isVi ? 'Thêm vào Google Lịch' : 'Add to GCal'}: ${vars.calendarUrl})` : ''

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Xin chào ${escapeHtml(vars.customerName)},` : `Hi ${escapeHtml(vars.customerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${isVi ? 'Cảm ơn bạn đã đăng ký' : 'Thank you for signing up for'} <strong>${escapeHtml(vars.className)}</strong> ${isVi ? 'vào lúc' : 'on'} <strong>${escapeHtml(vars.classDateTime)}</strong>.${gcalLinkHtml}
        </p>
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${isVi ? 'Nếu có bất kỳ khó khăn nào trong quá trình đăng ký, vui lòng phản hồi lại email này.' : 'Any trouble registering, please respond to this email.'}
        </p>
        <p style="margin: 0 0 16px 0;">
          ${isVi ? 'Hẹn gặp bạn tại lớp!' : 'See you!'}
        </p>
      `.trim()

      const footer = renderFooter(vars.studioName, vars.unsubscribeUrl, locale)

      const text = `
${isVi ? `Xin chào ${vars.customerName},` : `Hi ${vars.customerName},`}

${isVi ? 'Cảm ơn bạn đã đăng ký' : 'Thank you for signing up for'} ${vars.className} ${isVi ? 'vào lúc' : 'on'} ${vars.classDateTime}.${gcalLinkText}

${isVi ? 'Nếu có bất kỳ khó khăn nào trong quá trình đăng ký, vui lòng phản hồi lại email này.' : 'Any trouble registering, please respond to this email.'}

${isVi ? 'Hẹn gặp bạn tại lớp!' : 'See you!'}

${footer.text}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml, footer.html),
        text,
      }
    }

    case 'customer_account_created': {
      const vars = variables as StuvinEmailVariables['customer_account_created']
      if (!vars.customerName || !vars.studioName || !vars.email || !vars.setPasswordUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi ? `Truy cập tài khoản ${vars.studioName} của bạn` : `Access your ${vars.studioName}`

      const iosUrl = vars.iosAppUrl || 'https://apps.apple.com'
      const androidUrl = vars.androidAppUrl || 'https://play.google.com'

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Thân gửi ${escapeHtml(vars.customerName)},` : `Dear ${escapeHtml(vars.customerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          <strong>${escapeHtml(vars.studioName)}</strong> ${isVi ? 'sử dụng STUVIN để vận hành hoạt động.' : 'use(s) STUVIN to run their business.'}
        </p>
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${isVi ? 'Email này chứa thông tin hướng dẫn bạn quản lý tài khoản của mình. Sẽ không có thêm email nào được gửi.' : 'This email contains information about how you can manage your account. No further emails will be sent.'}
        </p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? 'Bạn có thể truy cập các gói đã mua, lớp học, lịch hẹn và gói hội viên của tất cả các studio trên cổng thông tin học viên. Đăng nhập tại đây với thông tin sau:'
              : 'You can access your purchases, classes, appointments, and memberships for all of our hosts in your portal. Login here with these credentials:'
          }
        </p>
        <div style="background-color: #f9fafb; border-left: 3px solid #111827; padding: 12px 16px; margin: 16px 0; font-family: monospace; font-size: 14px;">
          <div><strong>Email:</strong> ${escapeHtml(vars.email)}</div>
          <div><strong>${isVi ? 'Mật khẩu' : 'Password'}:</strong> <a href="${escapeHtml(vars.setPasswordUrl)}" style="color: #2563eb; text-decoration: underline;">${isVi ? 'Nhấn vào đây để tạo mật khẩu' : 'Click here to create it'}</a></div>
        </div>
        <p style="margin: 16px 0; color: #4b5563;">
          ${
            isVi
              ? `Bạn cũng có thể tải ứng dụng <a href="${escapeHtml(iosUrl)}" style="color: #2563eb; text-decoration: underline;">iOS app</a> hoặc <a href="${escapeHtml(androidUrl)}" style="color: #2563eb; text-decoration: underline;">Android app</a> để đặt lịch, theo dõi lịch học và nhiều tiện ích khác một cách dễ dàng hơn.`
              : `You can also download the <a href="${escapeHtml(iosUrl)}" style="color: #2563eb; text-decoration: underline;">iOS app</a> or <a href="${escapeHtml(androidUrl)}" style="color: #2563eb; text-decoration: underline;">Android app</a> to make it easier to book, view your bookings, and much more.`
          }
        </p>
        <p style="margin: 16px 0 0 0; color: #4b5563;">
          ${isVi ? 'Nếu có bất kỳ câu hỏi nào, đừng ngần ngại phản hồi lại email này.' : 'Feel free to respond to this email with any questions.'}
        </p>
        <p style="margin: 16px 0 0 0;">
          - ${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}
        </p>
      `.trim()

      const text = `
${isVi ? `Thân gửi ${vars.customerName},` : `Dear ${vars.customerName},`}

${vars.studioName} ${isVi ? 'sử dụng STUVIN để vận hành hoạt động.' : 'use(s) STUVIN to run their business.'}

${isVi ? 'Email này chứa thông tin hướng dẫn bạn quản lý tài khoản của mình. Sẽ không có thêm email nào được gửi.' : 'This email contains information about how you can manage your account. No further emails will be sent.'}

${isVi ? 'Bạn có thể truy cập các gói đã mua, lớp học, lịch hẹn và gói hội viên của tất cả các studio trên cổng thông tin học viên. Đăng nhập tại đây với thông tin sau:' : 'You can access your purchases, classes, appointments, and memberships for all of our hosts in your portal. Login here with these credentials:'}

Email: ${vars.email}
${isVi ? 'Mật khẩu' : 'Password'}: ${vars.setPasswordUrl}

${isVi ? `Bạn cũng có thể tải ứng dụng iOS (${iosUrl}) hoặc Android (${androidUrl}) để đặt lịch dễ dàng hơn.` : `You can also download the iOS app (${iosUrl}) or Android app (${androidUrl}) to make it easier to book, view your bookings, and much more.`}

${isVi ? 'Nếu có bất kỳ câu hỏi nào, đừng ngần ngại phản hồi lại email này.' : 'Feel free to respond to this email with any questions.'}

- ${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml),
        text,
      }
    }

    case 'host_new_booking_notification': {
      const vars = variables as StuvinEmailVariables['host_new_booking_notification']
      if (!vars.customerName || !vars.className || !vars.classDateTime || !vars.locationName || !vars.teacherName || !vars.dashboardUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi ? `Lượt đặt chỗ mới cho lớp ${vars.className}` : `New booking for ${vars.className}`

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? 'Xin chào,' : 'Hey there,'}</p>
        <p style="margin: 0 0 16px 0;">
          <strong>${escapeHtml(vars.customerName)}</strong> ${isVi ? 'vừa đặt một chỗ cho lớp' : 'just booked a spot for'} <strong>${escapeHtml(vars.className)}</strong> ${isVi ? 'diễn ra vào lúc' : 'that takes place on'} <strong>${escapeHtml(vars.classDateTime)}</strong> ${isVi ? 'tại' : 'at'} <strong>${escapeHtml(vars.locationName)}</strong> ${isVi ? 'với Giáo viên' : 'with'} <strong>${escapeHtml(vars.teacherName)}</strong>. <a href="${escapeHtml(vars.dashboardUrl)}" style="color: #2563eb; text-decoration: underline;">${isVi ? 'Xem trên trang quản trị' : 'See it in your dashboard'}</a>.
        </p>
        <p style="margin: 0 0 16px 0; font-weight: 500;">
          ${isVi ? 'Thật tuyệt vời!' : "That's exciting!"}
        </p>
        <p style="margin: 0 0 20px 0;">
          - ${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}
        </p>
        <p style="margin: 20px 0 0 0; font-size: 13px; color: #9ca3af; border-top: 1px solid #f3f4f6; padding-top: 12px;">
          ${isVi ? 'Lưu ý: Bạn có thể tắt các email thông báo này trong phần cài đặt trên trang quản trị.' : 'Note: You can disable these emails under settings in your dashboard.'}
        </p>
      `.trim()

      const text = `
${isVi ? 'Xin chào,' : 'Hey there,'}

${vars.customerName} ${isVi ? 'vừa đặt một chỗ cho lớp' : 'just booked a spot for'} ${vars.className} ${isVi ? 'diễn ra vào lúc' : 'that takes place on'} ${vars.classDateTime} ${isVi ? 'tại' : 'at'} ${vars.locationName} ${isVi ? 'với Giáo viên' : 'with'} ${vars.teacherName}. ${isVi ? 'Xem trên trang quản trị:' : 'See it in your dashboard:'} ${vars.dashboardUrl}

${isVi ? 'Thật tuyệt vời!' : "That's exciting!"}

- ${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}

${isVi ? 'Lưu ý: Bạn có thể tắt các email thông báo này trong phần cài đặt trên trang quản trị.' : 'Note: You can disable these emails under settings in your dashboard.'}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml),
        text,
      }
    }

    case 'customer_registration_confirmation': {
      const vars = variables as StuvinEmailVariables['customer_registration_confirmation']
      if (!vars.customerName || !vars.loginUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi ? 'Xác nhận đăng ký tài khoản STUVIN' : 'STUVIN registration confirmation'

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Xin chào ${escapeHtml(vars.customerName)},` : `Hey ${escapeHtml(vars.customerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${isVi ? 'Cảm ơn bạn đã đăng ký tài khoản trên STUVIN!' : 'Thank you for registering on STUVIN!'}
        </p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Vui lòng <a href="${escapeHtml(vars.loginUrl)}" style="color: #2563eb; text-decoration: underline; font-weight: 500;">đăng nhập tại đây</a> và bắt đầu khám phá.`
              : `Please <a href="${escapeHtml(vars.loginUrl)}" style="color: #2563eb; text-decoration: underline; font-weight: 500;">log in here</a> and start exploring.`
          }
        </p>
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${isVi ? 'Nếu có bất kỳ thắc mắc nào, đừng ngần ngại phản hồi lại email này nhé :)' : 'Feel free to respond to this email with any questions :)'}
        </p>
        <p style="margin: 0;">
          - ${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}
        </p>
      `.trim()

      const text = `
${isVi ? `Xin chào ${vars.customerName},` : `Hey ${vars.customerName},`}

${isVi ? 'Cảm ơn bạn đã đăng ký tài khoản trên STUVIN!' : 'Thank you for registering on STUVIN!'}

${isVi ? `Vui lòng đăng nhập tại đây: ${vars.loginUrl} và bắt đầu khám phá.` : `Please log in here (${vars.loginUrl}) and start exploring.`}

${isVi ? 'Nếu có bất kỳ thắc mắc nào, đừng ngần ngại phản hồi lại email này nhé :)' : 'Feel free to respond to this email with any questions :)'}

- ${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml),
        text,
      }
    }

    case 'teacher_assigned_to_class': {
      const vars = variables as StuvinEmailVariables['teacher_assigned_to_class']
      if (!vars.teacherName || !vars.studioName || !vars.className || !vars.classDateTime || !vars.classLink) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi ? `Lớp học mới tại ${vars.studioName}` : `New class with ${vars.studioName}`

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Xin chào Giáo viên ${escapeHtml(vars.teacherName)},` : `Hi ${escapeHtml(vars.teacherName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Bạn vừa được phân công làm giáo viên chính cho lớp học trực tiếp mới tại <strong>${escapeHtml(vars.studioName)}</strong>. Thông tin chi tiết lớp học bên dưới:`
              : `You have been assigned as a main teacher to a new live class with <strong>${escapeHtml(vars.studioName)}</strong>. Find the class details below:`
          }
        </p>
        <div style="background-color: #f9fafb; border-left: 3px solid #111827; padding: 12px 16px; margin: 16px 0; font-size: 14px; line-height: 1.6;">
          <div><strong>${isVi ? 'Tên lớp' : 'Class name'}:</strong> ${escapeHtml(vars.className)}</div>
          <div><strong>${isVi ? 'Thời gian' : 'Class date and time'}:</strong> ${escapeHtml(vars.classDateTime)}</div>
          <div><strong>${isVi ? 'Liên kết lớp học' : 'Class link'}:</strong> <a href="${escapeHtml(vars.classLink)}" style="color: #2563eb; text-decoration: underline;">${escapeHtml(vars.classLink)}</a></div>
        </div>
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${
            isVi
              ? 'Bạn có thể đăng nhập vào bảng điều khiển giáo viên để xem lớp học, bắt đầu buổi dạy (nếu là lớp online) và xem các lớp khác của mình. Đừng ngần ngại phản hồi email này nếu có bất kỳ thắc mắc nào.'
              : 'You can login to your teacher dashboard to see the class, start it (if it is online), and see your other classes. Feel free to respond to this email with any questions.'
          }
        </p>
      `.trim()

      const footer = renderFooter(vars.studioName, vars.unsubscribeUrl, locale)

      const text = `
${isVi ? `Xin chào Giáo viên ${vars.teacherName},` : `Hi ${vars.teacherName},`}

${
  isVi
    ? `Bạn vừa được phân công làm giáo viên chính cho lớp học mới tại ${vars.studioName}. Thông tin chi tiết lớp học:`
    : `You have been assigned as a main teacher to a new live class with ${vars.studioName}. Find the class details below:`
}

${isVi ? 'Tên lớp' : 'Class name'}: ${vars.className}
${isVi ? 'Thời gian' : 'Class date and time'}: ${vars.classDateTime}
${isVi ? 'Liên kết lớp học' : 'Class link'}: ${vars.classLink}

${
  isVi
    ? 'Bạn có thể đăng nhập vào bảng điều khiển giáo viên để xem lớp học, bắt đầu buổi dạy (nếu là lớp online) và xem các lớp khác của mình. Đừng ngần ngại phản hồi email này nếu có bất kỳ thắc mắc nào.'
    : 'You can login to your teacher dashboard to see the class, start it (if it is online), and see your other classes. Feel free to respond to this email with any questions.'
}

${footer.text}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml, footer.html),
        text,
      }
    }

    case 'security_new_login': {
      const vars = variables as StuvinEmailVariables['security_new_login']
      if (!vars.userName || !vars.ipAddress || !vars.location || !vars.device || !vars.dateTime) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi ? 'Đăng nhập mới vào tài khoản STUVIN' : 'New login to STUVIN'

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Xin chào ${escapeHtml(vars.userName)},` : `Hi ${escapeHtml(vars.userName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${isVi ? 'Chúng tôi vừa phát hiện một lượt đăng nhập mới vào tài khoản STUVIN của bạn.' : 'We have detected a new login to your STUVIN account.'}
        </p>
        <ul style="margin: 0 0 16px 0; padding-left: 20px; color: #374151; font-size: 14px;">
          <li style="margin-bottom: 6px;"><strong>${isVi ? 'Địa chỉ' : 'Address'}:</strong> ${escapeHtml(vars.ipAddress)} (${isVi ? 'vị trí ước tính' : 'approximate location'} ${escapeHtml(vars.location)})</li>
          <li style="margin-bottom: 6px;"><strong>${isVi ? 'Thiết bị' : 'Device'}:</strong> ${escapeHtml(vars.device)}</li>
          <li style="margin-bottom: 6px;"><strong>${isVi ? 'Thời gian' : 'Date'}:</strong> ${escapeHtml(vars.dateTime)}</li>
        </ul>
        <p style="margin: 0 0 12px 0; color: #4b5563;">
          ${isVi ? 'Nếu đây chính là bạn, bạn có thể yên tâm bỏ qua email này.' : 'If this was you, you can safely ignore this email.'}
        </p>
        <p style="margin: 0 0 16px 0; color: #b91c1c; font-weight: 500;">
          ${
            vars.resetPasswordUrl
              ? isVi
                ? `Nếu không phải bạn, chúng tôi đặc biệt khuyến nghị bạn <a href="${escapeHtml(vars.resetPasswordUrl)}" style="color: #b91c1c; text-decoration: underline;">đổi mật khẩu ngay lập tức</a>.`
                : `If this wasn't you, we strongly recommend you <a href="${escapeHtml(vars.resetPasswordUrl)}" style="color: #b91c1c; text-decoration: underline;">change your password</a>.`
              : isVi
              ? 'Nếu không phải bạn, chúng tôi đặc biệt khuyến nghị bạn đổi mật khẩu ngay lập tức.'
              : "If this wasn't you, we strongly recommend you change your password."
          }
        </p>
        <p style="margin: 0;">
          - ${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}
        </p>
      `.trim()

      const text = `
${isVi ? `Xin chào ${vars.userName},` : `Hi ${vars.userName},`}

${isVi ? 'Chúng tôi vừa phát hiện một lượt đăng nhập mới vào tài khoản STUVIN của bạn.' : 'We have detected a new login to your STUVIN account.'}

- ${isVi ? 'Địa chỉ' : 'Address'}: ${vars.ipAddress} (${isVi ? 'vị trí ước tính' : 'approximate location'} ${vars.location})
- ${isVi ? 'Thiết bị' : 'Device'}: ${vars.device}
- ${isVi ? 'Thời gian' : 'Date'}: ${vars.dateTime}

${isVi ? 'Nếu đây chính là bạn, bạn có thể yên tâm bỏ qua email này.' : 'If this was you, you can safely ignore this email.'}

${
  vars.resetPasswordUrl
    ? isVi
      ? `Nếu không phải bạn, chúng tôi đặc biệt khuyến nghị bạn đổi mật khẩu tại: ${vars.resetPasswordUrl}`
      : `If this wasn't you, we strongly recommend you change your password: ${vars.resetPasswordUrl}`
    : isVi
    ? 'Nếu không phải bạn, chúng tôi đặc biệt khuyến nghị bạn đổi mật khẩu ngay lập tức.'
    : "If this wasn't you, we strongly recommend you change your password."
}

- ${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml),
        text,
      }
    }

    case 'studio_access_granted': {
      const vars = variables as StuvinEmailVariables['studio_access_granted']
      if (!vars.userName || !vars.studioName || !vars.loginUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi ? `Đã được cấp quyền truy cập vào ${vars.studioName}` : `Access to ${vars.studioName} granted`

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Thân gửi ${escapeHtml(vars.userName)},` : `Dear ${escapeHtml(vars.userName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Bạn vừa nhận được quyền truy cập vào trang quản trị của <strong>${escapeHtml(vars.studioName)}</strong> bằng tài khoản STUVIN của mình.`
              : `You have just received an access to <strong>${escapeHtml(vars.studioName)}</strong>'s dashboard with your STUVIN account.`
          }
        </p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Bạn có thể <a href="${escapeHtml(vars.loginUrl)}" style="color: #2563eb; text-decoration: underline; font-weight: 500;">đăng nhập tại đây</a> với thông tin tài khoản hiện có.`
              : `You can <a href="${escapeHtml(vars.loginUrl)}" style="color: #2563eb; text-decoration: underline; font-weight: 500;">log in here</a> with your existing account credentials.`
          }
        </p>
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${isVi ? 'Nếu có bất kỳ thắc mắc nào, đừng ngần ngại phản hồi lại email này.' : 'Feel free to respond to this email with any questions.'}
        </p>
        <p style="margin: 0;">
          -${escapeHtml(vars.studioName)}
        </p>
      `.trim()

      const text = `
${isVi ? `Thân gửi ${vars.userName},` : `Dear ${vars.userName},`}

${
  isVi
    ? `Bạn vừa nhận được quyền truy cập vào trang quản trị của ${vars.studioName} bằng tài khoản STUVIN của mình.`
    : `You have just received an access to ${vars.studioName}'s dashboard with your STUVIN account.`
}

${
  isVi
    ? `Bạn có thể đăng nhập tại đây (${vars.loginUrl}) với thông tin tài khoản hiện có.`
    : `You can log in here (${vars.loginUrl}) with your existing account credentials.`
}

${isVi ? 'Nếu có bất kỳ thắc mắc nào, đừng ngần ngại phản hồi lại email này.' : 'Feel free to respond to this email with any questions.'}

-${vars.studioName}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml),
        text,
      }
    }

    case 'verify_email_address': {
      const vars = variables as StuvinEmailVariables['verify_email_address']
      if (!vars.userName || !vars.verificationUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const expHours = vars.expirationHours ?? 2
      const subject = isVi ? 'Xác thực địa chỉ email của bạn' : 'Verify your e-mail address'

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Xin chào ${escapeHtml(vars.userName)},` : `Hey ${escapeHtml(vars.userName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Vui lòng nhấp vào liên kết sau để xác thực địa chỉ email của bạn: <a href="${escapeHtml(vars.verificationUrl)}" style="color: #2563eb; text-decoration: underline; word-break: break-all;">${escapeHtml(vars.verificationUrl)}</a>`
              : `Please click this link to verify your e-mail address: <a href="${escapeHtml(vars.verificationUrl)}" style="color: #2563eb; text-decoration: underline; word-break: break-all;">${escapeHtml(vars.verificationUrl)}</a>`
          }
        </p>
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${
            isVi
              ? `Liên kết này sẽ có hiệu lực trong vòng ${expHours} giờ. Nếu bạn không xác thực email trong thời gian này, vui lòng đăng nhập để tạo liên kết mới.`
              : `This link will remain active for ${expHours} hours. If you don't verify your e-mail within this period, please log in to generate a new link.`
          }
        </p>
        <p style="margin: 0;">
          - ${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}
        </p>
      `.trim()

      const text = `
${isVi ? `Xin chào ${vars.userName},` : `Hey ${vars.userName},`}

${
  isVi
    ? `Vui lòng nhấp vào liên kết sau để xác thực địa chỉ email của bạn: ${vars.verificationUrl}`
    : `Please click this link to verify your e-mail address: ${vars.verificationUrl}`
}

${
  isVi
    ? `Liên kết này sẽ có hiệu lực trong vòng ${expHours} giờ. Nếu bạn không xác thực email trong thời gian này, vui lòng đăng nhập để tạo liên kết mới.`
    : `This link will remain active for ${expHours} hours. If you don't verify your e-mail within this period, please log in to generate a new link.`
}

- ${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml),
        text,
      }
    }

    case 'password_reset_request': {
      const vars = variables as StuvinEmailVariables['password_reset_request']
      if (!vars.userName || !vars.resetUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const expHours = vars.expirationHours ?? 2
      const subject = isVi ? 'Yêu cầu đặt lại mật khẩu' : 'Password Reset Request'

      const requestedByPhraseHtml = vars.requestedBy
        ? isVi
          ? ` bởi <strong>${escapeHtml(vars.requestedBy)}</strong>`
          : ` by <strong>${escapeHtml(vars.requestedBy)}</strong>`
        : ''
      const requestedByPhraseText = vars.requestedBy
        ? isVi
          ? ` bởi ${vars.requestedBy}`
          : ` by ${vars.requestedBy}`
        : ''

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Thân gửi ${escapeHtml(vars.userName)},` : `Dear ${escapeHtml(vars.userName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Yêu cầu đặt lại mật khẩu tài khoản STUVIN của bạn vừa được gửi${requestedByPhraseHtml}. Để tạo mật khẩu mới, vui lòng nhấp vào liên kết bên dưới và làm theo hướng dẫn:`
              : `A password reset to your STUVIN account has been requested${requestedByPhraseHtml}. To create a new password, please click the link below and follow the instructions:`
          }
        </p>
        <p style="margin: 16px 0; word-break: break-all;">
          <a href="${escapeHtml(vars.resetUrl)}" style="color: #2563eb; text-decoration: underline; font-weight: 500;">${escapeHtml(vars.resetUrl)}</a>
        </p>
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${
            isVi
              ? `Vì lý do bảo mật, liên kết này sẽ có hiệu lực trong vòng ${expHours} giờ.`
              : `For your security, this link will remain active for ${expHours} hours.`
          }
        </p>
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${isVi ? 'Nếu có bất kỳ thắc mắc nào, đừng ngần ngại phản hồi lại email này.' : 'Feel free to respond to this email with any questions.'}
        </p>
        <p style="margin: 0;">
          - ${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}
        </p>
      `.trim()

      const text = `
${isVi ? `Thân gửi ${vars.userName},` : `Dear ${vars.userName},`}

${
  isVi
    ? `Yêu cầu đặt lại mật khẩu tài khoản STUVIN của bạn vừa được gửi${requestedByPhraseText}. Để tạo mật khẩu mới, vui lòng nhấp vào liên kết bên dưới và làm theo hướng dẫn:`
    : `A password reset to your STUVIN account has been requested${requestedByPhraseText}. To create a new password, please click the link below and follow the instructions:`
}

${vars.resetUrl}

${
  isVi
    ? `Vì lý do bảo mật, liên kết này sẽ có hiệu lực trong vòng ${expHours} giờ.`
    : `For your security, this link will remain active for ${expHours} hours.`
}

${isVi ? 'Nếu có bất kỳ thắc mắc nào, đừng ngần ngại phản hồi lại email này.' : 'Feel free to respond to this email with any questions.'}

- ${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml),
        text,
      }
    }

    case 'teacher_account_created': {
      const vars = variables as StuvinEmailVariables['teacher_account_created']
      if (!vars.teacherName || !vars.studioName || !vars.email || !vars.createPasswordUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi ? 'Tài khoản STUVIN đã được khởi tạo' : 'STUVIN account created'

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Thân gửi Giáo viên ${escapeHtml(vars.teacherName)},` : `Dear ${escapeHtml(vars.teacherName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Chúng tôi đã khởi tạo tài khoản STUVIN tại <strong>${escapeHtml(vars.studioName)}</strong> cho bạn. Bạn có thể đăng nhập tại đây bằng thông tin sau:`
              : `We have created a STUVIN account with <strong>${escapeHtml(vars.studioName)}</strong> for you. You can log in here with these credentials:`
          }
        </p>
        <div style="background-color: #f9fafb; border-left: 3px solid #111827; padding: 12px 16px; margin: 16px 0; font-family: monospace; font-size: 14px;">
          <div><strong>Email:</strong> ${escapeHtml(vars.email)}</div>
          <div><strong>${isVi ? 'Mật khẩu' : 'Password'}:</strong> <a href="${escapeHtml(vars.createPasswordUrl)}" style="color: #2563eb; text-decoration: underline;">${isVi ? 'Nhấp vào đây để tạo mật khẩu' : 'Click here to create it'}</a></div>
        </div>
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${isVi ? 'Nếu có bất kỳ thắc mắc nào, đừng ngần ngại phản hồi lại email này.' : 'Feel free to respond to this email with any questions.'}
        </p>
        <p style="margin: 0;">
          -${escapeHtml(vars.studioName)}
        </p>
      `.trim()

      const text = `
${isVi ? `Thân gửi Giáo viên ${vars.teacherName},` : `Dear ${vars.teacherName},`}

${
  isVi
    ? `Chúng tôi đã khởi tạo tài khoản STUVIN tại ${vars.studioName} cho bạn. Bạn có thể đăng nhập tại đây bằng thông tin sau:`
    : `We have created a STUVIN account with ${vars.studioName} for you. You can log in here with these credentials:`
}

Email: ${vars.email}
${isVi ? 'Mật khẩu' : 'Password'}: ${vars.createPasswordUrl}

${isVi ? 'Nếu có bất kỳ thắc mắc nào, đừng ngần ngại phản hồi lại email này.' : 'Feel free to respond to this email with any questions.'}

-${vars.studioName}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml),
        text,
      }
    }

    case 'welcome_studio_onboarding': {
      const vars = variables as StuvinEmailVariables['welcome_studio_onboarding']
      if (!vars.studioName || !vars.loginUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi ? 'Chào mừng bạn đến với STUVIN!' : 'Welcome to STUVIN!'

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Xin chào ${escapeHtml(vars.studioName)},` : `Hey ${escapeHtml(vars.studioName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${isVi ? 'Chúng tôi rất vui mừng được chào đón bạn gia nhập hệ thống STUVIN!' : 'We are so excited to have you on board!'}
        </p>
        <p style="margin: 0 0 20px 0;">
          ${
            isVi
              ? `Đăng nhập vào trang quản trị STUVIN của bạn tại <a href="${escapeHtml(vars.loginUrl)}" style="color: #2563eb; text-decoration: underline; font-weight: 500;">${escapeHtml(vars.loginUrl)}</a>.`
              : `Log in to your STUVIN dashboard at <a href="${escapeHtml(vars.loginUrl)}" style="color: #2563eb; text-decoration: underline; font-weight: 500;">${escapeHtml(vars.loginUrl)}</a>.`
          }
        </p>
        <p style="margin: 0 0 12px 0; font-weight: 600; color: #111827;">
          ${isVi ? 'Các bước khởi đầu gợi ý dành cho bạn:' : 'Some things to check out'}
        </p>
        <ul style="margin: 0 0 20px 0; padding-left: 20px; line-height: 1.7; color: #374151; font-size: 14px;">
          <li>${isVi ? 'Tạo buổi học hoặc sự kiện đầu tiên!' : 'Create your first event!'}</li>
          <li>${isVi ? 'Tùy chỉnh các mẫu email của bạn.' : 'Customize your emails.'}</li>
          <li>${isVi ? 'Tích hợp tài khoản Zoom của bạn.' : 'Integrate your Zoom account.'}</li>
          <li>${isVi ? 'Nhúng plugin lịch vào website của bạn.' : 'Add the plugin to your website.'}</li>
          <li>${isVi ? 'Thiết lập tài khoản nhận thanh toán.' : 'Set up your payouts.'}</li>
          <li>${isVi ? 'Tải lên, lưu trữ và bán video bài tập -- xây dựng thư viện video theo yêu cầu!' : 'Upload, store, and sell recorded content -- start building your on-demand library!'}</li>
        </ul>
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${isVi ? 'Nếu có bất kỳ thắc mắc nào, đừng ngần ngại phản hồi lại email này.' : 'Feel free to respond to this email with any questions.'}
        </p>
        <p style="margin: 0;">
          ${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}
        </p>
      `.trim()

      const text = `
${isVi ? `Xin chào ${vars.studioName},` : `Hey ${vars.studioName},`}

${isVi ? 'Chúng tôi rất vui mừng được chào đón bạn gia nhập hệ thống STUVIN!' : 'We are so excited to have you on board!'}

${isVi ? `Đăng nhập vào trang quản trị STUVIN của bạn tại: ${vars.loginUrl}` : `Log in to your STUVIN dashboard at ${vars.loginUrl}`}

${isVi ? 'Các bước khởi đầu gợi ý dành cho bạn:' : 'Some things to check out'}

- ${isVi ? 'Tạo buổi học hoặc sự kiện đầu tiên!' : 'Create your first event!'}
- ${isVi ? 'Tùy chỉnh các mẫu email của bạn.' : 'Customize your emails.'}
- ${isVi ? 'Tích hợp tài khoản Zoom của bạn.' : 'Integrate your Zoom account.'}
- ${isVi ? 'Nhúng plugin lịch vào website của bạn.' : 'Add the plugin to your website.'}
- ${isVi ? 'Thiết lập tài khoản nhận thanh toán.' : 'Set up your payouts.'}
- ${isVi ? 'Tải lên, lưu trữ và bán video bài tập -- xây dựng thư viện video theo yêu cầu!' : 'Upload, store, and sell recorded content -- start building your on-demand library!'}

${isVi ? 'Nếu có bất kỳ thắc mắc nào, đừng ngần ngại phản hồi lại email này.' : 'Feel free to respond to this email with any questions.'}

${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml),
        text,
      }
    }

    case 'staff_task_due_reminder': {
      const vars = variables as StuvinEmailVariables['staff_task_due_reminder']
      if (!vars.assigneeName || !vars.taskTitle || !vars.dueDateTime || !vars.taskDescription || !vars.dashboardUrl || !vars.studioName) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi ? `Nhắc nhở: ${vars.taskTitle}` : `Reminder: ${vars.taskTitle}`

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Xin chào ${escapeHtml(vars.assigneeName)},` : `Hey ${escapeHtml(vars.assigneeName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Đây là thông báo nhắc nhở rằng công việc <strong>${escapeHtml(vars.taskTitle)}</strong> của bạn sẽ đến hạn vào lúc <strong>${escapeHtml(vars.dueDateTime)}</strong>.`
              : `This is a reminder that your task <strong>${escapeHtml(vars.taskTitle)}</strong> is due at <strong>${escapeHtml(vars.dueDateTime)}</strong>.`
          }
        </p>
        <p style="margin: 0 0 8px 0; font-weight: 600; color: #374151; font-size: 14px;">
          ${isVi ? 'Mô tả công việc:' : 'Task description:'}
        </p>
        <div style="background-color: #f9fafb; border-left: 3px solid #111827; padding: 12px 16px; margin: 0 0 16px 0; font-size: 14px; color: #4b5563; white-space: pre-wrap;">
          ${escapeHtml(vars.taskDescription)}
        </div>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Bạn có thể xem chi tiết công việc trên <a href="${escapeHtml(vars.dashboardUrl)}" style="color: #2563eb; text-decoration: underline;">trang quản trị của mình</a>.`
              : `You can see the task in <a href="${escapeHtml(vars.dashboardUrl)}" style="color: #2563eb; text-decoration: underline;">your dashboard</a>.`
          }
        </p>
        <p style="margin: 0;">
          - ${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}
        </p>
      `.trim()

      const footer = renderFooter(vars.studioName, vars.unsubscribeUrl, locale)

      const text = `
${isVi ? `Xin chào ${vars.assigneeName},` : `Hey ${vars.assigneeName},`}

${
  isVi
    ? `Đây là thông báo nhắc nhở rằng công việc ${vars.taskTitle} của bạn sẽ đến hạn vào lúc ${vars.dueDateTime}.`
    : `This is a reminder that your task ${vars.taskTitle} is due at ${vars.dueDateTime}.`
}

${isVi ? 'Mô tả công việc:' : 'Task description:'}
${vars.taskDescription}

${
  isVi
    ? `Bạn có thể xem chi tiết công việc trên trang quản trị của mình: ${vars.dashboardUrl}`
    : `You can see the task in your dashboard: ${vars.dashboardUrl}`
}

- ${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}

${footer.text}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml, footer.html),
        text,
      }
    }

    case 'staff_task_created': {
      const vars = variables as StuvinEmailVariables['staff_task_created']
      if (!vars.assigneeName || !vars.taskTitle || !vars.dashboardUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi ? 'Thông báo công việc mới được phân công' : 'Host task created notification'

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Xin chào ${escapeHtml(vars.assigneeName)},` : `Hey ${escapeHtml(vars.assigneeName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Một công việc mới <strong>"${escapeHtml(vars.taskTitle)}"</strong> vừa được phân công cho bạn! Để biết thêm chi tiết, vui lòng xem trên <a href="${escapeHtml(vars.dashboardUrl)}" style="color: #2563eb; text-decoration: underline;">trang quản trị của bạn</a>.`
              : `A new task has been assigned to you! For more details please see the task in <a href="${escapeHtml(vars.dashboardUrl)}" style="color: #2563eb; text-decoration: underline;">your dashboard</a>.`
          }
        </p>
        <p style="margin: 0;">
          -${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}
        </p>
      `.trim()

      const text = `
${isVi ? `Xin chào ${vars.assigneeName},` : `Hey ${vars.assigneeName},`}

${
  isVi
    ? `Một công việc mới "${vars.taskTitle}" vừa được phân công cho bạn! Để biết thêm chi tiết, vui lòng xem trên trang quản trị của bạn: ${vars.dashboardUrl}`
    : `A new task has been assigned to you! For more details please see the task in your dashboard: ${vars.dashboardUrl}`
}

-${isVi ? 'Đội ngũ STUVIN' : 'The STUVIN Team'}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml),
        text,
      }
    }

    // 14. class_cancellation_customer
    case 'class_cancellation_customer': {
      const vars = variables as StuvinEmailVariables['class_cancellation_customer']
      if (!vars.customerName || !vars.className || !vars.classDateTime || !vars.studioName) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `${vars.studioName} - Thông báo hủy đặt chỗ lớp ${vars.className}`
        : `Class cancelled: ${vars.className}`

      const reasonHtml = vars.reason
        ? `<p style="margin: 0 0 16px 0; color: #4b5563;"><strong>${isVi ? 'Lý do' : 'Reason'}:</strong> ${escapeHtml(vars.reason)}</p>`
        : ''
      const reasonText = vars.reason ? `\n${isVi ? 'Lý do' : 'Reason'}: ${vars.reason}` : ''

      const refundHtml = vars.refundNote
        ? `<p style="margin: 0 0 16px 0; color: #059669; font-weight: 500;">${escapeHtml(vars.refundNote)}</p>`
        : ''
      const refundText = vars.refundNote ? `\n${vars.refundNote}` : ''

      const scheduleLinkHtml = vars.scheduleUrl
        ? `<p style="margin: 0 0 16px 0;">${isVi ? 'Bạn có thể xem và đặt các ca lớp khác trên cổng thông tin học viên' : 'You can view and book other classes in your portal'}: <a href="${escapeHtml(vars.scheduleUrl)}" style="color: #2563eb; text-decoration: underline;">${escapeHtml(vars.scheduleUrl)}</a>.</p>`
        : ''
      const scheduleLinkText = vars.scheduleUrl ? `\n${isVi ? 'Đặt lịch lớp khác' : 'Book another class'}: ${vars.scheduleUrl}` : ''

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Xin chào ${escapeHtml(vars.customerName)},` : `Hi ${escapeHtml(vars.customerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Lịch tập của bạn cho lớp <strong>${escapeHtml(vars.className)}</strong> vào lúc <strong>${escapeHtml(vars.classDateTime)}</strong> tại <strong>${escapeHtml(vars.studioName)}</strong> đã được hủy.`
              : `Your booking for <strong>${escapeHtml(vars.className)}</strong> on <strong>${escapeHtml(vars.classDateTime)}</strong> at <strong>${escapeHtml(vars.studioName)}</strong> has been cancelled.`
          }
        </p>
        ${reasonHtml}
        ${refundHtml}
        ${scheduleLinkHtml}
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${isVi ? 'Nếu có bất kỳ thắc mắc nào, vui lòng phản hồi lại email này.' : 'Any questions, please feel free to respond to this email.'}
        </p>
        <p style="margin: 0 0 16px 0;">
          ${isVi ? 'Hẹn gặp lại bạn sớm!' : 'See you soon!'}
        </p>
      `.trim()

      const footer = renderFooter(vars.studioName, vars.unsubscribeUrl, locale)

      const text = `
${isVi ? `Xin chào ${vars.customerName},` : `Hi ${vars.customerName},`}

${
  isVi
    ? `Lịch tập của bạn cho lớp ${vars.className} vào lúc ${vars.classDateTime} tại ${vars.studioName} đã được hủy.`
    : `Your booking for ${vars.className} on ${vars.classDateTime} at ${vars.studioName} has been cancelled.`
}${reasonText}${refundText}${scheduleLinkText}

${isVi ? 'Nếu có bất kỳ thắc mắc nào, vui lòng phản hồi lại email này.' : 'Any questions, please feel free to respond to this email.'}

${isVi ? 'Hẹn gặp lại bạn sớm!' : 'See you soon!'}

${footer.text}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml, footer.html),
        text,
      }
    }

    // 15. waitlist_spot_opened
    case 'waitlist_spot_opened': {
      const vars = variables as StuvinEmailVariables['waitlist_spot_opened']
      if (!vars.customerName || !vars.className || !vars.classDateTime || !vars.studioName) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `${vars.studioName} - Chúc mừng bạn đã có chỗ chính thức lớp ${vars.className}`
        : `A spot opened up for ${vars.className}!`

      const gcalLinkHtml = vars.calendarUrl
        ? ` <a href="${escapeHtml(vars.calendarUrl)}" style="color: #2563eb; text-decoration: underline; font-weight: 500;">${isVi ? 'Thêm vào Google Lịch' : 'Add to GCal'}</a>`
        : ''
      const gcalLinkText = vars.calendarUrl ? ` (${isVi ? 'Thêm vào Google Lịch' : 'Add to GCal'}: ${vars.calendarUrl})` : ''

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Xin chào ${escapeHtml(vars.customerName)},` : `Hi ${escapeHtml(vars.customerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Tin vui dành cho bạn! Đã có chỗ trống và bạn đã được nâng hạng từ hàng chờ vào danh sách học viên chính thức của lớp <strong>${escapeHtml(vars.className)}</strong> vào lúc <strong>${escapeHtml(vars.classDateTime)}</strong> tại <strong>${escapeHtml(vars.studioName)}</strong>.${gcalLinkHtml}`
              : `Great news! A spot opened up and you have been moved from the waitlist into <strong>${escapeHtml(vars.className)}</strong> on <strong>${escapeHtml(vars.classDateTime)}</strong> at <strong>${escapeHtml(vars.studioName)}</strong>.${gcalLinkHtml}`
          }
        </p>
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${isVi ? 'Nếu bạn không thể tham gia, vui lòng hủy chỗ sớm để nhường quyền ưu tiên cho học viên tiếp theo.' : 'If you can no longer make it, please cancel your reservation to free up the spot.'}
        </p>
        <p style="margin: 0 0 16px 0;">
          ${isVi ? 'Hẹn gặp bạn tại buổi tập!' : 'We look forward to seeing you at class!'}
        </p>
      `.trim()

      const footer = renderFooter(vars.studioName, vars.unsubscribeUrl, locale)

      const text = `
${isVi ? `Xin chào ${vars.customerName},` : `Hi ${vars.customerName},`}

${
  isVi
    ? `Tin vui dành cho bạn! Đã có chỗ trống và bạn đã được nâng hạng từ hàng chờ vào danh sách học viên chính thức của lớp ${vars.className} vào lúc ${vars.classDateTime} tại ${vars.studioName}.${gcalLinkText}`
    : `Great news! A spot opened up and you have been moved from the waitlist into ${vars.className} on ${vars.classDateTime} at ${vars.studioName}.${gcalLinkText}`
}

${isVi ? 'Nếu bạn không thể tham gia, vui lòng hủy chỗ sớm để nhường quyền ưu tiên cho học viên tiếp theo.' : 'If you can no longer make it, please cancel your reservation to free up the spot.'}

${isVi ? 'Hẹn gặp bạn tại buổi tập!' : 'We look forward to seeing you at class!'}

${footer.text}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml, footer.html),
        text,
      }
    }

    // 16. appointment_booking_confirmation
    case 'appointment_booking_confirmation': {
      const vars = variables as StuvinEmailVariables['appointment_booking_confirmation']
      if (!vars.customerName || !vars.serviceName || !vars.teacherName || !vars.appointmentDateTime || !vars.locationName || !vars.studioName) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `${vars.studioName} - Xác nhận lịch hẹn ${vars.serviceName}`
        : `Appointment confirmed: ${vars.serviceName}`

      const gcalLinkHtml = vars.calendarUrl
        ? ` <a href="${escapeHtml(vars.calendarUrl)}" style="color: #2563eb; text-decoration: underline; font-weight: 500;">${isVi ? 'Thêm vào Google Lịch' : 'Add to GCal'}</a>`
        : ''
      const gcalLinkText = vars.calendarUrl ? ` (${isVi ? 'Thêm vào Google Lịch' : 'Add to GCal'}: ${vars.calendarUrl})` : ''

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Xin chào ${escapeHtml(vars.customerName)},` : `Hi ${escapeHtml(vars.customerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Cảm ơn bạn đã đặt lịch hẹn <strong>${escapeHtml(vars.serviceName)}</strong> cùng Huấn luyện viên <strong>${escapeHtml(vars.teacherName)}</strong> vào lúc <strong>${escapeHtml(vars.appointmentDateTime)}</strong> tại <strong>${escapeHtml(vars.locationName)}</strong>.${gcalLinkHtml}`
              : `Thank you for booking <strong>${escapeHtml(vars.serviceName)}</strong> with <strong>${escapeHtml(vars.teacherName)}</strong> on <strong>${escapeHtml(vars.appointmentDateTime)}</strong> at <strong>${escapeHtml(vars.locationName)}</strong>.${gcalLinkHtml}`
          }
        </p>
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${isVi ? 'Nếu bạn cần đổi lịch hoặc có bất kỳ thắc mắc nào, vui lòng phản hồi trực tiếp email này.' : 'If you need to reschedule or have any questions, please respond directly to this email.'}
        </p>
        <p style="margin: 0 0 16px 0;">
          ${isVi ? 'Hẹn gặp bạn tại buổi hẹn!' : 'See you!'}
        </p>
      `.trim()

      const footer = renderFooter(vars.studioName, vars.unsubscribeUrl, locale)

      const text = `
${isVi ? `Xin chào ${vars.customerName},` : `Hi ${vars.customerName},`}

${
  isVi
    ? `Cảm ơn bạn đã đặt lịch hẹn ${vars.serviceName} cùng Huấn luyện viên ${vars.teacherName} vào lúc ${vars.appointmentDateTime} tại ${vars.locationName}.${gcalLinkText}`
    : `Thank you for booking ${vars.serviceName} with ${vars.teacherName} on ${vars.appointmentDateTime} at ${vars.locationName}.${gcalLinkText}`
}

${isVi ? 'Nếu bạn cần đổi lịch hoặc có bất kỳ thắc mắc nào, vui lòng phản hồi trực tiếp email này.' : 'If you need to reschedule or have any questions, please respond directly to this email.'}

${isVi ? 'Hẹn gặp bạn tại buổi hẹn!' : 'See you!'}

${footer.text}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml, footer.html),
        text,
      }
    }

    // 17. payment_receipt
    case 'payment_receipt': {
      const vars = variables as StuvinEmailVariables['payment_receipt']
      if (!vars.customerName || !vars.amount || !vars.itemName || !vars.receiptNumber || !vars.paymentMethod || !vars.studioName) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `${vars.studioName} - Biên lai thanh toán thành công #${vars.receiptNumber}`
        : `Payment receipt from ${vars.studioName} (#${vars.receiptNumber})`

      const receiptLinkHtml = vars.receiptUrl
        ? `<p style="margin: 16px 0 0 0;"><a href="${escapeHtml(vars.receiptUrl)}" style="color: #2563eb; text-decoration: underline; font-weight: 500;">${isVi ? 'Xem và tải hóa đơn chi tiết tại đây' : 'View your receipt and invoice online'}</a></p>`
        : ''
      const receiptLinkText = vars.receiptUrl ? `\n${isVi ? 'Xem biên lai trực tuyến' : 'View receipt online'}: ${vars.receiptUrl}` : ''

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Thân gửi ${escapeHtml(vars.customerName)},` : `Dear ${escapeHtml(vars.customerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${isVi ? `Cảm ơn bạn đã hoàn tất thanh toán tại <strong>${escapeHtml(vars.studioName)}</strong>.` : `Thank you for your payment to <strong>${escapeHtml(vars.studioName)}</strong>.`}
        </p>
        <div style="background-color: #f9fafb; border-left: 3px solid #111827; padding: 14px 16px; margin: 16px 0; font-size: 14px; line-height: 1.65;">
          <div><strong>${isVi ? 'Nội dung' : 'Item'}:</strong> ${escapeHtml(vars.itemName)}</div>
          <div><strong>${isVi ? 'Số tiền thanh toán' : 'Amount paid'}:</strong> ${escapeHtml(vars.amount)}</div>
          <div><strong>${isVi ? 'Phương thức' : 'Payment method'}:</strong> ${escapeHtml(vars.paymentMethod)}</div>
          <div><strong>${isVi ? 'Mã biên lai' : 'Receipt #'}:</strong> ${escapeHtml(vars.receiptNumber)}</div>
        </div>
        ${receiptLinkHtml}
        <p style="margin: 16px 0 0 0; color: #4b5563;">
          ${isVi ? 'Cảm ơn bạn đã luôn đồng hành cùng chúng tôi!' : 'Thank you for your business!'}
        </p>
      `.trim()

      const footer = renderFooter(vars.studioName, vars.unsubscribeUrl, locale)

      const text = `
${isVi ? `Thân gửi ${vars.customerName},` : `Dear ${vars.customerName},`}

${isVi ? `Cảm ơn bạn đã hoàn tất thanh toán tại ${vars.studioName}.` : `Thank you for your payment to ${vars.studioName}.`}

${isVi ? 'Chi tiết biên lai:' : 'Receipt details:'}
- ${isVi ? 'Nội dung' : 'Item'}: ${vars.itemName}
- ${isVi ? 'Số tiền thanh toán' : 'Amount paid'}: ${vars.amount}
- ${isVi ? 'Phương thức' : 'Payment method'}: ${vars.paymentMethod}
- ${isVi ? 'Mã biên lai' : 'Receipt #'}: ${vars.receiptNumber}
${receiptLinkText}

${isVi ? 'Cảm ơn bạn đã luôn đồng hành cùng chúng tôi!' : 'Thank you for your business!'}

${footer.text}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml, footer.html),
        text,
      }
    }

    // 18. membership_welcome
    case 'membership_welcome': {
      const vars = variables as StuvinEmailVariables['membership_welcome']
      if (!vars.customerName || !vars.membershipName || !vars.studioName || !vars.startDate || !vars.portalUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `Chào mừng bạn đến với gói ${vars.membershipName} tại ${vars.studioName}`
        : `Welcome to ${vars.membershipName} at ${vars.studioName}!`

      const benefitsHtml = vars.benefitsSummary
        ? `<div style="background-color: #f9fafb; border-left: 3px solid #111827; padding: 12px 16px; margin: 16px 0; font-size: 14px; color: #374151; white-space: pre-wrap;">${escapeHtml(vars.benefitsSummary)}</div>`
        : ''
      const benefitsText = vars.benefitsSummary ? `\n\n${isVi ? 'Quyền lợi hội viên' : 'Membership benefits'}:\n${vars.benefitsSummary}` : ''

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Xin chào ${escapeHtml(vars.customerName)},` : `Hi ${escapeHtml(vars.customerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Chào mừng bạn đã trở thành hội viên của <strong>${escapeHtml(vars.membershipName)}</strong> tại <strong>${escapeHtml(vars.studioName)}</strong>! Gói tập của bạn chính thức kích hoạt từ ngày <strong>${escapeHtml(vars.startDate)}</strong>.`
              : `Welcome to <strong>${escapeHtml(vars.membershipName)}</strong> at <strong>${escapeHtml(vars.studioName)}</strong>! Your membership is active starting <strong>${escapeHtml(vars.startDate)}</strong>.`
          }
        </p>
        ${benefitsHtml}
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Bạn có thể dễ dàng đặt lịch học và quản lý các lượt tập trực tiếp trong <a href="${escapeHtml(vars.portalUrl)}" style="color: #2563eb; text-decoration: underline; font-weight: 500;">cổng thông tin học viên</a>.`
              : `You can now easily book your upcoming classes and manage your passes directly in <a href="${escapeHtml(vars.portalUrl)}" style="color: #2563eb; text-decoration: underline; font-weight: 500;">your customer portal</a>.`
          }
        </p>
        <p style="margin: 0 0 16px 0;">
          ${isVi ? 'Hẹn gặp bạn tại studio!' : 'See you at the studio!'}
        </p>
      `.trim()

      const footer = renderFooter(vars.studioName, vars.unsubscribeUrl, locale)

      const text = `
${isVi ? `Xin chào ${vars.customerName},` : `Hi ${vars.customerName},`}

${
  isVi
    ? `Chào mừng bạn đã trở thành hội viên của ${vars.membershipName} tại ${vars.studioName}! Gói tập của bạn chính thức kích hoạt từ ngày ${vars.startDate}.`
    : `Welcome to ${vars.membershipName} at ${vars.studioName}! Your membership is active starting ${vars.startDate}.`
}${benefitsText}

${
  isVi
    ? `Bạn có thể dễ dàng đặt lịch học và quản lý các lượt tập trực tiếp trong cổng thông tin học viên: ${vars.portalUrl}`
    : `You can now easily book your upcoming classes and manage your passes directly in your customer portal: ${vars.portalUrl}`
}

${isVi ? 'Hẹn gặp bạn tại studio!' : 'See you at the studio!'}

${footer.text}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml, footer.html),
        text,
      }
    }

    // 19. subscription_renewal_reminder
    case 'subscription_renewal_reminder': {
      const vars = variables as StuvinEmailVariables['subscription_renewal_reminder']
      if (!vars.customerName || !vars.membershipName || !vars.studioName || !vars.renewalDate || !vars.amount || !vars.manageUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `Nhắc nhở gia hạn gói hội viên ${vars.membershipName} - ${vars.studioName}`
        : `Upcoming renewal for ${vars.membershipName} at ${vars.studioName}`

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Xin chào ${escapeHtml(vars.customerName)},` : `Hi ${escapeHtml(vars.customerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Đây là thông báo nhắc nhở rằng gói hội viên <strong>${escapeHtml(vars.membershipName)}</strong> của bạn tại <strong>${escapeHtml(vars.studioName)}</strong> dự kiến sẽ được gia hạn vào ngày <strong>${escapeHtml(vars.renewalDate)}</strong> với số tiền <strong>${escapeHtml(vars.amount)}</strong>.`
              : `This is a friendly reminder that your <strong>${escapeHtml(vars.membershipName)}</strong> with <strong>${escapeHtml(vars.studioName)}</strong> is scheduled for renewal on <strong>${escapeHtml(vars.renewalDate)}</strong> for <strong>${escapeHtml(vars.amount)}</strong>.`
          }
        </p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Để quản lý gói hội viên hoặc cập nhật phương thức thanh toán, vui lòng truy cập <a href="${escapeHtml(vars.manageUrl)}" style="color: #2563eb; text-decoration: underline;">cổng quản lý của bạn</a>.`
              : `To manage your membership or update your payment details, please visit <a href="${escapeHtml(vars.manageUrl)}" style="color: #2563eb; text-decoration: underline;">your management portal</a>.`
          }
        </p>
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${isVi ? 'Nếu bạn có bất kỳ thắc mắc nào, đừng ngần ngại phản hồi lại email này.' : 'Feel free to respond to this email with any questions.'}
        </p>
      `.trim()

      const footer = renderFooter(vars.studioName, vars.unsubscribeUrl, locale)

      const text = `
${isVi ? `Xin chào ${vars.customerName},` : `Hi ${vars.customerName},`}

${
  isVi
    ? `Đây là thông báo nhắc nhở rằng gói hội viên ${vars.membershipName} của bạn tại ${vars.studioName} dự kiến sẽ được gia hạn vào ngày ${vars.renewalDate} với số tiền ${vars.amount}.`
    : `This is a friendly reminder that your ${vars.membershipName} with ${vars.studioName} is scheduled for renewal on ${vars.renewalDate} for ${vars.amount}.`
}

${
  isVi
    ? `Để quản lý gói hội viên hoặc cập nhật phương thức thanh toán, vui lòng truy cập: ${vars.manageUrl}`
    : `To manage your membership or update your payment details, please visit: ${vars.manageUrl}`
}

${isVi ? 'Nếu bạn có bất kỳ thắc mắc nào, đừng ngần ngại phản hồi lại email này.' : 'Feel free to respond to this email with any questions.'}

${footer.text}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml, footer.html),
        text,
      }
    }

    // 20. class_reminder_upcoming
    case 'class_reminder_upcoming': {
      const vars = variables as StuvinEmailVariables['class_reminder_upcoming']
      if (!vars.customerName || !vars.className || !vars.classDateTime || !vars.studioName || !vars.locationAddress || !vars.teacherName) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `Nhắc nhở: Lớp ${vars.className} sắp bắt đầu - ${vars.studioName}`
        : `Reminder: ${vars.className} is coming up!`

      const gcalLinkHtml = vars.calendarUrl
        ? ` <a href="${escapeHtml(vars.calendarUrl)}" style="color: #2563eb; text-decoration: underline; font-weight: 500;">${isVi ? 'Thêm vào Google Lịch' : 'Add to GCal'}</a>`
        : ''
      const gcalLinkText = vars.calendarUrl ? ` (${isVi ? 'Thêm vào Google Lịch' : 'Add to GCal'}: ${vars.calendarUrl})` : ''

      const cancelLinkHtml = vars.cancelUrl
        ? `<p style="margin: 0 0 16px 0; font-size: 13px; color: #6b7280;">${isVi ? 'Nếu bạn không thể tham gia, vui lòng' : 'If you can no longer attend, please'} <a href="${escapeHtml(vars.cancelUrl)}" style="color: #ef4444; text-decoration: underline;">${isVi ? 'hủy chỗ sớm tại đây' : 'cancel your spot here'}</a>.</p>`
        : ''
      const cancelLinkText = vars.cancelUrl ? `\n${isVi ? 'Hủy chỗ' : 'Cancel booking'}: ${vars.cancelUrl}` : ''

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Xin chào ${escapeHtml(vars.customerName)},` : `Hi ${escapeHtml(vars.customerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Nhắc nhở bạn về buổi tập <strong>${escapeHtml(vars.className)}</strong> sắp diễn ra vào lúc <strong>${escapeHtml(vars.classDateTime)}</strong> cùng Giáo viên <strong>${escapeHtml(vars.teacherName)}</strong> tại <strong>${escapeHtml(vars.studioName)}</strong>.${gcalLinkHtml}`
              : `Just a quick reminder that your <strong>${escapeHtml(vars.className)}</strong> at <strong>${escapeHtml(vars.studioName)}</strong> is coming up on <strong>${escapeHtml(vars.classDateTime)}</strong> with <strong>${escapeHtml(vars.teacherName)}</strong>.${gcalLinkHtml}`
          }
        </p>
        <div style="background-color: #f9fafb; border-left: 3px solid #111827; padding: 12px 16px; margin: 16px 0; font-size: 14px;">
          <strong>${isVi ? 'Địa điểm' : 'Location'}:</strong> ${escapeHtml(vars.locationAddress)}
        </div>
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${isVi ? 'Vui lòng có mặt trước giờ học 5-10 phút để chuẩn bị trang phục và dụng cụ tập luyện.' : 'Please arrive 5-10 minutes before class starts to get settled.'}
        </p>
        ${cancelLinkHtml}
        <p style="margin: 0 0 16px 0;">
          ${isVi ? 'Hẹn gặp bạn tại lớp!' : 'See you soon!'}
        </p>
      `.trim()

      const footer = renderFooter(vars.studioName, vars.unsubscribeUrl, locale)

      const text = `
${isVi ? `Xin chào ${vars.customerName},` : `Hi ${vars.customerName},`}

${
  isVi
    ? `Nhắc nhở bạn về buổi tập ${vars.className} sắp diễn ra vào lúc ${vars.classDateTime} cùng Giáo viên ${vars.teacherName} tại ${vars.studioName}.${gcalLinkText}`
    : `Just a quick reminder that your ${vars.className} at ${vars.studioName} is coming up on ${vars.classDateTime} with ${vars.teacherName}.${gcalLinkText}`
}

${isVi ? 'Địa điểm' : 'Location'}: ${vars.locationAddress}

${isVi ? 'Vui lòng có mặt trước giờ học 5-10 phút để chuẩn bị.' : 'Please arrive 5-10 minutes before class starts.'}${cancelLinkText}

${isVi ? 'Hẹn gặp bạn tại lớp!' : 'See you soon!'}

${footer.text}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml, footer.html),
        text,
      }
    }

    // 21. waitlist_joined_confirmation
    case 'waitlist_joined_confirmation': {
      const vars = variables as StuvinEmailVariables['waitlist_joined_confirmation']
      if (!vars.customerName || !vars.className || !vars.classDateTime || !vars.studioName) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `${vars.studioName} - Bạn đã vào danh sách chờ lớp ${vars.className}`
        : `You're on the waitlist for ${vars.className}`

      const positionTextHtml = vars.waitlistPosition
        ? `<p style="margin: 0 0 16px 0; font-weight: 500; color: #374151;">${isVi ? `Thứ tự của bạn trong danh sách chờ: #${vars.waitlistPosition}` : `Your position on the waitlist: #${vars.waitlistPosition}`}</p>`
        : ''
      const positionText = vars.waitlistPosition
        ? `\n${isVi ? `Thứ tự của bạn trong danh sách chờ: #${vars.waitlistPosition}` : `Your position on the waitlist: #${vars.waitlistPosition}`}`
        : ''

      const portalHtml = vars.portalUrl
        ? `<p style="margin: 0 0 16px 0;">${isVi ? 'Bạn có thể theo dõi trạng thái hàng chờ trực tiếp tại' : 'You can check your waitlist status in your portal'}: <a href="${escapeHtml(vars.portalUrl)}" style="color: #2563eb; text-decoration: underline;">${escapeHtml(vars.portalUrl)}</a>.</p>`
        : ''
      const portalText = vars.portalUrl ? `\n${isVi ? 'Xem trên cổng học viên' : 'View in portal'}: ${vars.portalUrl}` : ''

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Xin chào ${escapeHtml(vars.customerName)},` : `Hi ${escapeHtml(vars.customerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Bạn đã được thêm vào danh sách chờ của lớp <strong>${escapeHtml(vars.className)}</strong> vào lúc <strong>${escapeHtml(vars.classDateTime)}</strong> tại <strong>${escapeHtml(vars.studioName)}</strong>.`
              : `You've been added to the waitlist for <strong>${escapeHtml(vars.className)}</strong> on <strong>${escapeHtml(vars.classDateTime)}</strong> at <strong>${escapeHtml(vars.studioName)}</strong>.`
          }
        </p>
        ${positionTextHtml}
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${
            isVi
              ? 'Nếu có học viên hủy chỗ và có vị trí trống, hệ thống sẽ tự động cập nhật hoặc gửi email thông báo cho bạn ngay lập tức.'
              : "If a spot opens up, we'll automatically notify you or move you into the class."
          }
        </p>
        ${portalHtml}
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${isVi ? 'Nếu có bất kỳ thắc mắc nào, vui lòng phản hồi lại email này.' : 'Feel free to respond to this email with any questions.'}
        </p>
        <p style="margin: 0 0 16px 0;">
          ${isVi ? 'Hẹn gặp lại bạn sớm!' : 'See you soon!'}
        </p>
      `.trim()

      const footer = renderFooter(vars.studioName, vars.unsubscribeUrl, locale)

      const text = `
${isVi ? `Xin chào ${vars.customerName},` : `Hi ${vars.customerName},`}

${
  isVi
    ? `Bạn đã được thêm vào danh sách chờ của lớp ${vars.className} vào lúc ${vars.classDateTime} tại ${vars.studioName}.`
    : `You've been added to the waitlist for ${vars.className} on ${vars.classDateTime} at ${vars.studioName}.`
}${positionText}

${
  isVi
    ? 'Nếu có học viên hủy chỗ và có vị trí trống, hệ thống sẽ tự động cập nhật hoặc gửi email thông báo cho bạn ngay lập tức.'
    : "If a spot opens up, we'll automatically notify you or move you into the class."
}${portalText}

${isVi ? 'Nếu có bất kỳ thắc mắc nào, vui lòng phản hồi lại email này.' : 'Feel free to respond to this email with any questions.'}

${isVi ? 'Hẹn gặp lại bạn sớm!' : 'See you soon!'}

${footer.text}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml, footer.html),
        text,
      }
    }

    // 22. class_schedule_changed
    case 'class_schedule_changed': {
      const vars = variables as StuvinEmailVariables['class_schedule_changed']
      if (!vars.customerName || !vars.className || !vars.originalDateTime || !vars.newDateTime || !vars.locationName || !vars.teacherName || !vars.studioName) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `${vars.studioName} - Cập nhật lịch học lớp ${vars.className}`
        : `Schedule update: ${vars.className} at ${vars.studioName}`

      const gcalLinkHtml = vars.calendarUrl
        ? ` <a href="${escapeHtml(vars.calendarUrl)}" style="color: #2563eb; text-decoration: underline; font-weight: 500;">${isVi ? 'Cập nhật Google Lịch' : 'Update GCal'}</a>`
        : ''
      const gcalLinkText = vars.calendarUrl ? ` (${isVi ? 'Google Lịch' : 'GCal'}: ${vars.calendarUrl})` : ''

      const reasonHtml = vars.reason
        ? `<p style="margin: 0 0 16px 0; color: #4b5563;"><strong>${isVi ? 'Lý do thay đổi' : 'Reason for change'}:</strong> ${escapeHtml(vars.reason)}</p>`
        : ''
      const reasonText = vars.reason ? `\n${isVi ? 'Lý do thay đổi' : 'Reason for change'}: ${vars.reason}` : ''

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Xin chào ${escapeHtml(vars.customerName)},` : `Hi ${escapeHtml(vars.customerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Xin lưu ý rằng lịch học lớp <strong>${escapeHtml(vars.className)}</strong> tại <strong>${escapeHtml(vars.studioName)}</strong> ban đầu dự kiến vào <strong>${escapeHtml(vars.originalDateTime)}</strong> đã có sự thay đổi.`
              : `Please note that the schedule for <strong>${escapeHtml(vars.className)}</strong> at <strong>${escapeHtml(vars.studioName)}</strong> originally scheduled for <strong>${escapeHtml(vars.originalDateTime)}</strong> has been updated.`
          }
        </p>
        <div style="background-color: #f9fafb; border-left: 3px solid #111827; padding: 12px 16px; margin: 16px 0; font-size: 14px; line-height: 1.6;">
          <div><strong>${isVi ? 'Thời gian mới' : 'New date and time'}:</strong> ${escapeHtml(vars.newDateTime)}${gcalLinkHtml}</div>
          <div><strong>${isVi ? 'Địa điểm' : 'Location'}:</strong> ${escapeHtml(vars.locationName)}</div>
          <div><strong>${isVi ? 'Giáo viên' : 'Teacher'}:</strong> ${escapeHtml(vars.teacherName)}</div>
        </div>
        ${reasonHtml}
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${
            isVi
              ? 'Nếu bạn không thể tham gia khung giờ mới này, bạn có thể hủy chỗ trên cổng học viên hoặc phản hồi trực tiếp email này.'
              : 'If you can no longer attend at this updated time, you can cancel your spot in your portal or reply directly to this email.'
          }
        </p>
        <p style="margin: 0 0 16px 0;">
          ${isVi ? 'Hẹn gặp bạn tại lớp!' : 'See you at class!'}
        </p>
      `.trim()

      const footer = renderFooter(vars.studioName, vars.unsubscribeUrl, locale)

      const text = `
${isVi ? `Xin chào ${vars.customerName},` : `Hi ${vars.customerName},`}

${
  isVi
    ? `Xin lưu ý rằng lịch học lớp ${vars.className} tại ${vars.studioName} ban đầu dự kiến vào ${vars.originalDateTime} đã có sự thay đổi.`
    : `Please note that the schedule for ${vars.className} at ${vars.studioName} originally scheduled for ${vars.originalDateTime} has been updated.`
}

${isVi ? 'Thời gian mới' : 'New date and time'}: ${vars.newDateTime}${gcalLinkText}
${isVi ? 'Địa điểm' : 'Location'}: ${vars.locationName}
${isVi ? 'Giáo viên' : 'Teacher'}: ${vars.teacherName}${reasonText}

${
  isVi
    ? 'Nếu bạn không thể tham gia khung giờ mới này, bạn có thể hủy chỗ trên cổng học viên hoặc phản hồi trực tiếp email này.'
    : 'If you can no longer attend at this updated time, you can cancel your spot in your portal or reply directly to this email.'
}

${isVi ? 'Hẹn gặp bạn tại lớp!' : 'See you at class!'}

${footer.text}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml, footer.html),
        text,
      }
    }

    // 23. appointment_cancellation
    case 'appointment_cancellation': {
      const vars = variables as StuvinEmailVariables['appointment_cancellation']
      if (!vars.customerName || !vars.serviceName || !vars.appointmentDateTime || !vars.teacherName || !vars.studioName) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `${vars.studioName} - Thông báo hủy lịch hẹn ${vars.serviceName}`
        : `Appointment cancelled: ${vars.serviceName}`

      const reasonHtml = vars.reason
        ? `<p style="margin: 0 0 16px 0; color: #4b5563;"><strong>${isVi ? 'Lý do' : 'Reason'}:</strong> ${escapeHtml(vars.reason)}</p>`
        : ''
      const reasonText = vars.reason ? `\n${isVi ? 'Lý do' : 'Reason'}: ${vars.reason}` : ''

      const refundHtml = vars.refundNote
        ? `<p style="margin: 0 0 16px 0; color: #059669; font-weight: 500;">${escapeHtml(vars.refundNote)}</p>`
        : ''
      const refundText = vars.refundNote ? `\n${vars.refundNote}` : ''

      const scheduleLinkHtml = vars.scheduleUrl
        ? `<p style="margin: 0 0 16px 0;">${isVi ? 'Bạn có thể đặt lại lịch hẹn khác tại' : 'You can reschedule or book another appointment at'}: <a href="${escapeHtml(vars.scheduleUrl)}" style="color: #2563eb; text-decoration: underline;">${escapeHtml(vars.scheduleUrl)}</a>.</p>`
        : ''
      const scheduleLinkText = vars.scheduleUrl ? `\n${isVi ? 'Đặt lịch khác' : 'Book another appointment'}: ${vars.scheduleUrl}` : ''

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Xin chào ${escapeHtml(vars.customerName)},` : `Hi ${escapeHtml(vars.customerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Lịch hẹn riêng <strong>${escapeHtml(vars.serviceName)}</strong> cùng Huấn luyện viên <strong>${escapeHtml(vars.teacherName)}</strong> vào lúc <strong>${escapeHtml(vars.appointmentDateTime)}</strong> tại <strong>${escapeHtml(vars.studioName)}</strong> đã được hủy.`
              : `Your appointment for <strong>${escapeHtml(vars.serviceName)}</strong> with <strong>${escapeHtml(vars.teacherName)}</strong> on <strong>${escapeHtml(vars.appointmentDateTime)}</strong> at <strong>${escapeHtml(vars.studioName)}</strong> has been cancelled.`
          }
        </p>
        ${reasonHtml}
        ${refundHtml}
        ${scheduleLinkHtml}
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${isVi ? 'Nếu có bất kỳ thắc mắc nào, vui lòng phản hồi trực tiếp email này.' : 'Any questions, please feel free to respond to this email.'}
        </p>
        <p style="margin: 0 0 16px 0;">
          ${isVi ? 'Hẹn gặp lại bạn sớm!' : 'See you soon!'}
        </p>
      `.trim()

      const footer = renderFooter(vars.studioName, vars.unsubscribeUrl, locale)

      const text = `
${isVi ? `Xin chào ${vars.customerName},` : `Hi ${vars.customerName},`}

${
  isVi
    ? `Lịch hẹn riêng ${vars.serviceName} cùng Huấn luyện viên ${vars.teacherName} vào lúc ${vars.appointmentDateTime} tại ${vars.studioName} đã được hủy.`
    : `Your appointment for ${vars.serviceName} with ${vars.teacherName} on ${vars.appointmentDateTime} at ${vars.studioName} has been cancelled.`
}${reasonText}${refundText}${scheduleLinkText}

${isVi ? 'Nếu có bất kỳ thắc mắc nào, vui lòng phản hồi trực tiếp email này.' : 'Any questions, please feel free to respond to this email.'}

${isVi ? 'Hẹn gặp lại bạn sớm!' : 'See you soon!'}

${footer.text}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml, footer.html),
        text,
      }
    }

    // 24. membership_expiring_soon
    case 'membership_expiring_soon': {
      const vars = variables as StuvinEmailVariables['membership_expiring_soon']
      if (!vars.customerName || !vars.membershipName || !vars.studioName || !vars.expiryDate || !vars.renewUrl) {
        throw new Error(`Missing required variables for template ${templateKey}`)
      }

      const subject = isVi
        ? `${vars.studioName} - Gói hội viên ${vars.membershipName} sắp hết hạn`
        : `Your ${vars.membershipName} at ${vars.studioName} is expiring soon`

      const creditsHtml = vars.remainingCredits !== undefined
        ? `<p style="margin: 0 0 16px 0; font-weight: 500; color: #111827;">${isVi ? `Lượt tập còn lại: ${escapeHtml(String(vars.remainingCredits))} buổi` : `Remaining credits: ${escapeHtml(String(vars.remainingCredits))}`}</p>`
        : ''
      const creditsText = vars.remainingCredits !== undefined
        ? `\n${isVi ? `Lượt tập còn lại: ${vars.remainingCredits} buổi` : `Remaining credits: ${vars.remainingCredits}`}`
        : ''

      const contentHtml = `
        <p style="margin: 0 0 16px 0;">${isVi ? `Xin chào ${escapeHtml(vars.customerName)},` : `Hi ${escapeHtml(vars.customerName)},`}</p>
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Đây là thông báo nhắc nhở rằng gói hội viên <strong>${escapeHtml(vars.membershipName)}</strong> của bạn tại <strong>${escapeHtml(vars.studioName)}</strong> dự kiến sẽ hết hạn vào ngày <strong>${escapeHtml(vars.expiryDate)}</strong>.`
              : `Just a friendly reminder that your <strong>${escapeHtml(vars.membershipName)}</strong> with <strong>${escapeHtml(vars.studioName)}</strong> is set to expire on <strong>${escapeHtml(vars.expiryDate)}</strong>.`
          }
        </p>
        ${creditsHtml}
        <p style="margin: 0 0 16px 0;">
          ${
            isVi
              ? `Đừng để mục tiêu tập luyện bị gián đoạn! Hãy <a href="${escapeHtml(vars.renewUrl)}" style="color: #2563eb; text-decoration: underline; font-weight: 500;">nhấn vào đây để gia hạn gói</a> và tiếp tục đặt lịch học nhé.`
              : `Don't let your fitness routine pause! Please <a href="${escapeHtml(vars.renewUrl)}" style="color: #2563eb; text-decoration: underline; font-weight: 500;">click here to renew your membership</a> to keep booking upcoming classes.`
          }
        </p>
        <p style="margin: 0 0 16px 0; color: #4b5563;">
          ${isVi ? 'Nếu có bất kỳ thắc mắc nào, đừng ngần ngại phản hồi lại email này.' : 'Feel free to respond to this email with any questions.'}
        </p>
        <p style="margin: 0 0 16px 0;">
          ${isVi ? 'Hẹn gặp bạn tại studio!' : 'See you at the studio!'}
        </p>
      `.trim()

      const footer = renderFooter(vars.studioName, vars.unsubscribeUrl, locale)

      const text = `
${isVi ? `Xin chào ${vars.customerName},` : `Hi ${vars.customerName},`}

${
  isVi
    ? `Đây là thông báo nhắc nhở rằng gói hội viên ${vars.membershipName} của bạn tại ${vars.studioName} dự kiến sẽ hết hạn vào ngày ${vars.expiryDate}.`
    : `Just a friendly reminder that your ${vars.membershipName} with ${vars.studioName} is set to expire on ${vars.expiryDate}.`
}${creditsText}

${
  isVi
    ? `Đừng để mục tiêu tập luyện bị gián đoạn! Vui lòng gia hạn tại: ${vars.renewUrl}`
    : `Don't let your fitness routine pause! Please renew at: ${vars.renewUrl}`
}

${isVi ? 'Nếu có bất kỳ thắc mắc nào, đừng ngần ngại phản hồi lại email này.' : 'Feel free to respond to this email with any questions.'}

${isVi ? 'Hẹn gặp bạn tại studio!' : 'See you at the studio!'}

${footer.text}
      `.trim()

      return {
        subject,
        html: wrapMinimalistHtml(contentHtml, footer.html),
        text,
      }
    }

    default: {
      const exhaustiveCheck: never = templateKey
      throw new Error(`Unhandled template key: ${exhaustiveCheck}`)
    }
  }
}
