/** Durable transactional email delivery for STUVIN. */
import { createHash } from "node:crypto";
import { invoiceReminderDispatchPolicy } from "@stuvin/finance";
import { withTenantContext, type EmailDispatch } from "@stuvin/db";
import {
  EmailJournal,
  EmailJournalError,
  ResendJournalTransport,
  emailPayloadKeys,
  renderStuvinEmail,
  renderPlatformEmail,
  type EmailAuthority,
  type JournalEmailTransport,
  type EmailPayloadKeys,
  type StuvinEmailTemplateKey,
  type StuvinEmailVariables,
  type StuvinEmailLocale,
  type StuvinPlatformEmailKey,
  type StuvinPlatformEmailVariables,
  type StuvinPlatformEmailLocale,
  type RenderedEmail,
  type RenderedPlatformEmail,
} from "@stuvin/notification";

export interface EmailCommandContext {
  authority: EmailAuthority;
  commandKey: string;
  expiresAt?: Date;
}
export interface SendEmailPayload extends EmailCommandContext {
  purpose: string;
  recipientEmail: string;
  subject: string;
  bodyHtml?: string;
  bodyText?: string;
}
export interface SendStuvinEmailOptions<
  T extends StuvinEmailTemplateKey,
> extends EmailCommandContext {
  templateKey: T;
  to: string;
  locale?: StuvinEmailLocale;
  variables: StuvinEmailVariables[T];
}
export interface SendStuvinPlatformEmailOptions<
  T extends StuvinPlatformEmailKey,
> extends EmailCommandContext {
  templateKey: T;
  to: string;
  locale?: StuvinPlatformEmailLocale;
  variables: StuvinPlatformEmailVariables[T];
}
export interface EmailDeliveryRuntime {
  journal: EmailJournal;
  keys: EmailPayloadKeys;
  sender: string;
  transport: JournalEmailTransport | null;
}
export interface EmailDeliveryResult {
  success: boolean;
  queued: boolean;
  logId: string;
  status: EmailDispatch["state"];
  deliveryConfirmed: boolean;
  providerMessageId: string | null;
  errorCode: string | null;
  message: string;
}
export function emailCommandKey(purpose: string, ...facts: string[]): string {
  if (
    !/^[A-Za-z0-9._-]{1,80}$/.test(purpose) ||
    !facts.length ||
    facts.some((value) => !value)
  )
    throw new EmailJournalError("EMAIL_COMMAND_INVALID");
  return `${purpose}:${createHash("sha256").update(JSON.stringify(facts)).digest("hex")}`;
}
export function createEmailDeliveryRuntime(): EmailDeliveryRuntime {
  const keys = emailPayloadKeys();
  const journal = new EmailJournal(keys, undefined, invoiceReminderDispatchPolicy);
  const sender = process.env.EMAIL_FROM?.trim();
  if (!sender) throw new EmailJournalError("EMAIL_SENDER_NOT_CONFIGURED");
  // A configured sender and purpose key are required even when the command must wait for a provider.
  if ((process.env.EMAIL_PROVIDER ?? "resend").toLowerCase() !== "resend")
    throw new EmailJournalError("EMAIL_PROVIDER_UNSUPPORTED");
  const transport = process.env.RESEND_API_KEY?.trim()
    ? new ResendJournalTransport(process.env.RESEND_API_KEY)
    : null;
  return { journal, keys, sender, transport };
}
export function emailDeliveryResult(receipt: {
  id: string;
  state: EmailDispatch["state"];
  success: boolean;
  providerMessageId: string | null;
  errorCode: string | null;
}): EmailDeliveryResult {
  const messages: Record<EmailDispatch["state"], string> = {
    PENDING: "Yêu cầu email đã được lưu và đang chờ gửi.",
    PROCESSING: "Yêu cầu gửi email đang được xử lý.",
    SENT: "Dịch vụ email đã chấp nhận yêu cầu. Chưa có xác nhận giao thư.",
    DELIVERED: "Dịch vụ email đã xác nhận giao thư.",
    REJECTED: "Dịch vụ email đã từ chối yêu cầu.",
    UNKNOWN: "Chưa xác định kết quả gửi. Cần đối soát trước khi gửi lại.",
    EXPIRED: "Nội dung email đã hết hạn gửi.",
    CANCELLED: "Yêu cầu email đã bị hủy.",
    BOUNCED: "Dịch vụ email báo không thể giao thư.",
    FAILED: "Dịch vụ email xác nhận giao thư thất bại.",
    COMPLAINED: "Người nhận đã báo cáo thư là spam.",
  };
  return {
    success: receipt.success,
    queued: true,
    logId: receipt.id,
    status: receipt.state,
    deliveryConfirmed: receipt.state === "DELIVERED",
    providerMessageId: receipt.providerMessageId,
    errorCode: receipt.errorCode,
    message: messages[receipt.state],
  };
}
export async function sendEmailWithDeliveryLog(
  payload: SendEmailPayload,
  runtime = createEmailDeliveryRuntime(),
): Promise<EmailDeliveryResult> {
  const queued = await runtime.journal.enqueue(payload.authority, {
    commandKey: payload.commandKey,
    purpose: payload.purpose,
    expiresAt: payload.expiresAt ?? new Date(Date.now() + 86400_000),
    payload: {
      from: runtime.sender,
      to: payload.recipientEmail,
      subject: payload.subject,
      ...(payload.bodyHtml ? { html: payload.bodyHtml } : {}),
      ...(payload.bodyText ? { text: payload.bodyText } : {}),
    },
  });
  return emailDeliveryResult(
    runtime.transport
      ? await runtime.journal.dispatch(
          payload.authority,
          queued.id,
          runtime.transport,
        )
      : queued,
  );
}
export async function sendStuvinEmail<T extends StuvinEmailTemplateKey>(
  options: SendStuvinEmailOptions<T>,
  runtime?: EmailDeliveryRuntime,
): Promise<EmailDeliveryResult & { rendered: RenderedEmail }> {
  if (options.templateKey === "password_reset_request") {
    if (
      !options.expiresAt ||
      options.expiresAt.getTime() <= Date.now() ||
      options.expiresAt.getTime() > Date.now() + 3600_000 ||
      !("expirationHours" in options.variables) ||
      options.variables.expirationHours !== 1
    )
      throw new EmailJournalError("EMAIL_RESET_EXPIRY_REQUIRED");
  }
  let locale: StuvinEmailLocale = options.locale ?? "vi";
  if (!options.locale && options.authority.kind === "TENANT") {
    const organizationId = options.authority.organizationId;
    const org = await withTenantContext(organizationId, (tx) =>
      tx.organization.findUnique({
        where: { id: organizationId },
        select: { locale: true },
      }),
    );
    if (!org) throw new EmailJournalError("EMAIL_STUDIO_NOT_FOUND");
    locale = org.locale.toLowerCase().startsWith("en") ? "en" : "vi";
  }
  const rendered = renderStuvinEmail({
    templateKey: options.templateKey,
    locale,
    variables: options.variables,
  });
  const delivery = await sendEmailWithDeliveryLog(
    {
      authority: options.authority,
      commandKey: options.commandKey,
      ...(options.expiresAt ? { expiresAt: options.expiresAt } : {}),
      purpose: options.templateKey,
      recipientEmail: options.to,
      subject: rendered.subject,
      bodyHtml: rendered.html,
      bodyText: rendered.text,
    },
    runtime,
  );
  return { ...delivery, rendered };
}
export async function sendStuvinPlatformEmail<T extends StuvinPlatformEmailKey>(
  options: SendStuvinPlatformEmailOptions<T>,
  runtime?: EmailDeliveryRuntime,
): Promise<EmailDeliveryResult & { rendered: RenderedPlatformEmail }> {
  const rendered = renderPlatformEmail({
    templateKey: options.templateKey,
    locale: options.locale ?? "vi",
    variables: options.variables,
  });
  const delivery = await sendEmailWithDeliveryLog(
    {
      authority: options.authority,
      commandKey: options.commandKey,
      ...(options.expiresAt ? { expiresAt: options.expiresAt } : {}),
      purpose: options.templateKey,
      recipientEmail: options.to,
      subject: rendered.subject,
      bodyHtml: rendered.html,
      bodyText: rendered.text,
    },
    runtime,
  );
  return { ...delivery, rendered };
}
export async function resendFailedEmail(
  logId: string,
  authority: EmailAuthority,
  commandKey: string,
  runtime = createEmailDeliveryRuntime(),
): Promise<EmailDeliveryResult> {
  let receipt;
  try {
    receipt = await runtime.journal.get(authority, logId);
  } catch (error) {
    if (
      !(error instanceof EmailJournalError) ||
      error.code !== "EMAIL_DISPATCH_NOT_FOUND"
    )
      throw error;
    const legacy =
      authority.kind === "TENANT"
        ? await withTenantContext(authority.organizationId, (tx) =>
            tx.emailDeliveryLog.findFirst({
              where: { id: logId, organizationId: authority.organizationId },
              select: { id: true },
            }),
          )
        : null;
    if (legacy)
      throw new EmailJournalError(
        "LEGACY_EMAIL_PAYLOAD_RECONCILIATION_REQUIRED",
      );
    throw error;
  }
  // A stale resume may arrive after the worker or signed receipt has completed the command.
  if (
    ["SENT", "DELIVERED", "BOUNCED", "FAILED", "COMPLAINED"].includes(
      receipt.state,
    )
  )
    return emailDeliveryResult(receipt);
  if (
    !["PENDING", "REJECTED", "PROCESSING", "SENT", "UNKNOWN"].includes(
      receipt.state,
    )
  )
    throw new EmailJournalError("EMAIL_RETRY_NOT_ALLOWED");
  if (!runtime.transport) return emailDeliveryResult(receipt);
  if (receipt.state === "PENDING" || receipt.state === "PROCESSING")
    return emailDeliveryResult(
      await runtime.journal.dispatch(authority, logId, runtime.transport),
    );
  return emailDeliveryResult(
    await runtime.journal.retryRejected(
      authority,
      logId,
      runtime.transport,
      commandKey,
    ),
  );
}
