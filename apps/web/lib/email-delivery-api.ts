import { hasSameRequestOrigin } from './request-origin'
/** STUVIN transactional email journal, tenant-authorized reads and commands. */
import { type NextRequest } from "next/server";
import { headers } from "next/headers";
import { auth, getUserPermissions } from "@stuvin/auth";
import { prisma, withTenantContext } from "@stuvin/db";
import {
  EmailJournalError,
  emailDispatchListItem,
  emailPayloadKeys,
} from "@stuvin/notification";
import { z } from "zod";
import { getTenantContext } from "@/lib/tenant";
import {
  sendEmailWithDeliveryLog,
  resendFailedEmail,
  emailCommandKey,
  type EmailDeliveryRuntime,
} from "@/lib/email-delivery-service";

const privateHeaders = { "Cache-Control": "private, no-store" };
const sendSchema = z
  .object({
    action: z.literal("SEND"),
    recipientEmail: z.string().email().max(254),
    subject: z.string().min(1).max(998),
    bodyHtml: z.string().min(1).max(100_000).optional(),
    bodyText: z.string().min(1).max(100_000).optional(),
  })
  .strict()
  .refine((body) => Boolean(body.bodyHtml || body.bodyText));
const commandSchema = z.union([
  sendSchema,
  z
    .object({ action: z.literal("RESEND"), logId: z.string().min(1).max(200) })
    .strict(),
]);
class EmailInputError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
  }
}
function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: privateHeaders });
}
function rejectSelectors(req: NextRequest) {
  if (
    req.nextUrl.search ||
    req.headers.has("x-organization-id") ||
    req.headers.has("x-tenant-id")
  )
    throw new EmailInputError("EMAIL_SCOPE_SELECTOR_FORBIDDEN", 400);
}
async function readCommand(req: NextRequest) {
  const max = 192 * 1024,
    length = Number(req.headers.get("content-length") ?? 0);
  if (length > max) throw new EmailInputError("EMAIL_REQUEST_TOO_LARGE", 413);
  const reader = req.body?.getReader();
  if (!reader) throw new EmailInputError("EMAIL_REQUEST_INVALID", 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > max) {
        await reader.cancel();
        throw new EmailInputError("EMAIL_REQUEST_TOO_LARGE", 413);
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return commandSchema.parse(
      JSON.parse(Buffer.concat(chunks).toString("utf8")),
    );
  } catch (error) {
    if (error instanceof EmailInputError) throw error;
    throw new EmailInputError("EMAIL_REQUEST_INVALID", 400);
  }
}
function errorMessage(code: string) {
  const messages: Record<string, string> = {
    UNAUTHORIZED: "Vui lòng đăng nhập để tiếp tục.",
    FORBIDDEN: "Bạn không có quyền thực hiện thao tác này.",
    EMAIL_PAYLOAD_KEY_REQUIRED:
      "Chưa cấu hình bảo vệ nội dung email. Vui lòng liên hệ quản trị viên.",
    EMAIL_SENDER_NOT_CONFIGURED: "Chưa cấu hình địa chỉ gửi email.",
    EMAIL_DISPATCH_NOT_FOUND: "Không tìm thấy yêu cầu email.",
    EMAIL_COMMAND_CONFLICT:
      "Yêu cầu có nội dung xung đột. Vui lòng kiểm tra lại.",
    EMAIL_RETRY_NOT_ALLOWED:
      "Trạng thái email hiện tại không cho phép gửi lại.",
    EMAIL_RETRY_WINDOW_EXPIRED: "Email đã hết thời hạn cho phép gửi lại.",
    LEGACY_EMAIL_PAYLOAD_RECONCILIATION_REQUIRED:
      "Email lịch sử thiếu nội dung gốc. Cần đối soát trước khi gửi lại.",
  };
  return (
    messages[code] ??
    "Không thể xử lý yêu cầu email. Vui lòng kiểm tra thông tin hoặc liên hệ quản trị viên."
  );
}
function failure(error: unknown) {
  if (error instanceof EmailInputError)
    return json(
      { error: errorMessage(error.code), code: error.code },
      error.status,
    );
  if (error instanceof EmailJournalError) {
    const status =
      error.code === "EMAIL_DISPATCH_NOT_FOUND"
        ? 404
        : [
              "EMAIL_COMMAND_CONFLICT",
              "EMAIL_RETRY_NOT_ALLOWED",
              "EMAIL_RETRY_WINDOW_EXPIRED",
              "LEGACY_EMAIL_PAYLOAD_RECONCILIATION_REQUIRED",
            ].includes(error.code)
          ? 409
          : error.code === "EMAIL_COMMAND_INVALID"
            ? 400
            : 503;
    return json({ error: errorMessage(error.code), code: error.code }, status);
  }
  if (
    error instanceof Error &&
    (error.message === "Unauthorized" || error.name === "UnauthorizedError")
  )
    return json({ error: "Unauthorized" }, 401);
  console.error("[EmailJournalAPI] Request failed", {
    type: error instanceof Error ? error.name : "UnknownError",
  });
  return json(
    { error: "Không thể xử lý yêu cầu email.", code: "EMAIL_REQUEST_FAILED" },
    500,
  );
}
async function authorize(permission: "inbox.read" | "inbox.manage") {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) throw new EmailInputError("UNAUTHORIZED", 401);
  const tenant = await getTenantContext();
  if (!tenant) throw new EmailInputError("TENANT_REQUIRED", 404);
  const permissions = await getUserPermissions(
    session.user.id,
    tenant.organizationId,
  );
  if (!permissions.includes(permission) && !permissions.includes("*"))
    throw new EmailInputError("FORBIDDEN", 403);
  return { organizationId: tenant.organizationId, actorId: session.user.id };
}
async function get(
  req: NextRequest,
  runtime?: EmailDeliveryRuntime,
): Promise<Response> {
  try {
    rejectSelectors(req);
    const { organizationId } = await authorize("inbox.read");
    let keys: ReturnType<typeof emailPayloadKeys> | undefined;
    try {
      keys = runtime?.keys ?? emailPayloadKeys();
    } catch {
      /* Journal metadata stays readable when a purpose key is unavailable. */
    }
    const logs = await withTenantContext(
      organizationId,
      async (tx) => {
        const [journal, legacy] = await Promise.all([
          tx.emailDispatch.findMany({
            where: { scope: "TENANT", organizationId },
            include: {
              _count: {
                select: { receipts: { where: { status: "CONFLICT" } } },
              },
            },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 50,
          }),
          tx.emailDeliveryLog.findMany({
            where: { organizationId },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 50,
          }),
        ]);
        return [
          ...journal.map((row) =>
            emailDispatchListItem(row, keys, row._count.receipts > 0),
          ),
          ...legacy.map((row) => ({
            id: row.id,
            source: "LEGACY",
            status: "LEGACY_UNVERIFIED",
            legacyStatus: row.status,
            recipientEmail: row.recipientEmail,
            subject: row.subject,
            createdAt: row.createdAt,
            provider: row.provider,
            providerMessageId: row.providerMessageId,
            sentAt: row.sentAt,
            deliveredAt: null,
            retryCount: row.retryCount,
            payloadAvailable: false,
            canRetry: false,
            canResume: false,
            success: false,
            errorCode: "LEGACY_EMAIL_PAYLOAD_RECONCILIATION_REQUIRED",
          })),
        ]
          .sort(
            (a, b) =>
              b.createdAt.getTime() - a.createdAt.getTime() ||
              b.id.localeCompare(a.id),
          )
          .slice(0, 50);
      },
      prisma,
    );
    return json({ success: true, logs });
  } catch (error) {
    return failure(error);
  }
}
async function post(
  req: NextRequest,
  runtime?: EmailDeliveryRuntime,
): Promise<Response> {
  try {
    rejectSelectors(req);
    if (!hasSameRequestOrigin(req))
      throw new EmailInputError("ORIGIN_FORBIDDEN", 403);
    const { organizationId, actorId } = await authorize("inbox.manage");
    const key = req.headers.get("idempotency-key")?.trim();
    if (!key || !/^[A-Za-z0-9:._/-]{8,200}$/.test(key))
      throw new EmailInputError("EMAIL_COMMAND_KEY_REQUIRED", 400);
    const body = await readCommand(req),
      authority = { kind: "TENANT" as const, organizationId };
    const commandKey = emailCommandKey("inbox-email", actorId, key);
    if (body.action === "RESEND") {
      const source = await withTenantContext(organizationId, async (tx) => {
        const journal = await tx.emailDispatch.findFirst({
          where: { id: body.logId, scope: "TENANT", organizationId },
          select: { id: true },
        });
        if (journal) return "JOURNAL";
        return (await tx.emailDeliveryLog.findFirst({
          where: { id: body.logId, organizationId },
          select: { id: true },
        }))
          ? "LEGACY"
          : null;
      });
      if (!source) throw new EmailJournalError("EMAIL_DISPATCH_NOT_FOUND");
      if (source === "LEGACY")
        throw new EmailJournalError(
          "LEGACY_EMAIL_PAYLOAD_RECONCILIATION_REQUIRED",
        );
      const receipt = await resendFailedEmail(
        body.logId,
        authority,
        commandKey,
        runtime,
      );
      return json(receipt, responseStatus(receipt.status));
    }
    const receipt = await sendEmailWithDeliveryLog(
      {
        authority,
        commandKey,
        purpose: "inbox_email",
        recipientEmail: body.recipientEmail,
        subject: body.subject,
        ...(body.bodyHtml ? { bodyHtml: body.bodyHtml } : {}),
        ...(body.bodyText ? { bodyText: body.bodyText } : {}),
      },
      runtime,
    );
    return json(receipt, responseStatus(receipt.status));
  } catch (error) {
    return failure(error);
  }
}
function responseStatus(state: string) {
  if (state === "PENDING" || state === "PROCESSING") return 202;
  if (state === "UNKNOWN") return 409;
  if (["REJECTED", "BOUNCED", "FAILED", "COMPLAINED"].includes(state))
    return 502;
  if (state === "EXPIRED") return 410;
  if (state === "CANCELLED") return 409;
  return 200;
}

export function createEmailDeliveryRoutes(runtime?: EmailDeliveryRuntime) {
  return {
    GET: (req: NextRequest) => get(req, runtime),
    POST: (req: NextRequest) => post(req, runtime),
  };
}
