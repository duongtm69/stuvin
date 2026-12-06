import { hasSameRequestOrigin } from './request-origin'
/** STUVIN tenant-authorized inspection and application of trusted provider evidence. */
import type { NextRequest } from "next/server";
import { headers } from "next/headers";
import { auth, getUserPermissions } from "@stuvin/auth";
import { prisma, withTenantContext, type Prisma } from "@stuvin/db";
import {
  emailDispatchListItem,
  emailPayloadKeys,
  EmailProviderVerification,
  EmailVerificationError,
  emailVerificationSummary,
  type EmailPayloadKeys,
} from "@stuvin/notification";
import { z } from "zod";
import { getTenantContext } from "@/lib/tenant";
import { emailJournalFilters } from "@/lib/email-journal-types";

const pageSize = 25;
const cursorSchema = z
  .object({
    id: z.string().min(1).max(200),
    at: z.string().datetime({ offset: true }),
  })
  .strict();
class InspectionError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}
function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
function fail(error: unknown) {
  if (error instanceof EmailVerificationError)
    return json(
      { code: error.code, error: verificationMessage(error.code) },
      error.status,
    );
  if (error instanceof InspectionError)
    return json(
      {
        code: error.code,
        error:
          error.status === 403
            ? "Bạn không có quyền xem nhật ký này."
            : error.status === 404
              ? "Không tìm thấy nhật ký email."
              : error.status === 401
                ? "Vui lòng đăng nhập."
                : "Tham số nhật ký email không hợp lệ.",
      },
      error.status,
    );
  if (error instanceof z.ZodError)
    return json(
      {
        code: "EMAIL_JOURNAL_QUERY_INVALID",
        error: "Tham số nhật ký email không hợp lệ.",
      },
      400,
    );
  console.error("[EmailJournalInspection] Request failed", {
    type: error instanceof Error ? error.name : "UnknownError",
  });
  return json(
    {
      code: "EMAIL_JOURNAL_UNAVAILABLE",
      error: "Không thể tải nhật ký email. Vui lòng thử lại.",
    },
    500,
  );
}
function verificationMessage(code: string) {
  const messages: Record<string, string> = {
    EMAIL_DISPATCH_NOT_FOUND: "Không tìm thấy nhật ký email.",
    EMAIL_VERIFICATION_NOT_FOUND: "Không tìm thấy bằng chứng xác minh.",
    EMAIL_VERIFICATION_STALE:
      "Dữ liệu đã thay đổi. Hãy kiểm tra lại với nhà cung cấp trước khi áp dụng.",
    EMAIL_VERIFICATION_EXPIRED:
      "Bằng chứng đã hết hiệu lực. Hãy kiểm tra lại với nhà cung cấp.",
    EMAIL_VERIFICATION_NOT_VERIFIED:
      "Chưa có bằng chứng provider khớp để kết luận vụ việc.",
    EMAIL_VERIFICATION_RATE_LIMIT:
      "Bạn đã kiểm tra nhiều lần. Vui lòng chờ một phút rồi thử lại.",
    EMAIL_VERIFICATION_SEND_IN_PROGRESS:
      "Lần gửi vẫn đang xử lý. Vui lòng kiểm tra lại sau.",
    EMAIL_PROVIDER_NOT_CONFIGURED:
      "Chưa cấu hình quyền đọc email của nhà cung cấp.",
  };
  return (
    messages[code] ??
    "Chưa thể xác minh kết quả email. Vụ việc tiếp tục được giữ để đối soát."
  );
}
async function command(req: NextRequest) {
  if (
    !req.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json")
  )
    throw new InspectionError(400, "EMAIL_JOURNAL_QUERY_INVALID");
  const reader = req.body?.getReader();
  if (!reader) throw new InspectionError(400, "EMAIL_JOURNAL_QUERY_INVALID");
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 4096) {
        await reader.cancel();
        throw new InspectionError(413, "EMAIL_REQUEST_TOO_LARGE");
      }
      chunks.push(part.value);
    }
    try {
      return JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
      );
    } catch {
      throw new InspectionError(400, "EMAIL_JOURNAL_QUERY_INVALID");
    }
  } finally {
    reader.releaseLock();
  }
}
function query(req: NextRequest, allowed: string[]) {
  if (req.headers.has("x-organization-id") || req.headers.has("x-tenant-id"))
    throw new InspectionError(400, "EMAIL_SCOPE_SELECTOR_FORBIDDEN");
  const result: Record<string, string> = {};
  for (const [key, value] of req.nextUrl.searchParams) {
    if (!allowed.includes(key) || key in result)
      throw new InspectionError(400, "EMAIL_JOURNAL_QUERY_INVALID");
    result[key] = value;
  }
  return result;
}
function cursor(value: string | undefined) {
  if (!value) return null;
  if (value.length > 700 || !/^[A-Za-z0-9_-]+$/.test(value))
    throw new InspectionError(400, "EMAIL_JOURNAL_CURSOR_INVALID");
  try {
    return cursorSchema.parse(
      JSON.parse(Buffer.from(value, "base64url").toString("utf8")),
    );
  } catch {
    throw new InspectionError(400, "EMAIL_JOURNAL_CURSOR_INVALID");
  }
}
function encode(row: { id: string }, at: Date) {
  return Buffer.from(
    JSON.stringify({ id: row.id, at: at.toISOString() }),
  ).toString("base64url");
}
async function authority(inspect: boolean) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) throw new InspectionError(401, "UNAUTHORIZED");
  const tenant = await getTenantContext();
  if (!tenant) throw new InspectionError(404, "TENANT_REQUIRED");
  const permissions = await getUserPermissions(
    session.user.id,
    tenant.organizationId,
  );
  const has = (permission: string) =>
    permissions.includes("*") || permissions.includes(permission);
  if (!has("inbox.read") || (inspect && !has("inbox.reconcile")))
    throw new InspectionError(403, "FORBIDDEN");
  return {
    ...tenant,
    actorId: session.user.id,
    canInspect: has("inbox.reconcile"),
  };
}
function previewKeys(override?: EmailPayloadKeys) {
  if (override) return override;
  try {
    return emailPayloadKeys();
  } catch {
    return undefined;
  }
}
const conflictWhere = { status: "CONFLICT" } as const;
const includeCounts = {
  _count: { select: { receipts: { where: conflictWhere } } },
} as const;
type Row = Prisma.EmailDispatchGetPayload<{ include: typeof includeCounts }>;
function item(row: Row, keys?: EmailPayloadKeys) {
  const preview = emailDispatchListItem(row, keys);
  return {
    id: row.id,
    status: row.state,
    purpose: row.purpose,
    recipientEmail: preview.recipientEmail,
    subject: preview.subject,
    payloadAvailable: preview.payloadAvailable,
    provider: row.provider,
    providerMessageId: row.providerMessageId,
    errorCode: row.errorCode,
    createdAt: row.createdAt,
    sentAt: row.acceptedAt,
    deliveredAt: row.deliveredAt,
    deliveryConflict: row.deliveryConflict,
    needsAttention:
      row.deliveryConflict ||
      row.state === "UNKNOWN" ||
      row._count.receipts > 0 ||
      row.errorCode === "EMAIL_HISTORY_PROOF_MISSING",
    attemptCount: row.attemptCount,
    historyPurgedAt: row.historyPurgedAt,
    deliveryConfirmedAt: row.deliveryConfirmedAt,
  };
}
export function createEmailJournalInspectionRoutes(
  options: {
    keys?: EmailPayloadKeys;
    verifier?: EmailProviderVerification;
  } = {},
) {
  return {
    async LIST(req: NextRequest) {
      try {
        const params = query(req, ["filter", "cursor"]),
          scope = await authority(false);
        const filter = z
            .enum(emailJournalFilters)
            .parse(params.filter ?? "ALL"),
          after = cursor(params.cursor);
        const where: Prisma.EmailDispatchWhereInput = {
          scope: "TENANT",
          organizationId: scope.organizationId,
          AND: [
            ...(filter === "ATTENTION"
              ? [
                  {
                    OR: [
                      { state: "UNKNOWN" as const },
                      { errorCode: "EMAIL_HISTORY_PROOF_MISSING" },
                      { deliveryConflict: true },
                      { receipts: { some: conflictWhere } },
                    ],
                  },
                ]
              : filter === "ALL"
                ? []
                : [{ state: filter }]),
            ...(after
              ? [
                  {
                    OR: [
                      { createdAt: { lt: new Date(after.at) } },
                      { createdAt: new Date(after.at), id: { lt: after.id } },
                    ],
                  },
                ]
              : []),
          ],
        };
        const rows = await withTenantContext(
          scope.organizationId,
          (tx) =>
            tx.emailDispatch.findMany({
              where,
              include: includeCounts,
              orderBy: [{ createdAt: "desc" }, { id: "desc" }],
              take: pageSize + 1,
            }),
          prisma,
        );
        const visible = rows.slice(0, pageSize),
          last = visible.at(-1),
          keys = previewKeys(options.keys);
        return json({
          items: visible.map((row) => item(row, keys)),
          nextCursor:
            rows.length > pageSize && last
              ? encode(last, last.createdAt)
              : null,
          canInspect: scope.canInspect,
          timezone: scope.timezone,
        });
      } catch (error) {
        return fail(error);
      }
    },
    async DETAIL(req: NextRequest, id: string) {
      try {
        const params = query(req, [
            "attemptAfter",
            "receiptCursor",
            "verificationCursor",
          ]),
          scope = await authority(true);
        z.string()
          .regex(/^[A-Za-z0-9_-]{1,200}$/)
          .parse(id);
        const attemptAfter =
          params.attemptAfter === undefined
            ? undefined
            : z.coerce
                .number()
                .int()
                .min(1)
                .max(2147483647)
                .parse(params.attemptAfter);
        const after = cursor(params.receiptCursor);
        const verificationAfter = cursor(params.verificationCursor);
        const result = await withTenantContext(
          scope.organizationId,
          async (tx) => {
            const row = await tx.emailDispatch.findFirst({
              where: {
                id,
                scope: "TENANT",
                organizationId: scope.organizationId,
              },
              include: includeCounts,
            });
            if (!row)
              throw new InspectionError(404, "EMAIL_DISPATCH_NOT_FOUND");
            const [attempts, receipts, verifications] = await Promise.all([
              tx.emailDispatchAttempt.findMany({
                where: {
                  dispatchId: id,
                  ...(attemptAfter ? { number: { lt: attemptAfter } } : {}),
                },
                select: {
                  id: true,
                  number: true,
                  state: true,
                  providerMessageId: true,
                  errorCode: true,
                  startedAt: true,
                  completedAt: true,
                },
                orderBy: { number: "desc" },
                take: pageSize + 1,
              }),
              tx.emailDispatchProviderReceipt.findMany({
                where: {
                  dispatchId: id,
                  ...(after
                    ? {
                        OR: [
                          { occurredAt: { lt: new Date(after.at) } },
                          {
                            occurredAt: new Date(after.at),
                            id: { lt: after.id },
                          },
                        ],
                      }
                    : {}),
                },
                select: {
                  id: true,
                  eventId: true,
                  eventType: true,
                  status: true,
                  providerMessageId: true,
                  errorCode: true,
                  occurredAt: true,
                  receivedAt: true,
                  processedAt: true,
                },
                orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
                take: pageSize + 1,
              }),
              tx.emailDispatchVerification.findMany({
                where: {
                  dispatchId: id,
                  ...(verificationAfter
                    ? {
                        OR: [
                          { createdAt: { lt: new Date(verificationAfter.at) } },
                          {
                            createdAt: new Date(verificationAfter.at),
                            id: { lt: verificationAfter.id },
                          },
                        ],
                      }
                    : {}),
                },
                orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                take: pageSize + 1,
              }),
            ]);
            const visibleAttempts = attempts.slice(0, pageSize),
              visibleReceipts = receipts.slice(0, pageSize),
              lastReceipt = visibleReceipts.at(-1);
            return {
              item: item(row, previewKeys(options.keys)),
              attempts: visibleAttempts,
              receipts: visibleReceipts,
              verifications: verifications
                .slice(0, pageSize)
                .map(emailVerificationSummary),
              nextVerification:
                verifications.length > pageSize
                  ? encode(
                      verifications[pageSize - 1]!,
                      verifications[pageSize - 1]!.createdAt,
                    )
                  : null,
              nextAttempt:
                attempts.length > pageSize
                  ? visibleAttempts.at(-1)!.number
                  : null,
              nextReceipt:
                receipts.length > pageSize && lastReceipt
                  ? encode(lastReceipt, lastReceipt.occurredAt)
                  : null,
            };
          },
          prisma,
        );
        return json(result);
      } catch (error) {
        return fail(error);
      }
    },
    async VERIFY(req: NextRequest, id: string) {
      try {
        query(req, []);
        if (!hasSameRequestOrigin(req))
          throw new InspectionError(403, "ORIGIN_FORBIDDEN");
        const scope = await authority(true);
        z.string()
          .regex(/^[A-Za-z0-9_-]{1,200}$/)
          .parse(id);
        const body = z
          .object({
            providerMessageId: z
              .string()
              .regex(/^[A-Za-z0-9_.:-]{1,256}$/)
              .optional(),
          })
          .strict()
          .parse(await command(req));
        const verification = await (
          options.verifier ?? new EmailProviderVerification()
        ).verify(
          { kind: "TENANT", organizationId: scope.organizationId },
          id,
          scope.actorId,
          body.providerMessageId,
        );
        return json({ verification });
      } catch (error) {
        return fail(error);
      }
    },
    async APPLY(req: NextRequest, id: string) {
      try {
        query(req, []);
        if (!hasSameRequestOrigin(req))
          throw new InspectionError(403, "ORIGIN_FORBIDDEN");
        const scope = await authority(true);
        z.string()
          .regex(/^[A-Za-z0-9_-]{1,200}$/)
          .parse(id);
        const body = z
          .object({
            verificationId: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
          })
          .strict()
          .parse(await command(req));
        const verification = await (
          options.verifier ?? new EmailProviderVerification()
        ).apply(
          { kind: "TENANT", organizationId: scope.organizationId },
          id,
          body.verificationId,
          scope.actorId,
        );
        return json({ verification });
      } catch (error) {
        return fail(error);
      }
    },
  };
}
