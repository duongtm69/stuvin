/**
 * defaults.ts — System Default Notification Templates (stored in code)
 *
 * Rule (Mandated):
 * DB NotificationTemplate ONLY stores tenant overrides (organizationId is required).
 * System default templates live in source code.
 *
 * Resolution Order:
 * DB Tenant Override (where organizationId = orgId) -> Fallback to System Default Template here.
 */

export interface SystemTemplate {
  key: string
  channel: 'IN_APP' | 'EMAIL' | 'ZALO'
  locale: string
  subject?: string
  templateBody: string
}

export const SYSTEM_DEFAULT_TEMPLATES: Record<string, SystemTemplate> = {
  'invoice_created:IN_APP:vi': {
    key: 'invoice_created',
    channel: 'IN_APP',
    locale: 'vi',
    templateBody: 'Bạn có học phí mới cần thanh toán: {{description}} - Số tiền: {{amount}} {{currency}}. Mã chuyển khoản: {{paymentCode}}.',
  },
  'invoice_created:EMAIL:vi': {
    key: 'invoice_created',
    channel: 'EMAIL',
    locale: 'vi',
    subject: 'Thông báo học phí STUVIN - Mã: {{paymentCode}}',
    templateBody: `
      <h2>Thông báo học phí mới</h2>
      <p>Kính gửi {{studentName}},</p>
      <p>Hệ thống đã tạo phiếu thu cho nội dung: <strong>{{description}}</strong>.</p>
      <ul>
        <li>Số tiền: <strong>{{amount}} {{currency}}</strong></li>
        <li>Mã thanh toán VietQR: <strong>{{paymentCode}}</strong></li>
      </ul>
      <p>Vui lòng chuyển khoản đúng nội dung <strong>{{paymentCode}}</strong> để hệ thống gạch nợ tự động.</p>
    `.trim(),
  },
  'payment_received:IN_APP:vi': {
    key: 'payment_received',
    channel: 'IN_APP',
    locale: 'vi',
    templateBody: 'STUVIN đã nhận thanh toán {{amount}} {{currency}} cho phiếu thu. Cảm ơn bạn!',
  },
  'payment_received:EMAIL:vi': {
    key: 'payment_received',
    channel: 'EMAIL',
    locale: 'vi',
    subject: 'Xác nhận thanh toán thành công - STUVIN',
    templateBody: `
      <h2>Xác nhận thanh toán thành công</h2>
      <p>Chúng tôi đã nhận được khoản thanh toán <strong>{{amount}} {{currency}}</strong> qua cổng {{provider}}.</p>
      <p>Cảm ơn bạn đã đồng hành cùng trung tâm!</p>
    `.trim(),
  },
  'class_schedule_cancelled:IN_APP:vi': {
    key: 'class_schedule_cancelled',
    channel: 'IN_APP',
    locale: 'vi',
    templateBody: 'Lớp {{className}} đã bị hủy. Lý do: {{reason}}.',
  },
  'class_schedule_cancelled:EMAIL:vi': {
    key: 'class_schedule_cancelled',
    channel: 'EMAIL',
    locale: 'vi',
    subject: 'Thông báo hủy lớp {{className}} - STUVIN',
    templateBody: `
      <h2>Thông báo hủy lịch học</h2>
      <p>Lớp học <strong>{{className}}</strong> đã bị hủy.</p>
      <p>Lý do: {{reason}}.</p>
      <p>Bộ phận tư vấn sẽ liên hệ để xếp lịch bù cho bạn.</p>
    `.trim(),
  },
  'waitlist_promoted:IN_APP:vi': {
    key: 'waitlist_promoted',
    channel: 'IN_APP',
    locale: 'vi',
    templateBody: 'Chúc mừng! Bạn đã được xếp chỗ chính thức vào lớp {{className}}.',
  },
  'waitlist_promoted:EMAIL:vi': {
    key: 'waitlist_promoted',
    channel: 'EMAIL',
    locale: 'vi',
    subject: 'Thông báo có chỗ chính thức vào lớp {{className}}',
    templateBody: `
      <h2>Thông báo nâng hạng từ hàng chờ</h2>
      <p>Chúc mừng {{studentName}}, bạn đã được xếp chỗ chính thức vào lớp <strong>{{className}}</strong>.</p>
    `.trim(),
  },
  'payroll_period_locked:IN_APP:vi': {
    key: 'payroll_period_locked',
    channel: 'IN_APP',
    locale: 'vi',
    templateBody: 'Bảng lương kỳ {{period}} đã được chốt. Tổng lương: {{totalAmount}} VND.',
  },
  'payroll_period_locked:EMAIL:vi': {
    key: 'payroll_period_locked',
    channel: 'EMAIL',
    locale: 'vi',
    subject: 'Phiếu lương kỳ {{period}} - STUVIN',
    templateBody: `
      <h2>Phiếu lương kỳ {{period}}</h2>
      <p>Bảng lương của bạn cho kỳ {{period}} đã được duyệt và khóa.</p>
      <p>Tổng số tiền: <strong>{{totalAmount}} VND</strong>.</p>
    `.trim(),
  },
}

export function getSystemDefaultTemplate(
  key: string,
  channel: 'IN_APP' | 'EMAIL' | 'ZALO',
  locale = 'vi',
): SystemTemplate | null {
  const lookupKey = `${key}:${channel}:${locale}`
  return SYSTEM_DEFAULT_TEMPLATES[lookupKey] ?? null
}
