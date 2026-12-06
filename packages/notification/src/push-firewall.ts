/**
 * push-firewall.ts — Typed Push Payload Firewall & Bounded Template Registry
 *
 * Rules:
 * 1. ONLY bounded transactional template types are allowed.
 * 2. Arbitrary provider payloads from callers are strictly prohibited.
 * 3. Lock-screen notification titles and bodies must use safe generic text or strictly bounded variables.
 * 4. Data payload must contain ONLY typed deep-link route and opaque resource identifiers.
 * 5. Strictly prohibited classes:
 *    - access/refresh/OTP tokens
 *    - invoice amount or payment credentials
 *    - medical/sensitive notes
 *    - full customer identity (citizen ID, passport, address)
 *    - Inbox message bodies
 *    - signed media URLs
 *    - arbitrary HTML/scripts
 *    - tenant secrets
 */

import { z } from 'zod'

export const PushTemplateType = {
  BOOKING_CONFIRMED: 'BOOKING_CONFIRMED',
  BOOKING_CANCELLED: 'BOOKING_CANCELLED',
  CLASS_SESSION_CHANGED: 'CLASS_SESSION_CHANGED',
  APPOINTMENT_CONFIRMED: 'APPOINTMENT_CONFIRMED',
  APPOINTMENT_CANCELLED: 'APPOINTMENT_CANCELLED',
  PAYMENT_RECEIVED: 'PAYMENT_RECEIVED',
  INVOICE_OVERDUE: 'INVOICE_OVERDUE',
  MEMBERSHIP_EXPIRING: 'MEMBERSHIP_EXPIRING',
  CREDITS_EXPIRING: 'CREDITS_EXPIRING',
} as const

export type PushTemplateType = (typeof PushTemplateType)[keyof typeof PushTemplateType]

// ----------------------------------------------------------------
// Prohibited Content & Field Scanner
// ----------------------------------------------------------------

const PROHIBITED_KEY_PATTERNS = [
  /^token$/i,
  /access_?token/i,
  /refresh_?token/i,
  /otp/i,
  /auth_?token/i,
  /bearer/i,
  /password/i,
  /secret/i,
  /api_?key/i,
  /client_?secret/i,
  /^amount$/i,
  /total_?amount/i,
  /card_?number/i,
  /cvv/i,
  /credit_?card/i,
  /bank_?account/i,
  /medical_?note/i,
  /diagnosis/i,
  /health_?notes/i,
  /national_?id/i,
  /citizen_?id/i,
  /passport/i,
  /message_?body/i,
  /inbox_?body/i,
  /signed_?url/i,
]

const PROHIBITED_VALUE_PATTERNS = [
  /<[^>]+>/, // HTML tags
  /https?:\/\/[^\s]+(?:\?|&)(?:Signature=|X-Amz-|token=)/i, // Signed media / storage URLs
  /\b(?:\d[ -]*?){13,16}\b/, // Credit card numbers
  /\b(?:bearer\s+[a-zA-Z0-9._-]+)\b/i, // Bearer auth tokens
  /\bstuvin_[a-zA-Z0-9_]{16,}\b/i, // STUVIN internal secret keys
  /(?:secret|password|auth_token|medical_note|diagnosis)/i, // Sensitive keywords in lock-screen text
]

export class PushFirewallViolationError extends Error {
  constructor(message: string, public readonly violationCode: string) {
    super(`[PushFirewallViolation] ${message}`)
    this.name = 'PushFirewallViolationError'
  }
}

export function assertNoProhibitedKeysOrValues(obj: unknown, path = ''): void {
  if (obj === null || obj === undefined) return

  if (typeof obj === 'string') {
    for (const pattern of PROHIBITED_VALUE_PATTERNS) {
      if (pattern.test(obj)) {
        throw new PushFirewallViolationError(
          `Prohibited sensitive data pattern detected at path "${path}": ${pattern.toString()}`,
          'PROHIBITED_VALUE_PATTERN',
        )
      }
    }
    return
  }

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      assertNoProhibitedKeysOrValues(obj[i], `${path}[${i}]`)
    }
    return
  }

  if (typeof obj === 'object') {
    for (const [key, value] of Object.entries(obj)) {
      const currentPath = path ? `${path}.${key}` : key

      for (const pattern of PROHIBITED_KEY_PATTERNS) {
        if (pattern.test(key) && key !== 'tokenFingerprint' && key !== 'providerToken') {
          throw new PushFirewallViolationError(
            `Prohibited sensitive field key detected: "${key}" at path "${currentPath}"`,
            'PROHIBITED_KEY_NAME',
          )
        }
      }

      assertNoProhibitedKeysOrValues(value, currentPath)
    }
  }
}

// ----------------------------------------------------------------
// Per-Template Variable Schemas (Strict bounded lengths)
// ----------------------------------------------------------------

const BookingConfirmedSchema = z.object({
  organizationId: z.string().min(1).max(64),
  classSessionId: z.string().min(1).max(64),
  className: z.string().min(1).max(60),
  startsAtText: z.string().min(1).max(40),
})

const BookingCancelledSchema = z.object({
  organizationId: z.string().min(1).max(64),
  classSessionId: z.string().min(1).max(64),
  className: z.string().min(1).max(60),
})

const ClassSessionChangedSchema = z.object({
  organizationId: z.string().min(1).max(64),
  classSessionId: z.string().min(1).max(64),
  className: z.string().min(1).max(60),
  newStartsAtText: z.string().min(1).max(40),
})

const AppointmentConfirmedSchema = z.object({
  organizationId: z.string().min(1).max(64),
  appointmentId: z.string().min(1).max(64),
  serviceName: z.string().min(1).max(60),
  scheduledAtText: z.string().min(1).max(40),
})

const AppointmentCancelledSchema = z.object({
  organizationId: z.string().min(1).max(64),
  appointmentId: z.string().min(1).max(64),
  serviceName: z.string().min(1).max(60),
})

const PaymentReceivedSchema = z.object({
  organizationId: z.string().min(1).max(64),
  invoiceId: z.string().min(1).max(64),
})

const InvoiceOverdueSchema = z.object({
  organizationId: z.string().min(1).max(64),
  invoiceId: z.string().min(1).max(64),
  dueDateText: z.string().min(1).max(40),
})

const MembershipExpiringSchema = z.object({
  organizationId: z.string().min(1).max(64),
  membershipId: z.string().min(1).max(64),
  offeringName: z.string().min(1).max(60),
  daysRemaining: z.number().int().min(0).max(365),
})

const CreditsExpiringSchema = z.object({
  organizationId: z.string().min(1).max(64),
  entitlementId: z.string().min(1).max(64),
  remainingCredits: z.number().int().min(1).max(10000),
  expiresDateText: z.string().min(1).max(40),
})

// ----------------------------------------------------------------
// Template Registry Definitions
// ----------------------------------------------------------------

export interface SafePushMessage {
  title: string
  body: string
  data: {
    route: string
    organizationId: string
    [key: string]: string
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface PushTemplateDefinition<T = any> {
  type: PushTemplateType
  route: string
  previewAllowed: boolean
  schema: z.ZodType<T, z.ZodTypeDef, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  genericTitle: string
  genericBody: string
  formatMessage(variables: T, usePreview?: boolean): SafePushMessage
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const PUSH_TEMPLATE_REGISTRY: Record<PushTemplateType, PushTemplateDefinition<any>> = {
  [PushTemplateType.BOOKING_CONFIRMED]: {
    type: PushTemplateType.BOOKING_CONFIRMED,
    route: 'CLASS_SESSION',
    previewAllowed: true,
    schema: BookingConfirmedSchema,
    genericTitle: 'Lớp học đã xác nhận',
    genericBody: 'Bạn đã đăng ký thành công một buổi học.',
    formatMessage(v: z.infer<typeof BookingConfirmedSchema>, usePreview = true): SafePushMessage {
      return {
        title: 'Đặt lịch thành công',
        body: usePreview
          ? `Buổi học ${v.className} vào lúc ${v.startsAtText} đã được xác nhận.`
          : 'Buổi học của bạn đã được xác nhận.',
        data: {
          route: 'CLASS_SESSION',
          organizationId: v.organizationId,
          classSessionId: v.classSessionId,
        },
      }
    },
  },

  [PushTemplateType.BOOKING_CANCELLED]: {
    type: PushTemplateType.BOOKING_CANCELLED,
    route: 'CLASS_SESSION',
    previewAllowed: true,
    schema: BookingCancelledSchema,
    genericTitle: 'Lớp học đã bị hủy',
    genericBody: 'Một buổi học đã được hủy.',
    formatMessage(v: z.infer<typeof BookingCancelledSchema>, usePreview = true): SafePushMessage {
      return {
        title: 'Buổi học đã hủy',
        body: usePreview
          ? `Buổi học ${v.className} đã được hủy.`
          : 'Buổi học của bạn đã được hủy.',
        data: {
          route: 'CLASS_SESSION',
          organizationId: v.organizationId,
          classSessionId: v.classSessionId,
        },
      }
    },
  },

  [PushTemplateType.CLASS_SESSION_CHANGED]: {
    type: PushTemplateType.CLASS_SESSION_CHANGED,
    route: 'CLASS_SESSION',
    previewAllowed: true,
    schema: ClassSessionChangedSchema,
    genericTitle: 'Lịch học thay đổi',
    genericBody: 'Lịch của một buổi học đã thay đổi.',
    formatMessage(v: z.infer<typeof ClassSessionChangedSchema>, usePreview = true): SafePushMessage {
      return {
        title: 'Thay đổi lịch học',
        body: usePreview
          ? `Lớp ${v.className} chuyển sang ${v.newStartsAtText}.`
          : 'Lịch buổi học của bạn có sự thay đổi.',
        data: {
          route: 'CLASS_SESSION',
          organizationId: v.organizationId,
          classSessionId: v.classSessionId,
        },
      }
    },
  },

  [PushTemplateType.APPOINTMENT_CONFIRMED]: {
    type: PushTemplateType.APPOINTMENT_CONFIRMED,
    route: 'APPOINTMENT',
    previewAllowed: true,
    schema: AppointmentConfirmedSchema,
    genericTitle: 'Lịch hẹn đã xác nhận',
    genericBody: 'Lịch hẹn dịch vụ của bạn đã được xác nhận.',
    formatMessage(v: z.infer<typeof AppointmentConfirmedSchema>, usePreview = true): SafePushMessage {
      return {
        title: 'Lịch hẹn đã xác nhận',
        body: usePreview
          ? `Dịch vụ ${v.serviceName} vào lúc ${v.scheduledAtText} đã được đặt thành công.`
          : 'Lịch hẹn dịch vụ của bạn đã được xác nhận.',
        data: {
          route: 'APPOINTMENT',
          organizationId: v.organizationId,
          appointmentId: v.appointmentId,
        },
      }
    },
  },

  [PushTemplateType.APPOINTMENT_CANCELLED]: {
    type: PushTemplateType.APPOINTMENT_CANCELLED,
    route: 'APPOINTMENT',
    previewAllowed: true,
    schema: AppointmentCancelledSchema,
    genericTitle: 'Lịch hẹn đã hủy',
    genericBody: 'Lịch hẹn dịch vụ của bạn đã bị hủy.',
    formatMessage(v: z.infer<typeof AppointmentCancelledSchema>, usePreview = true): SafePushMessage {
      return {
        title: 'Lịch hẹn đã hủy',
        body: usePreview
          ? `Lịch hẹn ${v.serviceName} đã được hủy.`
          : 'Lịch hẹn của bạn đã được hủy.',
        data: {
          route: 'APPOINTMENT',
          organizationId: v.organizationId,
          appointmentId: v.appointmentId,
        },
      }
    },
  },

  [PushTemplateType.PAYMENT_RECEIVED]: {
    type: PushTemplateType.PAYMENT_RECEIVED,
    route: 'INVOICE',
    previewAllowed: false, // Never show amounts on lock screen
    schema: PaymentReceivedSchema,
    genericTitle: 'Thanh toán thành công',
    genericBody: 'Hóa đơn của bạn đã được ghi nhận thanh toán.',
    formatMessage(v: z.infer<typeof PaymentReceivedSchema>): SafePushMessage {
      return {
        title: 'Thanh toán thành công',
        body: 'Hóa đơn của bạn đã được thanh toán thành công.',
        data: {
          route: 'INVOICE',
          organizationId: v.organizationId,
          invoiceId: v.invoiceId,
        },
      }
    },
  },

  [PushTemplateType.INVOICE_OVERDUE]: {
    type: PushTemplateType.INVOICE_OVERDUE,
    route: 'INVOICE',
    previewAllowed: true, // Allows safe due date on lock screen without leaking invoice amount
    schema: InvoiceOverdueSchema,
    genericTitle: 'Hóa đơn đến hạn',
    genericBody: 'Bạn có một hóa đơn cần thanh toán.',
    formatMessage(v: z.infer<typeof InvoiceOverdueSchema>, usePreview = true): SafePushMessage {
      return {
        title: 'Hóa đơn cần thanh toán',
        body: usePreview
          ? `Hóa đơn đến hạn ngày ${v.dueDateText}. Vui lòng kiểm tra ứng dụng.`
          : 'Bạn có một hóa đơn cần thanh toán.',
        data: {
          route: 'INVOICE',
          organizationId: v.organizationId,
          invoiceId: v.invoiceId,
        },
      }
    },
  },

  [PushTemplateType.MEMBERSHIP_EXPIRING]: {
    type: PushTemplateType.MEMBERSHIP_EXPIRING,
    route: 'MEMBERSHIP',
    previewAllowed: true,
    schema: MembershipExpiringSchema,
    genericTitle: 'Gói hội viên sắp hết hạn',
    genericBody: 'Gói hội viên của bạn sắp hết hạn.',
    formatMessage(v: z.infer<typeof MembershipExpiringSchema>, usePreview = true): SafePushMessage {
      return {
        title: 'Gói hội viên sắp hết hạn',
        body: usePreview
          ? `Gói ${v.offeringName} còn ${v.daysRemaining} ngày là hết hạn.`
          : 'Gói hội viên của bạn sắp hết hạn.',
        data: {
          route: 'MEMBERSHIP',
          organizationId: v.organizationId,
          membershipId: v.membershipId,
        },
      }
    },
  },

  [PushTemplateType.CREDITS_EXPIRING]: {
    type: PushTemplateType.CREDITS_EXPIRING,
    route: 'CREDIT',
    previewAllowed: true,
    schema: CreditsExpiringSchema,
    genericTitle: 'Số buổi sắp hết hạn',
    genericBody: 'Số buổi tập trong gói của bạn sắp hết hạn.',
    formatMessage(v: z.infer<typeof CreditsExpiringSchema>, usePreview = true): SafePushMessage {
      return {
        title: 'Số buổi sắp hết hạn',
        body: usePreview
          ? `Bạn còn ${v.remainingCredits} buổi sẽ hết hạn vào ${v.expiresDateText}.`
          : 'Số buổi tập của bạn sắp hết hạn.',
        data: {
          route: 'CREDIT',
          organizationId: v.organizationId,
          entitlementId: v.entitlementId,
        },
      }
    },
  },
}

/**
 * renderSafePushFromTemplate — builds a strictly typed, validated push payload from registered templates.
 */
export function renderSafePushFromTemplate(
  templateType: string,
  variables: Record<string, unknown>,
  usePreview = true,
): SafePushMessage {
  // 1. Prohibited field check on raw input
  assertNoProhibitedKeysOrValues(variables)

  // 2. Validate template type exists in registry
  const def = PUSH_TEMPLATE_REGISTRY[templateType as PushTemplateType]
  if (!def) {
    throw new PushFirewallViolationError(
      `Unsupported push template type: "${templateType}". Only bounded transactional push templates are allowed.`,
      'UNSUPPORTED_TEMPLATE_TYPE',
    )
  }

  // 3. Validate variables against Zod schema
  const parsedVariables = def.schema.parse(variables)

  // 4. Format message
  const result = def.formatMessage(parsedVariables, usePreview && def.previewAllowed)

  // 5. Final assertion on formatted result
  assertNoProhibitedKeysOrValues(result)

  return result
}
