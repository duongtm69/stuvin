import type {
  PaymentPlanStatus,
  PaymentPlanFrequency,
  InstallmentStatus,
  TuitionLedgerEntryType,
} from "@stuvin/db";

export type {
  PaymentPlanStatus,
  PaymentPlanFrequency,
  InstallmentStatus,
  TuitionLedgerEntryType,
};

export interface CreatePaymentPlanInput {
  invoiceId: string;
  numberOfInstallments: number;
  frequency?: PaymentPlanFrequency | undefined;
  depositAmount?: number | string | undefined;
  planFeeAmount?: number | string | undefined;
  discountAmount?: number | string | undefined;
  gracePeriodDays?: number | undefined;
  firstDueDate?: string | Date | undefined;
  customPercentages?: number[] | undefined;
  titlePrefix?: string | undefined;
}

export interface AllocatePaymentInput {
  paymentId: string;
  amount: number | string;
  planId?: string | undefined;
  invoiceId?: string | undefined;
  targetInstallmentId?: string | undefined;
  idempotencyKeyPrefix?: string | undefined;
}

export interface AllocationResultItem {
  installmentId: string;
  installmentNumber: number;
  allocatedAmount: number;
  remainingAmount: number;
  status: InstallmentStatus;
}

export interface AllocationResult {
  success: boolean;
  totalAllocated: number;
  unallocatedAmount: number;
  totalAllocatedDecimal?: string;
  unallocatedAmountDecimal?: string;
  items: AllocationResultItem[];
  planStatus: PaymentPlanStatus;
  invoiceStatus?: string | undefined;
}

export interface ProcessPaymentPlanRefundInput {
  paymentId: string;
  refundAmount: number;
  reason?: string;
  idempotencyKey: string;
}

export interface DunningScanResult {
  upcomingCount: number;
  dueCount: number;
  overdueCount: number;
  eventsEmitted: number;
}
