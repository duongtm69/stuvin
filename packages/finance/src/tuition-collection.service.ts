import { createHash } from "node:crypto";
import { Prisma, prisma, type PrismaClient } from "@stuvin/db";
import { loadTuitionProof } from "./tuition-roster.service.ts";
import { getCurrencyDecimals } from "./money.ts";
import { applyInvoiceInstallmentPayment, lockInvoiceInstallmentPlan, validateInvoiceInstallmentPlan, InvoiceInstallmentAllocationError } from "./invoice-installment-allocation.ts";

export class TuitionCollectionError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
export interface TuitionCollectionInput {
  invoiceId: string;
  amount: string;
  currency: string;
  paymentMethod: "CASH" | "BANK_TRANSFER_MANUAL";
  quoteHash: string;
  commandKey: string;
  confirmed: true;
}
function canonical(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Prisma.Decimal.isDecimal(value)) return value.toString();
  if (Array.isArray(value))
    return value
      .map(canonical)
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, canonical(v)]),
    );
  return value;
}
const digest = (value: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
function assertCollectible(
  proof: Awaited<ReturnType<typeof loadTuitionProof>>,
) {
  if (!proof)
    throw new TuitionCollectionError(
      "ENROLLMENT_NOT_FOUND",
      404,
      "Không tìm thấy đăng ký lớp.",
    );
  if (
    !proof.item.canCollect ||
    !proof.item.invoiceId ||
    !proof.item.currency ||
    !proof.item.outstandingAmount ||
    !["BOOKED", "ACTIVE", "ATTENDED", "NO_SHOW", "COMPLETED"].includes(
      proof.enrollment.status,
    )
  )
    throw new TuitionCollectionError(
      "TUITION_COLLECTION_REVIEW_REQUIRED",
      409,
      "Chưa có công nợ hợp lệ để thu. Vui lòng kiểm tra hóa đơn và chứng từ.",
    );
  return proof;
}
function quoteOf(
  proof: NonNullable<Awaited<ReturnType<typeof loadTuitionProof>>>,
) {
  const { item } = proof;
  return {
    enrollmentId: item.enrollmentId,
    invoiceId: item.invoiceId!,
    currency: item.currency!,
    maximumAmount: item.outstandingAmount!,
    quoteHash: digest(proof),
    studentName: item.studentName,
    className: item.className,
    paymentPlanId: item.paymentPlanId,
  };
}

/** Manual cash/bank acknowledgement records actual money and never changes attendance. */
export class TuitionCollectionService {
  constructor(private readonly db: PrismaClient | Prisma.TransactionClient = prisma) {}

  private transaction<T>(run: (tx: Prisma.TransactionClient) => Promise<T>, options?: { isolationLevel?: Prisma.TransactionIsolationLevel; maxWait?: number; timeout?: number }): Promise<T> {
    return '$transaction' in this.db ? this.db.$transaction(run, options) : run(this.db);
  }

  async quote(organizationId: string, enrollmentId: string, applyingReceiptId?: string) {
    return this.transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${organizationId}, true)`;
        return quoteOf(
          assertCollectible(
            await loadTuitionProof(tx, organizationId, enrollmentId, applyingReceiptId),
          ),
        );
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        maxWait: 15000,
        timeout: 45000,
      },
    );
  }

  async collect(
    organizationId: string,
    actorId: string,
    enrollmentId: string,
    input: TuitionCollectionInput,
    receipt?: { externalTransactionId: string; intentHash: string; note?: string | undefined },
  ) {
    if (!organizationId || !actorId)
      throw new Error("Tenant authority required");
    const amount = new Prisma.Decimal(input.amount);
    if (
      !amount.isFinite() ||
      amount.lte(0) ||
      amount.decimalPlaces() > getCurrencyDecimals(input.currency) ||
      !/^[A-Z]{3}$/.test(input.currency) ||
      !input.confirmed ||
      !["CASH", "BANK_TRANSFER_MANUAL"].includes(input.paymentMethod)
    )
      throw new TuitionCollectionError(
        "TUITION_PAYMENT_INPUT_INVALID",
        400,
        "Số tiền, tiền tệ hoặc phương thức thu không hợp lệ.",
      );
    const externalTransactionId = receipt?.externalTransactionId ?? `tuition:${digest([organizationId, input.commandKey])}`;
    const intentHash = receipt?.intentHash ?? digest([
      organizationId,
      actorId,
      enrollmentId,
      input.invoiceId,
      amount.toFixed(4),
      input.currency,
      input.paymentMethod,
      input.quoteHash,
    ]);
    return this.transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${organizationId}, true)`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${externalTransactionId},0))`;
        // Both manual methods share one durable command identity.
        const anyExisting = await tx.payment.findFirst({
          where: { organizationId, externalTransactionId },
        });
        if (anyExisting) {
          const metadata = anyExisting.metadata;
          if (
            !metadata ||
            typeof metadata !== "object" ||
            Array.isArray(metadata) ||
            metadata.intentHash !== intentHash
          )
            throw new TuitionCollectionError(
              "TUITION_PAYMENT_COMMAND_CONFLICT",
              409,
              "Mã giao dịch đã được dùng với thông tin khác.",
            );
          return {
            success: true as const,
            paymentId: anyExisting.id,
            invoiceId: anyExisting.invoiceId!,
            amount: anyExisting.amount.toFixed(4),
            currency: input.currency,
            replayed: true,
          };
        }
        // Invoice precedes enrollment, matching the Finance settlement lock order.
        const locked = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM invoices WHERE id=${input.invoiceId} AND "organizationId"=${organizationId} FOR UPDATE`;
        if (!locked.length)
          throw new TuitionCollectionError(
            "INVOICE_NOT_FOUND",
            404,
            "Không tìm thấy hóa đơn.",
          );
        await tx.$queryRaw`SELECT id FROM enrollments WHERE id=${enrollmentId} AND "organizationId"=${organizationId} FOR SHARE`;
        await lockInvoiceInstallmentPlan(tx, organizationId, input.invoiceId);
        const proof = assertCollectible(
          await loadTuitionProof(tx, organizationId, enrollmentId),
        );
        const quote = quoteOf(proof);
        if (
          quote.invoiceId !== input.invoiceId ||
          quote.currency !== input.currency ||
          quote.quoteHash !== input.quoteHash ||
          amount.gt(quote.maximumAmount)
        )
          throw new TuitionCollectionError(
            "TUITION_QUOTE_CHANGED",
            409,
            "Công nợ đã thay đổi. Vui lòng tải lại và xác nhận số tiền mới.",
          );
        const plan = proof.invoices[0]!.paymentPlan;
        try { await validateInvoiceInstallmentPlan(tx, proof.invoices[0]!, plan, new Prisma.Decimal(quote.maximumAmount)); }
        catch (error) {
          if (error instanceof InvoiceInstallmentAllocationError) throw new TuitionCollectionError("TUITION_ALLOCATION_REVIEW_REQUIRED", 409, "Lịch trả góp cần được đối soát trước khi thu tiền.");
          throw error;
        }
        const receivedAt = new Date(),
          provider =
            input.paymentMethod === "CASH"
              ? ("CASH" as const)
              : ("MANUAL" as const);
        const payment = await tx.payment.create({
          data: {
            organizationId,
            invoiceId: quote.invoiceId,
            amount,
            provider,
            externalTransactionId,
            receivedAt,
            metadata: {
              intentHash,
              confirmedBy: actorId,
              paymentMethod: input.paymentMethod,
              enrollmentId,
              currency: input.currency,
              note: receipt?.note ?? null,
            },
          },
        });
        await tx.paymentTransaction.create({
          data: {
            organizationId,
            invoiceId: quote.invoiceId,
            amount,
            currency: input.currency,
            provider,
            externalTransactionId,
            receivedAt,
            paymentCode: proof.invoices[0]!.paymentCode,
            outcome: amount.eq(quote.maximumAmount) ? "EXACT" : "UNDERPAID",
            rawPayload: {
              confirmedBy: actorId,
              paymentMethod: input.paymentMethod,
              enrollmentId,
              intentHash,
              comparison: "OUTSTANDING_BALANCE",
              balanceBefore: quote.maximumAmount,
            },
          },
        });
        await applyInvoiceInstallmentPayment(tx, { invoice: proof.invoices[0]!, plan, payment, balanceBefore: new Prisma.Decimal(quote.maximumAmount), receivedAt, commandId: externalTransactionId });
        if (amount.eq(quote.maximumAmount))
          await tx.invoice.update({
            where: { id: quote.invoiceId },
            data: { status: "PAID", paidAt: receivedAt },
          });
        await tx.auditLogBusiness.create({
          data: {
            organizationId,
            actorId,
            entity: "Payment",
            entityId: payment.id,
            action: "TUITION_PAYMENT_RECORDED",
            metadata: {
              enrollmentId,
              invoiceId: quote.invoiceId,
              amount: amount.toFixed(4),
              currency: input.currency,
              paymentMethod: input.paymentMethod,
              intentHash,
            },
          },
        });
        await tx.outboxEvent.create({
          data: {
            organizationId,
            eventType: "billing.tuition_payment_recorded",
            aggregateType: "PAYMENT",
            aggregateId: payment.id,
            idempotencyKey: `outbox:${externalTransactionId}`,
            status: "PENDING",
            payload: {
              enrollmentId,
              invoiceId: quote.invoiceId,
              paymentId: payment.id,
              amount: amount.toFixed(4),
              currency: input.currency,
              actorId,
            },
          },
        });
        return {
          success: true as const,
          paymentId: payment.id,
          invoiceId: quote.invoiceId,
          amount: amount.toFixed(4),
          currency: input.currency,
          replayed: false,
        };
      },
      { maxWait: 15000, timeout: 45000 },
    );
  }
}
