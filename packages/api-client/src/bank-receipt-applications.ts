/** Commands require expected studio/user scope headers. Money stays in decimal strings throughout the protocol. */
export interface BankApplicationInput {
  invoiceId: string; customerProfileId: string; amount: string; currency: 'VND'; quoteHash: string; commandKey: string;
  confirmed: true; confirmedOwner: true; note: string
}
export interface BankApplicationCancellationInput extends BankApplicationInput { cancelled: true; cancellationReason: string }
export interface BankApplicationResult {
  applicationId: string; receiptId: string; invoiceId: string; paymentId: string; customerProfileId: string; currency: 'VND';
  amount: string; invoiceBalanceAfter: string; receiptBalanceAfter: string; invoiceStatus: 'PENDING' | 'PAID';
  appliedAt: string; recordedAt: string; replayed: boolean
}
export interface BankApplicationCancellationResult { id: string; receiptId: string; commandKey: string; recordedAt: string; replayed: boolean }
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
