import { z } from 'zod'

export const bankApplicationId = z.string().regex(/^[A-Za-z0-9_-]{1,160}$/)
export const bankApplicationCommandKey = z.string().regex(/^[A-Za-z0-9_-]{16,100}$/)
const amount = z.string().regex(/^[1-9]\d{0,14}(?:\.0{1,4})?$/)
const balance = z.string().regex(/^(?:0|[1-9]\d{0,14})\.0000$/)
export const bankApplicationOptionsQuery = z.object({ search: z.string().trim().max(100).default('') }).strict()
export const bankApplicationQuoteQuery = z.object({ invoiceId: bankApplicationId }).strict()
export const bankApplicationInput = z.object({
  invoiceId: bankApplicationId, customerProfileId: bankApplicationId, amount, currency: z.literal('VND'),
  quoteHash: z.string().regex(/^[a-f0-9]{64}$/), commandKey: bankApplicationCommandKey,
  confirmed: z.literal(true), confirmedOwner: z.literal(true), note: z.string().trim().min(5).max(1000),
}).strict()
export const bankApplicationCancellationInput = bankApplicationInput.extend({
  cancelled: z.literal(true), cancellationReason: z.string().trim().min(5).max(1000),
}).strict()
export const bankApplicationStoredResult = z.object({
  applicationId: bankApplicationId, receiptId: bankApplicationId, invoiceId: bankApplicationId, paymentId: bankApplicationId,
  customerProfileId: bankApplicationId, currency: z.literal('VND'), amount: balance,
  invoiceBalanceAfter: balance, receiptBalanceAfter: balance, invoiceStatus: z.enum(['PENDING','PAID']), appliedAt: z.string().datetime(),
}).strict()
export type BankApplicationInput = z.infer<typeof bankApplicationInput>
export type BankApplicationResult = z.infer<typeof bankApplicationStoredResult> & { recordedAt: string; replayed: boolean }
export interface BankApplicationCancellationResult {
  id: string; receiptId: string; commandKey: string; recordedAt: string; replayed: boolean
}
export type BankApplicationStatus = { state: 'NOT_COMMITTED' } | { state: 'COMMITTED'; data: BankApplicationResult }
  | { state: 'CANCELLED'; data: BankApplicationCancellationResult }
export interface BankApplicationReceipt {
  id: string; externalTransactionId: string; currency: 'VND'; amount: string; appliedAmount: string; availableAmount: string;
  receivedAt: string; recordedAt: string; applicationCount: number; customerProfileId: string | null; customerName: string | null
}
export interface BankApplicationInvoiceOption {
  invoiceId: string; description: string; paymentCode: string; currency: 'VND'; invoiceAmount: string; outstandingAmount: string;
  maximumAmount: string; customerProfile: { id: string; fullName: string; phone: string | null; email: string | null }; quoteHash: string
}
export interface BankApplicationOptions {
  organizationId: string; viewerUserId: string; timezone: string; receipt: BankApplicationReceipt;
  data: BankApplicationInvoiceOption[]; hasMore: boolean; historyHasMore: boolean;
  history: Array<{ id: string; invoiceId: string; description: string; amount: string; currency: string; invoiceBalanceAfter: string;
    receiptBalanceAfter: string; actorName: string | null; note: string; recordedAt: string }>
}
export type BankApplicationQuote = BankApplicationInvoiceOption & { organizationId: string; viewerUserId: string; receipt: BankApplicationReceipt }
