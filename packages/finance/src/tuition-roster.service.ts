import { Prisma, prisma, type PrismaClient } from "@stuvin/db";
import type {
  TuitionRosterItem,
  TuitionRosterResult,
  TuitionStatus,
} from "./tuition-roster.types.ts";
import { getCurrencyDecimals } from "./money.ts";
import { projectMemberInvoiceCash } from "./member-invoice-cash.ts";
import { readTuitionRefundReturnProof } from "./tuition-refund-return-compensation.ts";
import { isBankApplicationPayment, readVerifiedBankApplicationPaymentIds } from "./bank-receipt-cash.ts";
import { readInvoiceBankReconciliations } from "./invoice-bank-reconciliation.ts";

async function readTuitionBankProof(tx: Prisma.TransactionClient, organizationId: string, invoices: InvoiceProof[], applyingReceiptId?: string) {
  const [verifiedPaymentIds, reconciliation, tuitionReturns] = await Promise.all([
    readVerifiedBankApplicationPaymentIds(tx, organizationId, invoices.flatMap(invoice => [
      ...invoice.payments, ...invoice.paymentAllocations.map(allocation => allocation.payment),
    ])),
    readInvoiceBankReconciliations(tx, organizationId, invoices, applyingReceiptId),
    readTuitionRefundReturnProof(tx, organizationId, invoices.map(invoice => invoice.id)),
  ]);
  return { verifiedPaymentIds, reconciliation, tuitionReturns };
}

const D = (value: Prisma.Decimal | string | number) =>
  new Prisma.Decimal(value);
const zero = () => D(0);
const cancelled = (status: string) => status.startsWith("CANCELLED");
const currencyValid = (value: string | null | undefined): value is string =>
  Boolean(value && /^[A-Z]{3}$/.test(value));

function proofInclude(organizationId: string) {
  const payment = {
    include: {
      refunds: { where: { organizationId }, include: { returns: { where: { organizationId } } } },
      allocations: { where: { organizationId } },
      invoice: { select: { organizationId: true, currency: true } },
    },
  } satisfies Prisma.PaymentDefaultArgs;
  return {
    payments: { where: { organizationId }, ...payment },
    paymentAllocations: { where: { organizationId }, include: { payment } },
    paymentPlan: {
      include: {
        installments: {
          where: { organizationId },
          orderBy: { installmentNumber: "asc" as const },
        },
      },
    },
    tuitionLedgerEntries: { where: { organizationId } },
  } satisfies Prisma.InvoiceInclude;
}
type InvoiceProof = Prisma.InvoiceGetPayload<{
  include: ReturnType<typeof proofInclude>;
}>;
const enrollmentInclude = {
  classSchedule: {
    select: {
      name: true,
      status: true,
      deletedAt: true,
      tuitionLedgerId: true,
    },
  },
  customerProfile: {
    select: {
      fullName: true,
      phone: true,
      status: true,
      archivedAt: true,
      deletedAt: true,
    },
  },
} satisfies Prisma.EnrollmentInclude;
type EnrollmentProof = Prisma.EnrollmentGetPayload<{
  include: typeof enrollmentInclude;
}>;
type CreditProof = Prisma.CreditLedgerEntryGetPayload<Record<string, never>>;

export async function loadTuitionProof(
  tx: Prisma.TransactionClient,
  organizationId: string,
  enrollmentId: string,
  applyingReceiptId?: string,
) {
  const enrollment = await tx.enrollment.findFirst({
    where: { id: enrollmentId, organizationId, deletedAt: null },
    include: enrollmentInclude,
  });
  if (!enrollment) return null;
  const [invoices, credits] = await Promise.all([
    tx.invoice.findMany({
      where: {
        organizationId,
        sourceType: "ENROLLMENT",
        OR: [
          { sourceId: enrollmentId },
          {
            sourceKey: {
              in: [
                `enrollment:${enrollmentId}:activation`,
                `enrollment:${enrollmentId}`,
              ],
            },
          },
        ],
      },
      include: proofInclude(organizationId),
    }),
    tx.creditLedgerEntry.findMany({
      where: {
        organizationId,
        sourceId: enrollmentId,
        sourceType: { in: ["CLASS_BOOKING", "BOOKING_CANCELLATION"] },
      },
    }),
  ]);
  const bank = await readTuitionBankProof(tx, organizationId, invoices, applyingReceiptId);
  return {
    enrollment,
    invoices,
    credits,
    item: projectTuition(enrollment, invoices, credits, new Date(), {
      verifiedPaymentIds: bank.verifiedPaymentIds,
      requiresReview: invoices.some(invoice => bank.reconciliation.get(invoice.id)?.requiresReview),
      tuitionReturns: bank.tuitionReturns,
    }),
  };
}

/** Projects financial facts without interpreting attendance as settlement. */
export function projectTuition(
  enrollment: EnrollmentProof,
  invoices: InvoiceProof[],
  credit: CreditProof[],
  now: Date,
  bankProof?: { verifiedPaymentIds: readonly string[]; requiresReview: boolean; tuitionReturns?: Awaited<ReturnType<typeof readTuitionRefundReturnProof>> },
): TuitionRosterItem {
  const result: TuitionRosterItem = {
    id: enrollment.id,
    enrollmentId: enrollment.id,
    enrollmentStatus: enrollment.status,
    invoiceId: null,
    paymentPlanId: null,
    customerProfileId: enrollment.customerProfileId,
    studentName: enrollment.customerProfile.fullName,
    studentPhone: enrollment.customerProfile.phone,
    className: enrollment.classSchedule.name,
    currency: null,
    billedAmount: null,
    collectedAmount: null,
    refundedAmount: null,
    outstandingAmount: null,
    nextBillingDate: null,
    lastPaidAt: null,
    status: "REVIEW_REQUIRED",
    reviewReasons: [],
    canCollect: false,
    canIssueInvoice: false,
    canSendReceipt: false,
  };
  const review = (reason: string) => {
    if (!result.reviewReasons.includes(reason))
      result.reviewReasons.push(reason);
  };
  if (bankProof?.requiresReview) review("BANK_RECONCILIATION_REQUIRED");
  const verifiedBankApplications = new Set(bankProof?.verifiedPaymentIds ?? []);
  if (invoices.length > 1) {
    review("MULTIPLE_ENROLLMENT_INVOICES");
    return result;
  }
  const invoice = invoices[0];
  if (!invoice) {
    if (cancelled(enrollment.status)) {
      result.status = "CANCELLED";
      return result;
    }
    const consumed = credit.filter((row) => row.type === "CREDIT_CONSUMED");
    const restored = credit.some((row) => row.type === "CREDIT_RESTORED");
    if (enrollment.entitlementId || consumed.length) {
      if (
        consumed.length === 1 &&
        consumed[0]!.amount < 0 &&
        consumed[0]!.entitlementId === enrollment.entitlementId &&
        !restored
      )
        result.status = "COVERED";
      else review("ENTITLEMENT_COVERAGE_REQUIRES_PROOF");
      return result;
    }
    const snapshot = enrollment.enrollmentFeeAmountSnapshot;
    if (
      !snapshot ||
      snapshot.lt(0) ||
      !currencyValid(enrollment.enrollmentFeeCurrencySnapshot)
    ) {
      review("PRICING_SNAPSHOT_MISSING");
      return result;
    }
    result.currency = enrollment.enrollmentFeeCurrencySnapshot;
    result.billedAmount = snapshot.toFixed(4);
    if (snapshot.decimalPlaces() > getCurrencyDecimals(result.currency)) {
      review("PRICING_CURRENCY_PRECISION_INVALID");
      return result;
    }
    if (snapshot.eq(0)) {
      result.status = "NO_CHARGE";
      result.collectedAmount = "0.0000";
      result.refundedAmount = "0.0000";
      result.outstandingAmount = "0.0000";
    } else {
      result.status = "UNBILLED";
      result.canIssueInvoice =
        enrollment.pricingSourceType === "CLASS_SCHEDULE" &&
        enrollment.pricingSourceId === enrollment.classScheduleId &&
        ["BOOKED", "ACTIVE", "ATTENDED", "NO_SHOW", "COMPLETED"].includes(
          enrollment.status,
        ) &&
        enrollment.classSchedule.deletedAt === null &&
        enrollment.classSchedule.status !== "CANCELLED" &&
        enrollment.classSchedule.tuitionLedgerId === null &&
        enrollment.customerProfile.status === "ACTIVE" &&
        enrollment.customerProfile.archivedAt === null &&
        enrollment.customerProfile.deletedAt === null;
    }
    return result;
  }
  result.invoiceId = invoice.id;
  if (invoice.sourceType !== "ENROLLMENT" || invoice.sourceId !== enrollment.id)
    review("INVOICE_ENROLLMENT_BINDING_CONFLICT");
  if (!currencyValid(invoice.currency) || invoice.amount.lt(0))
    review("INVOICE_PRICE_INVALID");
  else {
    result.currency = invoice.currency;
    result.billedAmount = invoice.amount.toFixed(4);
  }
  if (
    result.currency &&
    invoice.amount.decimalPlaces() > getCurrencyDecimals(result.currency)
  )
    review("INVOICE_PRICE_PRECISION_INVALID");
  if (
    enrollment.entitlementId ||
    credit.some((row) => row.type === "CREDIT_CONSUMED")
  )
    review("INVOICE_AND_ENTITLEMENT_OVERLAP");

  const tuitionReturns = bankProof?.tuitionReturns;
  const returnResolutions = tuitionReturns?.resolutions.filter(row => row.invoiceId === invoice.id) ?? [];
  const compensationFacts = tuitionReturns?.compensations.filter(row => row.invoiceId === invoice.id) ?? [];
  if (returnResolutions.some(row => row.status !== "COMPENSATED")) review("TUITION_REFUND_RETURN_UNRESOLVED");
  if (compensationFacts.some(row => !row.valid)) review("TUITION_REFUND_RETURN_COMPENSATION_INVALID");
  const canonicalCompensations = compensationFacts.filter(row => row.valid);
  const compensatedLedgerIds = new Set(canonicalCompensations.map(row => row.ledgerEntryId));
  const direct = new Map(
    invoice.payments.map((payment) => [payment.id, payment]),
  );
  const allPayments = new Map(direct);
  for (const allocation of invoice.paymentAllocations)
    allPayments.set(allocation.payment.id, allocation.payment);
  let collected = zero(),
    refunded = zero(),
    latest: Date | null = null;
  for (const payment of allPayments.values()) {
    if (isBankApplicationPayment(payment) && !verifiedBankApplications.has(payment.id)) {
      review("INVALID_BANK_APPLICATION");
      continue;
    }
    if (payment.organizationId !== invoice.organizationId) {
      review("PAYMENT_TENANT_CONFLICT");
      continue;
    }
    const allocations = payment.allocations.filter(
      (a) => a.invoiceId === invoice.id,
    );
    const allocated = allocations.reduce((sum, a) => sum.add(a.amount), zero());
    const totalAllocated = payment.allocations.reduce(
      (sum, a) => sum.add(a.amount),
      zero(),
    );
    if (
      payment.allocations.some((a) => a.amount.lte(0)) ||
      totalAllocated.gt(payment.amount.abs())
    )
      review("PAYMENT_OVERALLOCATED");
    const isDirect = direct.has(payment.id);
    if (
      !isDirect &&
      (payment.invoice?.organizationId !== invoice.organizationId ||
        payment.invoice.currency !== invoice.currency)
    )
      review("ALLOCATION_CURRENCY_UNPROVEN");
    if (isDirect && payment.allocations.some((a) => a.invoiceId !== invoice.id))
      review("PAYMENT_ALLOCATED_TO_OTHER_INVOICE");
    const amount = isDirect ? payment.amount : allocated;
    if (
      result.currency &&
      amount.decimalPlaces() > getCurrencyDecimals(result.currency)
    )
      review("PAYMENT_CURRENCY_PRECISION_INVALID");
    if (amount.lt(0)) {
      refunded = refunded.add(amount.abs());
      continue;
    }
    if (amount.eq(0)) continue;
    collected = collected.add(amount);
    if (!latest || payment.receivedAt > latest) latest = payment.receivedAt;
    const succeeded = payment.refunds.filter((r) => r.status === "SUCCEEDED");
    if (
      payment.refunds.some(
        (r) => r.status === "REQUESTED" || r.status === "PROCESSING",
      )
    )
      review("REFUND_IN_PROGRESS");
    for (const refund of succeeded) {
      if (refund.currency !== invoice.currency || refund.amount.lte(0))
        review("REFUND_CURRENCY_OR_AMOUNT_CONFLICT");
      if (!isDirect) {
        review("SHARED_PAYMENT_REFUND_REQUIRES_ALLOCATION");
        continue;
      }
      const negativeFacts = invoice.payments.filter(
        (p) =>
          p.amount.lt(0) &&
          p.metadata &&
          typeof p.metadata === "object" &&
          !Array.isArray(p.metadata) &&
          p.metadata.refundOf === payment.id,
      );
      if (negativeFacts.length) {
        if (
          !negativeFacts
            .reduce((sum, p) => sum.add(p.amount.abs()), zero())
            .eq(succeeded.reduce((sum, r) => sum.add(r.amount), zero()))
        )
          review("REFUND_PROOF_CONFLICT");
      } else refunded = refunded.add(refund.amount);
    }
    if (
      payment.status === "REFUNDED" &&
      !succeeded.length &&
      !invoice.payments.some(
        (p) =>
          p.amount.lt(0) &&
          p.metadata &&
          typeof p.metadata === "object" &&
          !Array.isArray(p.metadata) &&
          p.metadata.refundOf === payment.id,
      )
    )
      review("REFUND_PAYMENT_PROOF_MISSING");
  }
  const refundReturns = invoice.payments.flatMap(payment => payment.refunds.flatMap(refund => refund.returns));
  if (refundReturns.length) {
    const cash = projectMemberInvoiceCash({ organizationId: invoice.organizationId, invoiceId: invoice.id, currency: invoice.currency,
      payments: invoice.payments, refunds: invoice.payments.flatMap(payment => payment.refunds), refundReturns,
      ...(bankProof ? { verifiedBankApplicationPaymentIds: bankProof.verifiedPaymentIds } : {}) });
    if (cash.requiresReview) review("REFUND_RETURN_PROOF_CONFLICT");
    if (allPayments.size !== direct.size || invoice.payments.some(payment => payment.allocations.some(allocation => allocation.invoiceId !== invoice.id)))
      review("SHARED_PAYMENT_REFUND_REQUIRES_ALLOCATION");
    collected = cash.captured; refunded = cash.refunded;
    if (invoice.status === "REFUNDED") review("REFUND_RETURN_COMMERCIAL_REVIEW_REQUIRED");
  }
  if (refunded.gt(collected)) review("REFUND_EXCEEDS_COLLECTION");
  result.collectedAmount = collected.toFixed(4);
  result.refundedAmount = refunded.toFixed(4);
  result.lastPaidAt = latest?.toISOString() ?? null;

  // Invoice amount already contains its own commercial discount. Ledger entries
  // mirroring that issuance/payment must not be added again to the invoice price.
  if (
    invoice.tuitionLedgerEntries.some(
      (row) =>
        !["DEBIT_INVOICE", "CREDIT_PAYMENT", "DEBIT_REFUND"].includes(row.type) && !compensatedLedgerIds.has(row.id),
    )
  )
    review("LEDGER_ADJUSTMENT_REQUIRES_RECONCILIATION");
  const plan = invoice.paymentPlan;
  let expected = invoice.amount,
    nextDue = invoice.dueAt;
  if (plan) {
    result.paymentPlanId = plan.id;
    if (
      plan.organizationId !== invoice.organizationId ||
      plan.deletedAt ||
      !["ACTIVE", "COMPLETED"].includes(plan.status)
    )
      review("PAYMENT_PLAN_NOT_ACTIVE");
    expected = plan.totalAmount
      .minus(plan.discountAmount)
      .add(plan.planFeeAmount);
    if (
      !plan.totalAmount.eq(invoice.amount) ||
      expected.lt(0) ||
      plan.depositAmount.lt(0)
    )
      review("PAYMENT_PLAN_PRICE_CONFLICT");
    const installments = plan.installments;
    if (
      result.currency &&
      (expected.decimalPlaces() > getCurrencyDecimals(result.currency) ||
        installments.some(
          (i) =>
            i.amount.decimalPlaces() > getCurrencyDecimals(result.currency!) ||
            i.remainingAmount.decimalPlaces() >
              getCurrencyDecimals(result.currency!),
        ))
    )
      review("PAYMENT_PLAN_CURRENCY_PRECISION_INVALID");
    if (!installments.length) review("PAYMENT_PLAN_SCHEDULE_MISSING");
    if (
      installments.some(
        (i) => ["WAIVED", "CANCELLED"].includes(i.status) || i.lateFee.gt(0),
      )
    )
      review("INSTALLMENT_ADJUSTMENT_REQUIRES_RECONCILIATION");
    if (
      !installments
        .reduce((sum, i) => sum.add(i.amount), zero())
        .add(plan.depositAmount)
        .eq(expected)
    )
      review("PAYMENT_PLAN_SCHEDULE_TOTAL_CONFLICT");
    const totalRemaining = installments.reduce(
      (sum, i) => sum.add(i.remainingAmount),
      zero(),
    );
    for (const installment of installments) {
      if (
        installment.amount.lt(0) ||
        installment.remainingAmount.lt(0) ||
        installment.remainingAmount.gt(
          installment.amount.add(installment.lateFee),
        )
      )
        review("INSTALLMENT_BALANCE_INVALID");
      const applied = invoice.paymentAllocations
        .filter((a) => a.installmentId === installment.id)
        .reduce((sum, a) => sum.add(a.amount), zero());
      const reversed = invoice.tuitionLedgerEntries
        .filter(
          (e) =>
            e.installmentId === installment.id && e.type === "DEBIT_REFUND",
        )
        .reduce((sum, e) => sum.add(e.amount.abs()), zero())
        .minus(canonicalCompensations.filter(row => row.installmentId === installment.id).reduce((sum, row) => sum.add(row.amount), zero()));
      if (
        !installment.remainingAmount.eq(
          installment.amount
            .add(installment.lateFee)
            .minus(applied)
            .add(reversed),
        )
      )
        review("INSTALLMENT_ALLOCATION_BALANCE_CONFLICT");
    }
    const net = collected.minus(refunded);
    // An unallocated deposit is distinguishable from unapplied installment cash
    // only when the complete schedule and payment facts balance exactly.
    const depositUnpaid = Prisma.Decimal.max(
      0,
      expected.minus(net).minus(totalRemaining),
    );
    if (
      depositUnpaid.gt(plan.depositAmount) ||
      !totalRemaining.add(depositUnpaid).eq(expected.minus(net))
    )
      review("PAYMENT_PLAN_CASH_ALLOCATION_CONFLICT");
    const due = installments
      .filter(
        (i) =>
          i.remainingAmount.gt(0) &&
          !["WAIVED", "CANCELLED"].includes(i.status),
      )
      .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
    nextDue = due[0]?.dueAt ?? null;
    if (depositUnpaid.gt(0)) review("DEPOSIT_DUE_DATE_UNPROVEN");
  }
  result.billedAmount = expected.toFixed(4);
  const outstanding = expected.minus(collected.minus(refunded));
  if (outstanding.lt(0)) review("PAYMENT_EXCEEDS_BILLED_AMOUNT");
  if (invoice.status === "PAID" && !outstanding.eq(0))
    review("PAID_INVOICE_WITH_UNSETTLED_BALANCE");
  if (invoice.status === "PENDING" && expected.gt(0) && outstanding.eq(0))
    review("SETTLEMENT_STATUS_CONFLICT");
  result.nextBillingDate = nextDue?.toISOString() ?? null;
  if (result.reviewReasons.length) return result;

  result.outstandingAmount = outstanding.toFixed(4);
  if (invoice.status === "CANCELLED") {
    result.status = "CANCELLED";
    result.outstandingAmount = null;
  } else if (invoice.status === "REFUNDED") {
    if (refunded.eq(0)) {
      review("REFUND_PAYMENT_PROOF_MISSING");
      return result;
    }
    result.status = "REFUNDED";
    // A refund proves cash movement, not reinstatement or forgiveness of a receivable.
    result.outstandingAmount = null;
  } else if (expected.eq(0)) result.status = "NO_CHARGE";
  else if (outstanding.eq(0)) result.status = "PAID";
  else if (nextDue && nextDue < now) result.status = "OVERDUE";
  else if (collected.gt(refunded)) result.status = "PARTIALLY_PAID";
  else result.status = "PENDING";
  result.canCollect =
    !cancelled(enrollment.status) &&
    ["PENDING", "PARTIALLY_PAID", "OVERDUE"].includes(result.status);
  result.canSendReceipt =
    ["PENDING", "PAID"].includes(invoice.status) &&
    invoice.payments.some(
      (p) =>
        p.amount.gt(0) &&
        p.status === "COMPLETED" &&
        !p.refunds.some((refund) => refund.status !== "FAILED"),
    );
  return result;
}

export interface TuitionRosterQuery {
  search: string;
  status?: TuitionStatus | undefined;
  page: number;
  pageSize: number;
}

export class TuitionRosterService {
  constructor(private readonly db: PrismaClient = prisma) {}

  async list(
    organizationId: string,
    query: TuitionRosterQuery,
  ): Promise<TuitionRosterResult> {
    if (!organizationId) throw new Error("Tenant context required");
    return this.db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${organizationId}, true)`;
        const studio = await tx.organization.findUniqueOrThrow({
          where: { id: organizationId },
          select: { timezone: true },
        });
        const result: TuitionRosterResult = {
          timezone: studio.timezone,
          data: [],
          page: query.page,
          pageSize: query.pageSize,
          total: 0,
          kpis: {
            byCurrency: [],
            reviewCount: 0,
            unbilledCount: 0,
            coveredCount: 0,
            excludedFromMoneyTotals: 0,
          },
        };
        const totals = new Map<
          string,
          {
            billed: Prisma.Decimal;
            collected: Prisma.Decimal;
            refunded: Prisma.Decimal;
            outstanding: Prisma.Decimal;
            count: number;
            unresolved: number;
          }
        >();
        let after: string | undefined;
        const now = new Date();
        // A complete filtered scan supplies totals; each batch bounds server memory.
        // The page limit is applied after financial status, never before KPI aggregation.
        while (true) {
          const enrollments = await tx.enrollment.findMany({
            where: {
              organizationId,
              deletedAt: null,
              ...(after ? { id: { gt: after } } : {}),
              ...(query.search
                ? {
                    OR: [
                      {
                        customerProfile: {
                          fullName: {
                            contains: query.search,
                            mode: "insensitive" as const,
                          },
                        },
                      },
                      {
                        customerProfile: { phone: { contains: query.search } },
                      },
                      {
                        classSchedule: {
                          name: {
                            contains: query.search,
                            mode: "insensitive" as const,
                          },
                        },
                      },
                    ],
                  }
                : {}),
            },
            include: enrollmentInclude,
            orderBy: { id: "asc" },
            take: 200,
          });
          if (!enrollments.length) break;
          const ids = enrollments.map((e) => e.id);
          const [invoices, credits] = await Promise.all([
            tx.invoice.findMany({
              where: {
                organizationId,
                sourceType: "ENROLLMENT",
                OR: [
                  { sourceId: { in: ids } },
                  {
                    sourceKey: {
                      in: ids.flatMap((id) => [
                        `enrollment:${id}:activation`,
                        `enrollment:${id}`,
                      ]),
                    },
                  },
                ],
              },
              include: proofInclude(organizationId),
            }),
            tx.creditLedgerEntry.findMany({
              where: {
                organizationId,
                sourceType: { in: ["CLASS_BOOKING", "BOOKING_CANCELLATION"] },
                sourceId: { in: ids },
              },
            }),
          ]);
          const bank = await readTuitionBankProof(tx, organizationId, invoices);
          for (const enrollment of enrollments) {
            const relatedInvoices = invoices.filter(
              invoice => invoice.sourceId === enrollment.id || invoice.sourceKey === `enrollment:${enrollment.id}:activation` || invoice.sourceKey === `enrollment:${enrollment.id}`,
            );
            const item = projectTuition(
              enrollment,
              relatedInvoices,
              credits.filter((c) => c.sourceId === enrollment.id),
              now,
              { verifiedPaymentIds: bank.verifiedPaymentIds, requiresReview: relatedInvoices.some(invoice => bank.reconciliation.get(invoice.id)?.requiresReview), tuitionReturns: bank.tuitionReturns },
            );
            if (query.status && item.status !== query.status) continue;
            const index = result.total++;
            if (
              index >= (query.page - 1) * query.pageSize &&
              result.data.length < query.pageSize
            )
              result.data.push(item);
            if (item.status === "REVIEW_REQUIRED") result.kpis.reviewCount++;
            if (item.status === "UNBILLED") result.kpis.unbilledCount++;
            if (item.status === "COVERED") result.kpis.coveredCount++;
            if (
              !item.currency ||
              item.status === "REVIEW_REQUIRED" ||
              item.status === "UNBILLED" ||
              item.collectedAmount === null ||
              item.refundedAmount === null
            ) {
              result.kpis.excludedFromMoneyTotals++;
              continue;
            }
            const total = totals.get(item.currency) ?? {
              billed: zero(),
              collected: zero(),
              refunded: zero(),
              outstanding: zero(),
              count: 0,
              unresolved: 0,
            };
            total.billed = total.billed.add(item.billedAmount!);
            total.collected = total.collected.add(item.collectedAmount!);
            total.refunded = total.refunded.add(item.refundedAmount!);
            if (item.outstandingAmount === null) total.unresolved++;
            else
              total.outstanding = total.outstanding.add(item.outstandingAmount);
            total.count++;
            totals.set(item.currency, total);
          }
          after = enrollments.at(-1)!.id;
          if (enrollments.length < 200) break;
        }
        result.kpis.byCurrency = [...totals]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([currency, t]) => ({
            currency,
            billedAmount: t.billed.toFixed(4),
            collectedAmount: t.collected.toFixed(4),
            refundedAmount: t.refunded.toFixed(4),
            outstandingAmount: t.outstanding.toFixed(4),
            reconciledCount: t.count,
            outstandingUnresolvedCount: t.unresolved,
          }));
        return result;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        maxWait: 15000,
        timeout: 45000,
      },
    );
  }
}
