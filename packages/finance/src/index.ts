/**
 * @stuvin/finance — Public API for the Finance domain
 *
 * Exports service, repositories, adapters, and types.
 * Internal implementations are NOT exported.
 */

export { FinanceService } from './finance.service.ts'
export { BankApplicationService, BankApplicationError } from './bank-application.service.ts'
export { settleExactBankReceipt, markBankReceiptSettlementReview } from './bank-receipt-settlement.ts'
export { readInvoiceBankReconciliation } from './invoice-bank-reconciliation.ts'
export { readRecordedCashReport } from './recorded-cash-report.ts'
export type { RecordedCashReport } from './recorded-cash-report.ts'
export type { TenantReconciliationRunner } from './finance.service.ts'
export { DiscountService } from './discount.service.ts'
export { PaymentPlanService } from './payment-plan.service.ts'
export { AllocationService, AllocationError } from './allocation.service.ts'
export { DunningService } from './dunning.service.ts'
export { PaymentPlanCalculator } from './payment-plan.calculator.ts'
export {
  InvoiceRepository,
  PaymentRepository,
  PaymentTransactionRepository,
  PaymentProviderAccountRepository,
} from './finance.repository.ts'
export { MembershipActivationService } from './subscription/membership-activation.service.ts'
export { TuitionLedgerRepository } from './tuition-ledger.repository.ts'
export { TuitionRosterService } from './tuition-roster.service.ts'
export { TuitionCollectionService, TuitionCollectionError } from './tuition-collection.service.ts'
export { InvoiceCollectionService, InvoiceCollectionError } from './invoice-collection.service.ts'
export type { InvoiceCollectionInput } from './invoice-collection.service.ts'
export { EnrollmentBillingService, EnrollmentBillingError, enrollmentBillingSelectionSchema, enrollmentBillingCommandSchema } from './enrollment-billing.service.ts'
export type { EnrollmentBillingSelection, EnrollmentBillingCommand } from './enrollment-billing.service.ts'
export { tuitionStatuses } from './tuition-roster.types.ts'
export type { TuitionStatus, TuitionRosterItem, TuitionRosterResult, TuitionCurrencyTotals } from './tuition-roster.types.ts'
export { SepayAdapter, extractPaymentCode } from './sepay.adapter.ts'
export { ManualAdapter } from './manual.adapter.ts'
export { StripeConnectAdapter, StripeConnectUnavailableError } from './stripe-connect.adapter.ts'
export { EinvoiceService } from './einvoice/einvoice.service.ts'
export { VnptEinvoiceAdapter, EInvoiceUnavailableError } from './einvoice/vnpt.adapter.ts'
export { registerFinanceSubscribers } from './finance.events.ts'
export { ReconciliationJob } from './reconciliation.job.ts'
export { SepayWebhookPayloadSchema } from './finance.validator.ts'
export {
  ZERO_DECIMAL_CURRENCIES,
  THREE_DECIMAL_CURRENCIES,
  getCurrencyDecimals,
  fromGatewayMinorUnits,
  toGatewayMinorUnits,
  Money,
  CurrencyMismatchError,
  InvalidCurrencyPrecisionError,
  UnsupportedCurrencyError,
} from './money.ts'

export {
  CANONICAL_PLATFORM_PRICING,
  getPlatformPlanPrice,
  normalizeCanonicalPlanTier,
  normalizeBillingInterval,
  buildCanonicalPriceId,
  UnlistedPlanPriceError,
} from './pricing-catalog.ts'
export type {
  CanonicalPlanTier,
  BillingInterval,
  PlatformPlanPriceDefinition,
} from './pricing-catalog.ts'

export {
  RefundService,
  RefundExceedsPaymentError,
  RefundRequestError,
  PaymentNotFoundError,
} from './refund.service.ts'
export type {
  RequestMemberRefundInput,
  RequestPlatformRefundInput,
} from './refund.service.ts'

export {
  PaymentAttemptService,
  CrossDomainReferenceError,
  CrossDomainSettlementError,
} from './payment-attempt.service.ts'
export type {
  CreatePaymentAttemptInput,
  TransitionAttemptStatusInput,
} from './payment-attempt.service.ts'

export {
  ProviderMappingService,
  MultipleAuthoritativeProvidersError,
  ProviderSubscriptionOwnershipError,
} from './provider-mapping.service.ts'
export type { RegisterSubscriptionMappingInput } from './provider-mapping.service.ts'

export { InvoiceSnapshotService } from './invoice-snapshot.service.ts'
export type {
  CreateInvoiceLineSnapshotInput,
  CreatePlatformInvoiceLineSnapshotInput,
} from './invoice-snapshot.service.ts'

export {
  buildPlatformInvoiceKey,
  buildPaymentAttemptKey,
  buildEntitlementGrantKey,
  buildRefundKey,
  buildProviderSubscriptionMappingKey,
} from './idempotency.ts'

export {
  sanitizeFinancialMetadata,
  createFinancialAuditEntry,
} from './audit-correlation.ts'
export type {
  FinancialCorrelationContext,
  FinancialMutationEvent,
} from './audit-correlation.ts'

export {
  StripeConfigurationError,
  StripeModeMismatchError,
  maskSecret,
  validateStripeSecretKey,
  validateStripeWebhookSecret,
  assertStripeModeCompatibility,
  getStripeClient,
  verifyStripeWebhookSignature,
} from './stripe/stripe-client.ts'

export {
  StripeCustomerService,
  CrossTenantStripeResourceError,
} from './stripe/stripe-customer.service.ts'
export type { GetOrCreateStripeCustomerOptions } from './stripe/stripe-customer.service.ts'

export {
  StripePriceService,
  StripePriceResolutionError,
} from './stripe/stripe-price.service.ts'
export type { ResolvedStripePrice } from './stripe/stripe-price.service.ts'

export {
  StripeSubscriptionService,
  mapStripeSubscriptionStatus,
} from './stripe/stripe-subscription.service.ts'
export type { CreateNativeStripeSubscriptionInput } from './stripe/stripe-subscription.service.ts'

export {
  StripeWebhookService,
} from './stripe/stripe-webhook.service.ts'
export type { WebhookProcessResult } from './stripe/stripe-webhook.service.ts'

export {
  StripeWebhookProcessor,
} from './stripe/stripe-webhook-processor.ts'
export type { StripeWebhookProcessingResult } from './stripe/stripe-webhook-processor.ts'

export {
  StripeReconciliationService,
} from './stripe/stripe-reconciliation.service.ts'
export type { ReconciliationResult } from './stripe/stripe-reconciliation.service.ts'

export {
  sanitizeStripeEventPayload,
} from './stripe/stripe-event-sanitizer.ts'
export type { SanitizedStripeEventEnvelope } from './stripe/stripe-event-sanitizer.ts'




export {
  MemberSubscriptionService,
} from './subscription/member-subscription.service.ts'

export {
  MemberSubscriptionMigrationService,
} from './subscription/member-subscription-migration.service.ts'
export type { MigrationReport } from './subscription/member-subscription-migration.service.ts'

export {
  MemberRenewalReconciliationService,
} from './subscription/member-renewal-reconciliation.service.ts'
export type {
  ReconciliationDiscrepancyType,
  DiscrepancyReport,
  SubscriptionReconciliationResult,
} from './subscription/member-renewal-reconciliation.service.ts'

export {
  validateSubscriptionTransition,
  canTransitionSubscription,
} from './subscription/member-subscription-state-machine.ts'

export {
  calculateNextBillingDate,
  calculatePeriodBounds,
  addMonthsClamped,
  addYearsClamped,
} from './subscription/billing-interval.ts'

export {
  validateProviderCapability,
  assertDomainAMerchantBoundary,
  PLATFORM_DOMAIN_B_STRIPE_ACCOUNT_ID,
  KNOWN_PLATFORM_STRIPE_ACCOUNT_IDS,
  PROVIDER_CAPABILITY_MAP,
} from './subscription/provider-capabilities.ts'

export {
  MemberSubscriptionDomainError,
  InvalidSubscriptionTransitionError,
  MerchantBoundaryViolationError,
  InvalidProviderCapabilityError,
  SubscriptionNotFoundError,
  DuplicatePeriodError,
  PlanChangeConflictError,
} from './subscription/member-subscription.types.ts'

export {
  MemberProviderSubscriptionService,
  StudioMerchantService,
  MemberProviderCustomerService,
  StudioMerchantNotConfiguredError,
  CrossTenantCustomerError,
  InvalidPaymentMethodError,
  ProviderPriceMismatchError,
  ProviderApiTimeoutError,
  validatePaymentMethodToken,
  resolveProviderPriceForOffering,
} from './subscription/member-provider-subscription.service.ts'
export { MemberProviderWebhookService, MEMBER_PROVIDER_WEBHOOK_EVENT, MEMBER_PROVIDER_WEBHOOK_BODY_LIMIT } from './subscription/member-provider-webhook.service.ts'

export type {
  StudioMerchantConfig,
  GetOrCreateMemberCustomerOptions,
  ResolvedProviderPrice,
  CreateProviderSubscriptionInput,
  ProviderWebhookEventInput,
} from './subscription/member-provider-subscription.service.ts'

export type {
  MemberSubscription,
  MemberSubscriptionPeriod,
  MemberSubscriptionStatus,
  BillingExecutionMode,
  CollectionMode,
  CommercialModel,
  BillingIntervalUnit,
  MemberEntitlementType,
  CreditRolloverPolicy,
  CreateInitialSubscriptionInput,
  SettleSubscriptionPeriodInput,
  ActivateZeroPriceSubscriptionInput,
  RequestPlanChangeInput,
  PauseSubscriptionInput,
  ResumeSubscriptionInput,
  CancelSubscriptionInput,
  QueryDueManualSubscriptionsInput,
  ProcessManualRenewalInput,
  ProcessManualRenewalResult,
  ActivateSettledPeriodInput,
  ActivateSettledPeriodResult,
  ActivateDueSettledPeriodsInput,
  ActivateDueSettledPeriodsResult,
  ProviderCapabilities,
} from './subscription/member-subscription.types.ts'

export type {
  TenantContext,
  Invoice,
  InvoiceDTO,
  Payment,
  PaymentTransaction,
  PaymentProviderAccount,
  InvoiceStatus,
  InvoiceSourceType,
  PaymentProvider,
  PaymentStatus,
  PaymentTransactionOutcome,
  VerifiedPayment,
  PaymentProviderAdapter,
  CreateInvoiceInput,
  ConfirmManualPaymentInput,
  ProcessRefundInput,
  WebhookSecurityError,
  ProviderAccountSafeView,
  ListInvoicesInput,
  PaginatedResult,
  CreateProviderAccountInput,
} from './finance.types.ts'

export type {
  PaymentPlanStatus,
  PaymentPlanFrequency,
  InstallmentStatus,
  TuitionLedgerEntryType,
  CreatePaymentPlanInput,
  AllocatePaymentInput,
  AllocationResult,
  AllocationResultItem,
  ProcessPaymentPlanRefundInput,
  DunningScanResult,
} from './payment-plan.types.ts'

export { CustomerPlanChangeService } from './subscription/customer-plan-change.service.ts'
export { TuitionConfigurationService, TuitionConfigurationError } from './tuition-configuration.service.ts'

export { ManualInvoiceService, ManualInvoiceError, manualInvoiceInputSchema } from './manual-invoice.service.ts'
export type { ManualInvoiceInput } from './manual-invoice.service.ts'
export { INVOICE_REMINDER_PURPOSE, InvoiceReminderError, readInvoiceReminderProof, invoiceReminderDispatchPolicy } from './invoice-reminder-policy.ts'
export { readFinanceOverview } from './finance-overview.ts'
export { BankReceiptReadService, bankReceiptListSchema } from './bank-receipt-read.service.ts'

export { PaymentPlanCommandService, PaymentPlanCommandError } from './payment-plan-command.service.ts'
export type { PaymentPlanCommandResult } from './payment-plan-command.contract.ts'

export { processTuitionRefundReturnCompensation, TUITION_REFUND_RETURN_COMPENSATION_EVENT, readTuitionRefundReturnProof } from './tuition-refund-return-compensation.ts'
export type { TuitionRefundReturnCompensationResult } from './tuition-refund-return-compensation.ts'
export {
  TuitionRefundObligationError,
  parseTuitionObligationId,
  parseTuitionObligationCommandKey,
  parseTuitionObligationAmount,
  parseTuitionObligationScope,
  assertTuitionObligationScope,
  readTuitionObligationExpectedHeaders,
  readTuitionRefundObligationBody,
  parseTuitionRefundObligationCommand,
  tuitionRefundObligationIntentHash,
} from './tuition-refund-obligation.contract.ts'
export type {
  TuitionObligationDisposition,
  TuitionObligationScope,
  TuitionObligationAllocationSlice,
  TuitionRefundObligationCommand,
  TuitionRefundObligationReversalItem,
  TuitionRefundObligationReceipt,
} from './tuition-refund-obligation.contract.ts'
export { TuitionRefundObligationService } from './tuition-refund-obligation.service.ts'
export type { TuitionObligationAuthorize } from './tuition-refund-obligation.service.ts'
export {
  NetworkPassPaymentIntakeError,
  computeNetworkPassPaymentEvidenceHash,
  evaluateNetworkPassPaymentIntake,
} from './network-pass-payment-intake.contract.ts'
export type {
  NetworkPassPaymentChannel,
  NetworkPassPaymentIntakeOutcome,
  NetworkPassPaymentDeviationReason,
  NetworkPassC3PurchaseOrderTarget,
  NetworkPassPaymentIntakeEvidence,
  NetworkPassPaymentEvaluation,
} from './network-pass-payment-intake.contract.ts'
export {
  PayPalPlatformGateway,
  PolarPlatformGateway,
  VNPayPlatformGateway,
  buildPlanCycleKey,
} from './platform-gateways.ts'
export type {
  GatewayEnvironment,
  PlanCycleKey,
  PayPalPlatformConfig,
  PolarPlatformConfig,
  VNPayPlatformConfig,
} from './platform-gateways.ts'
