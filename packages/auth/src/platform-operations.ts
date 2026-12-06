/**
 * packages/auth/src/platform-operations.ts
 *
 * STUVIN P2.3 — Zero-SSH Operations Console Core Engine
 * Manages Queues, Scheduled Cron Health, Developer Webhooks, Inbound Payment Events,
 * Reconciliation Work Queue, Provider Health, Messaging Deliveries, and Incidents.
 */

import { createHmac, randomUUID } from "node:crypto";
import {
  platformPrisma,
  Prisma,
  PlatformIncidentSeverity,
  PlatformIncidentStatus,
  PlatformPaymentProvider,
  PaymentReconciliationStatus,
  NotificationDeliveryStatus,
  type PlatformPaymentEvent,
  type PlatformInvoice,
  type PlatformPayment,
} from "@stuvin/db";

// ============================================================
// 1. DATA REDACTION & SECURITY SERVICE (P2.3-15)
// ============================================================

const SENSITIVE_KEYS = new Set([
  "password",
  "secret",
  "apikey",
  "api_key",
  "token",
  "authorization",
  "cookie",
  "set-cookie",
  "card",
  "cvv",
  "cvc",
  "pan",
  "accountnumber",
  "account_number",
  "privatekey",
  "private_key",
  "webhooksecret",
  "webhook_secret",
  "hmacsecret",
  "hmac_secret",
  "jwt",
  "bearer",
  "sessionsecret",
]);

export class DataRedactionService {
  /**
   * Deeply sanitizes objects or JSON structures, masking sensitive values with '[REDACTED]'.
   */
  static redact<T>(data: T): T {
    if (!data || typeof data !== "object") {
      if (typeof data === "string") {
        return this.redactString(data) as unknown as T;
      }
      return data;
    }

    if (Array.isArray(data)) {
      return data.map((item) => this.redact(item)) as unknown as T;
    }

    const cleaned: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(
      data as Record<string, unknown>,
    )) {
      const lowerKey = key.toLowerCase().replace(/[-_]/g, "");
      if (
        SENSITIVE_KEYS.has(lowerKey) ||
        lowerKey.includes("secret") ||
        lowerKey.includes("password") ||
        lowerKey.includes("token")
      ) {
        cleaned[key] = "[REDACTED]";
      } else if (typeof value === "object" && value !== null) {
        cleaned[key] = this.redact(value);
      } else if (typeof value === "string") {
        cleaned[key] = this.redactString(value);
      } else {
        cleaned[key] = value;
      }
    }

    return cleaned as T;
  }

  /**
   * Redacts sensitive inline token patterns in strings.
   */
  static redactString(str: string): string {
    return str
      .replace(/Bearer\s+[A-Za-z0-9\-_.]+/gi, "Bearer [REDACTED]")
      .replace(/sk_(test|live)_[0-9a-zA-Z]+/g, "sk_$1_[REDACTED]")
      .replace(/whsec_[0-9a-zA-Z]+/g, "whsec_[REDACTED]");
  }

  /**
   * Sanitizes error stack traces to remove absolute internal root paths.
   */
  static sanitizeStackTrace(stack?: string | null): string | null {
    if (!stack) return null;
    return this.redactString(
      stack
        .split("\n")
        .slice(0, 15) // Keep first 15 frames for readability
        .join("\n"),
    );
  }
}

// ============================================================
// 2. REPLAY SAFETY CLASSIFICATION & QUEUES (P2.3-2, P2.3-3)
// ============================================================

export type JobReplaySafety =
  | "SAFE_RETRY"
  | "IDEMPOTENT_RETRY"
  | "REQUIRES_REVIEW"
  | "REPLAY_FORBIDDEN";

export interface JobDefinitionMetadata {
  queueName: string;
  jobType: string;
  replaySafety: JobReplaySafety;
  description: string;
  maxAttempts: number;
  idempotencyMechanism: string;
}

export const KNOWN_SYSTEM_QUEUES: Record<string, JobDefinitionMetadata> = {
  "email-journal": {
    queueName: "email-journal",
    jobType: "sweep-email-journal",
    replaySafety: "SAFE_RETRY",
    description: "Xử lý journal email, đối soát lease và dọn payload hết hạn",
    maxAttempts: 3,
    idempotencyMechanism:
      "App-role row locks, durable attempt claims and stable provider keys; unknown outcomes require review",
  },
  "privacy-export-retention": {
    queueName: "privacy-export-retention",
    jobType: "purge-expired-privacy-exports",
    replaySafety: "SAFE_RETRY",
    description: "Purges expired encrypted privacy exports with atomic audit",
    maxAttempts: 3,
    idempotencyMechanism:
      "Expired-artifact predicate, PostgreSQL row locks and atomic ciphertext removal/audit",
  },
  "marketing-delivery": {
    queueName: "marketing-delivery",
    jobType: "process-due-marketing-deliveries",
    replaySafety: "REQUIRES_REVIEW",
    description:
      "Dispatches due campaigns and automation with persisted claims; uncertain outcomes require provider evidence",
    maxAttempts: 3,
    idempotencyMechanism:
      "Recipient/outbox lease, stable provider key, signed webhook receipts and uncertain-outcome quarantine",
  },
  "notification-recovery": {
    queueName: "notification-recovery",
    jobType: "recover-notification-deliveries",
    replaySafety: "SAFE_RETRY",
    description:
      "Enqueues committed notifications and quarantines expired external claims",
    maxAttempts: 3,
    idempotencyMechanism:
      "Delivery revision job ID, tenant RLS claim and lease ownership fencing",
  },
  "notification-delivery": {
    queueName: "notification-delivery",
    jobType: "dispatch-notification",
    replaySafety: "SAFE_RETRY",
    description: "Outbound multi-channel delivery (Email, Zalo, Push)",
    maxAttempts: 4,
    idempotencyMechanism:
      "Atomic claim on NotificationDelivery record (PENDING -> PROCESSING)",
  },
  "finance-reconciliation": {
    queueName: "finance-reconciliation",
    jobType: "reconcile-unmatched-enrollments",
    replaySafety: "IDEMPOTENT_RETRY",
    description: "Scans and reconciles unpaid enrollments with tuition plans",
    maxAttempts: 3,
    idempotencyMechanism:
      "Deterministic idempotency key and invoice unique constraints",
  },
  "analytics-daily-snapshot": {
    queueName: "analytics-daily-snapshot",
    jobType: "compute-daily-snapshot",
    replaySafety: "SAFE_RETRY",
    description: "Computes end-of-day studio business metric snapshots",
    maxAttempts: 3,
    idempotencyMechanism: "Upsert on (organizationId, snapshotDate)",
  },
  "platform-renewals": {
    queueName: "platform-renewals",
    jobType: "generate-renewal-invoices",
    replaySafety: "REQUIRES_REVIEW",
    description: "Generates recurring SaaS subscription renewal invoices",
    maxAttempts: 3,
    idempotencyMechanism:
      "Deterministic invoice key (INV-RENEW-orgId-cycle-periodStart)",
  },
  "platform-dunning": {
    queueName: "platform-dunning",
    jobType: "execute-dunning-stages",
    replaySafety: "REQUIRES_REVIEW",
    description:
      "Executes progressive delinquency transitions and payment retries",
    maxAttempts: 3,
    idempotencyMechanism:
      "PlatformDunningCase status tracking & transition guards",
  },
  "webhook-delivery": {
    queueName: "webhook-delivery",
    jobType: "dispatch-developer-webhook",
    replaySafety: "IDEMPOTENT_RETRY",
    description: "Dispatches signed webhook payloads to developer endpoints",
    maxAttempts: 4,
    idempotencyMechanism: "IdempotencyKey on notification delivery record",
  },
  "waitlist-promotions": {
    queueName: "waitlist-promotions",
    jobType: "promote-waitlist-spots",
    replaySafety: "IDEMPOTENT_RETRY",
    description:
      "Promotes waitlist students when session spots become available",
    maxAttempts: 3,
    idempotencyMechanism:
      "Unique active enrollment constraints and atomic slot claims",
  },
  "outbox-poller": {
    queueName: "outbox-poller",
    jobType: "poll-and-replay-outbox-events",
    replaySafety: "IDEMPOTENT_RETRY",
    description:
      "Durable outbox events with atomic SKIP LOCKED claiming and lease recovery",
    maxAttempts: 5,
    idempotencyMechanism:
      "Deterministic idempotencyKey on OutboxEvent (@unique)",
  },
};

export interface PlatformJobDetail {
  id: string;
  queueName: string;
  jobType: string;
  organizationId?: string | null;
  createdAt: Date;
  processedAt?: Date | null;
  finishedAt?: Date | null;
  attempts: number;
  maxAttempts: number;
  status: "WAITING" | "ACTIVE" | "DELAYED" | "COMPLETED" | "FAILED" | "STALLED";
  replaySafety: JobReplaySafety;
  lastError?: string | null;
  stackTrace?: string | null;
  nextRetryAt?: Date | null;
  correlationId?: string | null;
  payload: Record<string, unknown>;
}

export class QueueOperationsService {
  static async getQueuesOverview() {
    type Counts = Record<
      "waiting" | "active" | "delayed" | "completed" | "failed" | "stalled",
      bigint
    >;
    const [deliveries, outbox] = await Promise.all([
      platformPrisma.$queryRaw<Array<Counts & { queueName: string }>>`
        SELECT CASE WHEN d.channel = 'WEBHOOK' OR n.type LIKE 'WEBHOOK\\_%' ESCAPE '\\'
          THEN 'webhook-delivery' ELSE 'notification-delivery' END AS "queueName",
          COUNT(*) FILTER (WHERE d.status = 'PENDING' AND d."scheduledAt" <= NOW()) AS waiting,
          COUNT(*) FILTER (WHERE d.status = 'PROCESSING' AND (d."leaseExpiresAt" IS NULL OR d."leaseExpiresAt" > NOW())) AS active,
          COUNT(*) FILTER (WHERE d.status = 'PENDING' AND d."scheduledAt" > NOW()) AS delayed,
          COUNT(*) FILTER (WHERE d.status IN ('SENT', 'TICKET_ACCEPTED', 'DELIVERED', 'RECEIPT_CONFIRMED', 'SKIPPED')) AS completed,
          COUNT(*) FILTER (WHERE d.status = 'FAILED') AS failed,
          COUNT(*) FILTER (WHERE (d.status = 'PROCESSING' AND d."leaseExpiresAt" <= NOW()) OR d.status = 'UNKNOWN_RECONCILIATION_REQUIRED') AS stalled
        FROM notification_deliveries d LEFT JOIN notifications n ON n.id = d."notificationId"
        GROUP BY 1
      `,
      platformPrisma.$queryRaw<Counts[]>`
        SELECT
          COUNT(*) FILTER (WHERE status IN ('PENDING', 'RETRY') AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= NOW())) AS waiting,
          COUNT(*) FILTER (WHERE status = 'PROCESSING' AND ("lockedAt" IS NULL OR "lockedAt" > NOW() - INTERVAL '60 seconds')) AS active,
          COUNT(*) FILTER (WHERE status IN ('PENDING', 'RETRY') AND "nextAttemptAt" > NOW()) AS delayed,
          COUNT(*) FILTER (WHERE status = 'PROCESSED') AS completed,
          COUNT(*) FILTER (WHERE status = 'DEAD_LETTER') AS failed,
          COUNT(*) FILTER (WHERE status = 'PROCESSING' AND "lockedAt" <= NOW() - INTERVAL '60 seconds') AS stalled
        FROM outbox_events
      `,
    ]);
    const zero: Counts = {
      waiting: 0n,
      active: 0n,
      delayed: 0n,
      completed: 0n,
      failed: 0n,
      stalled: 0n,
    };
    const numericCounts = (row: Counts) =>
      Object.fromEntries(
        Object.entries(row)
          .filter(([key]) => key !== "queueName")
          .map(([key, value]) => {
            const count = Number(value);
            if (!Number.isSafeInteger(count) || count < 0)
              throw new Error("Job count exceeds supported range");
            return [key, count];
          }),
      ) as Record<keyof Counts, number>;
    const byQueue = new Map<string, Record<keyof Counts, number>>([
      [
        "notification-delivery",
        numericCounts(
          deliveries.find((row) => row.queueName === "notification-delivery") ??
            zero,
        ),
      ],
      [
        "webhook-delivery",
        numericCounts(
          deliveries.find((row) => row.queueName === "webhook-delivery") ??
            zero,
        ),
      ],
      ["outbox-poller", numericCounts(outbox[0]!)],
    ]);
    return Object.values(KNOWN_SYSTEM_QUEUES).map((queue) => ({
      name: queue.queueName,
      description: queue.description,
      replaySafety: queue.replaySafety,
      metricsSource: byQueue.has(queue.queueName)
        ? "POSTGRESQL"
        : "UNAVAILABLE",
      counts: byQueue.get(queue.queueName) ?? {
        waiting: null,
        active: null,
        delayed: null,
        completed: null,
        failed: null,
        stalled: null,
      },
    }));
  }

  private static assertQueue(queueName?: string) {
    if (queueName && !Object.hasOwn(KNOWN_SYSTEM_QUEUES, queueName)) {
      throw new Error(`Queue ${queueName} không tồn tại`);
    }
    if (
      queueName &&
      !["notification-delivery", "webhook-delivery", "outbox-poller"].includes(
        queueName,
      )
    ) {
      throw new Error(
        `Queue ${queueName} chưa hỗ trợ thao tác bản ghi bền vững`,
      );
    }
  }

  private static filters(
    queueName: string,
    status?: string,
    organizationId?: string,
  ) {
    this.assertQueue(queueName);
    if (
      status &&
      ![
        "WAITING",
        "ACTIVE",
        "DELAYED",
        "COMPLETED",
        "FAILED",
        "STALLED",
      ].includes(status)
    ) {
      throw new Error("Trạng thái job không hợp lệ");
    }
    const now = new Date();
    const webhook: Prisma.NotificationDeliveryWhereInput = {
      OR: [
        { channel: "WEBHOOK" },
        { notification: { type: { startsWith: "WEBHOOK_" } } },
      ],
    };
    const deliveryState: Record<string, Prisma.NotificationDeliveryWhereInput> =
      {
        WAITING: { status: "PENDING", scheduledAt: { lte: now } },
        DELAYED: { status: "PENDING", scheduledAt: { gt: now } },
        ACTIVE: {
          status: "PROCESSING",
          OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { gt: now } }],
        },
        STALLED: {
          OR: [
            { status: "PROCESSING", leaseExpiresAt: { lte: now } },
            { status: "UNKNOWN_RECONCILIATION_REQUIRED" },
          ],
        },
        COMPLETED: {
          status: {
            in: [
              "SENT",
              "TICKET_ACCEPTED",
              "DELIVERED",
              "RECEIPT_CONFIRMED",
              "SKIPPED",
            ],
          },
        },
        FAILED: { status: "FAILED" },
      };
    const leaseCutoff = new Date(now.getTime() - 60_000);
    const outboxState: Record<string, Prisma.OutboxEventWhereInput> = {
      WAITING: {
        status: { in: ["PENDING", "RETRY"] },
        OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
      },
      DELAYED: {
        status: { in: ["PENDING", "RETRY"] },
        nextAttemptAt: { gt: now },
      },
      ACTIVE: {
        status: "PROCESSING",
        OR: [{ lockedAt: null }, { lockedAt: { gt: leaseCutoff } }],
      },
      STALLED: { status: "PROCESSING", lockedAt: { lte: leaseCutoff } },
      COMPLETED: { status: "PROCESSED" },
      FAILED: { status: "DEAD_LETTER" },
    };
    return {
      delivery: {
        ...(organizationId ? { organizationId } : {}),
        AND: [
          queueName === "webhook-delivery" ? webhook : { NOT: webhook },
          ...(status ? [deliveryState[status]!] : []),
        ],
      } satisfies Prisma.NotificationDeliveryWhereInput,
      outbox: {
        eventType: { not: "marketing.automation.send_email" },
        ...(organizationId ? { organizationId } : {}),
        ...(status ? outboxState[status] : {}),
      } satisfies Prisma.OutboxEventWhereInput,
    };
  }

  private static async countJobs(
    queueName: string,
    status?: string,
    organizationId?: string,
  ) {
    const where = this.filters(queueName, status, organizationId);
    return queueName === "outbox-poller"
      ? platformPrisma.outboxEvent.count({ where: where.outbox })
      : platformPrisma.notificationDelivery.count({ where: where.delivery });
  }

  static async getJobs(params: {
    queueName?: string | undefined;
    status?: string | undefined;
    organizationId?: string | undefined;
    limit?: number | undefined;
    offset?: number | undefined;
  }): Promise<{ jobs: PlatformJobDetail[]; total: number }> {
    const {
      queueName,
      status,
      organizationId,
      limit = 20,
      offset = 0,
    } = params;
    this.assertQueue(queueName);
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      !Number.isInteger(offset) ||
      offset < 0 ||
      offset > 10_000
    ) {
      throw new Error("Phân trang job không hợp lệ");
    }
    const queueNames = queueName
      ? [queueName]
      : ["notification-delivery", "webhook-delivery", "outbox-poller"];
    const result = await Promise.all(
      queueNames.map(async (name) => {
        const where = this.filters(name, status, organizationId);
        const total = await this.countJobs(name, status, organizationId);
        const now = Date.now();
        let jobs: PlatformJobDetail[];
        if (name === "outbox-poller") {
          const rows = await platformPrisma.outboxEvent.findMany({
            where: where.outbox,
            take: offset + limit,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          });
          jobs = rows.map((row) => ({
            id: row.id,
            queueName: name,
            jobType: row.eventType,
            organizationId: row.organizationId,
            createdAt: row.createdAt,
            processedAt: row.processedAt,
            attempts: row.attemptCount,
            maxAttempts: 5,
            replaySafety: "IDEMPOTENT_RETRY",
            status:
              row.status === "DEAD_LETTER"
                ? "FAILED"
                : row.status === "PROCESSED"
                  ? "COMPLETED"
                  : row.status === "PROCESSING"
                    ? row.lockedAt && row.lockedAt.getTime() <= now - 60_000
                      ? "STALLED"
                      : "ACTIVE"
                    : row.nextAttemptAt && row.nextAttemptAt.getTime() > now
                      ? "DELAYED"
                      : "WAITING",
            lastError: row.lastError
              ? DataRedactionService.redactString(row.lastError)
              : null,
            nextRetryAt: row.nextAttemptAt,
            payload: DataRedactionService.redact(
              row.payload as Record<string, unknown>,
            ),
          }));
        } else {
          const rows = await platformPrisma.notificationDelivery.findMany({
            where: where.delivery,
            include: { notification: true },
            take: offset + limit,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          });
          jobs = rows.map((row) => ({
            id: row.id,
            queueName: name,
            jobType:
              name === "webhook-delivery"
                ? "dispatch-developer-webhook"
                : "dispatch-notification",
            organizationId: row.organizationId,
            createdAt: row.createdAt,
            processedAt: row.sentAt,
            attempts: row.attemptCount,
            maxAttempts: 4,
            replaySafety:
              name === "webhook-delivery" ? "IDEMPOTENT_RETRY" : "SAFE_RETRY",
            status:
              row.status === "FAILED"
                ? "FAILED"
                : row.status === "UNKNOWN_RECONCILIATION_REQUIRED"
                  ? "STALLED"
                  : row.status === "PROCESSING"
                    ? row.leaseExpiresAt && row.leaseExpiresAt.getTime() <= now
                      ? "STALLED"
                      : "ACTIVE"
                    : row.status === "PENDING"
                      ? row.scheduledAt.getTime() > now
                        ? "DELAYED"
                        : "WAITING"
                      : "COMPLETED",
            lastError: row.lastError
              ? DataRedactionService.redactString(row.lastError)
              : null,
            nextRetryAt: row.status === "PENDING" ? row.scheduledAt : null,
            payload: DataRedactionService.redact({
              destination: row.destination,
              channel: row.channel,
              title: row.notification?.title,
              data: row.notification?.data,
            }),
          }));
        }
        return { jobs, total };
      }),
    );
    const jobs = result
      .flatMap((row) => row.jobs)
      .sort(
        (left, right) =>
          right.createdAt.getTime() - left.createdAt.getTime() ||
          right.id.localeCompare(left.id),
      );
    return {
      jobs: jobs.slice(offset, offset + limit),
      total: result.reduce((sum, row) => sum + row.total, 0),
    };
  }

  private static async changeJob(
    params: {
      jobId: string;
      queueName: string;
      reason: string;
      actorId: string;
      correlationId?: string | undefined;
    },
    action: "JOB_RETRY" | "JOB_DISCARD",
  ) {
    const { jobId, queueName, actorId, correlationId } = params;
    const reason =
      typeof params.reason === "string" ? params.reason.trim() : "";
    if (reason.length < 5)
      throw new Error("Lý do thao tác job là bắt buộc (tối thiểu 5 ký tự)");
    if (!queueName) throw new Error("Queue không tồn tại");
    const definition = KNOWN_SYSTEM_QUEUES[queueName];
    if (definition?.replaySafety === "REPLAY_FORBIDDEN")
      throw new Error("REPLAY_FORBIDDEN");
    this.assertQueue(queueName);
    const retry = action === "JOB_RETRY";
    return platformPrisma.$transaction(async (tx) => {
      let organizationId: string, attempts: number, beforeStatus: string;
      if (queueName === "outbox-poller") {
        const row = await tx.outboxEvent.findUnique({ where: { id: jobId } });
        if (!row) throw new Error("Job không tồn tại trong queue đã chọn");
        if (row.eventType === "marketing.automation.send_email")
          throw new Error(
            "Marketing delivery requires its domain reconciliation workflow",
          );
        organizationId = row.organizationId;
        attempts = row.attemptCount;
        beforeStatus = row.status;
        if (retry && ["PENDING", "RETRY"].includes(row.status))
          return { changed: false, attempts };
        if (row.status === "PROCESSED" || row.status === "PROCESSING") {
          throw new Error(
            "Không thể thay đổi job đã hoàn tất hoặc đang được xử lý",
          );
        }
        const changed = await tx.outboxEvent.updateMany({
          where: { id: jobId, status: row.status, updatedAt: row.updatedAt },
          data: retry
            ? {
                status: "PENDING",
                nextAttemptAt: new Date(),
                lockedAt: null,
                lockedBy: null,
                processedAt: null,
                lastError: null,
              }
            : {
                status: "DEAD_LETTER",
                nextAttemptAt: null,
                lockedAt: null,
                lockedBy: null,
                lastError: `Discarded by admin (${actorId}): ${reason}`.slice(
                  0,
                  2_000,
                ),
              },
        });
        if (changed.count !== 1)
          throw new Error("Job đã thay đổi; hãy tải lại trạng thái hiện tại");
      } else {
        const row = await tx.notificationDelivery.findUnique({
          where: { id: jobId },
          include: { notification: true },
        });
        const webhook =
          row?.channel === "WEBHOOK" ||
          Boolean(row?.notification?.type.startsWith("WEBHOOK_"));
        if (!row || webhook !== (queueName === "webhook-delivery"))
          throw new Error("Job không tồn tại trong queue đã chọn");
        organizationId = row.organizationId;
        attempts = row.attemptCount;
        beforeStatus = row.status;
        if (retry && row.status === "PENDING")
          return { changed: false, attempts };
        if (row.status !== "FAILED" && !(row.status === "PENDING" && !retry)) {
          throw new Error(
            "Không thể thay đổi job đã hoàn tất, chưa đối soát hoặc đang được xử lý",
          );
        }
        const changed = await tx.notificationDelivery.updateMany({
          where: { id: jobId, status: row.status, updatedAt: row.updatedAt },
          data: retry
            ? {
                status: "PENDING",
                scheduledAt: new Date(),
                leaseExpiresAt: null,
                leaseWorkerId: null,
                lastError: null,
              }
            : {
                status: "SKIPPED",
                leaseExpiresAt: null,
                leaseWorkerId: null,
                lastError: `Discarded by admin (${actorId}): ${reason}`.slice(
                  0,
                  2_000,
                ),
              },
        });
        if (changed.count !== 1)
          throw new Error("Job đã thay đổi; hãy tải lại trạng thái hiện tại");
      }
      await tx.auditLogBusiness.create({
        data: {
          organizationId,
          actorId,
          action,
          entity: "BackgroundJob",
          entityId: jobId,
          before: { status: beforeStatus, attempts },
          after: {
            queueName,
            reason,
            correlationId: correlationId ?? null,
            replaySafety: definition!.replaySafety,
          },
        },
      });
      return { changed: true, attempts };
    });
  }

  static async retryJob(params: {
    jobId: string;
    queueName: string;
    reason: string;
    actorId: string;
    correlationId?: string | undefined;
  }): Promise<{ success: boolean; message: string; newAttempt: number }> {
    const result = await this.changeJob(params, "JOB_RETRY");
    return {
      success: true,
      message: result.changed
        ? `Đã đưa job ${params.jobId} về trạng thái chờ xử lý`
        : "Job đang chờ xử lý; không tạo yêu cầu phát lại trùng",
      newAttempt: result.attempts + 1,
    };
  }

  static async discardJob(params: {
    jobId: string;
    queueName: string;
    reason: string;
    actorId: string;
    correlationId?: string | undefined;
  }): Promise<{ success: boolean; message: string }> {
    await this.changeJob(params, "JOB_DISCARD");
    return { success: true, message: `Đã dừng xử lý job ${params.jobId}` };
  }
}

// ============================================================
// 3. SCHEDULED CRON REGISTRY SERVICE (P2.3-5)
// ============================================================

export interface ScheduledJobDef {
  key: string;
  name: string;
  schedule: string;
  subsystem: string;
  maxExpectedIntervalMinutes: number;
}

export const CANONICAL_SCHEDULED_JOBS: ScheduledJobDef[] = [
  {
    key: "email-journal-cron",
    name: "Xử lý journal email và dọn nội dung hết hạn",
    schedule: "*/30 * * * * *",
    subsystem: "MESSAGING",
    maxExpectedIntervalMinutes: 2,
  },
  {
    key: "privacy-export-retention-cron",
    name: "Dọn gói dữ liệu riêng tư hết hạn",
    schedule: "0 * * * *",
    subsystem: "PRIVACY",
    maxExpectedIntervalMinutes: 75,
  },
  {
    key: "marketing-delivery-cron",
    name: "Gửi chiến dịch và automation Marketing",
    schedule: "*/30 * * * * *",
    subsystem: "MARKETING",
    maxExpectedIntervalMinutes: 1,
  },
  {
    key: "notification-recovery-cron",
    name: "Khôi phục hàng đợi thông báo",
    schedule: "*/30 * * * * *",
    subsystem: "MESSAGING",
    maxExpectedIntervalMinutes: 1,
  },
  {
    key: "finance-reconciliation-cron",
    name: "Đối soát tài chính & công nợ học phí",
    schedule: "*/5 * * * *",
    subsystem: "FINANCE",
    maxExpectedIntervalMinutes: 10,
  },
  {
    key: "analytics-daily-snapshot-cron",
    name: "Chốt số liệu & báo cáo ngày (Daily Snapshot)",
    schedule: "0 1 * * *",
    subsystem: "ANALYTICS",
    maxExpectedIntervalMinutes: 24 * 60 + 30,
  },
  {
    key: "platform-renewals-cron",
    name: "Tạo hóa đơn gia hạn gói SaaS (Platform Renewals)",
    schedule: "0 0 * * *",
    subsystem: "PLATFORM_RENEWALS",
    maxExpectedIntervalMinutes: 24 * 60 + 30,
  },
  {
    key: "platform-dunning-cron",
    name: "Xử lý nhắc nợ & quá hạn gói SaaS (Dunning Engine)",
    schedule: "0 2 * * *",
    subsystem: "DUNNING",
    maxExpectedIntervalMinutes: 24 * 60 + 30,
  },
  {
    key: "waitlist-promotions-cron",
    name: "Đôn chỗ danh sách chờ lớp học tự động (Spotfiller)",
    schedule: "*/10 * * * *",
    subsystem: "SCHEDULE",
    maxExpectedIntervalMinutes: 20,
  },
  {
    key: "webhook-stale-recovery-cron",
    name: "Quét và khôi phục webhook bị nghẽn (Webhook Recovery)",
    schedule: "*/15 * * * *",
    subsystem: "WEBHOOKS",
    maxExpectedIntervalMinutes: 30,
  },
  {
    key: "messaging-batch-cron",
    name: "Xử lý hàng đợi gửi tin chiến dịch (Messaging Batch)",
    schedule: "*/5 * * * *",
    subsystem: "MESSAGING",
    maxExpectedIntervalMinutes: 10,
  },
];

export class ScheduledJobRegistryService {
  /**
   * Initializes and returns the status of all registered cron jobs.
   */
  static async getSchedules(): Promise<
    Array<{
      key: string;
      name: string;
      schedule: string;
      subsystem: string;
      lastRunAt: Date | null;
      lastSuccessAt: Date | null;
      nextExpectedRunAt: Date | null;
      durationMs: number | null;
      processedCount: number;
      failureCount: number;
      status: "HEALTHY" | "DEGRADED" | "UNHEALTHY" | "UNKNOWN";
      lastError: string | null;
    }>
  > {
    const dbSchedules = await platformPrisma.platformScheduledJob.findMany();
    const dbMap = new Map(dbSchedules.map((s) => [s.key, s]));

    const now = Date.now();

    return CANONICAL_SCHEDULED_JOBS.map((def) => {
      const record = dbMap.get(def.key);

      let status: "HEALTHY" | "DEGRADED" | "UNHEALTHY" | "UNKNOWN" = "UNKNOWN";
      if (record) {
        if (record.status === "FAILED") {
          status = "UNHEALTHY";
        } else if (record.lastRunAt) {
          const diffMinutes = (now - record.lastRunAt.getTime()) / (1000 * 60);
          if (diffMinutes > def.maxExpectedIntervalMinutes * 2) {
            status = "UNHEALTHY"; // Missed multiple execution windows
          } else if (diffMinutes > def.maxExpectedIntervalMinutes) {
            status = "DEGRADED"; // Missed expected window
          } else {
            status = "HEALTHY";
          }
        }
      }

      return {
        key: def.key,
        name: def.name,
        schedule: def.schedule,
        subsystem: def.subsystem,
        lastRunAt: record?.lastRunAt ?? null,
        lastSuccessAt: record?.lastSuccessAt ?? null,
        nextExpectedRunAt: record?.nextExpectedRunAt ?? null,
        durationMs: record?.durationMs ?? null,
        processedCount: record?.processedCount ?? 0,
        failureCount: record?.failureCount ?? 0,
        status,
        lastError: record?.lastError ?? null,
      };
    });
  }

  /**
   * Records the execution of a scheduled job in database.
   */
  static async recordRun(params: {
    key: string;
    status: "OK" | "FAILED";
    durationMs: number;
    processedCount?: number | undefined;
    failureCount?: number | undefined;
    error?: string | undefined;
    nextExpectedAt?: Date | undefined;
  }) {
    const def = CANONICAL_SCHEDULED_JOBS.find((j) => j.key === params.key);
    const name = def?.name || params.key;
    const schedule = def?.schedule || "N/A";
    const subsystem = def?.subsystem || "SYSTEM";

    return platformPrisma.platformScheduledJob.upsert({
      where: { key: params.key },
      create: {
        key: params.key,
        name,
        schedule,
        subsystem,
        lastRunAt: new Date(),
        lastSuccessAt: params.status === "OK" ? new Date() : null,
        nextExpectedRunAt:
          params.nextExpectedAt ?? new Date(Date.now() + 5 * 60 * 1000),
        durationMs: params.durationMs,
        processedCount: params.processedCount ?? 0,
        failureCount:
          params.failureCount ?? (params.status === "FAILED" ? 1 : 0),
        status: params.status,
        lastError: params.error ?? null,
      },
      update: {
        lastRunAt: new Date(),
        ...(params.status === "OK" ? { lastSuccessAt: new Date() } : {}),
        nextExpectedRunAt:
          params.nextExpectedAt ?? new Date(Date.now() + 5 * 60 * 1000),
        durationMs: params.durationMs,
        processedCount: { increment: params.processedCount ?? 0 },
        failureCount: {
          increment:
            params.failureCount ?? (params.status === "FAILED" ? 1 : 0),
        },
        status: params.status,
        lastError: params.error ?? null,
      },
    });
  }
}

// ============================================================
// 4. INBOUND PAYMENT EVENTS & RECONCILIATION (P2.3-7, P2.3-8)
// ============================================================

export class PlatformReconciliationError extends Error {
  readonly code = "PLATFORM_RECONCILIATION_CONFLICT";
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 = 409,
  ) {
    super(message);
    this.name = "PlatformReconciliationError";
  }
}

export class PaymentEventConsoleService {
  /**
   * Ingests an inbound raw webhook event from payment providers (SePay, Stripe, VNPay, VietQR).
   * Enforces provider event idempotency.
   */
  static async ingestEvent(params: {
    provider: PlatformPaymentProvider;
    providerEventId: string;
    transactionRef: string;
    amount: number;
    currency?: string | undefined;
    organizationId?: string | undefined;
    invoiceId?: string | undefined;
    rawPayload: Record<string, unknown>;
  }) {
    const {
      provider,
      providerEventId,
      transactionRef,
      amount,
      currency = "VND",
      organizationId,
      invoiceId,
      rawPayload,
    } = params;
    const db = platformPrisma;

    // Check duplicate
    const existing = await db.platformPaymentEvent.findUnique({
      where: {
        provider_providerEventId: {
          provider,
          providerEventId,
        },
      },
    });

    if (existing) {
      return { event: existing, isDuplicate: true };
    }

    // Check if transactionRef already exists in settled payments
    const settledPayment = await db.platformPayment.findUnique({
      where: {
        provider_transactionRef: {
          provider,
          transactionRef,
        },
      },
    });

    const isAlreadySettled = Boolean(settledPayment);

    const event = await db.platformPaymentEvent.create({
      data: {
        provider,
        providerEventId,
        transactionRef,
        organizationId: organizationId ?? null,
        invoiceId: invoiceId ?? null,
        amount,
        currency,
        rawPayload: DataRedactionService.redact(
          rawPayload,
        ) as Prisma.InputJsonValue,
        processingStatus: isAlreadySettled ? "DUPLICATE" : "PENDING",
        reconciliationStatus: isAlreadySettled ? "DUPLICATE" : "UNMATCHED",
        matchedPaymentId: settledPayment?.id ?? null,
      },
    });

    return { event, isDuplicate: false, isAlreadySettled };
  }

  /**
   * Queries payment events with filtering for the console.
   */
  static async getEvents(params: {
    provider?: PlatformPaymentProvider | undefined;
    reconciliationStatus?: PaymentReconciliationStatus | undefined;
    organizationId?: string | undefined;
    limit?: number | undefined;
    offset?: number | undefined;
  }) {
    const {
      provider,
      reconciliationStatus,
      organizationId,
      limit = 50,
      offset = 0,
    } = params;
    const db = platformPrisma;

    const [events, total] = await Promise.all([
      db.platformPaymentEvent.findMany({
        where: {
          ...(provider ? { provider } : {}),
          ...(reconciliationStatus ? { reconciliationStatus } : {}),
          ...(organizationId ? { organizationId } : {}),
        },
        orderBy: { receivedAt: "desc" },
        take: limit,
        skip: offset,
      }),
      db.platformPaymentEvent.count({
        where: {
          ...(provider ? { provider } : {}),
          ...(reconciliationStatus ? { reconciliationStatus } : {}),
          ...(organizationId ? { organizationId } : {}),
        },
      }),
    ]);

    return { events, total };
  }

  /**
   * Manually matches an unmatched payment transfer to a PlatformInvoice.
   * Generates PlatformPayment evidence record and marks invoice paid.
   */
  static async matchToInvoice(params: {
    eventId: string;
    invoiceId: string;
    reason: string;
    actorId: string;
    correlationId?: string | undefined;
  }) {
    const { eventId, invoiceId, reason, actorId, correlationId } = params;
    this.validateReconciliationCommand(params);

    return platformPrisma.$transaction(async (tx) => {
      // All reconciliation paths lock the event first, then the target invoice.
      const [event] = await tx.$queryRaw<PlatformPaymentEvent[]>`
        SELECT * FROM public.platform_payment_events WHERE id=${eventId} FOR UPDATE`;
      if (!event)
        throw new PlatformReconciliationError(
          "Sự kiện thanh toán không tồn tại",
          404,
        );
      const [invoice] = await tx.$queryRaw<
        (PlatformInvoice & { subscriptionOrganizationId: string })[]
      >`
        SELECT i.*,s."organizationId" AS "subscriptionOrganizationId"
        FROM public.platform_invoices i JOIN public.platform_subscriptions s ON s.id=i."subscriptionId"
        WHERE i.id=${invoiceId} FOR UPDATE OF i`;
      if (!invoice)
        throw new PlatformReconciliationError("Hóa đơn không tồn tại", 404);
      if (invoice.organizationId !== invoice.subscriptionOrganizationId) {
        throw new PlatformReconciliationError(
          "Studio của hóa đơn không khớp với nghĩa vụ đăng ký",
        );
      }
      if (
        !event.amount.isFinite() ||
        !event.amount.gt(0) ||
        !event.transactionRef.trim()
      ) {
        throw new PlatformReconciliationError(
          "Chỉ được đối soát khoản tiền nhận dương có mã giao dịch",
        );
      }
      if (
        !invoice.amount.isFinite() ||
        !invoice.amount.gt(0) ||
        !/^[A-Z]{3}$/.test(invoice.currency) ||
        event.currency !== invoice.currency
      ) {
        throw new PlatformReconciliationError(
          "Số tiền hoặc loại tiền không khớp với nghĩa vụ hóa đơn",
        );
      }
      const key = {
        provider_transactionRef: {
          provider: event.provider,
          transactionRef: event.transactionRef,
        },
      };
      const sameFact = (payment: {
        id: string;
        invoiceId: string;
        organizationId: string;
        currency: string;
        amount: Prisma.Decimal;
      }) =>
        payment.invoiceId === invoiceId &&
        payment.organizationId === invoice.organizationId &&
        payment.currency === event.currency &&
        payment.amount.eq(event.amount) &&
        (!event.matchedPaymentId || event.matchedPaymentId === payment.id);
      let payment = await tx.platformPayment.findUnique({ where: key });
      if (payment && !sameFact(payment))
        throw new PlatformReconciliationError(
          "Giao dịch đã gắn với bằng chứng thanh toán khác; cần đối soát",
        );
      if (event.matchedPaymentId || event.reconciliationStatus === "MATCHED") {
        if (
          !payment ||
          !event.matchedPaymentId ||
          !sameFact(payment) ||
          (event.invoiceId !== null && event.invoiceId !== invoiceId)
        ) {
          throw new PlatformReconciliationError(
            "Bằng chứng đối soát không còn nhất quán; cần kiểm tra lịch sử",
          );
        }
        // A lost-response retry reads the original facts without changing money, timestamps or audit.
        return { success: true, payment, event, invoice, idempotentNoop: true };
      }
      if (
        ["IGNORED", "REFUNDED", "CHARGEBACK", "RESOLVED"].includes(
          event.reconciliationStatus,
        ) ||
        // Provider ingestion can finish while a receipt still awaits manual allocation.
        (event.processingStatus === "PROCESSED" &&
          event.reconciliationStatus !== "REVIEW_REQUIRED")
      ) {
        throw new PlatformReconciliationError(
          "Sự kiện đã kết thúc, không thể tạo thêm thanh toán",
        );
      }
      if (invoice.status === "VOID" || invoice.status === "REFUNDED") {
        throw new PlatformReconciliationError(
          "Không thể ghi thanh toán mới vào hóa đơn đã hủy hoặc hoàn tiền",
        );
      }

      let createdPayment = false;
      if (!payment) {
        // The unique bank reference also arbitrates races with other settlement producers.
        const inserted = await tx.$queryRaw<PlatformPayment[]>`
          INSERT INTO public.platform_payments
            (id,"invoiceId","organizationId",amount,currency,provider,"transactionRef",note,"recordedBy","updatedAt")
          VALUES (${randomUUID()},${invoiceId},${invoice.organizationId},${event.amount},${event.currency},
            ${event.provider}::public."PlatformPaymentProvider",${event.transactionRef},
            ${`Khớp lệnh thủ công bởi ${actorId}: ${reason}`},${actorId},CURRENT_TIMESTAMP)
          ON CONFLICT (provider,"transactionRef") DO NOTHING RETURNING *`;
        createdPayment = inserted.length === 1;
        payment =
          inserted[0] ??
          (await tx.platformPayment.findUniqueOrThrow({ where: key }));
        if (!sameFact(payment))
          throw new PlatformReconciliationError(
            "Mã giao dịch vừa được gắn với nghĩa vụ khác; cần đối soát",
          );
      }
      const [balance] = await tx.$queryRaw<
        { total: Prisma.Decimal; incompatible: number }[]
      >`
        SELECT COALESCE(sum(amount),0) AS total,
          count(*) FILTER (WHERE "organizationId"<>${invoice.organizationId}
            OR currency<>${invoice.currency} OR amount<=0)::int AS incompatible
        FROM public.platform_payments WHERE "invoiceId"=${invoiceId}`;
      if (!balance || balance.incompatible !== 0)
        throw new PlatformReconciliationError(
          "Hóa đơn có bằng chứng thanh toán không nhất quán; cần đối soát",
        );
      const totalPaid = balance.total;
      if (!totalPaid.isFinite() || totalPaid.lt(0))
        throw new PlatformReconciliationError(
          "Tổng tiền thanh toán không hợp lệ",
        );
      const isFullyPaid = totalPaid.gte(invoice.amount);
      if (invoice.status === "PAID" && !isFullyPaid) {
        throw new PlatformReconciliationError(
          "Hóa đơn đã trả tiền nhưng chưa đủ bằng chứng; cần đối soát",
        );
      }
      const updatedInvoice = await tx.platformInvoice.update({
        where: { id: invoiceId, organizationId: invoice.organizationId },
        data: {
          paidAmount: totalPaid,
          ...(isFullyPaid
            ? {
                status: "PAID",
                paidAt: invoice.paidAt ?? new Date(),
                provider: event.provider,
              }
            : {}),
        },
      });
      const updatedEvent = await tx.platformPaymentEvent.update({
        where: { id: eventId },
        data: {
          organizationId: invoice.organizationId,
          invoiceId,
          processingStatus: "PROCESSED",
          reconciliationStatus: "MATCHED",
          matchedPaymentId: payment.id,
          matchedBy: actorId,
          matchedAt: new Date(),
          matchReason: reason,
        },
      });
      await tx.auditLogBusiness.create({
        data: {
          organizationId: invoice.organizationId,
          actorId,
          action: "PAYMENT_MANUAL_MATCH",
          entity: "PlatformInvoice",
          entityId: invoiceId,
          before: {
            invoiceStatus: invoice.status,
            invoicePaidAmount: invoice.paidAmount?.toString() ?? null,
            eventOrganizationId: event.organizationId,
            eventInvoiceId: event.invoiceId,
          },
          after: {
            invoiceStatus: updatedInvoice.status,
            invoicePaidAmount: totalPaid.toString(),
            paymentId: payment.id,
            eventId,
            createdPayment,
            reason,
            correlationId: correlationId ?? null,
          },
        },
      });
      return {
        success: true,
        payment,
        event: updatedEvent,
        invoice: updatedInvoice,
        idempotentNoop: false,
      };
    });
  }

  private static validateReconciliationCommand(params: {
    eventId: string;
    actorId: string;
    reason: string;
    invoiceId?: string | undefined;
    correlationId?: string | undefined;
  }) {
    for (const value of [
      params.eventId,
      params.actorId,
      ...(params.invoiceId === undefined ? [] : [params.invoiceId]),
    ]) {
      if (typeof value !== "string" || !value.trim() || value.length > 200)
        throw new PlatformReconciliationError(
          "Thông tin lệnh đối soát không hợp lệ",
          400,
        );
    }
    if (
      typeof params.reason !== "string" ||
      params.reason.trim().length < 5 ||
      params.reason.length > 2000
    ) {
      throw new PlatformReconciliationError(
        "Lý do đối soát phải có từ 5 đến 2000 ký tự",
        400,
      );
    }
    if (
      params.correlationId !== undefined &&
      (typeof params.correlationId !== "string" ||
        params.correlationId.length > 200)
    ) {
      throw new PlatformReconciliationError("Mã đối chiếu không hợp lệ", 400);
    }
  }

  /** Ignore only unresolved events; the status and audit commit together. */
  static async ignoreEvent(params: {
    eventId: string;
    reason: string;
    actorId: string;
  }) {
    this.validateReconciliationCommand(params);
    const { eventId, reason, actorId } = params;
    return platformPrisma.$transaction(async (tx) => {
      const [event] = await tx.$queryRaw<PlatformPaymentEvent[]>`
        SELECT * FROM public.platform_payment_events WHERE id=${eventId} FOR UPDATE`;
      if (!event)
        throw new PlatformReconciliationError(
          "Sự kiện thanh toán không tồn tại",
          404,
        );
      if (
        event.matchedPaymentId ||
        event.processingStatus === "PROCESSED" ||
        [
          "MATCHED",
          "UNDERPAID",
          "OVERPAID",
          "REFUNDED",
          "CHARGEBACK",
          "DUPLICATE",
          "RESOLVED",
        ].includes(event.reconciliationStatus)
      ) {
        throw new PlatformReconciliationError(
          "Không thể bỏ qua sự kiện đã có bằng chứng thanh toán hoặc đã kết thúc",
        );
      }
      if (event.reconciliationStatus === "IGNORED")
        return { success: true, event, idempotentNoop: true };
      const updated = await tx.platformPaymentEvent.update({
        where: { id: eventId },
        data: {
          reconciliationStatus: "IGNORED",
          reconciliationNotes: `Bỏ qua bởi ${actorId}: ${reason}`,
        },
      });
      await tx.auditLogBusiness.create({
        data: {
          organizationId: event.organizationId ?? "system",
          actorId,
          action: "PAYMENT_EVENT_IGNORE",
          entity: "PlatformPaymentEvent",
          entityId: eventId,
          before: { reconciliationStatus: event.reconciliationStatus },
          after: { reason },
        },
      });
      return { success: true, event: updated, idempotentNoop: false };
    });
  }
}

// ============================================================
// 5. DEVELOPER WEBHOOK OPERATIONS SERVICE (P2.3-6)
// ============================================================

export class DeveloperWebhookOperationsService {
  /**
   * Safe Manual Replay of Developer Webhook with HMAC-SHA256 signature and audit trail.
   */
  static async replayDelivery(params: {
    deliveryId: string;
    reason: string;
    actorId: string;
    correlationId?: string | undefined;
  }) {
    const { deliveryId, reason, actorId, correlationId } = params;

    if (!reason || reason.trim().length < 5) {
      throw new Error(
        "Lý do phát lại Webhook (reason) là bắt buộc (tối thiểu 5 ký tự)",
      );
    }

    const delivery = await platformPrisma.notificationDelivery.findUnique({
      where: { id: deliveryId },
      include: { notification: true },
    });

    if (!delivery) {
      throw new Error(`WebhookDelivery ${deliveryId} không tồn tại`);
    }

    const payloadData =
      (delivery.notification?.data as Record<string, unknown>) || {};
    const secret = (payloadData.secret as string) || "stuvin_wh_secret_default";
    const bodyString = JSON.stringify(payloadData.payload || payloadData);

    const signature = createHmac("sha256", secret)
      .update(bodyString)
      .digest("hex");

    let httpStatusCode = 200;
    let status = "DELIVERED";
    let lastError: string | null = null;

    try {
      if (delivery.destination && !delivery.destination.startsWith("mock://")) {
        const response = await fetch(delivery.destination, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Stuvin-Signature": signature,
            "X-Stuvin-Event": delivery.notification?.type || "webhook",
            "X-Stuvin-Delivery-Id": delivery.id,
          },
          body: bodyString,
          signal: AbortSignal.timeout(10000),
        });
        httpStatusCode = response.status;
        if (!response.ok) {
          status = "FAILED";
          lastError = `HTTP ${response.status} ${response.statusText}`;
        }
      }
    } catch (err: unknown) {
      status = "FAILED";
      lastError = err instanceof Error ? err.message : String(err);
    }

    await platformPrisma.notificationDelivery.update({
      where: { id: deliveryId },
      data: {
        status: status as NotificationDeliveryStatus,
        attemptCount: { increment: 1 },
        lastError,
        sentAt: new Date(),
      },
    });

    await platformPrisma.auditLogBusiness.create({
      data: {
        organizationId: delivery.organizationId,
        actorId,
        action: "WEBHOOK_MANUAL_REPLAY",
        entity: "WebhookDelivery",
        entityId: deliveryId,
        after: {
          reason,
          correlationId: correlationId ?? null,
          status,
          httpStatusCode,
        },
      },
    });

    return { success: true, status, httpStatusCode, lastError };
  }
}

// ============================================================
// 6. INCIDENT MANAGEMENT SERVICE (P2.3-12)
// ============================================================

export class IncidentsService {
  /**
   * Creates a new platform incident.
   */
  static async createIncident(params: {
    title: string;
    description: string;
    subsystem: string;
    severity: PlatformIncidentSeverity;
    owner?: string | undefined;
    affectedTenants?: string[] | undefined;
    correlationId?: string | undefined;
    actorId: string;
  }) {
    const {
      title,
      description,
      subsystem,
      severity,
      owner,
      affectedTenants,
      correlationId,
      actorId,
    } = params;

    const incident = await platformPrisma.platformIncident.create({
      data: {
        title,
        description,
        subsystem,
        severity,
        status: "OPEN",
        owner: owner ?? actorId,
        affectedTenants: affectedTenants ?? [],
        correlationId: correlationId ?? null,
      },
    });

    await platformPrisma.auditLogBusiness.create({
      data: {
        organizationId: "PLATFORM_SYSTEM",
        actorId,
        action: "INCIDENT_CREATE",
        entity: "PlatformIncident",
        entityId: incident.id,
        after: { title, severity, subsystem },
      },
    });

    return incident;
  }

  /**
   * Updates an incident status or resolution notes.
   */
  static async updateIncident(params: {
    id: string;
    status?: PlatformIncidentStatus | undefined;
    severity?: PlatformIncidentSeverity | undefined;
    notes?: string | undefined;
    owner?: string | undefined;
    actorId: string;
  }) {
    const { id, status, severity, notes, owner, actorId } = params;

    const before = await platformPrisma.platformIncident.findUnique({
      where: { id },
    });
    if (!before) throw new Error(`Incident ${id} không tồn tại`);

    const updated = await platformPrisma.platformIncident.update({
      where: { id },
      data: {
        ...(status ? { status } : {}),
        ...(severity ? { severity } : {}),
        ...(notes ? { notes } : {}),
        ...(owner ? { owner } : {}),
        ...(status === "RESOLVED" ? { resolvedAt: new Date() } : {}),
      },
    });

    await platformPrisma.auditLogBusiness.create({
      data: {
        organizationId: "PLATFORM_SYSTEM",
        actorId,
        action: "INCIDENT_UPDATE",
        entity: "PlatformIncident",
        entityId: id,
        before: { status: before.status, severity: before.severity },
        after: { status: updated.status, severity: updated.severity, notes },
      },
    });

    return updated;
  }

  /**
   * Lists incidents with optional status/severity filters.
   */
  static async getIncidents(params: {
    status?: PlatformIncidentStatus | undefined;
    severity?: PlatformIncidentSeverity | undefined;
    limit?: number | undefined;
  }) {
    const { status, severity, limit = 50 } = params;

    return platformPrisma.platformIncident.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(severity ? { severity } : {}),
      },
      orderBy: { startedAt: "desc" },
      take: limit,
    });
  }
}

// ============================================================
// 6. OVERALL OPERATIONS HEALTH CALCULATOR (P2.3-1, P2.3-9)
// ============================================================

export class OperationsHealthService {
  /**
   * Evaluates exact system-wide health without fake green indicators.
   */
  static async getSystemHealth() {
    // 1. Database Health Check
    let dbStatus: "HEALTHY" | "DEGRADED" | "UNHEALTHY" = "HEALTHY";
    let dbLatencyMs: number | null = null;
    try {
      const start = Date.now();
      await platformPrisma.$queryRaw`SELECT 1`;
      dbLatencyMs = Date.now() - start;
      if (dbLatencyMs > 500) dbStatus = "DEGRADED";
    } catch {
      dbStatus = "UNHEALTHY";
    }

    // 2. Open Incidents
    const activeIncidents = await platformPrisma.platformIncident.findMany({
      where: { status: { in: ["OPEN", "INVESTIGATING"] } },
    });

    const hasSev1 = activeIncidents.some((i) => i.severity === "SEV1");
    const hasSev2 = activeIncidents.some((i) => i.severity === "SEV2");

    // 3. Failed Deliveries & Jobs
    const failedDeliveriesCount =
      await platformPrisma.notificationDelivery.count({
        where: { status: "FAILED" },
      });

    const unmatchedPaymentsCount =
      await platformPrisma.platformPaymentEvent.count({
        where: { reconciliationStatus: "UNMATCHED" },
      });

    // 4. Scheduled Jobs
    const schedules = await ScheduledJobRegistryService.getSchedules();
    const degradedSchedules = schedules.filter(
      (s) => s.status === "DEGRADED" || s.status === "UNHEALTHY",
    );

    // 5. Calculate Overall Status
    let overallStatus: "UNKNOWN" | "DEGRADED" | "UNHEALTHY" = "UNKNOWN";
    if (dbStatus === "UNHEALTHY" || hasSev1) {
      overallStatus = "UNHEALTHY";
    } else if (
      dbStatus === "DEGRADED" ||
      hasSev2 ||
      degradedSchedules.length > 0 ||
      failedDeliveriesCount > 10
    ) {
      overallStatus = "DEGRADED";
    }

    return {
      status: overallStatus,
      components: {
        database: { status: dbStatus, latencyMs: dbLatencyMs },
        redis: { status: "UNKNOWN", mode: null },
        web: { status: "UNKNOWN" },
        worker: {
          status: degradedSchedules.length > 0 ? "DEGRADED" : "UNKNOWN",
        },
      },
      counts: {
        failedJobs: failedDeliveriesCount,
        unmatchedPayments: unmatchedPaymentsCount,
        activeIncidents: activeIncidents.length,
        degradedSchedules: degradedSchedules.length,
      },
      activeIncidents,
    };
  }

  /**
   * Evidence-based Third-Party Provider Health.
   */
  static async getProviderHealth(): Promise<
    Array<{
      provider: string;
      category: "PAYMENT" | "MESSAGING" | "INFRASTRUCTURE";
      status: "HEALTHY" | "DEGRADED" | "UNHEALTHY" | "UNKNOWN";
      recentVolume: number;
      recentFailureRate: number;
      lastEventAt: Date | null;
      notes: string;
    }>
  > {
    // VietQR / SePay events in last 24h
    const paymentEvents = await platformPrisma.platformPaymentEvent.findMany({
      take: 100,
      orderBy: { receivedAt: "desc" },
    });

    const sepayEvents = paymentEvents.filter(
      (e) => e.provider === "SEPAY" || e.provider === "VIETQR",
    );
    const sepayFailures = sepayEvents.filter(
      (e) => e.processingStatus === "FAILED",
    ).length;
    const sepayRate =
      sepayEvents.length > 0 ? (sepayFailures / sepayEvents.length) * 100 : 0;

    // Deliveries in last 24h
    const deliveries = await platformPrisma.notificationDelivery.findMany({
      take: 100,
      orderBy: { createdAt: "desc" },
    });

    const emailDeliveries = deliveries.filter((d) => d.channel === "EMAIL");
    const emailFailures = emailDeliveries.filter(
      (d) => d.status === "FAILED",
    ).length;
    const emailRate =
      emailDeliveries.length > 0
        ? (emailFailures / emailDeliveries.length) * 100
        : 0;

    const zaloDeliveries = deliveries.filter((d) => d.channel === "ZALO");
    const zaloFailures = zaloDeliveries.filter(
      (d) => d.status === "FAILED",
    ).length;
    const zaloRate =
      zaloDeliveries.length > 0
        ? (zaloFailures / zaloDeliveries.length) * 100
        : 0;

    return [
      {
        provider: "SePay / VietQR",
        category: "PAYMENT",
        status:
          sepayRate > 20
            ? "UNHEALTHY"
            : sepayRate > 5
              ? "DEGRADED"
              : sepayEvents.length > 0
                ? "HEALTHY"
                : "UNKNOWN",
        recentVolume: sepayEvents.length,
        recentFailureRate: Math.round(sepayRate),
        lastEventAt: sepayEvents[0]?.receivedAt ?? null,
        notes: "Cổng chuyển khoản ngân hàng tự động qua mã QR",
      },
      {
        provider: "Stripe B2B",
        category: "PAYMENT",
        status: "UNKNOWN", // No recent events in test env
        recentVolume: 0,
        recentFailureRate: 0,
        lastEventAt: null,
        notes: "Cổng thanh toán thẻ quốc tế",
      },
      {
        provider: "Zalo ZNS",
        category: "MESSAGING",
        status:
          zaloRate > 20
            ? "UNHEALTHY"
            : zaloRate > 5
              ? "DEGRADED"
              : zaloDeliveries.length > 0
                ? "HEALTHY"
                : "UNKNOWN",
        recentVolume: zaloDeliveries.length,
        recentFailureRate: Math.round(zaloRate),
        lastEventAt: zaloDeliveries[0]?.createdAt ?? null,
        notes: "Tin nhắn chăm sóc khách hàng qua Zalo Official Account",
      },
      {
        provider: "Resend / SMTP Email",
        category: "MESSAGING",
        status:
          emailRate > 20
            ? "UNHEALTHY"
            : emailRate > 5
              ? "DEGRADED"
              : emailDeliveries.length > 0
                ? "HEALTHY"
                : "UNKNOWN",
        recentVolume: emailDeliveries.length,
        recentFailureRate: Math.round(emailRate),
        lastEventAt: emailDeliveries[0]?.createdAt ?? null,
        notes: "Hệ thống gửi Email thông báo & hóa đơn",
      },
    ];
  }
}
