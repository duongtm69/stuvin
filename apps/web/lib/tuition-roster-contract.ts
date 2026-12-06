import { z } from "zod";
import { tuitionStatuses } from "@stuvin/finance/tuition-roster-types";

const money = z.string().regex(/^-?\d+\.\d{4}$/);
export const tuitionRosterSchema = z.object({
  viewerUserId: z.string().min(1),
  timezone: z
    .string()
    .min(1)
    .refine((value) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }),
  data: z.array(
    z.object({
      id: z.string(),
      enrollmentId: z.string(),
      enrollmentStatus: z.string(),
      invoiceId: z.string().nullable(),
      paymentPlanId: z.string().nullable(),
      customerProfileId: z.string(),
      studentName: z.string(),
      studentPhone: z.string().nullable(),
      className: z.string(),
      currency: z
        .string()
        .regex(/^[A-Z]{3}$/)
        .nullable(),
      billedAmount: money.nullable(),
      collectedAmount: money.nullable(),
      refundedAmount: money.nullable(),
      outstandingAmount: money.nullable(),
      nextBillingDate: z.string().datetime().nullable(),
      lastPaidAt: z.string().datetime().nullable(),
      status: z.enum(tuitionStatuses),
      reviewReasons: z.array(z.string()),
      canCollect: z.boolean(),
      canIssueInvoice: z.boolean(),
      canSendReceipt: z.boolean(),
    }),
  ),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  kpis: z.object({
    byCurrency: z.array(
      z.object({
        currency: z.string().regex(/^[A-Z]{3}$/),
        billedAmount: money,
        collectedAmount: money,
        refundedAmount: money,
        outstandingAmount: money,
        reconciledCount: z.number().int().nonnegative(),
        outstandingUnresolvedCount: z.number().int().nonnegative(),
      }),
    ),
    reviewCount: z.number().int().nonnegative(),
    unbilledCount: z.number().int().nonnegative(),
    coveredCount: z.number().int().nonnegative(),
    excludedFromMoneyTotals: z.number().int().nonnegative(),
  }),
});
export const tuitionQuoteSchema = z.object({
  enrollmentId: z.string().min(1),
  invoiceId: z.string().min(1),
  currency: z.string().regex(/^[A-Z]{3}$/),
  maximumAmount: money,
  quoteHash: z.string().regex(/^[a-f0-9]{64}$/),
  studentName: z.string(),
  className: z.string(),
  paymentPlanId: z.string().nullable(),
});
export const tuitionCommandSchema = z
  .object({
    invoiceId: z.string().min(1),
    amount: z.string().regex(/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/),
    currency: z.string().regex(/^[A-Z]{3}$/),
    paymentMethod: z.enum(["CASH", "BANK_TRANSFER_MANUAL"]),
    quoteHash: z.string().regex(/^[a-f0-9]{64}$/),
    commandKey: z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
    confirmed: z.literal(true),
  })
  .strict();
export const tuitionPaymentResultSchema = z.object({
  success: z.literal(true),
  paymentId: z.string().min(1),
  invoiceId: z.string().min(1),
  amount: money,
  currency: z.string().regex(/^[A-Z]{3}$/),
  replayed: z.boolean(),
});
/** Keep the database's exact Decimal digits; display never converts through a JS float. */
export function formatTuitionMoney(
  amount: string | null,
  currency: string | null,
  isEn: boolean,
) {
  if (amount === null || !currency)
    return isEn ? "Not established" : "Chưa xác định";
  if (!/^-?\d+(\.\d{1,4})?$/.test(amount))
    throw new Error("Invalid tuition amount");
  const [integer, fraction = ""] = amount.split(".");
  const digits = fraction.replace(/0+$/, "");
  return `${integer === "-0" ? "-" : ""}${BigInt(integer!).toLocaleString(isEn ? "en-US" : "vi-VN")}${digits ? `${isEn ? "." : ","}${digits}` : ""} ${currency}`;
}
