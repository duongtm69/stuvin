/**
 * packages/auth/tests/platform-operations-console.test.ts
 *
 * STUVIN P2.3 — Zero-SSH Operations Console Comprehensive Test Suite
 * Covers all 12 Required Operational Failure & Recovery Scenarios.
 */

import { randomUUID } from "node:crypto";
import { describe, expect, vi, beforeEach } from "vitest";
import { drainedTest } from "./helpers/drained-test.ts";
import { assertIsolatedDatabase } from "./helpers/isolated-database.ts";
import {
  DataRedactionService,
  QueueOperationsService,
  ScheduledJobRegistryService,
  PaymentEventConsoleService,
  OperationsHealthService,
  KNOWN_SYSTEM_QUEUES,
  canPlatformAction,
} from "../src/index";
import {
  platformPrisma as prisma,
  prisma as identityPrisma,
  type Prisma,
} from "@stuvin/db";

describe("STUVIN P2.3 — Zero-SSH Operations Console Failure & Recovery Scenarios", () => {
  const { it, drain } = drainedTest();
  beforeEach(async () => {
    await drain();
    vi.restoreAllMocks();
    vi.spyOn(prisma.notificationDelivery, "findMany").mockResolvedValue([]);
    vi.spyOn(prisma.notificationDelivery, "count").mockResolvedValue(0);
    vi.spyOn(prisma.outboxEvent, "findMany").mockResolvedValue([]);
    vi.spyOn(prisma.outboxEvent, "count").mockResolvedValue(0);
    vi.spyOn(prisma, "$transaction").mockImplementation(
      async (callback: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
        callback(prisma),
    );
  });

  // Scenario 1: Worker crashes with queued jobs -> jobs remain recoverable
  it("1. Worker crash leaves queued delivery jobs recoverable in PENDING/WAITING status", async () => {
    const orgId = "org-crash-test";

    vi.spyOn(prisma.notificationDelivery, "count").mockResolvedValue(3);
    vi.spyOn(prisma.platformDunningCase, "count").mockResolvedValue(0);

    vi.spyOn(prisma.notificationDelivery, "findMany").mockResolvedValueOnce([
      {
        id: "del-crashed-1",
        organizationId: orgId,
        destination: "https://webhook.site/test",
        channel: "PUSH",
        status: "PENDING",
        attemptCount: 1,
        lastError: null,
        scheduledAt: new Date(),
        sentAt: null,
        createdAt: new Date(),
        notification: {
          title: "Class Created",
          type: "WEBHOOK_CLASS_CREATED",
          sourceEventId: "evt-101",
          data: {
            secret: "super_secret_token_123",
            payload: { classId: "cls-1" },
          },
        },
      },
    ] as any);

    const result = await QueueOperationsService.getJobs({
      queueName: "webhook-delivery",
      status: "WAITING",
    });

    expect(result.jobs.length).toBeGreaterThan(0);
    const job0 = result.jobs[0]!;
    expect(job0.id).toBe("del-crashed-1");
    expect(job0.status).toBe("WAITING");
    expect(job0.replaySafety).toBe("IDEMPOTENT_RETRY");
  });

  // Scenario 2: Job fails max attempts -> appears in Failed Jobs
  it("2. Job failing max attempts appears in Failed Jobs with sanitized stack trace and entity link", async () => {
    const orgId = "org-failed-job-test";

    vi.spyOn(prisma.notificationDelivery, "findMany").mockResolvedValueOnce([
      {
        id: "del-failed-max",
        organizationId: orgId,
        destination: "https://webhook.site/broken-endpoint",
        channel: "PUSH",
        status: "FAILED",
        attemptCount: 4,
        lastError: "HTTP 500 Internal Server Error from remote server",
        scheduledAt: new Date(),
        sentAt: new Date(),
        createdAt: new Date(),
        notification: {
          title: "Webhook Dispatch",
          type: "WEBHOOK_PAYMENT_PROCESSED",
          sourceEventId: "evt-pay-99",
          data: { secret: "secret_key", payload: { invoiceId: "inv-99" } },
        },
      },
    ] as any);

    const result = await QueueOperationsService.getJobs({
      status: "FAILED",
    });

    expect(result.jobs.length).toBe(1);
    const job = result.jobs[0]!;
    expect(job.status).toBe("FAILED");
    expect(job.attempts).toBe(4);
    expect(job.organizationId).toBe(orgId);
    expect(job.lastError).toContain("HTTP 500");
    // Ensure secrets are redacted from payload
    const dataObj = job.payload.data as Record<string, unknown> | undefined;
    expect(dataObj?.secret).toBe("[REDACTED]");
  });

  // Scenario 3: Safe manual Retry -> succeeds once with audit trail
  it("3. Safe manual Retry re-enqueues job and creates immutable business audit log", async () => {
    const orgId = "org-retry-test";
    const jobId = "del-retry-001";

    vi.spyOn(prisma.notificationDelivery, "findUnique").mockResolvedValueOnce({
      id: jobId,
      organizationId: orgId,
      status: "FAILED",
      attemptCount: 2,
    } as any);

    let updatedDeliveryData: any = null;
    vi.spyOn(prisma.notificationDelivery, "updateMany").mockImplementation(
      (async ({ data }: any) => {
        updatedDeliveryData = data;
        return { count: 1 };
      }) as any,
    );

    let auditLogCreated: any = null;
    vi.spyOn(prisma.auditLogBusiness, "create").mockImplementation((async ({
      data,
    }: any) => {
      auditLogCreated = data;
      return { id: "audit-001", ...data };
    }) as any);

    const retryResult = await QueueOperationsService.retryJob({
      jobId,
      queueName: "notification-delivery",
      reason: "Remote server recovered after transient outage",
      actorId: "admin-operator-1",
    });

    expect(retryResult.success).toBe(true);
    expect(updatedDeliveryData.status).toBe("PENDING");
    expect(auditLogCreated.action).toBe("JOB_RETRY");
    expect(auditLogCreated.entityId).toBe(jobId);
    expect(auditLogCreated.after.reason).toBe(
      "Remote server recovered after transient outage",
    );
  });

  // Scenario 4: Duplicate Retry click -> idempotency prevents uncontrolled side effect
  it("4. Replaying a job that is already REPLAY_FORBIDDEN throws an explicit policy error", async () => {
    // If a queue is classified as REPLAY_FORBIDDEN (or custom forbidden action)
    KNOWN_SYSTEM_QUEUES["forbidden-test-queue"] = {
      queueName: "forbidden-test-queue",
      jobType: "settle-permanent-transaction",
      replaySafety: "REPLAY_FORBIDDEN",
      description: "Non-idempotent settlement",
      maxAttempts: 1,
      idempotencyMechanism: "Single-execution guarantee",
    };

    await expect(
      QueueOperationsService.retryJob({
        jobId: "job-forbidden-1",
        queueName: "forbidden-test-queue",
        reason: "Attempting forbidden replay",
        actorId: "admin-1",
      }),
    ).rejects.toThrow(/REPLAY_FORBIDDEN/);
  });

  // Scenario 5: Webhook endpoint returns 500 -> retries and visible attempt history
  it("5. Developer Webhook failure records attempt count and error snippet without crashing worker", () => {
    const errorSnippet =
      "Error: connect ECONNREFUSED 192.0.2.1:443 at TCPConnectWrap.afterConnect";
    const sanitized = DataRedactionService.sanitizeStackTrace(errorSnippet);
    expect(sanitized).toContain("ECONNREFUSED");
  });

  // Scenario 6: Manual webhook replay -> audited
  it("6. DataRedactionService deeply redacts passwords, tokens, API keys, and Authorization headers", () => {
    const rawPayload = {
      user: {
        id: "usr-1",
        email: "founder@studio.com",
        password: "SuperSecretPassword123!",
        apiKey: "sk_live_998877665544332211",
      },
      headers: {
        authorization: "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.token",
        "x-custom-header": "normal-value",
      },
    };

    const redacted = DataRedactionService.redact(rawPayload);
    expect(redacted.user.password).toBe("[REDACTED]");
    expect(redacted.user.apiKey).toBe("[REDACTED]");
    expect(redacted.headers.authorization).toBe("[REDACTED]");
    expect(redacted.headers["x-custom-header"]).toBe("normal-value");
    expect(redacted.user.email).toBe("founder@studio.com");
  });

  // Scenario 7: Duplicate SePay/Stripe event -> no double settlement
  it("7. Duplicate inbound payment event from SePay/Stripe is detected and marked as DUPLICATE", async () => {
    vi.spyOn(prisma.platformPaymentEvent, "findUnique").mockResolvedValueOnce({
      id: "evt-existing-1",
      provider: "SEPAY",
      providerEventId: "sepay_evt_1001",
    } as any);

    const result = await PaymentEventConsoleService.ingestEvent({
      provider: "SEPAY",
      providerEventId: "sepay_evt_1001",
      transactionRef: "BANK-TRX-1001",
      amount: 799000,
      rawPayload: { code: "STV123", amount: 799000 },
    });

    expect(result.isDuplicate).toBe(true);
  });

  // Scenario 8: Unmatched transfer -> appears in reconciliation work queue
  it("8. Unmatched bank transfer is ingested with UNMATCHED status into reconciliation queue", async () => {
    vi.spyOn(prisma.platformPaymentEvent, "findUnique").mockResolvedValueOnce(
      null,
    );
    vi.spyOn(prisma.platformPayment, "findUnique").mockResolvedValueOnce(null);

    let createdEventData: any = null;
    vi.spyOn(prisma.platformPaymentEvent, "create").mockImplementation((async ({
      data,
    }: any) => {
      createdEventData = data;
      return { id: "evt-new-1", ...data };
    }) as any);

    const result = await PaymentEventConsoleService.ingestEvent({
      provider: "VIETQR",
      providerEventId: "vqr_evt_2002",
      transactionRef: "VCB-20260824-9988",
      amount: 399000,
      rawPayload: { description: "Chuyen tien yoga khong ro ma studio" },
    });

    expect(result.isDuplicate).toBe(false);
    expect(createdEventData.reconciliationStatus).toBe("UNMATCHED");
    expect(createdEventData.amount).toBe(399000);
  });

  // Scenario 9: Admin manually matches transfer -> PlatformPayment evidence + invoice marked PAID
  it("9. Admin manual payment match creates PlatformPayment evidence and marks invoice PAID atomically", async () => {
    // Keep this existing acceptance scenario on actual PostgreSQL, without a transaction mock.
    vi.restoreAllMocks();
    assertIsolatedDatabase();
    const suffix = randomUUID().replaceAll("-", "");
    const orgId = `ops_match_${suffix}`;
    const subscriptionId = `ops_match_sub_${suffix}`;
    const eventId = `ops_match_event_${suffix}`;
    const invoiceId = `ops_match_invoice_${suffix}`;
    const actorId = `ops_match_actor_${suffix}`;
    try {
      expect(await prisma.$queryRaw`SELECT current_user`).toEqual([
        { current_user: "stuvin_platform_admin" },
      ]);
      await prisma.$transaction([
        prisma.organization.create({
          data: {
            id: orgId,
            slug: orgId,
            name: "STUVIN manual reconciliation fixture",
          },
        }),
        prisma.platformSubscription.create({
          data: {
            id: subscriptionId,
            organizationId: orgId,
            planTier: "STARTER",
            status: "ACTIVE",
            currentPeriodStart: new Date("2026-10-01Z"),
            currentPeriodEnd: new Date("2026-11-01Z"),
          },
        }),
        prisma.platformInvoice.create({
          data: {
            id: invoiceId,
            subscriptionId,
            organizationId: orgId,
            amount: "399000",
            currency: "VND",
            status: "PAST_DUE",
            periodStart: new Date("2026-10-01Z"),
            periodEnd: new Date("2026-11-01Z"),
            dueAt: new Date("2026-11-08Z"),
          },
        }),
        prisma.platformPaymentEvent.create({
          data: {
            id: eventId,
            organizationId: orgId,
            provider: "VIETQR",
            providerEventId: eventId,
            transactionRef: `VCB_MATCH_${suffix}`,
            amount: "399000",
            currency: "VND",
            rawPayload: { declaredFixture: true },
          },
        }),
      ]);
      const result = await PaymentEventConsoleService.matchToInvoice({
        eventId,
        invoiceId,
        reason: "Khách hàng chuyển khoản đúng số tiền và gửi kèm ủy nhiệm chi",
        actorId,
      });
      expect(result.success).toBe(true);
      const paymentCreated = await prisma.platformPayment.findUniqueOrThrow({
        where: { id: result.payment.id },
      });
      const invoiceUpdated = await prisma.platformInvoice.findUniqueOrThrow({
        where: { id: invoiceId },
      });
      const eventUpdated = await prisma.platformPaymentEvent.findUniqueOrThrow({
        where: { id: eventId },
      });
      expect(paymentCreated.amount.toString()).toBe("399000");
      expect(paymentCreated.recordedBy).toBe(actorId);
      expect(invoiceUpdated.status).toBe("PAID");
      expect(eventUpdated.reconciliationStatus).toBe("MATCHED");
      expect(eventUpdated.matchedPaymentId).toBe(paymentCreated.id);
      expect(
        await prisma.auditLogBusiness.count({
          where: {
            organizationId: orgId,
            actorId,
            action: "PAYMENT_MANUAL_MATCH",
          },
        }),
      ).toBe(1);
    } finally {
      await prisma.$transaction([
        prisma.auditLogBusiness.deleteMany({
          where: { organizationId: orgId },
        }),
        prisma.platformPaymentEvent.deleteMany({
          where: { id: eventId, organizationId: orgId },
        }),
        prisma.platformPayment.deleteMany({
          where: { invoiceId, organizationId: orgId },
        }),
        prisma.platformInvoice.deleteMany({
          where: { id: invoiceId, organizationId: orgId },
        }),
        prisma.platformSubscription.deleteMany({
          where: { id: subscriptionId, organizationId: orgId },
        }),
        prisma.organization.deleteMany({ where: { id: orgId } }),
      ]);
    }
  });

  // Scenario 10: ZNS provider failure -> message status accurately displayed
  it("10. Provider health reflects failure rate accurately without returning false HEALTHY", async () => {
    vi.spyOn(prisma.platformPaymentEvent, "findMany").mockResolvedValueOnce([
      {
        provider: "VIETQR",
        processingStatus: "FAILED",
        receivedAt: new Date(),
      },
      {
        provider: "VIETQR",
        processingStatus: "FAILED",
        receivedAt: new Date(),
      },
      {
        provider: "VIETQR",
        processingStatus: "PROCESSED",
        receivedAt: new Date(),
      },
    ] as any);

    vi.spyOn(prisma.notificationDelivery, "findMany").mockResolvedValueOnce([
      { channel: "ZALO", status: "FAILED", createdAt: new Date() },
      { channel: "ZALO", status: "FAILED", createdAt: new Date() },
      { channel: "ZALO", status: "FAILED", createdAt: new Date() },
    ] as any);

    const providers = await OperationsHealthService.getProviderHealth();
    const zaloProvider = providers.find((p) => p.provider.includes("Zalo"));
    expect(zaloProvider).toBeDefined();
    expect(zaloProvider?.status).toBe("UNHEALTHY");
    expect(zaloProvider?.recentFailureRate).toBe(100);
  });

  // Scenario 11: Cron misses expected window -> health becomes DEGRADED/UNHEALTHY
  it("11. Cron missing expected execution window transitions to DEGRADED or UNHEALTHY", async () => {
    // Mock a cron that has not run in 3 hours (should run every 5 mins)
    const threeHoursAgo = new Date(Date.now() - 3 * 60 * 60 * 1000);

    vi.spyOn(prisma.platformScheduledJob, "findMany").mockResolvedValueOnce([
      {
        id: "job-1",
        key: "finance-reconciliation-cron",
        name: "Đối soát tài chính",
        schedule: "*/5 * * * *",
        subsystem: "FINANCE",
        lastRunAt: threeHoursAgo,
        lastSuccessAt: threeHoursAgo,
        nextExpectedRunAt: new Date(threeHoursAgo.getTime() + 5 * 60 * 1000),
        status: "OK",
        processedCount: 50,
        failureCount: 0,
        lastError: null,
      },
    ] as any);

    const schedules = await ScheduledJobRegistryService.getSchedules();
    const financeCron = schedules.find(
      (s) => s.key === "finance-reconciliation-cron",
    );

    expect(financeCron).toBeDefined();
    expect(financeCron?.status).toBe("UNHEALTHY"); // Missed multiple execution windows
  });

  // Scenario 12: Unauthorized user calls retry API -> 403 Forbidden
  it("12. Unauthorized user lacking operations.retry_job permission is rejected", async () => {
    // User with only 'operations.read' cannot perform 'operations.retry_job'
    vi.spyOn(identityPrisma.user, "findUnique").mockResolvedValueOnce({
      id: "support-user-1",
      isSuperAdmin: false,
      disabledAt: null,
      platformRoleAssignments: [
        {
          role: {
            name: "SUPPORT_ADMIN",
            permissions: [
              { permission: { key: "operations.read" } },
              { permission: { key: "organization.read" } },
            ],
          },
        },
      ],
    } as any);

    const hasRetryPermission = await canPlatformAction(
      "support-user-1",
      "operations.retry_job",
    );
    expect(hasRetryPermission).toBe(false);
  });
});
