import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import {
  prisma,
  platformPrisma,
  type PrismaClient,
  type Prisma,
  type EmailDispatchState,
  type EmailDispatchVerification,
} from "@stuvin/db";
import { authorityTransaction, type EmailAuthority } from "./email-journal.ts";
import { emailRecipientHash } from "./email-protocol.ts";

export class EmailVerificationError extends Error {
  constructor(
    readonly code: string,
    readonly status = 409,
  ) {
    super(code);
    this.name = "EmailVerificationError";
  }
}
const idSchema = z.string().regex(/^[A-Za-z0-9_.:-]{1,256}$/);
const rank: Partial<Record<EmailDispatchState, number>> = {
  SENT: 1,
  DELIVERED: 2,
  FAILED: 3,
  BOUNCED: 4,
  COMPLAINED: 5,
};
const eventState: Record<string, EmailDispatchState> = {
  "email.sent": "SENT",
  "email.delivered": "DELIVERED",
  "email.failed": "FAILED",
  "email.bounced": "BOUNCED",
  "email.complained": "COMPLAINED",
};
// Opens/clicks do not establish a delivery time or replace a delivery receipt.
const providerState: Record<string, EmailDispatchState> = {
  sent: "SENT",
  delivery_delayed: "SENT",
  opened: "SENT",
  clicked: "SENT",
  delivered: "DELIVERED",
  failed: "FAILED",
  suppressed: "FAILED",
  bounced: "BOUNCED",
  complained: "COMPLAINED",
};
const providerSchema = z.object({
  object: z.literal("email"),
  id: idSchema,
  to: z.array(z.string().email()).length(1),
  cc: z.array(z.string()).nullable(),
  bcc: z.array(z.string()).nullable(),
  created_at: z.string().max(64),
  last_event: z.string().min(1).max(40),
  tags: z
    .array(z.object({ name: z.string().max(256), value: z.string().max(256) }))
    .max(100)
    .optional(),
});
function timestamp(value: string) {
  if (
    !/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d(?::?\d\d)?)$/.test(
      value,
    )
  )
    throw new Error("Invalid provider timestamp");
  const result = new Date(
    value.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"),
  );
  if (!Number.isFinite(result.getTime()))
    throw new Error("Invalid provider timestamp");
  return result;
}
export class ResendEmailLookup {
  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}
  async get(id: string) {
    if (!this.apiKey.trim())
      throw new EmailVerificationError("EMAIL_PROVIDER_NOT_CONFIGURED", 503);
    idSchema.parse(id);
    const response = await this.fetchImpl(
      `https://api.resend.com/emails/${encodeURIComponent(id)}`,
      {
        method: "GET",
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
        cache: "no-store",
        headers: {
          authorization: `Bearer ${this.apiKey}`,
          accept: "application/json",
        },
      },
    );
    if (!response.ok) {
      await response.body?.cancel();
      throw new EmailVerificationError(
        "EMAIL_PROVIDER_LOOKUP_UNAVAILABLE",
        503,
      );
    }
    const reader = response.body?.getReader();
    if (!reader)
      throw new EmailVerificationError("EMAIL_PROVIDER_LOOKUP_INVALID", 503);
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    try {
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        bytes += next.value.byteLength;
        if (bytes > 2_500_000) {
          await reader.cancel();
          throw new Error("Provider response exceeds limit");
        }
        chunks.push(next.value);
      }
      // Only this projection survives parsing. Provider HTML, subject and address lists are never logged or stored.
      const parsed = providerSchema.parse(
        JSON.parse(Buffer.concat(chunks).toString("utf8")),
      );
      const tags =
        parsed.tags?.filter((tag) => tag.name === "stuvin_journal") ?? [];
      if (parsed.id !== id || tags.length !== 1)
        throw new EmailVerificationError(
          "EMAIL_PROVIDER_CORRELATION_UNAVAILABLE",
          503,
        );
      return {
        id: parsed.id,
        recipientHash: emailRecipientHash(parsed.to[0]!),
        deliveryKey: tags[0]!.value,
        hasOtherRecipients: Boolean(parsed.cc?.length || parsed.bcc?.length),
        createdAt: timestamp(parsed.created_at),
        lastEvent: parsed.last_event,
      };
    } catch (error) {
      if (error instanceof EmailVerificationError) throw error;
      throw new EmailVerificationError("EMAIL_PROVIDER_LOOKUP_INVALID", 503);
    } finally {
      reader.releaseLock();
    }
  }
}
async function snapshot(tx: Prisma.TransactionClient, id: string) {
  const row = await tx.emailDispatch.findUnique({ where: { id } });
  if (!row) throw new EmailVerificationError("EMAIL_DISPATCH_NOT_FOUND", 404);
  const [attempts, receipts] = await Promise.all([
    tx.emailDispatchAttempt.findMany({
      where: { dispatchId: id },
      orderBy: { id: "asc" },
      take: 1001,
    }),
    tx.emailDispatchProviderReceipt.findMany({
      where: { dispatchId: id },
      orderBy: { id: "asc" },
      take: 2001,
    }),
  ]);
  if (attempts.length > 1000 || receipts.length > 2000)
    throw new EmailVerificationError("EMAIL_VERIFICATION_CASE_TOO_LARGE");
  const hash = createHash("sha256")
    .update(JSON.stringify({ row, attempts, receipts }))
    .digest("hex");
  return { row, attempts, receipts, hash };
}
type Snapshot = Awaited<ReturnType<typeof snapshot>>;
function registered(value: Snapshot) {
  return Boolean(
    value.row.firstAttemptAt &&
    value.row.attemptCount > 0 &&
    value.attempts.every(
      (attempt) => attempt.number <= value.row.attemptCount,
    ) &&
    (value.row.attemptProofRegistered && value.row.historyPurgedAt
      ? value.attempts.length <= value.row.attemptCount
      : value.attempts.length === value.row.attemptCount),
  );
}
function matches(
  event: Snapshot["receipts"][number],
  row: Snapshot["row"],
  providerId: string,
) {
  return (
    event.providerMessageId === providerId &&
    event.recipientHash === row.recipientHash &&
    event.deliveryKey === row.deliveryKey &&
    Boolean(
      row.firstAttemptAt &&
      event.emailCreatedAt.getTime() >= row.firstAttemptAt.getTime() - 300000,
    )
  );
}
export function emailVerificationSummary(row: EmailDispatchVerification) {
  return {
    id: row.id,
    outcome: row.outcome,
    errorCode: row.errorCode,
    providerMessageId: row.providerMessageId,
    lastEvent: row.lastEvent,
    proposedState: row.proposedState,
    checkedAt: row.checkedAt,
    expiresAt: row.expiresAt,
    appliedAt: row.appliedAt,
    resultState: row.resultState,
  };
}
export class EmailProviderVerification {
  constructor(
    private readonly lookup = new ResendEmailLookup(
      process.env.EMAIL_RESEND_READ_API_KEY?.trim() ||
        process.env.RESEND_API_KEY ||
        "",
    ),
    private readonly appDb: PrismaClient = prisma,
    private readonly integrationDb: PrismaClient = platformPrisma,
  ) {}
  async verify(
    scope: EmailAuthority,
    id: string,
    actorId: string,
    candidateId?: string,
  ) {
    z.string().min(1).max(200).parse(actorId);
    if (scope.kind === "ACCOUNT" && scope.userId !== actorId)
      throw new EmailVerificationError("FORBIDDEN", 403);
    if (candidateId !== undefined) idSchema.parse(candidateId);
    const prepared = await authorityTransaction(
      this.appDb,
      scope,
      async (tx) => {
        const key =
          scope.kind === "TENANT"
            ? `tenant:${scope.organizationId}`
            : `account:${scope.userId}`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`email-provider-check:${key}:${actorId}`},0))`;
        await tx.$queryRaw`SELECT id FROM email_dispatches WHERE id=${id} FOR UPDATE`;
        const value = await snapshot(tx, id);
        if (value.row.scopeKey !== key)
          throw new EmailVerificationError("EMAIL_DISPATCH_NOT_FOUND", 404);
        if (
          value.row.state === "PROCESSING" &&
          value.row.leaseExpiresAt &&
          value.row.leaseExpiresAt > new Date()
        )
          throw new EmailVerificationError(
            "EMAIL_VERIFICATION_SEND_IN_PROGRESS",
          );
        const since = new Date(Date.now() - 60000);
        const [perCase, perActor] = await Promise.all([
          tx.emailDispatchVerification.count({
            where: { dispatchId: id, createdAt: { gte: since } },
          }),
          tx.emailDispatchVerification.count({
            where: { scopeKey: key, actorId, createdAt: { gte: since } },
          }),
        ]);
        if (perCase >= 5 || perActor >= 20)
          throw new EmailVerificationError(
            "EMAIL_VERIFICATION_RATE_LIMIT",
            429,
          );
        // Prisma materializes schema defaults in INSERT. Restrict this request to the five granted columns.
        const [request] = await tx.$queryRaw<EmailDispatchVerification[]>`
          INSERT INTO email_dispatch_verifications(id,"dispatchId","scopeKey","actorId","snapshotHash")
          VALUES (${randomUUID()},${id},${key},${actorId},${value.hash}) RETURNING *`;
        if (!request)
          throw new EmailVerificationError("EMAIL_VERIFICATION_CHANGED");
        return { value, request };
      },
    );
    const { value, request } = prepared;
    const boundIds = new Set(
      [
        value.row.providerMessageId,
        ...value.attempts.map((a) => a.providerMessageId),
        ...value.receipts.map((r) => r.providerMessageId),
      ].filter((id): id is string => Boolean(id)),
    );
    const ids = [
      ...new Set(
        [
          value.row.providerMessageId,
          ...value.attempts.map((a) => a.providerMessageId),
          ...value.receipts.map((r) => r.providerMessageId),
          candidateId,
        ].filter((id): id is string => Boolean(id)),
      ),
    ].sort();
    let errorCode: string | null = null;
    let proposedState: EmailDispatchState | null = null;
    let canonical: Awaited<ReturnType<ResendEmailLookup["get"]>> | undefined;
    const evidence: { id: string; verdict: string; lastEvent?: string }[] = [];
    if (!registered(value)) errorCode = "EMAIL_ATTEMPT_NOT_REGISTERED";
    else if (
      value.row.protocolVersion !== 2 ||
      !value.row.recipientHash ||
      !value.row.deliveryKey
    )
      errorCode = "EMAIL_PROVIDER_CORRELATION_UNAVAILABLE";
    else if (!ids.length) errorCode = "EMAIL_PROVIDER_MESSAGE_ID_REQUIRED";
    else if (ids.length > 5) errorCode = "EMAIL_PROVIDER_TOO_MANY_IDENTIFIERS";
    else {
      // Bounded sequential reads respect the provider's shared account rate limit. No send endpoint is called.
      for (const providerId of ids) {
        try {
          const remote = await this.lookup.get(providerId);
          const valid =
            remote.id === providerId &&
            !remote.hasOtherRecipients &&
            remote.recipientHash === value.row.recipientHash &&
            remote.deliveryKey === value.row.deliveryKey &&
            remote.createdAt.getTime() >=
              value.row.firstAttemptAt!.getTime() - 300000 &&
            remote.createdAt.getTime() <= Date.now() + 300000;
          evidence.push({
            id: providerId,
            verdict: valid ? "MATCH" : "MISMATCH",
            ...(valid ? { lastEvent: remote.lastEvent } : {}),
          });
          if (valid) {
            if (canonical) errorCode = "EMAIL_PROVIDER_MULTIPLE_MATCHES";
            else canonical = remote;
          }
        } catch (error) {
          evidence.push({ id: providerId, verdict: "UNAVAILABLE" });
          errorCode =
            error instanceof EmailVerificationError
              ? error.code
              : "EMAIL_PROVIDER_LOOKUP_UNAVAILABLE";
        }
      }
      if (!errorCode && !canonical)
        errorCode = "EMAIL_PROVIDER_CORRELATION_CONFLICT";
      if (!errorCode && canonical) {
        proposedState = Object.hasOwn(providerState, canonical.lastEvent)
          ? providerState[canonical.lastEvent]!
          : null;
        if (!proposedState) errorCode = "EMAIL_PROVIDER_EVENT_UNSUPPORTED";
        else {
          for (const event of value.receipts) {
            const state = Object.hasOwn(eventState, event.eventType)
              ? eventState[event.eventType]
              : undefined;
            if (
              state &&
              matches(event, value.row, canonical.id) &&
              (rank[state] ?? 0) > (rank[proposedState] ?? 0)
            )
              proposedState = state;
          }
          // Preserve a proven terminal result; inspection never downgrades it to acceptance.
          if (
            value.row.providerMessageId === canonical.id &&
            (rank[value.row.state] ?? 0) > (rank[proposedState] ?? 0)
          )
            proposedState = value.row.state;
        }
      }
    }
    const outcome = !errorCode
      ? "VERIFIED"
      : evidence.some((item) => item.verdict === "UNAVAILABLE") ||
          !evidence.length
        ? "UNAVAILABLE"
        : "CONFLICT";
    const updated =
      await this.integrationDb.emailDispatchVerification.updateMany({
        where: {
          id: request.id,
          scopeKey: request.scopeKey,
          outcome: "PENDING",
        },
        data: {
          outcome,
          errorCode,
          evidence,
          checkedAt: new Date(),
          ...(!errorCode && canonical && proposedState
            ? {
                providerMessageId: canonical.id,
                providerCreatedAt: canonical.createdAt,
                lastEvent: canonical.lastEvent,
                proposedState,
              }
            : {}),
        },
      });
    if (updated.count !== 1)
      throw new EmailVerificationError("EMAIL_VERIFICATION_CHANGED");
    return authorityTransaction(this.appDb, scope, async (tx) => {
      const shouldFlag =
        outcome === "CONFLICT" &&
        (Boolean(canonical) ||
          evidence.some(
            (item) => item.verdict === "MISMATCH" && boundIds.has(item.id),
          ));
      if (shouldFlag) {
        await tx.$queryRaw`SELECT id FROM email_dispatches WHERE id=${id} FOR UPDATE`;
        await tx.$queryRaw`SELECT id FROM email_dispatch_provider_receipts WHERE "dispatchId"=${id} ORDER BY id FOR UPDATE`;
        const current = await snapshot(tx, id);
        if (
          current.hash === value.hash &&
          (!current.row.deliveryConflict ||
            current.row.errorCode !== "EMAIL_PROVIDER_VERIFICATION_CONFLICT")
        ) {
          await tx.emailDispatch.update({
            where: { id },
            data: {
              deliveryConflict: true,
              errorCode: "EMAIL_PROVIDER_VERIFICATION_CONFLICT",
            },
          });
          if (scope.kind === "TENANT")
            await tx.auditLogBusiness.create({
              data: {
                entity: "EmailDispatch",
                entityId: id,
                organizationId: scope.organizationId,
                actorId,
                action: "email.provider_conflict_detected",
                before: { deliveryConflict: current.row.deliveryConflict },
                after: { deliveryConflict: true },
                metadata: { verificationId: request.id },
              },
            });
        }
      }
      const proof = await tx.emailDispatchVerification.findUnique({
        where: { id: request.id },
      });
      if (!proof)
        throw new EmailVerificationError("EMAIL_DISPATCH_NOT_FOUND", 404);
      return emailVerificationSummary(proof);
    });
  }
  async apply(
    scope: EmailAuthority,
    id: string,
    verificationId: string,
    actorId: string,
  ) {
    z.string().min(1).max(200).parse(actorId);
    if (scope.kind === "ACCOUNT" && scope.userId !== actorId)
      throw new EmailVerificationError("FORBIDDEN", 403);
    return authorityTransaction(this.appDb, scope, async (tx) => {
      await tx.$queryRaw`SELECT id FROM email_dispatches WHERE id=${id} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM email_dispatch_provider_receipts WHERE "dispatchId"=${id} ORDER BY id FOR UPDATE`;
      const value = await snapshot(tx, id);
      await tx.$queryRaw`SELECT id FROM email_dispatch_verifications WHERE id=${verificationId} FOR UPDATE`;
      const proof = await tx.emailDispatchVerification.findFirst({
        where: {
          id: verificationId,
          dispatchId: id,
          scopeKey: value.row.scopeKey,
        },
      });
      if (!proof)
        throw new EmailVerificationError("EMAIL_VERIFICATION_NOT_FOUND", 404);
      if (proof.appliedAt) return emailVerificationSummary(proof);
      if (
        proof.outcome !== "VERIFIED" ||
        !proof.providerMessageId ||
        !proof.providerCreatedAt ||
        !proof.proposedState ||
        !proof.checkedAt
      )
        throw new EmailVerificationError("EMAIL_VERIFICATION_NOT_VERIFIED");
      if (proof.expiresAt <= new Date())
        throw new EmailVerificationError("EMAIL_VERIFICATION_EXPIRED");
      if (proof.snapshotHash !== value.hash || !registered(value))
        throw new EmailVerificationError("EMAIL_VERIFICATION_STALE");
      const now = new Date();
      const validIds = value.receipts
        .filter((event) => matches(event, value.row, proof.providerMessageId!))
        .map((event) => event.id);
      const invalidIds = value.receipts
        .filter((event) => !validIds.includes(event.id))
        .map((event) => event.id);
      // The original signed metadata remains immutable. Disposition changes are tied to this provider proof and audit.
      if (invalidIds.length)
        await tx.emailDispatchProviderReceipt.updateMany({
          where: { id: { in: invalidIds }, dispatchId: id },
          data: {
            status: "IGNORED",
            errorCode: "PROVIDER_VERIFIED_MISMATCH",
            processedAt: now,
          },
        });
      if (validIds.length)
        await tx.emailDispatchProviderReceipt.updateMany({
          where: {
            id: { in: validIds },
            dispatchId: id,
            status: { in: ["CONFLICT", "RECEIVED"] },
          },
          data: {
            status: "IGNORED",
            errorCode: "PROVIDER_VERIFIED_CORROBORATED",
            processedAt: now,
          },
        });
      const delivered = value.receipts
        .filter(
          (event) =>
            validIds.includes(event.id) &&
            event.eventType === "email.delivered",
        )
        .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())[0];
      const sameMessage =
        value.row.providerMessageId === proof.providerMessageId;
      const deliveredAt =
        delivered?.occurredAt ?? (sameMessage ? value.row.deliveredAt : null);
      await tx.emailDispatchAttempt.updateMany({
        where: { dispatchId: id, state: "PROCESSING" },
        data: {
          state: "UNKNOWN",
          errorCode: "PROVIDER_VERIFIED_BEFORE_TRANSPORT_RESULT",
          completedAt: now,
        },
      });
      await tx.emailDispatch.update({
        where: { id },
        data: {
          state: proof.proposedState,
          providerMessageId: proof.providerMessageId,
          acceptedAt:
            (sameMessage ? value.row.acceptedAt : null) ??
            proof.providerCreatedAt,
          deliveredAt,
          deliveryEventAt: sameMessage ? value.row.deliveryEventAt : null,
          deliveryConfirmedAt:
            proof.proposedState === "DELIVERED" && !deliveredAt
              ? proof.checkedAt
              : sameMessage
                ? value.row.deliveryConfirmedAt
                : null,
          deliveryConflict: false,
          leaseToken: null,
          leaseExpiresAt: null,
          historyClosedAt: proof.proposedState === "SENT" ? null : now,
          errorCode:
            proof.proposedState === "BOUNCED"
              ? "PROVIDER_BOUNCED"
              : proof.proposedState === "FAILED"
                ? "PROVIDER_DELIVERY_FAILED"
                : proof.proposedState === "COMPLAINED"
                  ? "PROVIDER_COMPLAINT"
                  : null,
        },
      });
      if (scope.kind === "TENANT")
        await tx.auditLogBusiness.create({
          data: {
            entity: "EmailDispatch",
            entityId: id,
            organizationId: scope.organizationId,
            actorId,
            action: "email.provider_verified",
            before: {
              state: value.row.state,
              deliveryConflict: value.row.deliveryConflict,
            },
            after: { state: proof.proposedState, deliveryConflict: false },
            metadata: {
              verificationId: proof.id,
              corroboratedReceipts: validIds,
              dismissedReceipts: invalidIds,
            },
          },
        });
      const applied = await tx.emailDispatchVerification.update({
        where: { id: proof.id },
        data: {
          appliedAt: now,
          appliedBy: actorId,
          previousState: value.row.state,
          resultState: proof.proposedState,
        },
      });
      return emailVerificationSummary(applied);
    });
  }
}
