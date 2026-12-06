import { afterAll, beforeAll, describe, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { PrismaClient, platformPrisma } from "@stuvin/db";
import { QueueOperationsService } from "../src/platform-operations";
import { drainedTest } from "./helpers/drained-test.ts";

const databaseUrl = process.env.DATABASE_URL;
const isolated = Boolean(
  databaseUrl &&
  /^stuvin_web_gate_[a-z0-9_]+$/.test(new URL(databaseUrl).pathname.slice(1)),
);
const suffix = randomUUID().replaceAll("-", "");
const organizationId = `ops_org_${suffix}`;
const actorId = `ops_user_${suffix}`;
const reason = "STUVIN verified recovery request";

describe.skipIf(!isolated)(
  "Platform job operations with actual PostgreSQL records and audit",
  () => {
    const { it, drain, track } = drainedTest();
    beforeAll(() =>
      track(
        (async () => {
          const [connection] = await platformPrisma.$queryRaw<
            Array<{ role: string }>
          >`SELECT current_user AS role`;
          expect(connection?.role).toBe("stuvin_platform_admin");
          await platformPrisma.organization.create({
            data: {
              id: organizationId,
              name: "STUVIN operations verification",
              slug: `ops-${suffix}`,
            },
          });
          await platformPrisma.user.create({
            data: {
              id: actorId,
              name: "STUVIN operator",
              email: `ops-${suffix}@example.invalid`,
            },
          });
        })(),
      ),
    );

    afterAll(async () => {
      await drain();
      await platformPrisma.notificationDelivery.deleteMany({
        where: { organizationId },
      });
      await platformPrisma.notification.deleteMany({
        where: { organizationId },
      });
      await platformPrisma.outboxEvent.deleteMany({
        where: { organizationId },
      });
      await platformPrisma.auditLogBusiness.deleteMany({
        where: { organizationId },
      });
      await platformPrisma.user.deleteMany({ where: { id: actorId } });
      await platformPrisma.organization.deleteMany({
        where: { id: organizationId },
      });
    });

    async function delivery(
      status:
        | "PENDING"
        | "FAILED"
        | "SENT"
        | "PROCESSING"
        | "UNKNOWN_RECONCILIATION_REQUIRED",
      channel: "EMAIL" | "PUSH" | "WEBHOOK" = "EMAIL",
    ) {
      const notification = await platformPrisma.notification.create({
        data: {
          organizationId,
          recipientUserId: actorId,
          type: "CUSTOMER_MESSAGE",
          title: "STUVIN notification",
          body: "Private Class",
          data: { secret: "must-not-leak" },
        },
      });
      return platformPrisma.notificationDelivery.create({
        data: {
          organizationId,
          notificationId: notification.id,
          channel,
          destination: "ops@example.invalid",
          idempotencyKey: randomUUID(),
          status,
          attemptCount: 4,
          scheduledAt: new Date(Date.now() - 60_000),
        },
      });
    }

    async function outbox(
      status: "DEAD_LETTER" | "PROCESSED" | "PROCESSING" | "PENDING",
    ) {
      return platformPrisma.outboxEvent.create({
        data: {
          organizationId,
          eventType: "STUVIN_OPERATIONS_VERIFICATION",
          idempotencyKey: randomUUID(),
          payload: { token: "must-not-leak" },
          status,
          attemptCount: 5,
          attempts: 5,
        },
      });
    }

    it("maps public WAITING to persistent state and separates PUSH from WEBHOOK", async () => {
      const push = await delivery("PENDING", "PUSH");
      const hook = await delivery("PENDING", "WEBHOOK");
      const normal = await QueueOperationsService.getJobs({
        organizationId,
        queueName: "notification-delivery",
        status: "WAITING",
      });
      const webhooks = await QueueOperationsService.getJobs({
        organizationId,
        queueName: "webhook-delivery",
        status: "WAITING",
      });
      expect(normal.jobs.map((row) => row.id)).toContain(push.id);
      expect(normal.jobs.map((row) => row.id)).not.toContain(hook.id);
      expect(webhooks.jobs.map((row) => row.id)).toContain(hook.id);
      expect(
        normal.jobs.find((row) => row.id === push.id)?.payload.data,
      ).toEqual({ secret: "[REDACTED]" });
    });

    it("returns the actual total and globally paginates merged persisted job sources", async () => {
      const rows = await Promise.all([
        delivery("FAILED"),
        outbox("DEAD_LETTER"),
        delivery("FAILED"),
        outbox("DEAD_LETTER"),
      ]);
      for (let index = 0; index < rows.length; index++) {
        const row = rows[index]!;
        const data = { createdAt: new Date(Date.UTC(2035, 0, 1, 0, index)) };
        if ("notificationId" in row)
          await platformPrisma.notificationDelivery.update({
            where: { id: row.id },
            data,
          });
        else
          await platformPrisma.outboxEvent.update({
            where: { id: row.id },
            data,
          });
      }
      const full = await QueueOperationsService.getJobs({
        organizationId,
        status: "FAILED",
        limit: 100,
      });
      const page = await QueueOperationsService.getJobs({
        organizationId,
        status: "FAILED",
        limit: 2,
        offset: 1,
      });
      expect(full.total).toBe(full.jobs.length);
      expect(page.total).toBe(full.total);
      expect(page.jobs.map((row) => row.id)).toEqual(
        full.jobs.slice(1, 3).map((row) => row.id),
      );
    });

    it("rejects a missing job or wrong source queue without fabricating an audit/success", async () => {
      const row = await delivery("FAILED");
      await expect(
        QueueOperationsService.retryJob({
          jobId: "missing-job",
          queueName: "outbox-poller",
          reason,
          actorId,
        }),
      ).rejects.toThrow(/không tồn tại/);
      await expect(
        QueueOperationsService.retryJob({
          jobId: row.id,
          queueName: "webhook-delivery",
          reason,
          actorId,
        }),
      ).rejects.toThrow(/không tồn tại/);
      expect(
        await platformPrisma.auditLogBusiness.count({
          where: { entityId: { in: ["missing-job", row.id] } },
        }),
      ).toBe(0);
      expect(
        (
          await platformPrisma.notificationDelivery.findUniqueOrThrow({
            where: { id: row.id },
          })
        ).status,
      ).toBe("FAILED");
    });

    it("never retries or discards sent, active or unreconciled deliveries", async () => {
      for (const status of [
        "SENT",
        "PROCESSING",
        "UNKNOWN_RECONCILIATION_REQUIRED",
      ] as const) {
        const row = await delivery(status);
        const params = {
          jobId: row.id,
          queueName: "notification-delivery",
          reason,
          actorId,
        };
        await expect(QueueOperationsService.retryJob(params)).rejects.toThrow(
          /Không thể/,
        );
        await expect(QueueOperationsService.discardJob(params)).rejects.toThrow(
          /Không thể/,
        );
        expect(
          (
            await platformPrisma.notificationDelivery.findUniqueOrThrow({
              where: { id: row.id },
            })
          ).status,
        ).toBe(status);
      }
    });

    it("does not release a processing or completed outbox record", async () => {
      for (const status of ["PROCESSING", "PROCESSED"] as const) {
        const row = await outbox(status);
        const params = {
          jobId: row.id,
          queueName: "outbox-poller",
          reason,
          actorId,
        };
        await expect(QueueOperationsService.retryJob(params)).rejects.toThrow(
          /Không thể/,
        );
        await expect(QueueOperationsService.discardJob(params)).rejects.toThrow(
          /Không thể/,
        );
      }
    });

    it("keeps automation email delivery outside generic outbox listing and mutation", async () => {
      const row = await platformPrisma.outboxEvent.create({
        data: {
          organizationId,
          eventType: "marketing.automation.send_email",
          idempotencyKey: randomUUID(),
          status: "DEAD_LETTER",
          payload: { deliveryState: "UNKNOWN_RECONCILIATION_REQUIRED" },
        },
      });
      const listed = await QueueOperationsService.getJobs({
        organizationId,
        queueName: "outbox-poller",
        status: "FAILED",
      });
      expect(listed.jobs.some((job) => job.id === row.id)).toBe(false);
      for (const action of ["retryJob", "discardJob"] as const)
        await expect(
          QueueOperationsService[action]({
            jobId: row.id,
            queueName: "outbox-poller",
            reason,
            actorId,
          }),
        ).rejects.toThrow(/Marketing delivery requires/);
      expect(
        await platformPrisma.outboxEvent.findUnique({ where: { id: row.id } }),
      ).toMatchObject({
        status: "DEAD_LETTER",
        payload: { deliveryState: "UNKNOWN_RECONCILIATION_REQUIRED" },
      });
    });

    it("requeues a failed delivery and writes one audit, without inventing an execution attempt", async () => {
      const row = await delivery("FAILED");
      const params = {
        jobId: row.id,
        queueName: "notification-delivery",
        reason,
        actorId,
      };
      const result = await QueueOperationsService.retryJob(params);
      const persisted =
        await platformPrisma.notificationDelivery.findUniqueOrThrow({
          where: { id: row.id },
        });
      expect(persisted.status).toBe("PENDING");
      expect(persisted.attemptCount).toBe(4);
      expect(result.newAttempt).toBe(5);
      await QueueOperationsService.retryJob(params);
      expect(
        await platformPrisma.auditLogBusiness.count({
          where: { entityId: row.id, action: "JOB_RETRY" },
        }),
      ).toBe(1);
    });

    it("uses a persistent terminal skip when an operator discards an unsent delivery", async () => {
      const row = await delivery("PENDING");
      await QueueOperationsService.discardJob({
        jobId: row.id,
        queueName: "notification-delivery",
        reason,
        actorId,
      });
      expect(
        (
          await platformPrisma.notificationDelivery.findUniqueOrThrow({
            where: { id: row.id },
          })
        ).status,
      ).toBe("SKIPPED");
      expect(
        await platformPrisma.auditLogBusiness.count({
          where: { entityId: row.id, action: "JOB_DISCARD" },
        }),
      ).toBe(1);
    });

    it("concurrent retry requests produce one durable transition and one audit", async () => {
      const row = await outbox("DEAD_LETTER");
      const params = {
        jobId: row.id,
        queueName: "outbox-poller",
        reason,
        actorId,
      };
      const results = await Promise.allSettled([
        QueueOperationsService.retryJob(params),
        QueueOperationsService.retryJob(params),
      ]);
      expect(results.some((result) => result.status === "fulfilled")).toBe(
        true,
      );
      expect(
        (
          await platformPrisma.outboxEvent.findUniqueOrThrow({
            where: { id: row.id },
          })
        ).status,
      ).toBe("PENDING");
      expect(
        await platformPrisma.auditLogBusiness.count({
          where: { entityId: row.id, action: "JOB_RETRY" },
        }),
      ).toBe(1);
    });

    it("updates only the selected source when two tables have the same job ID", async () => {
      const row = await delivery("FAILED");
      await platformPrisma.outboxEvent.create({
        data: {
          id: row.id,
          organizationId,
          eventType: "STUVIN_OPERATIONS_VERIFICATION",
          status: "DEAD_LETTER",
          idempotencyKey: randomUUID(),
          payload: {},
        },
      });
      await QueueOperationsService.retryJob({
        jobId: row.id,
        queueName: "outbox-poller",
        reason,
        actorId,
      });
      expect(
        (
          await platformPrisma.notificationDelivery.findUniqueOrThrow({
            where: { id: row.id },
          })
        ).status,
      ).toBe("FAILED");
      expect(
        (
          await platformPrisma.outboxEvent.findUniqueOrThrow({
            where: { id: row.id },
          })
        ).status,
      ).toBe("PENDING");
    });

    it("rejects invalid filters and pagination before querying records", async () => {
      for (const params of [
        { status: "PENDING" },
        { limit: -1 },
        { limit: 101 },
        { offset: 1.5 },
        { queueName: "__proto__" },
      ]) {
        await expect(QueueOperationsService.getJobs(params)).rejects.toThrow(
          /không hợp lệ|không tồn tại/,
        );
      }
    });

    it("reports persisted metrics and keeps missing measurements distinct from zero", async () => {
      const metrics = await QueueOperationsService.getQueuesOverview();
      expect(
        metrics.find((row) => row.name === "outbox-poller")?.metricsSource,
      ).toBe("POSTGRESQL");
      for (const metric of metrics) {
        if (metric.metricsSource === "UNAVAILABLE")
          expect(
            Object.values(metric.counts).every((count) => count === null),
          ).toBe(true);
        else
          expect(
            Object.values(metric.counts).every(
              (count) => typeof count === "number" && count >= 0,
            ),
          ).toBe(true);
      }
    });

    it("rolls back the status change if writing the immutable audit fails", async () => {
      const url = new URL(databaseUrl!);
      if (
        !["localhost", "127.0.0.1"].includes(url.hostname) ||
        decodeURIComponent(url.username) !== "stuvin" ||
        !/^stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname.slice(1))
      )
        throw new Error(
          "Schema-owner fault injection requires an isolated local clone",
        );
      const owner = new PrismaClient({
        datasources: { db: { url: url.toString() } },
      });
      const row = await outbox("DEAD_LETTER");
      const notification = await delivery("FAILED");
      const name = `ops_audit_failure_${suffix}`;
      try {
        await owner.$executeRawUnsafe(
          `CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."entityId" IN ('${row.id}', '${notification.id}') THEN RAISE EXCEPTION 'STUVIN isolated audit fault'; END IF; RETURN NEW; END $$`,
        );
        await owner.$executeRawUnsafe(
          `CREATE TRIGGER ${name} BEFORE INSERT ON audit_logs_business FOR EACH ROW EXECUTE FUNCTION ${name}()`,
        );
        await expect(
          QueueOperationsService.retryJob({
            jobId: row.id,
            queueName: "outbox-poller",
            reason,
            actorId,
          }),
        ).rejects.toThrow();
        await expect(
          QueueOperationsService.discardJob({
            jobId: notification.id,
            queueName: "notification-delivery",
            reason,
            actorId,
          }),
        ).rejects.toThrow();
        expect(
          (
            await platformPrisma.outboxEvent.findUniqueOrThrow({
              where: { id: row.id },
            })
          ).status,
        ).toBe("DEAD_LETTER");
        expect(
          (
            await platformPrisma.notificationDelivery.findUniqueOrThrow({
              where: { id: notification.id },
            })
          ).status,
        ).toBe("FAILED");
        expect(
          await platformPrisma.auditLogBusiness.count({
            where: { entityId: row.id },
          }),
        ).toBe(0);
      } finally {
        await owner.$executeRawUnsafe(
          `DROP TRIGGER IF EXISTS ${name} ON audit_logs_business`,
        );
        await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${name}()`);
        await owner.$disconnect();
      }
    });
  },
);
