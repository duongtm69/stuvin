/**
 * @stuvin/notification — Public API for the Notification domain
 */

export { NotificationService } from './notification.service.ts'
export { EmailJournal, EmailJournalMaintenance, EmailJournalError, ResendJournalTransport, emailPayloadKeys, emailDispatchReceipt, emailDispatchListItem } from './email-journal.ts'
export { emailRecipientHash } from './email-protocol.ts'
export type { EmailAuthority, EnqueueEmail, EmailPayloadKeys, JournalEmailPayload, JournalEmailTransport } from './email-journal.ts'
export { EmailReceiptService, EmailReceiptError, verifyEmailReceiptSignature } from './email-receipts.ts'
export { EmailHistoryRetention, EMAIL_HISTORY_RETENTION_DAYS } from './email-history-retention.ts'
export { EmailProviderVerification, EmailVerificationError, ResendEmailLookup, emailVerificationSummary } from './email-provider-verification.ts'
export type { EmailReceiptHeaders, EmailReceiptOptions } from './email-receipts.ts'
export { NotificationRepository } from './notification.repository.ts'
export { NotificationRecoveryJob } from './notification-recovery.job.ts'
export { WebhookDeliveryService } from './webhook-delivery.service.ts'
export type {
  WebhookDeliveryPayload,
  WebhookDispatchResult,
} from './webhook-delivery.service.ts'
export { getSystemDefaultTemplate } from './templates/defaults.ts'
export { renderTemplate, MissingTemplateVariableError } from './templates/renderer.ts'
export {
  renderStuvinEmail,
  wrapSystemHtml,
  wrapStudioHtml,
  wrapMinimalistHtml,
} from './templates/stuvin-templates.ts'
export type {
  StuvinEmailLocale,
  StuvinEmailTemplateKey,
  StuvinEmailVariables,
  RenderedEmail,
} from './templates/stuvin-templates.ts'
export {
  renderPlatformEmail,
} from './templates/platform-templates.ts'
export type {
  StuvinPlatformEmailLocale,
  StuvinPlatformEmailKey,
  StuvinPlatformEmailVariables,
  RenderedPlatformEmail,
} from './templates/platform-templates.ts'
export { registerNotificationSubscribers } from './notification.events.ts'

export { ConsoleEmailAdapter, ResendEmailAdapter, createEmailAdapter } from './adapters/email.adapter.ts'
export { InAppAdapter } from './adapters/in-app.adapter.ts'
export { ZaloAdapter, ZaloZnsAdapter } from './adapters/zalo.adapter.ts'
export {
  ExpoPushProviderAdapter,
  FakeMobilePushProviderAdapter,
  createPushAdapter,
  assertSafePushPayload,
} from './adapters/push.adapter.ts'
export type { PushTokenDeactivator } from './adapters/push.adapter.ts'
export { MobilePushService } from './mobile-push.service.ts'
export type {
  RegisterInstallationInput,
  RegisterPushSubscriptionInput,
  RegisteredPushSubscriptionResult,
} from './mobile-push.service.ts'

export {
  PushTemplateType,
  PUSH_TEMPLATE_REGISTRY,
  PushFirewallViolationError,
  assertNoProhibitedKeysOrValues,
  renderSafePushFromTemplate,
} from './push-firewall.ts'
export type { SafePushMessage, PushTemplateDefinition } from './push-firewall.ts'

export {
  RecipientXorSchema,
  UpdatePreferenceSchema,
  validateTemplateVariables,
} from './notification.validator.ts'

export {
  RecipientXorError,
  ProductionProviderError,
  NotificationSendRejectedError,
} from './notification.types.ts'

export type {
  TenantContext,
  Notification,
  NotificationDelivery,
  NotificationTemplate,
  UserNotificationPreference,
  NotificationChannel,
  NotificationDeliveryStatus,
  NotificationProvider,
  RecipientResolver,
  ResolvedRecipient,
  ChannelAdapter,
  SendPayload,
  SendResult,
  CreateNotificationInput,
} from './notification.types.ts'
