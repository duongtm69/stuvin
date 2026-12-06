/**
 * finance.types.ts — Type definitions for the Finance domain
 *
 * No business logic here. Only types and interfaces.
 */

import type {
  Invoice as PrismaInvoice,
  Payment as PrismaPayment,
  PaymentTransaction as PrismaPaymentTransaction,
  PaymentProviderAccount as PrismaPaymentProviderAccount,
  InvoiceStatus,
  InvoiceSourceType,
  PaymentProvider,
  PaymentStatus,
  PaymentTransactionOutcome,
} from '@stuvin/db'

// ----------------------------------------------------------------
// Context
// ----------------------------------------------------------------
export interface TenantContext {
  organizationId: string
  userId: string
  role: string
  permissions: string[]
}

// ----------------------------------------------------------------
// Re-export Prisma types
// ----------------------------------------------------------------
export type Invoice = PrismaInvoice
export interface InvoiceDTO extends Invoice {
  displayStatus?: InvoiceStatus | 'FAILED' | 'OVERDUE'
  studentName?: string
  studentPhone?: string | null
}
export type Payment = PrismaPayment
export type PaymentTransaction = PrismaPaymentTransaction
export type PaymentProviderAccount = PrismaPaymentProviderAccount
export type { InvoiceStatus, InvoiceSourceType, PaymentProvider, PaymentStatus, PaymentTransactionOutcome }

// ----------------------------------------------------------------
// PaymentProvider adapter interface
// ----------------------------------------------------------------

export interface VerifiedPayment {
  externalTransactionId: string
  direction?: 'in' | 'out'       // Present for bank-transfer providers
  amount: number                 // in smallest unit (VND = đồng, no decimals in practice)
  currency: string               // explicit provider currency (e.g. 'VND')
  paymentCode: string | null     // extracted from transfer content ("STV...") or null
  providerReferenceCode: string  // raw transfer content field (for audit)
  receivedAt: Date
  rawPayload: unknown            // stored in Payment.metadata for audit
}

export interface PaymentProviderAdapter {
  readonly providerName: PaymentProvider
  /**
   * Verify webhook authenticity and parse payload.
   * Throw WebhookSecurityError if signature invalid or timestamp out of range.
   * Never throws for business logic failures (wrong amount, unknown paymentCode).
   */
  verifyAndParse(
    rawBody: Buffer,
    headers: Record<string, string>,
    encryptedSecret: string,
    encryptionKey: Buffer,
    accountId: string,
    organizationId: string,
  ): VerifiedPayment
}

// ----------------------------------------------------------------
// Service input types
// ----------------------------------------------------------------

export interface CreateInvoiceInput {
  organizationId: string
  studentId?: string
  customerProfileId?: string
  sourceType: InvoiceSourceType
  sourceId: string
  sourceKey: string
  amount: string         // Decimal string from pricing snapshot
  currency: string
  description: string
  pricingSourceType: string
  pricingSourceId: string
  dueAt?: Date
}

export interface ConfirmManualPaymentInput {
  invoiceId: string
  note?: string
}

export interface ProcessRefundInput {
  paymentId: string
  reason: string
}

// ----------------------------------------------------------------
// Errors
// ----------------------------------------------------------------

export class WebhookSecurityError extends Error {
  readonly code: 'INVALID_SIGNATURE' | 'TIMESTAMP_OUT_OF_RANGE' | 'MISSING_HEADER'
  constructor(
    message: string,
    code: WebhookSecurityError['code'] = 'INVALID_SIGNATURE',
  ) {
    super(message)
    this.name = 'WebhookSecurityError'
    this.code = code
  }
}

export class InvoiceNotFoundError extends Error {
  constructor(identifier: string) {
    super(`Invoice not found: ${identifier}`)
    this.name = 'InvoiceNotFoundError'
  }
}

export class PaymentNotFoundError extends Error {
  constructor(id: string) {
    super(`Payment not found: ${id}`)
    this.name = 'PaymentNotFoundError'
  }
}

// ----------------------------------------------------------------
// Safe view types (no secrets) — used in admin API responses
// ----------------------------------------------------------------

export interface ProviderAccountSafeView {
  id: string
  organizationId: string
  provider: PaymentProvider
  bankAccount: string | null
  bankCode: string | null
  isActive: boolean
  hasSecret: boolean
  createdAt: Date
  updatedAt: Date
}

export interface ListInvoicesInput {
  status?: InvoiceStatus | 'FAILED' | 'OVERDUE'
  search?: string
  studentId?: string
  customerProfileId?: string
  page?: number
  pageSize?: number
}

export interface PaginatedResult<T> {
  items: T[]
  total: number
}

export interface CreateProviderAccountInput {
  provider: 'SEPAY' | 'MANUAL'
  bankAccount?: string
  bankCode?: string
  webhookSecret?: string   // plaintext — will be encrypted by service
}

/** A cash settlement must exactly match a positive invoice balance. */
export class PaymentAmountMismatchError extends Error {
  readonly code = 'PAYMENT_AMOUNT_MISMATCH'
  readonly statusCode = 409
  constructor() {
    super('A positive payment matching the invoice amount and currency is required')
    this.name = 'PaymentAmountMismatchError'
  }
}
