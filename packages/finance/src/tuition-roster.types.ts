export const tuitionStatuses = [
  "PAID",
  "PARTIALLY_PAID",
  "PENDING",
  "OVERDUE",
  "UNBILLED",
  "NO_CHARGE",
  "COVERED",
  "CANCELLED",
  "REFUNDED",
  "REVIEW_REQUIRED",
] as const;
export type TuitionStatus = (typeof tuitionStatuses)[number];

export interface TuitionRosterItem {
  id: string;
  enrollmentId: string;
  enrollmentStatus: string;
  invoiceId: string | null;
  paymentPlanId: string | null;
  customerProfileId: string;
  studentName: string;
  studentPhone: string | null;
  className: string;
  currency: string | null;
  billedAmount: string | null;
  collectedAmount: string | null;
  refundedAmount: string | null;
  outstandingAmount: string | null;
  nextBillingDate: string | null;
  lastPaidAt: string | null;
  status: TuitionStatus;
  reviewReasons: string[];
  canCollect: boolean;
  canIssueInvoice: boolean;
  canSendReceipt: boolean;
}

export interface TuitionCurrencyTotals {
  currency: string;
  billedAmount: string;
  collectedAmount: string;
  refundedAmount: string;
  outstandingAmount: string;
  reconciledCount: number;
  outstandingUnresolvedCount: number;
}
export interface TuitionRosterResult {
  timezone: string;
  data: TuitionRosterItem[];
  page: number;
  pageSize: number;
  total: number;
  kpis: {
    byCurrency: TuitionCurrencyTotals[];
    reviewCount: number;
    unbilledCount: number;
    coveredCount: number;
    excludedFromMoneyTotals: number;
  };
}
