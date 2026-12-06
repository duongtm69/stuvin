import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";
import {
  prisma,
  type Prisma,
  type PrismaClient,
  type EmailDispatch,
} from "@stuvin/db";
import { z } from "zod";
import { passwordResetTokenDigest } from "@stuvin/crypto";
import {
  emailDeliveryKey,
  emailRecipientHash,
  type EmailWireMetadata,
} from "./email-protocol.ts";

export type EmailAuthority =
  | { kind: "TENANT"; organizationId: string }
  | { kind: "ACCOUNT"; userId: string };

const payloadSchema = z
  .object({
    from: z
      .string()
      .min(3)
      .max(320)
      .refine((value) => !/[\r\n]/.test(value)),
    to: z.string().email().max(254),
    subject: z
      .string()
      .min(1)
      .max(998)
      .refine((value) => !/[\r\n]/.test(value)),
    html: z.string().min(1).max(500_000).optional(),
    text: z.string().min(1).max(100_000).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.html || value.text));
export type JournalEmailPayload = z.infer<typeof payloadSchema>;
export type EnqueueEmail = {
  commandKey: string;
  purpose: string;
  payload: JournalEmailPayload;
  expiresAt: Date;
};
export class EmailJournalError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "EmailJournalError";
  }
}

export interface EmailPayloadKeys {
  currentId: string;
  keys: Readonly<Record<string, string>>;
}

export function emailPayloadKeys(
  env: NodeJS.ProcessEnv = process.env,
): EmailPayloadKeys {
  const currentId = env.EMAIL_PAYLOAD_ENCRYPTION_KEY_ID;
  const key = env.EMAIL_PAYLOAD_ENCRYPTION_KEY;
  if (
    !currentId ||
    !/^[A-Za-z0-9._-]{1,64}$/.test(currentId) ||
    !key ||
    !/^[a-f0-9]{64}$/i.test(key)
  )
    throw new EmailJournalError("EMAIL_PAYLOAD_KEY_REQUIRED");
  let previous: Record<string, string> = {};
  if (env.EMAIL_PAYLOAD_PREVIOUS_KEYS) {
    try {
      previous = z
        .record(
          z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
          z.string().regex(/^[a-f0-9]{64}$/i),
        )
        .parse(JSON.parse(env.EMAIL_PAYLOAD_PREVIOUS_KEYS));
    } catch {
      throw new EmailJournalError("EMAIL_PAYLOAD_KEYRING_INVALID");
    }
    if (previous[currentId] && previous[currentId] !== key)
      throw new EmailJournalError("EMAIL_PAYLOAD_KEYRING_INVALID");
  }
  return { currentId, keys: { ...previous, [currentId]: key } };
}

const authoritySchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("TENANT"),
      organizationId: z.string().min(1).max(200),
    })
    .strict(),
  z
    .object({ kind: z.literal("ACCOUNT"), userId: z.string().min(1).max(200) })
    .strict(),
]);
function scopeKey(scope: EmailAuthority) {
  const valid = authoritySchema.parse(scope);
  return valid.kind === "TENANT"
    ? `tenant:${valid.organizationId}`
    : `account:${valid.userId}`;
}
export async function authorityTransaction<T>(
  db: PrismaClient,
  scope: EmailAuthority,
  run: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  scopeKey(scope);
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_organization_id','',true),set_config('app.current_user_id','',true)`;
      if (scope.kind === "TENANT")
        await tx.$executeRaw`SELECT set_config('app.current_organization_id',${scope.organizationId},true)`;
      else
        await tx.$executeRaw`SELECT set_config('app.current_user_id',${scope.userId},true)`;
      return run(tx);
    },
    { maxWait: 5000, timeout: 5000 },
  );
}

function resetCredential(
  payload: JournalEmailPayload,
): { email: string; token: string } | null {
  const credentials = new Map<string, { email: string; token: string }>();
  for (const match of `${payload.html ?? ""}\n${payload.text ?? ""}`.matchAll(
    /https?:\/\/[^\s"'<>]+/g,
  )) {
    try {
      const url = new URL(match[0].replaceAll("&amp;", "&"));
      if (url.pathname !== "/reset-password") continue;
      const fields = new URLSearchParams(url.hash.slice(1));
      const token = fields.get("token"),
        email = fields.get("email");
      if (
        !token ||
        !/^rst_[a-f0-9]{48}$/.test(token) ||
        !email ||
        email.trim().toLowerCase() !== payload.to.trim().toLowerCase()
      )
        return null;
      credentials.set(JSON.stringify([email.toLowerCase(), token]), {
        email: email.toLowerCase(),
        token,
      });
    } catch {
      return null;
    }
  }
  return credentials.size === 1 ? [...credentials.values()][0]! : null;
}

/** Metadata-only recovery works even when the payload key or provider is unavailable. */
export class EmailJournalMaintenance {
  constructor(private readonly db: PrismaClient = prisma) {}
  async run(scope: EmailAuthority, id: string) {
    return authorityTransaction(this.db, scope, async (tx) => {
      await tx.$queryRaw`SELECT id FROM email_dispatches WHERE id=${id} FOR UPDATE`;
      let row = await tx.emailDispatch.findUnique({ where: { id } });
      if (!row) throw new EmailJournalError("EMAIL_DISPATCH_NOT_FOUND");
      const now = new Date();
      let recovered = 0,
        purged = 0;
      if (
        row.state === "PROCESSING" &&
        (!row.leaseExpiresAt || row.leaseExpiresAt <= now)
      ) {
        await tx.emailDispatchAttempt.updateMany({
          where: { dispatchId: id, state: "PROCESSING" },
          data: {
            state: "UNKNOWN",
            errorCode: "WORKER_LEASE_EXPIRED",
            completedAt: now,
          },
        });
        row = await tx.emailDispatch.update({
          where: { id },
          data: {
            state: "UNKNOWN",
            errorCode: "WORKER_LEASE_EXPIRED",
            leaseToken: null,
            leaseExpiresAt: null,
          },
        });
        recovered = 1;
      }
      if (
        row.payloadCiphertext &&
        row.payloadExpiresAt <= now &&
        row.state !== "PROCESSING"
      ) {
        const unsent = row.state === "PENDING" || row.state === "REJECTED";
        row = await tx.emailDispatch.update({
          where: { id },
          data: {
            payloadCiphertext: null,
            ...(unsent
              ? {
                  state: "EXPIRED",
                  errorCode: "EMAIL_PAYLOAD_EXPIRED",
                  historyClosedAt: now,
                }
              : {}),
          },
        });
        purged = 1;
      }
      return { ...emailDispatchReceipt(row), recovered, purged };
    });
  }
  async notePendingFailure(
    scope: EmailAuthority,
    id: string,
    code: "EMAIL_WORKER_CONFIG_REQUIRED" | "EMAIL_WORKER_PROCESSING_FAILED",
  ) {
    return authorityTransaction(this.db, scope, (tx) =>
      tx.emailDispatch.updateMany({
        where: { id, state: "PENDING" },
        data: { errorCode: code, updatedAt: new Date() },
      }),
    );
  }
}
function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
function canonicalPayload(payload: JournalEmailPayload) {
  const valid = payloadSchema.parse(payload);
  return {
    from: valid.from,
    to: valid.to,
    subject: valid.subject,
    ...(valid.html ? { html: valid.html } : {}),
    ...(valid.text ? { text: valid.text } : {}),
  };
}
function aad(
  row: Pick<
    EmailDispatch,
    "id" | "scopeKey" | "purpose" | "payloadHash" | "payloadKeyId"
  >,
) {
  return Buffer.from(
    JSON.stringify([
      "STUVIN_EMAIL_PAYLOAD_V1",
      row.scopeKey,
      row.id,
      row.purpose,
      row.payloadHash,
      row.payloadKeyId,
    ]),
  );
}
function encryptionKey(keys: EmailPayloadKeys, id: string) {
  const key = keys.keys[id];
  if (!key || !/^[a-f0-9]{64}$/i.test(key))
    throw new EmailJournalError("EMAIL_PAYLOAD_KEY_UNAVAILABLE");
  return Buffer.from(key, "hex");
}
function encryptPayload(
  raw: string,
  keys: EmailPayloadKeys,
  row: Parameters<typeof aad>[0],
) {
  const iv = randomBytes(12),
    cipher = createCipheriv(
      "aes-256-gcm",
      encryptionKey(keys, row.payloadKeyId),
      iv,
    );
  cipher.setAAD(aad(row));
  const encrypted = Buffer.concat([cipher.update(raw, "utf8"), cipher.final()]);
  return JSON.stringify({
    v: 1,
    iv: iv.toString("base64url"),
    ciphertext: encrypted.toString("base64url"),
    tag: cipher.getAuthTag().toString("base64url"),
  });
}
function decryptPayload(
  row: EmailDispatch,
  keys: EmailPayloadKeys,
): JournalEmailPayload {
  if (!row.payloadCiphertext)
    throw new EmailJournalError("EMAIL_PAYLOAD_EXPIRED");
  try {
    const envelope = z
      .object({
        v: z.literal(1),
        iv: z.string().regex(/^[A-Za-z0-9_-]{16}$/),
        ciphertext: z
          .string()
          .regex(/^[A-Za-z0-9_-]+$/)
          .max(1_000_000),
        tag: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
      })
      .strict()
      .parse(JSON.parse(row.payloadCiphertext));
    const decipher = createDecipheriv(
      "aes-256-gcm",
      encryptionKey(keys, row.payloadKeyId),
      Buffer.from(envelope.iv, "base64url"),
    );
    decipher.setAAD(aad(row));
    decipher.setAuthTag(Buffer.from(envelope.tag, "base64url"));
    const raw = Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, "base64url")),
      decipher.final(),
    ]).toString("utf8");
    const payload = canonicalPayload(payloadSchema.parse(JSON.parse(raw)));
    if (digest(JSON.stringify([row.purpose, payload])) !== row.payloadHash)
      throw new Error("Payload mismatch");
    return payload;
  } catch {
    throw new EmailJournalError("EMAIL_PAYLOAD_UNREADABLE");
  }
}

type DispatchOutcome =
  | { state: "SENT"; messageId: string }
  | { state: "REJECTED" | "UNKNOWN"; errorCode: string };
export interface JournalEmailTransport {
  readonly provider: "RESEND";
  send(
    payload: JournalEmailPayload,
    idempotencyKey: string,
    metadata?: EmailWireMetadata,
  ): Promise<DispatchOutcome>;
}

/** Provider acceptance is SENT. Delivery requires a separately verified receipt. */
export class ResendJournalTransport implements JournalEmailTransport {
  readonly provider = "RESEND" as const;
  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    if (!apiKey.trim())
      throw new EmailJournalError("EMAIL_PROVIDER_NOT_CONFIGURED");
  }
  async send(
    payload: JournalEmailPayload,
    idempotencyKey: string,
    metadata: EmailWireMetadata = { protocolVersion: 1, deliveryKey: null },
  ): Promise<DispatchOutcome> {
    if (
      ![1, 2].includes(metadata.protocolVersion) ||
      (metadata.protocolVersion === 2 &&
        metadata.deliveryKey !==
          emailDeliveryKey(idempotencyKey.slice("email/".length)))
    )
      throw new EmailJournalError("EMAIL_WIRE_PROTOCOL_INVALID");
    try {
      const response = await this.fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
        headers: {
          authorization: `Bearer ${this.apiKey}`,
          "content-type": "application/json",
          "idempotency-key": idempotencyKey,
        },
        body: JSON.stringify({
          ...payload,
          to: [payload.to],
          ...(metadata.protocolVersion === 2
            ? {
                tags: [{ name: "stuvin_journal", value: metadata.deliveryKey }],
              }
            : {}),
        }),
      });
      // Never persist provider error bodies: they may echo a recipient or reset URL.
      if (!response.ok) {
        await response.body?.cancel();
        return {
          state:
            response.status >= 400 &&
            response.status < 500 &&
            ![408, 409].includes(response.status)
              ? "REJECTED"
              : "UNKNOWN",
          errorCode: `PROVIDER_HTTP_${response.status}`,
        };
      }
      const accepted = z
        .object({ id: z.string().trim().min(1).max(256) })
        .passthrough()
        .safeParse(await response.json());
      return accepted.success
        ? { state: "SENT", messageId: accepted.data.id }
        : { state: "UNKNOWN", errorCode: "PROVIDER_RECEIPT_INVALID" };
    } catch {
      return { state: "UNKNOWN", errorCode: "PROVIDER_RESPONSE_UNKNOWN" };
    }
  }
}

export function emailDispatchReceipt(row: EmailDispatch) {
  return {
    id: row.id,
    state: row.state,
    success: row.state === "SENT" || row.state === "DELIVERED",
    providerMessageId: row.providerMessageId,
    errorCode: row.errorCode,
  };
}

/** Invoke only after an authorized RLS query. Never return the decrypted email body. */
export function emailDispatchListItem(
  row: EmailDispatch,
  keys?: EmailPayloadKeys,
  hasConflictingReceipt = false,
) {
  let preview: { recipientEmail: string; subject: string } | null = null;
  if (keys && row.payloadCiphertext && row.payloadExpiresAt > new Date()) {
    try {
      const payload = decryptPayload(row, keys);
      preview = { recipientEmail: payload.to, subject: payload.subject };
    } catch {
      /* Missing/rotated keys do not expose ciphertext or provider error bodies. */
    }
  }
  const canRetry = Boolean(
    preview &&
    !row.deliveryConflict &&
    !hasConflictingReceipt &&
    row.state === "REJECTED" &&
    row.replayUntil &&
    row.replayUntil > new Date(),
  );
  return {
    ...emailDispatchReceipt(row),
    source: "JOURNAL" as const,
    status: row.state,
    recipientEmail: preview?.recipientEmail ?? null,
    subject: preview?.subject ?? null,
    payloadAvailable: Boolean(preview),
    canRetry,
    canResume: Boolean(
      preview &&
      row.state === "PENDING" &&
      !row.deliveryConflict &&
      !hasConflictingReceipt,
    ),
    deliveryConflict: row.deliveryConflict,
    needsAttention:
      row.deliveryConflict ||
      hasConflictingReceipt ||
      row.state === "UNKNOWN" ||
      row.errorCode === "EMAIL_HISTORY_PROOF_MISSING",
    provider: row.provider,
    createdAt: row.createdAt,
    sentAt: row.acceptedAt,
    deliveredAt: row.deliveredAt,
    retryCount: Math.max(0, row.attemptCount - 1),
  };
}

/** All entry points require account/tenant authority obtained by the calling application. */
export class EmailJournal {
  constructor(
    private readonly keys: EmailPayloadKeys,
    private readonly db: PrismaClient = prisma,
    private readonly invoiceReminderPolicy?: (tx: Prisma.TransactionClient, dispatchId: string) => Promise<string | null>,
  ) {
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(keys.currentId))
      throw new EmailJournalError("EMAIL_PAYLOAD_KEY_REQUIRED");
    encryptionKey(keys, keys.currentId);
  }
  private context<T>(
    scope: EmailAuthority,
    run: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    return authorityTransaction(this.db, scope, run);
  }
  async enqueue(scope: EmailAuthority, input: EnqueueEmail) {
    return this.context(scope, (tx) =>
      this.enqueueInTransaction(tx, scope, input),
    );
  }
  /** Used by token issuance so the token and encrypted email command can commit together. */
  async enqueueInTransaction(
    tx: Prisma.TransactionClient,
    scope: EmailAuthority,
    input: EnqueueEmail,
  ) {
    const key = scopeKey(scope);
    if (
      !/^[A-Za-z0-9:._/-]{1,200}$/.test(input.commandKey) ||
      !/^[A-Za-z0-9._-]{1,80}$/.test(input.purpose)
    )
      throw new EmailJournalError("EMAIL_COMMAND_INVALID");
    const payload = canonicalPayload(input.payload),
      raw = JSON.stringify(payload);
    if (Buffer.byteLength(raw, "utf8") > 600_000)
      throw new EmailJournalError("EMAIL_PAYLOAD_TOO_LARGE");
    const payloadHash = digest(JSON.stringify([input.purpose, payload]));
    // Serialize the key before create; a unique error must not abort an enclosing issuance transaction.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify(["email-command", key, input.commandKey])},0))`;
    const existing = await tx.emailDispatch.findUnique({
      where: {
        scopeKey_commandKey: { scopeKey: key, commandKey: input.commandKey },
      },
    });
    if (existing) {
      if (existing.payloadHash !== payloadHash)
        throw new EmailJournalError("EMAIL_COMMAND_CONFLICT");
      return emailDispatchReceipt(existing);
    }
    const now = Date.now();
    if (
      !Number.isFinite(input.expiresAt.getTime()) ||
      input.expiresAt.getTime() <= now ||
      input.expiresAt.getTime() > now + 7 * 86400_000
    )
      throw new EmailJournalError("EMAIL_EXPIRY_INVALID");
    const id = randomUUID(),
      row = {
        id,
        scopeKey: key,
        purpose: input.purpose,
        payloadHash,
        payloadKeyId: this.keys.currentId,
      };
    const created = await tx.emailDispatch.create({
      data: {
        ...row,
        protocolVersion: 2,
        deliveryKey: emailDeliveryKey(id),
        recipientHash: emailRecipientHash(payload.to),
        scope: scope.kind,
        organizationId: scope.kind === "TENANT" ? scope.organizationId : null,
        userId: scope.kind === "ACCOUNT" ? scope.userId : null,
        commandKey: input.commandKey,
        payloadExpiresAt: input.expiresAt,
        payloadCiphertext: encryptPayload(raw, this.keys, row),
      },
    });
    return emailDispatchReceipt(created);
  }
  private async locked(tx: Prisma.TransactionClient, id: string) {
    await tx.$queryRaw`SELECT id FROM email_dispatches WHERE id=${id} FOR UPDATE`;
    const row = await tx.emailDispatch.findUnique({ where: { id } });
    if (!row) throw new EmailJournalError("EMAIL_DISPATCH_NOT_FOUND");
    return row;
  }
  async get(scope: EmailAuthority, id: string) {
    return this.context(scope, async (tx) => {
      const row = await tx.emailDispatch.findUnique({ where: { id } });
      if (!row) throw new EmailJournalError("EMAIL_DISPATCH_NOT_FOUND");
      return emailDispatchReceipt(row);
    });
  }
  async dispatch(
    scope: EmailAuthority,
    id: string,
    transport: JournalEmailTransport,
  ) {
    return this.process(scope, id, transport);
  }
  private async process(
    scope: EmailAuthority,
    id: string,
    transport: JournalEmailTransport,
    retryCommandKey?: string,
  ) {
    const claim = await this.context<
      | { receipt: ReturnType<typeof emailDispatchReceipt> }
      | {
          payload: JournalEmailPayload;
          leaseToken: string;
          metadata: EmailWireMetadata;
        }
    >(scope, async (tx) => {
      const pointer = await tx.emailDispatch.findUnique({
        where: { id },
        select: { purpose: true, userId: true, state: true },
      });
      if (!pointer) throw new EmailJournalError("EMAIL_DISPATCH_NOT_FOUND");
      if (pointer.purpose === "password_reset_request" && pointer.userId) {
        // Issuer/consumer take this user lock before touching credentials or journal rows.
        await tx.$queryRaw`SELECT id FROM users WHERE id=${pointer.userId} FOR UPDATE`;
      }
      // Business locks come before the journal lock. Every dispatch entry point uses this check.
      let reminderCancellation: string | null = null;
      if (pointer.purpose === "invoice_payment_reminder" && ["PENDING", "REJECTED"].includes(pointer.state)) {
        if (!this.invoiceReminderPolicy) throw new EmailJournalError("EMAIL_INVOICE_REMINDER_POLICY_REQUIRED");
        reminderCancellation = await this.invoiceReminderPolicy(tx, id);
      }
      const row = await this.locked(tx, id),
        now = new Date();
      if (row.provider !== transport.provider)
        throw new EmailJournalError("EMAIL_PROVIDER_MISMATCH");
      if (
        row.state === "PROCESSING" &&
        row.leaseExpiresAt &&
        row.leaseExpiresAt <= now
      ) {
        await tx.emailDispatchAttempt.updateMany({
          where: {
            dispatchId: id,
            leaseToken: row.leaseToken ?? "",
            state: "PROCESSING",
          },
          data: {
            state: "UNKNOWN",
            errorCode: "WORKER_LEASE_EXPIRED",
            completedAt: now,
          },
        });
        const stale = await tx.emailDispatch.update({
          where: { id },
          data: {
            state: "UNKNOWN",
            errorCode: "WORKER_LEASE_EXPIRED",
            leaseToken: null,
            leaseExpiresAt: null,
          },
        });
        return { receipt: emailDispatchReceipt(stale) };
      }
      // An HTTP rejection is no longer safe to retry when verified ingress disagrees.
      // Recheck under the same journal lock before allocating any new attempt.
      if (
        ["PENDING", "REJECTED"].includes(row.state) &&
        (row.deliveryConflict ||
          (await tx.emailDispatchProviderReceipt.count({
            where: { dispatchId: id, status: "CONFLICT" },
          })) > 0)
      ) {
        const conflicted = await tx.emailDispatch.update({
          where: { id },
          data: {
            state: "UNKNOWN",
            deliveryConflict: true,
            errorCode:
              row.errorCode === "EMAIL_PROVIDER_VERIFICATION_CONFLICT"
                ? row.errorCode
                : "SIGNED_RECEIPT_CONFLICT",
            leaseToken: null,
            leaseExpiresAt: null,
          },
        });
        return { receipt: emailDispatchReceipt(conflicted) };
      }
      if (retryCommandKey) {
        const prior = await tx.emailDispatchAttempt.findUnique({
          where: {
            dispatchId_commandKey: {
              dispatchId: id,
              commandKey: retryCommandKey,
            },
          },
        });
        if (prior) return { receipt: emailDispatchReceipt(row) };
        if (row.state !== "REJECTED")
          throw new EmailJournalError("EMAIL_RETRY_NOT_ALLOWED");
        if (
          row.payloadExpiresAt <= now ||
          !row.payloadCiphertext ||
          !row.replayUntil ||
          row.replayUntil <= now
        )
          throw new EmailJournalError("EMAIL_RETRY_WINDOW_EXPIRED");
      } else if (row.state !== "PENDING") {
        return { receipt: emailDispatchReceipt(row) };
      }
      if (row.payloadExpiresAt <= now || !row.payloadCiphertext) {
        const expired = await tx.emailDispatch.update({
          where: { id },
          data: {
            state: "EXPIRED",
            payloadCiphertext: null,
            historyClosedAt: now,
            errorCode: "EMAIL_PAYLOAD_EXPIRED",
          },
        });
        return { receipt: emailDispatchReceipt(expired) };
      }
      const payload = decryptPayload(row, this.keys);
      if (
        ![1, 2].includes(row.protocolVersion) ||
        (row.protocolVersion === 2 &&
          (row.deliveryKey !== emailDeliveryKey(row.id) ||
            row.recipientHash !== emailRecipientHash(payload.to)))
      )
        throw new EmailJournalError("EMAIL_WIRE_PROTOCOL_INVALID");
      if (row.purpose === "password_reset_request") {
        const credential = resetCredential(payload);
        const user =
          row.scope === "ACCOUNT" && row.userId
            ? await tx.user.findUnique({
                where: { id: row.userId },
                select: { email: true, disabledAt: true },
              })
            : null;
        const matches =
          credential &&
          user &&
          !user.disabledAt &&
          user.email.toLowerCase() === credential.email
            ? await tx.verification.count({
                where: {
                  identifier: `reset_pwd_${credential.email}`,
                  value: passwordResetTokenDigest(
                    row.userId!,
                    credential.email,
                    credential.token,
                  ),
                  expiresAt: { gt: new Date() },
                },
              })
            : 0;
        if (matches !== 1) {
          const cancelled = await tx.emailDispatch.update({
            where: { id },
            data: {
              state: "CANCELLED",
              payloadCiphertext: null,
              historyClosedAt: new Date(),
              errorCode: "RESET_CREDENTIAL_NOT_CURRENT",
            },
          });
          return { receipt: emailDispatchReceipt(cancelled) };
        }
      }
      if (reminderCancellation) {
        const cancelled = await tx.emailDispatch.update({ where: { id }, data: {
          state: "CANCELLED", payloadCiphertext: null, historyClosedAt: now, errorCode: reminderCancellation,
        } });
        return { receipt: emailDispatchReceipt(cancelled) };
      }
      const leaseToken = randomUUID();
      const updated = await tx.emailDispatch.update({
        where: { id },
        data: {
          state: "PROCESSING",
          leaseToken,
          leaseExpiresAt: new Date(now.getTime() + 60_000),
          errorCode: null,
          attemptCount: { increment: 1 },
          firstAttemptAt: row.firstAttemptAt ?? now,
          replayUntil:
            row.replayUntil ?? new Date(now.getTime() + 23 * 3600_000),
        },
      });
      await tx.emailDispatchAttempt.create({
        data: {
          dispatchId: id,
          number: updated.attemptCount,
          leaseToken,
          commandKey: retryCommandKey ?? null,
        },
      });
      return {
        payload,
        leaseToken,
        metadata: {
          protocolVersion: row.protocolVersion,
          deliveryKey: row.deliveryKey,
        },
      };
    });
    if ("receipt" in claim) return claim.receipt;
    // The journal and attempt are committed before any external request starts.
    let outcome: DispatchOutcome;
    try {
      outcome = await transport.send(
        claim.payload,
        `email/${id}`,
        claim.metadata,
      );
    } catch {
      outcome = { state: "UNKNOWN", errorCode: "PROVIDER_RESPONSE_UNKNOWN" };
    }
    return this.context(scope, async (tx) => {
      const row = await this.locked(tx, id);
      if (row.state !== "PROCESSING" || row.leaseToken !== claim.leaseToken) {
        // A signed receipt may win the journal race; retain the actual HTTP outcome separately.
        if (row.deliveryEventAt && !row.deliveryConflict) {
          await tx.emailDispatchAttempt.updateMany({
            where: {
              leaseToken: claim.leaseToken,
              state: "UNKNOWN",
              errorCode: "RECEIPT_BEFORE_TRANSPORT_RESULT",
            },
            data: {
              state: outcome.state,
              completedAt: new Date(),
              errorCode: outcome.state === "SENT" ? null : outcome.errorCode,
              ...(outcome.state === "SENT"
                ? { providerMessageId: outcome.messageId }
                : {}),
            },
          });
          if (
            outcome.state === "SENT" &&
            row.providerMessageId &&
            row.providerMessageId !== outcome.messageId
          ) {
            const conflicted = await tx.emailDispatch.update({
              where: { id },
              data: {
                state: "UNKNOWN",
                deliveryConflict: true,
                errorCode: "PROVIDER_ID_CONFLICT",
              },
            });
            return emailDispatchReceipt(conflicted);
          }
        }
        return emailDispatchReceipt(row);
      }
      const now = new Date(),
        fields =
          outcome.state === "SENT"
            ? {
                state: outcome.state,
                providerMessageId: outcome.messageId,
                acceptedAt: now,
                errorCode: null,
              }
            : { state: outcome.state, errorCode: outcome.errorCode };
      const updated = await tx.emailDispatch.update({
        where: { id },
        data: { ...fields, leaseToken: null, leaseExpiresAt: null },
      });
      await tx.emailDispatchAttempt.update({
        where: { leaseToken: claim.leaseToken },
        data: {
          state: outcome.state,
          completedAt: now,
          ...(outcome.state === "SENT"
            ? { providerMessageId: outcome.messageId }
            : { errorCode: outcome.errorCode }),
        },
      });
      return emailDispatchReceipt(updated);
    });
  }
  /** A definite rejection may be retried with the original payload/key; UNKNOWN never auto-retries. */
  async retryRejected(
    scope: EmailAuthority,
    id: string,
    transport: JournalEmailTransport,
    commandKey: string,
  ) {
    if (!/^[A-Za-z0-9:._/-]{1,200}$/.test(commandKey))
      throw new EmailJournalError("EMAIL_COMMAND_INVALID");
    return this.process(scope, id, transport, commandKey);
  }
  async purgeExpiredPayloads(scope: EmailAuthority) {
    return this.context(scope, async (tx) => {
      const now = new Date();
      const unsent = await tx.emailDispatch.updateMany({
        where: {
          payloadExpiresAt: { lte: now },
          payloadCiphertext: { not: null },
          state: { in: ["PENDING", "REJECTED"] },
        },
        data: {
          payloadCiphertext: null,
          state: "EXPIRED",
          errorCode: "EMAIL_PAYLOAD_EXPIRED",
          historyClosedAt: now,
        },
      });
      const settled = await tx.emailDispatch.updateMany({
        where: {
          payloadExpiresAt: { lte: now },
          payloadCiphertext: { not: null },
          state: { not: "PROCESSING" },
        },
        data: { payloadCiphertext: null },
      });
      return unsent.count + settled.count;
    });
  }
}
