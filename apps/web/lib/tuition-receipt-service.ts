import { requirePermission } from "@stuvin/auth";
import { getCurrencyDecimals } from "@stuvin/finance";
import { withTenantContext } from "@stuvin/db";
import { emailDispatchReceipt, emailRecipientHash } from "@stuvin/notification";
import { z } from "zod";
import {
  createEmailDeliveryRuntime,
  emailCommandKey,
  emailDeliveryResult,
  type EmailDeliveryRuntime,
} from "./email-delivery-service";

export class TuitionReceiptError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** A receipt acknowledges one immutable payment, never attendance or an inferred balance. */
export async function queueTuitionReceipt(
  organizationId: string,
  actorId: string,
  enrollmentId: string,
  runtimeFactory: () => EmailDeliveryRuntime = createEmailDeliveryRuntime,
) {
  await requirePermission(actorId, organizationId, "finance.write");
  const receipt = await withTenantContext(organizationId, async (tx) => {
    const enrollment = await tx.enrollment.findFirst({
      where: { id: enrollmentId, organizationId, deletedAt: null },
      select: { id: true, classSchedule: { select: { name: true } } },
    });
    if (!enrollment)
      throw new TuitionReceiptError(
        "ENROLLMENT_NOT_FOUND",
        404,
        "Không tìm thấy đăng ký lớp.",
      );

    const candidates = await tx.invoice.findMany({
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
      take: 2,
    });
    const invoice = candidates[0];
    if (
      candidates.length !== 1 ||
      !invoice ||
      invoice.sourceId !== enrollmentId ||
      !["PENDING", "PAID"].includes(invoice.status) ||
      !/^[A-Z]{3}$/.test(invoice.currency)
    )
      throw new TuitionReceiptError(
        "TUITION_RECEIPT_REVIEW_REQUIRED",
        409,
        "Chứng từ học phí cần được đối soát trước khi gửi biên lai.",
      );

    // The invoice owns the payer. A participant may be a dependent and is not a recipient fallback.
    const payer = invoice.customerProfileId
      ? await tx.customerProfile.findFirst({
          where: {
            id: invoice.customerProfileId,
            organizationId,
            deletedAt: null,
          },
          select: { id: true, email: true, fullName: true },
        })
      : null;
    const payment = await tx.payment.findFirst({
      where: {
        organizationId,
        invoiceId: invoice.id,
        status: "COMPLETED",
        amount: { gt: 0 },
      },
      orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
      include: { refunds: { where: { organizationId } } },
    });
    if (!payment || !payment.amount.isFinite() || payment.amount.lte(0))
      throw new TuitionReceiptError(
        "TUITION_RECEIPT_PAYMENT_REQUIRED",
        409,
        "Chưa có chứng từ thanh toán hợp lệ để lập biên lai.",
      );

    const commandKey = emailCommandKey(
      "tuition-receipt",
      organizationId,
      enrollmentId,
      invoice.id,
      payment.id,
    );
    // Replay returns the original command, including after payload retention or contact changes.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`tuition-receipt:${commandKey}`},0))`;
    const existing = await tx.emailDispatch.findUnique({
      where: {
        scopeKey_commandKey: {
          scopeKey: `tenant:${organizationId}`,
          commandKey,
        },
      },
    });
    if (existing) {
      if (
        existing.deliveryConflict ||
        (await tx.emailDispatchProviderReceipt.count({
          where: { dispatchId: existing.id, status: "CONFLICT" },
        }))
      )
        throw new TuitionReceiptError(
          "TUITION_RECEIPT_DELIVERY_REVIEW_REQUIRED",
          409,
          "Email biên lai đang có xung đột kết quả giao thư. Cần đối soát trước khi gửi lại.",
        );
      return emailDispatchReceipt(existing);
    }

    if (payment.refunds.some((refund) => refund.status !== "FAILED"))
      throw new TuitionReceiptError(
        "TUITION_RECEIPT_REFUND_REVIEW_REQUIRED",
        409,
        "Giao dịch đã có yêu cầu hoặc chứng từ hoàn tiền. Cần đối soát trước khi lập biên lai mới.",
      );
    if (payment.amount.decimalPlaces() > getCurrencyDecimals(invoice.currency))
      throw new TuitionReceiptError(
        "TUITION_RECEIPT_CURRENCY_PRECISION_INVALID",
        409,
        "Số tiền lịch sử vượt độ chính xác của tiền tệ. Cần đối soát trước khi lập biên lai mới.",
      );
    const recipient = z
      .string()
      .email()
      .max(254)
      .safeParse(payer?.email?.trim());
    if (!recipient.success || !payer)
      throw new TuitionReceiptError(
        "TUITION_RECEIPT_EMAIL_REQUIRED",
        409,
        "Người thanh toán trên hóa đơn chưa có email hợp lệ.",
      );
    const studio = await tx.organization.findUnique({
      where: { id: organizationId },
      select: { name: true },
    });
    if (!studio)
      throw new TuitionReceiptError(
        "STUDIO_NOT_FOUND",
        404,
        "Không tìm thấy studio.",
      );
    const runtime = runtimeFactory();
    const queued = await runtime.journal.enqueueInTransaction(
      tx,
      { kind: "TENANT", organizationId },
      {
        commandKey,
        purpose: "tuition_payment_receipt",
        expiresAt: new Date(Date.now() + 86400_000),
        payload: {
          from: runtime.sender,
          to: recipient.data,
          subject: "STUVIN — Biên nhận thanh toán học phí",
          text: [
            "BIÊN NHẬN THANH TOÁN HỌC PHÍ",
            `Studio: ${studio.name}`,
            `Người thanh toán: ${payer.fullName}`,
            `Lớp: ${enrollment.classSchedule.name}`,
            `Mã hóa đơn: ${invoice.paymentCode}`,
            `Mã thanh toán: ${payment.id}`,
            `Số tiền của giao dịch: ${payment.amount.toFixed(4)} ${invoice.currency}`,
            `Thời điểm ghi nhận (UTC): ${payment.receivedAt.toISOString()}`,
            `Phương thức ghi nhận: ${payment.provider}`,
            "Biên nhận này xác nhận giao dịch nêu trên; không thay thế hóa đơn thuế hoặc xác nhận toàn bộ công nợ.",
            "STUVIN",
          ].join("\n"),
        },
      },
    );
    await tx.auditLogBusiness.create({
      data: {
        organizationId,
        actorId,
        entity: "EmailDispatch",
        entityId: queued.id,
        action: "TUITION_RECEIPT_QUEUED",
        metadata: {
          enrollmentId,
          invoiceId: invoice.id,
          paymentId: payment.id,
          amount: payment.amount.toString(),
          currency: invoice.currency,
          payerProfileId: payer.id,
          recipientHash: emailRecipientHash(recipient.data),
        },
      },
    });
    return queued;
  });
  // The journal worker dispatches after this transaction commits.
  return emailDeliveryResult(receipt);
}
