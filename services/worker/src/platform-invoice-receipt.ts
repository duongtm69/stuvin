import {
  platformPrisma,
  type PrismaClient,
  type ClaimedOutboxEvent,
} from "@stuvin/db";
import { EmailJournal, emailPayloadKeys } from "@stuvin/notification";

/** Journal commit precedes outbox acknowledgement; retry never sends a second email command. */
export async function processPlatformInvoiceReceipt(
  event: ClaimedOutboxEvent,
  db: PrismaClient = platformPrisma,
) {
  const payload = event.payload as Record<string, unknown>,
    org = event.organizationId;
  if (
    !org ||
    event.eventType !== "platform.billing.invoice_paid" ||
    event.aggregateType !== "PLATFORM_INVOICE_RECEIPT" ||
    typeof payload.invoiceId !== "string" ||
    typeof payload.paymentId !== "string" ||
    event.aggregateId !== payload.invoiceId
  ) {
    throw new Error("Invalid platform invoice receipt envelope");
  }
  const payment = await db.platformPayment.findUnique({
    where: { id: payload.paymentId },
    include: {
      invoice: {
        include: { subscription: { include: { organization: true } } },
      },
    },
  });
  if (
    !payment ||
    payment.invoiceId !== payload.invoiceId ||
    payment.organizationId !== org ||
    payment.invoice.organizationId !== org ||
    payment.invoice.subscription.organizationId !== org ||
    payment.currency !== payment.invoice.currency ||
    !payment.amount.gt(0)
  ) {
    throw new Error("Platform invoice receipt evidence conflicts");
  }
  const commandKey = `platform-invoice-paid:${payment.invoiceId}`;
  const existing = await db.emailDispatch.findUnique({
    where: { scopeKey_commandKey: { scopeKey: `tenant:${org}`, commandKey } },
  });
  if (existing) {
    if (existing.purpose !== "platform-invoice-paid")
      throw new Error("Platform invoice email command conflicts");
    return;
  }
  const membership = await db.membership.findFirst({
    where: {
      organizationId: org,
      role: "ADMIN",
      deletedAt: null,
      user: { disabledAt: null },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: { user: { select: { email: true } } },
  });
  if (!membership?.user.email)
    throw new Error(
      "Platform invoice recipient unavailable; reconcile the receipt before retrying",
    );
  const journal = new EmailJournal(emailPayloadKeys(), db);
  await journal.enqueue(
    { kind: "TENANT", organizationId: org },
    {
      commandKey,
      purpose: "platform-invoice-paid",
      expiresAt: new Date(Date.now() + 7 * 86400000),
      payload: {
        from: process.env.EMAIL_FROM ?? "STUVIN <noreply@stuvin.com>",
        to: membership.user.email,
        subject: "[STUVIN] Đã ghi nhận thanh toán phí nền tảng",
        text: `STUVIN đã ghi nhận khoản thanh toán cho ${payment.invoice.subscription.organization.name}.\nHóa đơn: ${payment.invoiceId}\nGiao dịch: ${payment.transactionRef}\nSố tiền giao dịch: ${payment.amount.toString()} ${payment.currency}\nThời điểm: ${payment.paymentDate.toISOString()}`,
      },
    },
  );
}
