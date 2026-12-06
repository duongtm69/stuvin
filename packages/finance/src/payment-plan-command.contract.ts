import { z } from 'zod'

const id = z.string().min(1).max(200)
const money = z.union([z.string().regex(/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/), z.number().finite().nonnegative()])
const command = { commandKey: z.string().regex(/^[A-Za-z0-9_-]{16,100}$/), confirmed: z.literal(true) }
export const paymentPlanListQuery = z.object({
  status: z.enum(['ALL','DRAFT','ACTIVE','COMPLETED','DEFAULTED','CANCELLED']).default('ALL'),
  search: z.string().trim().max(100).default(''),
  overdueOnly: z.enum(['true','false']).default('false').transform(value => value === 'true'),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict()
export const paymentPlanOptionsQuery = z.object({ search: z.string().trim().max(100).default('') }).strict()
export const paymentPlanCreateCommand = z.object({
  ...command, invoiceId: id, quoteHash: z.string().regex(/^[a-f0-9]{64}$/),
  numberOfInstallments: z.number().int().min(1).max(36),
  frequency: z.enum(['WEEKLY','BIWEEKLY','MONTHLY','CUSTOM']).default('MONTHLY'),
  depositAmount: money.default('0'), planFeeAmount: money.default('0'), discountAmount: money.default('0'),
  gracePeriodDays: z.number().int().min(0).max(365).default(3),
  firstDueDate: z.string().datetime({ offset: true }).optional(),
  customPercentages: z.array(z.number().finite().min(0).max(100)).min(1).max(36).optional(),
  titlePrefix: z.string().trim().max(80).default(''),
}).strict()
export const paymentPlanActionCommand = z.object({
  ...command, version: z.number().int().min(1).max(2147483646), reason: z.string().trim().max(1000).optional(),
}).strict()
export const paymentPlanAllocateCommand = z.object({
  ...command, version: z.number().int().min(1).max(2147483646), paymentId: id, amount: money,
  currency: z.string().regex(/^[A-Z]{3}$/), targetInstallmentId: id.optional(),
}).strict()
export type PaymentPlanCreateCommand = z.input<typeof paymentPlanCreateCommand>
export type PaymentPlanActionCommand = z.infer<typeof paymentPlanActionCommand>
export type PaymentPlanAllocateCommand = z.infer<typeof paymentPlanAllocateCommand>
export interface PaymentPlanCommandResult {
  id: string; invoiceId: string; operation: 'CREATE' | 'ACTIVATE' | 'CANCEL' | 'ALLOCATE'; status: string; version: number;
  commandId: string; commandKey: string; replayed: boolean;
  paymentId?: string; allocatedAmount?: string; currency?: string;
}
export interface PaymentPlanView {
  id: string; invoiceId: string; version: number; status: string; currency: string; frequency: string; createdAt: string;
  totalAmount: string; depositAmount: string; planFeeAmount: string; discountAmount: string;
  collectedAmount: string | null; outstandingAmount: string | null; requiresReview: boolean;
  customerProfile: { id: string; fullName: string; phone: string | null; email: string | null } | null;
  invoice: { id: string; description: string; amount: string; currency: string; status: string };
  installments: Array<{ id: string; installmentNumber: number; title: string | null; amount: string; remainingAmount: string;
    dueAt: string; paidAt: string | null; status: string; version: number }>;
}
export interface PaymentPlanOptions {
  organizationId: string; viewerUserId: string; timezone: string; hasMore: boolean;
  data: Array<{ id: string; description: string; amount: string; currency: string; customerName: string; quoteHash: string }>;
}
export interface PaymentPlanList {
  organizationId: string; viewerUserId: string; timezone: string; data: PaymentPlanView[]; total: number; page: number; limit: number; totalPages: number;
}
export interface PaymentPlanFunding {
  organizationId: string; viewerUserId: string; planId: string; version: number; currency: string; maximumAmount: string;
  data: Array<{ id: string; provider: string; receivedAt: string; availableAmount: string }>;
}
