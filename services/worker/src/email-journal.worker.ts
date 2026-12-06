import { Queue, Worker, type ConnectionOptions } from "bullmq";
import { invoiceReminderDispatchPolicy } from "@stuvin/finance";
import { prisma, platformPrisma, type PrismaClient } from "@stuvin/db";
import {
  EmailJournal,
  EmailJournalMaintenance,
  ResendJournalTransport,
  emailPayloadKeys,
  EmailReceiptService,
  EmailHistoryRetention,
  type EmailAuthority,
  type JournalEmailTransport,
} from "@stuvin/notification";
import {
  QUEUE_NAMES,
  QUEUE_SPECIFICATIONS,
  CRON_JOB_IDS,
  CRON_PATTERNS,
} from "./queue-registry";

export interface EmailJournalJobPayload {
  batchSize?: number;
}
export interface EmailJournalRuntime {
  journal: EmailJournal;
  transport: JournalEmailTransport;
}
export interface EmailJournalSweepResult {
  scanned: number;
  accepted: number;
  cancelled: number;
  recovered: number;
  purged: number;
  failures: number;
  quotaPurged: number;
  receiptsApplied: number;
  receiptsUnmatched: number;
  receiptFailures: number;
  historiesPurged: number;
  historyAttemptsPurged: number;
  historyReceiptsPurged: number;
  historyVerificationsPurged: number;
  historyCasesHeld: number;
}
export interface EmailJournalWorkerOptions {
  db?: PrismaClient;
  appDb?: PrismaClient;
  runtime?: () => EmailJournalRuntime;
  observationKey?: string;
}
export class EmailJournalSweepError extends Error {
  constructor(readonly result: EmailJournalSweepResult) {
    super(
      `Email journal sweep requires attention for ${result.failures} commands`,
    );
    this.name = "EmailJournalSweepError";
  }
}
function configuredRuntime(appDb: PrismaClient): EmailJournalRuntime {
  if (
    (process.env.EMAIL_PROVIDER || "resend").toLowerCase() !== "resend" ||
    !process.env.RESEND_API_KEY?.trim()
  )
    throw new Error("Email journal provider is not configured");
  return {
    journal: new EmailJournal(emailPayloadKeys(), appDb, invoiceReminderDispatchPolicy),
    transport: new ResendJournalTransport(process.env.RESEND_API_KEY),
  };
}

/** IDs-only global discovery; state, credential and payload are rechecked under app-role RLS. */
export async function processEmailJournalJob(
  payload: EmailJournalJobPayload = {},
  options: EmailJournalWorkerOptions = {},
): Promise<EmailJournalSweepResult> {
  if (Object.keys(payload).some((key) => key !== "batchSize"))
    throw new Error("Email journal job may only select a bounded batch size");
  const limit = payload.batchSize ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new Error("Email journal batch size must be from 1 to 100");
  const db = options.db ?? platformPrisma,
    appDb = options.appDb ?? prisma;
  const now = new Date(),
    maintenance = new EmailJournalMaintenance(appDb);
  const rows = await db.emailDispatch.findMany({
    where: {
      OR: [
        { state: "PENDING" },
        {
          state: "PROCESSING",
          OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lte: now } }],
        },
        {
          state: { not: "PROCESSING" },
          payloadCiphertext: { not: null },
          payloadExpiresAt: { lte: now },
        },
      ],
    },
    select: { id: true, scope: true, organizationId: true, userId: true },
    orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
    take: limit,
  });
  const result: EmailJournalSweepResult = {
    scanned: rows.length,
    accepted: 0,
    cancelled: 0,
    recovered: 0,
    purged: 0,
    failures: 0,
    quotaPurged: 0,
    receiptsApplied: 0,
    receiptsUnmatched: 0,
    receiptFailures: 0,
    historiesPurged: 0,
    historyAttemptsPurged: 0,
    historyReceiptsPurged: 0,
    historyVerificationsPurged: 0,
    historyCasesHeld: 0,
  };
  let runtime: EmailJournalRuntime | undefined;
  let configurationFailed = false;
  for (const row of rows) {
    const scope: EmailAuthority =
      row.scope === "TENANT" && row.organizationId
        ? { kind: "TENANT", organizationId: row.organizationId }
        : row.scope === "ACCOUNT" && row.userId
          ? { kind: "ACCOUNT", userId: row.userId }
          : (() => {
              throw new Error(
                "Email journal scope violates its database invariant",
              );
            })();
    try {
      const checked = await maintenance.run(scope, row.id);
      result.recovered += checked.recovered;
      result.purged += checked.purged;
      if (checked.state !== "PENDING") continue;
      if (!runtime && !configurationFailed) {
        try {
          runtime = (options.runtime ?? (() => configuredRuntime(appDb)))();
        } catch {
          configurationFailed = true;
        }
      }
      if (!runtime) {
        // Move blocked rows behind other work without changing their command, payload or attempts.
        await maintenance.notePendingFailure(
          scope,
          row.id,
          "EMAIL_WORKER_CONFIG_REQUIRED",
        );
        result.failures++;
        continue;
      }
      const receipt = await runtime.journal.dispatch(
        scope,
        row.id,
        runtime.transport,
      );
      if (receipt.state === "SENT" || receipt.state === "DELIVERED")
        result.accepted++;
      else if (receipt.state === "CANCELLED") result.cancelled++;
      else if (
        ["REJECTED", "UNKNOWN", "BOUNCED", "FAILED", "COMPLAINED"].includes(
          receipt.state,
        )
      )
        result.failures++;
    } catch {
      result.failures++;
      // Includes unreadable/retired keys: bounded oldest-first discovery must not starve new work.
      await maintenance.notePendingFailure(
        scope,
        row.id,
        "EMAIL_WORKER_PROCESSING_FAILED",
      );
    }
  }
  // Only this reset namespace, after seven days (well beyond every current quota window).
  const expired = await appDb.$executeRaw`
    WITH obsolete AS (
      SELECT id FROM auth_rate_limits WHERE key LIKE 'password-reset:v1:%'
      AND "lastRequest" < ${BigInt(Date.now() - 7 * 86400_000)}
      ORDER BY "lastRequest",id LIMIT ${limit} FOR UPDATE SKIP LOCKED
    ) DELETE FROM auth_rate_limits r USING obsolete WHERE r.id=obsolete.id`;
  result.quotaPurged = expired;
  const receipts = await new EmailReceiptService({
    db,
    appDb,
  }).reconcilePending(limit);
  result.receiptsApplied = receipts.applied;
  result.receiptsUnmatched = receipts.unmatched;
  result.receiptFailures = receipts.failures;
  result.failures += receipts.failures;
  const history = await new EmailHistoryRetention(db).run(limit);
  result.historiesPurged = history.journals;
  result.historyAttemptsPurged = history.attempts;
  result.historyReceiptsPurged = history.receipts + history.orphanReceipts;
  result.historyVerificationsPurged = history.verifications;
  result.historyCasesHeld = history.held;
  result.failures += history.held;
  if (result.failures) throw new EmailJournalSweepError(result);
  return result;
}

export function createEmailJournalWorker(
  connection: ConnectionOptions,
  options: EmailJournalWorkerOptions & { prefix?: string } = {},
) {
  const db = options.db ?? platformPrisma,
    spec = QUEUE_SPECIFICATIONS[QUEUE_NAMES.EMAIL_JOURNAL];
  return new Worker<EmailJournalJobPayload>(
    QUEUE_NAMES.EMAIL_JOURNAL,
    async (job) => {
      const started = Date.now(),
        key = options.observationKey ?? CRON_JOB_IDS.EMAIL_JOURNAL;
      const record = async (
        status: "OK" | "FAILED",
        result?: EmailJournalSweepResult,
      ) => {
        const now = new Date();
        const fields = {
          lastRunAt: now,
          nextExpectedRunAt: new Date(now.getTime() + 30_000),
          durationMs: Date.now() - started,
          status,
          lastError:
            status === "FAILED"
              ? "Email journal sweep requires attention"
              : null,
          ...(status === "OK" ? { lastSuccessAt: now } : {}),
          metadata: {
            source: "email-journal-worker",
            acceptanceIsDelivery: false,
            ...(result ?? {}),
          },
        };
        await db.platformScheduledJob.upsert({
          where: { key },
          create: {
            key,
            name: "Xử lý journal email và dọn nội dung hết hạn",
            schedule: CRON_PATTERNS.EMAIL_JOURNAL,
            subsystem: "MESSAGING",
            ...fields,
            processedCount: result?.accepted ?? 0,
            failureCount: status === "FAILED" ? 1 : 0,
          },
          update: {
            ...fields,
            processedCount: { increment: result?.accepted ?? 0 },
            failureCount: { increment: status === "FAILED" ? 1 : 0 },
          },
        });
      };
      try {
        const result = await processEmailJournalJob(job.data, options);
        await record("OK", result);
        return result;
      } catch (error) {
        await record(
          "FAILED",
          error instanceof EmailJournalSweepError ? error.result : undefined,
        );
        throw new Error("Email journal sweep requires attention");
      }
    },
    {
      connection,
      concurrency: spec.concurrency,
      lockDuration: spec.lockDurationMs,
      ...(options.prefix ? { prefix: options.prefix } : {}),
    },
  );
}
export async function scheduleEmailJournalCron(queue: Queue) {
  const spec = QUEUE_SPECIFICATIONS[QUEUE_NAMES.EMAIL_JOURNAL];
  await queue.add(
    spec.jobName,
    {},
    {
      jobId: CRON_JOB_IDS.EMAIL_JOURNAL,
      repeat: { pattern: CRON_PATTERNS.EMAIL_JOURNAL },
      attempts: spec.maxAttempts,
      backoff: { type: spec.backoffType, delay: spec.backoffDelayMs },
      removeOnComplete: true,
      removeOnFail: { age: 604800, count: 1000 },
    },
  );
}
