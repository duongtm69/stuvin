import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  platformPrisma,
  prisma,
  type PrismaClient,
  type EmailDispatchState,
} from "@stuvin/db";
import { authorityTransaction, type EmailAuthority } from "./email-journal.ts";
import { emailRecipientHash } from "./email-protocol.ts";

export interface EmailReceiptHeaders {
  id: string;
  timestamp: string;
  signature: string;
}
export class EmailReceiptError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
    this.name = "EmailReceiptError";
  }
}
function signingKey(secret: string | undefined): Buffer {
  if (!secret || !/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(secret))
    throw new EmailReceiptError("EMAIL_RECEIPT_SIGNING_KEY_REQUIRED", 503);
  const key = Buffer.from(secret.slice(6), "base64");
  if (
    key.length < 16 ||
    key.toString("base64").replace(/=+$/, "") !==
      secret.slice(6).replace(/=+$/, "")
  )
    throw new EmailReceiptError("EMAIL_RECEIPT_SIGNING_KEY_INVALID", 503);
  return key;
}
/** Svix signs the unchanged bytes as id.timestamp.body; the timestamp is the delivery attempt time. */
export function verifyEmailReceiptSignature(
  rawBody: Uint8Array,
  headers: EmailReceiptHeaders,
  secrets: { current: string | undefined; previous?: string | undefined },
  now = Date.now(),
) {
  const keys = [
    signingKey(secrets.current),
    ...(secrets.previous ? [signingKey(secrets.previous)] : []),
  ];
  if (
    !/^[A-Za-z0-9_-]{1,255}$/.test(headers.id) ||
    !/^\d{1,12}$/.test(headers.timestamp) ||
    Math.abs(now / 1000 - Number(headers.timestamp)) > 300 ||
    headers.signature.length > 4096
  )
    return false;
  const prefix = `${headers.id}.${headers.timestamp}.`;
  const candidates = headers.signature.split(" ").slice(0, 32);
  return keys.some((key) => {
    const expected = createHmac("sha256", key)
      .update(prefix)
      .update(rawBody)
      .digest();
    return candidates.some((part) => {
      if (!/^v1,[A-Za-z0-9+/]{43}=$/.test(part)) return false;
      const signature = Buffer.from(part.slice(3), "base64");
      return (
        signature.length === expected.length &&
        timingSafeEqual(signature, expected)
      );
    });
  });
}

const envelope = z.object({
  type: z.string().min(1).max(80),
  created_at: z.string().datetime({ offset: true }),
  data: z.unknown(),
});
const dataSchema = z.object({
  email_id: z
    .string()
    .min(1)
    .max(256)
    .regex(/^[A-Za-z0-9_.:-]+$/),
  created_at: z.string().datetime({ offset: true }),
  to: z.array(z.string().email().max(254)).length(1),
  tags: z.record(z.string().max(256)).optional(),
});
const eventStates: Readonly<Record<string, EmailDispatchState>> = {
  "email.sent": "SENT",
  "email.delivered": "DELIVERED",
  "email.bounced": "BOUNCED",
  "email.failed": "FAILED",
  "email.complained": "COMPLAINED",
};
const priority: Partial<Record<EmailDispatchState, number>> = {
  SENT: 1,
  DELIVERED: 2,
  FAILED: 3,
  BOUNCED: 4,
  COMPLAINED: 5,
};
export interface EmailReceiptOptions {
  db?: PrismaClient;
  appDb?: PrismaClient;
  currentSecret?: string;
  previousSecret?: string;
}

export class EmailReceiptService {
  private readonly db: PrismaClient;
  private readonly appDb: PrismaClient;
  constructor(private readonly options: EmailReceiptOptions = {}) {
    this.db = options.db ?? platformPrisma;
    this.appDb = options.appDb ?? prisma;
  }

  async handle(rawBody: Uint8Array, headers: EmailReceiptHeaders) {
    if (rawBody.byteLength > 262144)
      throw new EmailReceiptError("EMAIL_RECEIPT_TOO_LARGE", 413);
    if (
      !verifyEmailReceiptSignature(rawBody, headers, {
        current:
          this.options.currentSecret ?? process.env.EMAIL_RESEND_WEBHOOK_SECRET,
        previous:
          this.options.previousSecret ??
          process.env.EMAIL_RESEND_WEBHOOK_PREVIOUS_SECRET,
      })
    )
      throw new EmailReceiptError("EMAIL_RECEIPT_SIGNATURE_INVALID", 401);
    let parsed: z.infer<typeof envelope>, data: z.infer<typeof dataSchema>;
    try {
      parsed = envelope.parse(
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBody)),
      );
      if (!Object.hasOwn(eventStates, parsed.type))
        return { status: "IGNORED" as const };
      data = dataSchema.parse(parsed.data);
    } catch {
      throw new EmailReceiptError("EMAIL_RECEIPT_PAYLOAD_INVALID", 400);
    }
    // A shared provider account also emits Marketing events; its own webhook owns those.
    if (data.tags?.stuvin_delivery) {
      if (data.tags.stuvin_journal)
        throw new EmailReceiptError("EMAIL_RECEIPT_CORRELATION_INVALID", 400);
      return { status: "IGNORED" as const };
    }
    const occurredAt = new Date(parsed.created_at),
      emailCreatedAt = new Date(data.created_at);
    if (
      occurredAt.getTime() > Date.now() + 300000 ||
      emailCreatedAt.getTime() > occurredAt.getTime() + 300000
    )
      throw new EmailReceiptError("EMAIL_RECEIPT_TIMESTAMP_INVALID", 400);
    const deliveryKey = data.tags?.stuvin_journal ?? null;
    if (deliveryKey !== null && !/^email-[a-f0-9]{64}$/.test(deliveryKey))
      throw new EmailReceiptError("EMAIL_RECEIPT_CORRELATION_INVALID", 400);
    const bodyHash = createHash("sha256").update(rawBody).digest("hex");
    // Verified integration ingress owns this minimal global inbox. No unverified or raw payload is stored.
    const receipt = await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify(["email-receipt", headers.id])},0))`;
      const existing = await tx.emailDispatchProviderReceipt.findUnique({
        where: {
          provider_eventId: { provider: "RESEND", eventId: headers.id },
        },
      });
      if (existing) {
        if (existing.bodyHash !== bodyHash)
          throw new EmailReceiptError("EMAIL_RECEIPT_EVENT_CONFLICT", 409);
        return existing;
      }
      return tx.emailDispatchProviderReceipt.create({
        data: {
          eventId: headers.id,
          eventType: parsed.type,
          bodyHash,
          providerMessageId: data.email_id,
          deliveryKey,
          recipientHash: emailRecipientHash(data.to[0]!),
          occurredAt,
          emailCreatedAt,
        },
      });
    });
    return this.applyStored(receipt.id);
  }

  /** Only verified persisted metadata is eligible for background reconciliation. Never accepts a raw provider event. */
  async applyStored(
    id: string,
  ): Promise<{ status: "APPLIED" | "IGNORED" | "UNMATCHED" }> {
    const event = await this.db.emailDispatchProviderReceipt.findUnique({
      where: { id },
    });
    if (!event) throw new EmailReceiptError("EMAIL_RECEIPT_NOT_FOUND", 404);
    if (event.status === "CONFLICT")
      throw new EmailReceiptError("EMAIL_RECEIPT_CORRELATION_CONFLICT", 409);
    if (event.status === "APPLIED" || event.status === "IGNORED")
      return { status: event.status };
    const targets = await this.db.emailDispatch.findMany({
      where: {
        provider: "RESEND",
        OR: [
          { providerMessageId: event.providerMessageId },
          ...(event.deliveryKey ? [{ deliveryKey: event.deliveryKey }] : []),
        ],
      },
      select: {
        id: true,
        scope: true,
        organizationId: true,
        userId: true,
        providerMessageId: true,
        deliveryKey: true,
      },
      take: 2,
    });
    const markGlobalConflict = async () => {
      await this.db.emailDispatchProviderReceipt.updateMany({
        where: { id, status: "RECEIVED" },
        data: {
          status: "CONFLICT",
          errorCode: "EMAIL_RECEIPT_CORRELATION_CONFLICT",
          processedAt: new Date(),
        },
      });
      throw new EmailReceiptError("EMAIL_RECEIPT_CORRELATION_CONFLICT", 409);
    };
    if (!targets.length) {
      await this.db.emailDispatchProviderReceipt.updateMany({
        where: { id, status: "RECEIVED" },
        data: { errorCode: "EMAIL_RECEIPT_UNMATCHED", updatedAt: new Date() },
      });
      return { status: "UNMATCHED" };
    }
    if (targets.length !== 1) return markGlobalConflict();
    const target = targets[0]!;
    if (
      (event.deliveryKey && event.deliveryKey !== target.deliveryKey) ||
      (target.providerMessageId &&
        target.providerMessageId !== event.providerMessageId) ||
      (event.dispatchId && event.dispatchId !== target.id)
    )
      return markGlobalConflict();
    // Binding only identifies authority. The command and immutable correlation are rechecked under app-role RLS below.
    await this.db.emailDispatchProviderReceipt.updateMany({
      where: { id, status: "RECEIVED", dispatchId: null },
      data: { dispatchId: target.id },
    });
    const scope: EmailAuthority =
      target.scope === "TENANT" && target.organizationId
        ? { kind: "TENANT", organizationId: target.organizationId }
        : target.scope === "ACCOUNT" && target.userId
          ? { kind: "ACCOUNT", userId: target.userId }
          : (() => {
              throw new EmailReceiptError(
                "EMAIL_RECEIPT_AUTHORITY_INVALID",
                409,
              );
            })();
    return authorityTransaction<{
      status: "APPLIED" | "IGNORED" | "UNMATCHED" | "CONFLICT";
    }>(this.appDb, scope, async (tx) => {
      await tx.$queryRaw`SELECT id FROM email_dispatches WHERE id=${target.id} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM email_dispatch_provider_receipts WHERE id=${id} FOR UPDATE`;
      const row = await tx.emailDispatch.findUnique({
          where: { id: target.id },
        }),
        lockedEvent = await tx.emailDispatchProviderReceipt.findUnique({
          where: { id },
        });
      if (!row || !lockedEvent || lockedEvent.dispatchId !== row.id)
        throw new EmailReceiptError("EMAIL_RECEIPT_NOT_REGISTERED", 503);
      if (lockedEvent.status === "APPLIED" || lockedEvent.status === "IGNORED")
        return { status: lockedEvent.status };
      if (lockedEvent.status === "CONFLICT")
        throw new EmailReceiptError("EMAIL_RECEIPT_CORRELATION_CONFLICT", 409);
      const conflict =
        row.deliveryConflict ||
        (row.providerMessageId &&
          row.providerMessageId !== event.providerMessageId) ||
        (event.deliveryKey && row.deliveryKey !== event.deliveryKey) ||
        (row.recipientHash && row.recipientHash !== event.recipientHash) ||
        (row.protocolVersion === 1 &&
          row.providerMessageId !== event.providerMessageId) ||
        (row.firstAttemptAt &&
          event.emailCreatedAt.getTime() <
            row.firstAttemptAt.getTime() - 300000);
      if (conflict) {
        await tx.emailDispatchProviderReceipt.update({
          where: { id },
          data: {
            status: "CONFLICT",
            errorCode: "EMAIL_RECEIPT_CORRELATION_CONFLICT",
            processedAt: new Date(),
          },
        });
        // Commit the conflict evidence; handle() reports it after this transaction.
        return { status: "CONFLICT" as const };
      }
      const attempts = await tx.emailDispatchAttempt.count({
        where: { dispatchId: row.id },
      });
      if (
        !row.firstAttemptAt ||
        row.attemptCount === 0 ||
        (attempts === 0 && !row.attemptProofRegistered)
      ) {
        await tx.emailDispatchProviderReceipt.update({
          where: { id },
          data: {
            errorCode: "EMAIL_ATTEMPT_NOT_REGISTERED",
            updatedAt: new Date(),
          },
        });
        return { status: "UNMATCHED" as const };
      }
      const incoming = eventStates[event.eventType]!;
      const rank = priority[incoming]!,
        currentRank = priority[row.state] ?? 0;
      const apply =
        rank > currentRank ||
        (rank === currentRank &&
          (!row.deliveryEventAt || event.occurredAt >= row.deliveryEventAt));
      const deliveredAt =
        incoming === "DELIVERED" &&
        (!row.deliveredAt || event.occurredAt < row.deliveredAt)
          ? event.occurredAt
          : row.deliveredAt;
      const acceptedAt =
        !row.acceptedAt || event.emailCreatedAt < row.acceptedAt
          ? event.emailCreatedAt
          : row.acceptedAt;
      await tx.emailDispatch.update({
        where: { id: row.id },
        data: {
          providerMessageId: event.providerMessageId,
          acceptedAt,
          deliveredAt,
          leaseToken: null,
          leaseExpiresAt: null,
          ...(apply
            ? {
                state: incoming,
                historyClosedAt: incoming === "SENT" ? null : new Date(),
                deliveryEventAt: event.occurredAt,
                errorCode:
                  incoming === "BOUNCED"
                    ? "PROVIDER_BOUNCED"
                    : incoming === "FAILED"
                      ? "PROVIDER_DELIVERY_FAILED"
                      : incoming === "COMPLAINED"
                        ? "PROVIDER_COMPLAINT"
                        : null,
              }
            : {}),
        },
      });
      // Preserve HTTP history. A receipt proves the command, not the in-flight HTTP response.
      await tx.emailDispatchAttempt.updateMany({
        where: { dispatchId: row.id, state: "PROCESSING" },
        data: {
          state: "UNKNOWN",
          errorCode: "RECEIPT_BEFORE_TRANSPORT_RESULT",
          completedAt: new Date(),
        },
      });
      const status = apply ? ("APPLIED" as const) : ("IGNORED" as const);
      await tx.emailDispatchProviderReceipt.update({
        where: { id },
        data: { status, errorCode: null, processedAt: new Date() },
      });
      return { status };
    }).then((result) => {
      if (result.status === "CONFLICT")
        throw new EmailReceiptError("EMAIL_RECEIPT_CORRELATION_CONFLICT", 409);
      return { status: result.status };
    });
  }

  async reconcilePending(limit = 50) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new EmailReceiptError("EMAIL_RECEIPT_BATCH_INVALID", 400);
    const rows = await this.db.emailDispatchProviderReceipt.findMany({
      where: { status: "RECEIVED" },
      select: { id: true },
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
      take: limit,
    });
    const result = {
      scanned: rows.length,
      applied: 0,
      ignored: 0,
      unmatched: 0,
      failures: 0,
    };
    for (const row of rows) {
      try {
        const outcome = await this.applyStored(row.id);
        result[
          outcome.status === "APPLIED"
            ? "applied"
            : outcome.status === "IGNORED"
              ? "ignored"
              : "unmatched"
        ]++;
      } catch {
        result.failures++;
        await this.db.emailDispatchProviderReceipt.updateMany({
          where: { id: row.id, status: "RECEIVED" },
          data: {
            errorCode: "EMAIL_RECEIPT_PROCESSING_FAILED",
            updatedAt: new Date(),
          },
        });
      }
    }
    return result;
  }
}
