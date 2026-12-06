import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { platformPrisma as db, prisma, PrismaClient } from "@stuvin/db";
import {
  EmailJournal,
  EmailJournalMaintenance,
  ResendJournalTransport,
  EmailReceiptService,
  type EmailAuthority,
} from "@stuvin/notification";
import { passwordResetTokenDigest } from "../../../packages/crypto/src/password-reset-token";
import { Queue, QueueEvents } from "bullmq";
import {
  createEmailJournalWorker,
  processEmailJournalJob,
  scheduleEmailJournalCron,
} from "../src/email-journal.worker";
import { QUEUE_NAMES, getRedisConnectionOptions } from "../src/queue-registry";

const enabled = (() => {
  try {
    const urls = [
      "DATABASE_URL",
      "APP_DATABASE_URL",
      "PLATFORM_DATABASE_URL",
    ].map((key) => new URL(process.env[key] ?? ""));
    const redis = new URL(process.env.REDIS_URL ?? "");
    return (
      process.env.TEST_USE_APP_ROLE === "true" &&
      urls[1]?.username === "stuvin_app" &&
      urls[2]?.username === "stuvin_platform_admin" &&
      urls.every(
        (url) =>
          ["127.0.0.1", "localhost"].includes(url.hostname) &&
          /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) &&
          url.pathname === urls[0]?.pathname,
      ) &&
      redis.hostname === "127.0.0.1" &&
      redis.port === "6388"
    );
  } catch {
    return false;
  }
})();

// PostgreSQL RLS and BullMQ are real. The explicitly declared provider only accepts HTTP on loopback.
describe.skipIf(!enabled)(
  "Email journal worker through PostgreSQL, Redis and HTTP",
  () => {
    const suffix = randomUUID().replaceAll("-", ""),
      user = `email_worker_${suffix}`,
      org = `email_worker_org_${suffix}`,
      otherOrg = `email_worker_other_${suffix}`;
    const email = `${user}@example.invalid`,
      prefix = `email_worker_${suffix}`,
      observationKey = `email-worker-${suffix}`;
    const quotaPrefix = `password-reset:v1:worker-fixture-${suffix}`;
    const keys = {
      currentId: "worker-v1",
      keys: { "worker-v1": randomBytes(32).toString("hex") },
    };
    const journal = new EmailJournal(keys),
      maintenance = new EmailJournalMaintenance();
    const account: EmailAuthority = { kind: "ACCOUNT", userId: user },
      tenant: EmailAuthority = { kind: "TENANT", organizationId: org };
    let server: Server,
      url = "",
      mode: "accept" | "drop" | "reject" = "accept";
    const calls: Array<{
      id: string;
      committed: boolean;
      attemptCommitted: boolean;
    }> = [];
    const transport = new ResendJournalTransport(
      "explicit-loopback-provider-fixture",
      (_url, init) => fetch(url, init),
    );
    const options = { runtime: () => ({ journal, transport }) };
    const sweep = () => processEmailJournalJob({}, options);
    const queued = (
      scope: EmailAuthority = account,
      override: { purpose?: string; html?: string; text?: string } = {},
    ) =>
      journal.enqueue(scope, {
        commandKey: randomUUID(),
        purpose: override.purpose ?? "customer_registration_confirmation",
        payload: {
          from: "STUVIN <test@example.invalid>",
          to: email,
          subject: "STUVIN worker fixture",
          html: override.html ?? "<p>STUVIN isolated email</p>",
          ...(override.text ? { text: override.text } : {}),
        },
        expiresAt: new Date(Date.now() + 3600_000),
      });
    async function resetFixture(variant = "valid", scope = account) {
      const token = `rst_${randomBytes(24).toString("hex")}`,
        link = new URL("http://localhost:4000/reset-password");
      link.hash = new URLSearchParams({ token, email }).toString();
      if (variant !== "consumed")
        await db.verification.create({
          data: {
            id: randomUUID(),
            identifier: `reset_pwd_${email}`,
            value: passwordResetTokenDigest(
              user,
              email,
              variant === "replaced" ? "another-token" : token,
            ),
            expiresAt: new Date(
              Date.now() + (variant === "expired" ? -3600_000 : 3600_000),
            ),
          },
        });
      if (variant === "disabled")
        await db.user.update({
          where: { id: user },
          data: { disabledAt: new Date() },
        });
      if (variant === "email-changed")
        await db.user.update({
          where: { id: user },
          data: { email: `changed_${email}` },
        });
      const address =
        variant === "malformed"
          ? "http://localhost:4000/reset-password#token=invalid"
          : link.toString();
      return queued(scope, {
        purpose: "password_reset_request",
        html: `<a href="${address.replaceAll("&", "&amp;")}">Reset</a>`,
        text: address,
      });
    }
    beforeAll(async () => {
      expect(await prisma.$queryRaw`SELECT current_user`).toEqual([
        { current_user: "stuvin_app" },
      ]);
      expect(await db.$queryRaw`SELECT current_user`).toEqual([
        { current_user: "stuvin_platform_admin" },
      ]);
      // A global sweep must never consume unrelated pending commands in this isolated clone.
      expect(
        await db.emailDispatch.count({
          where: {
            OR: [
              { state: { in: ["PENDING", "PROCESSING"] } },
              {
                payloadCiphertext: { not: null },
                payloadExpiresAt: { lte: new Date() },
              },
            ],
          },
        }),
      ).toBe(0);
      await db.user.create({
        data: { id: user, email, name: "STUVIN Email Worker Fixture" },
      });
      await db.organization.createMany({
        data: [org, otherOrg].map((id) => ({
          id,
          slug: id,
          name: "STUVIN Email Worker Fixture",
        })),
      });
      server = createServer(async (req, res) => {
        try {
          for await (const _chunk of req) {
            /* consume actual request */
          }
          const id = String(req.headers["idempotency-key"]).slice(
            "email/".length,
          );
          const row = await db.emailDispatch.findUniqueOrThrow({
            where: { id },
          });
          calls.push({
            id,
            committed: row.state === "PROCESSING",
            attemptCommitted:
              (await db.emailDispatchAttempt.count({
                where: { dispatchId: id, state: "PROCESSING" },
              })) === 1,
          });
          if (mode === "drop") {
            res.destroy();
            return;
          }
          res.statusCode = mode === "reject" ? 422 : 200;
          res.setHeader("content-type", "application/json");
          res.end(
            JSON.stringify(
              mode === "reject"
                ? { error: "Declared provider rejection" }
                : { id: `accepted_${id}` },
            ),
          );
        } catch {
          res.statusCode = 500;
          res.end("{}");
        }
      });
      await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve),
      );
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("No loopback fixture address");
      url = `http://127.0.0.1:${address.port}`;
    });
    beforeEach(async () => {
      await db.emailDispatchProviderReceipt.deleteMany({
        where: { eventId: `email_worker_receipt_${suffix}` },
      });
      await db.emailDispatch.deleteMany({
        where: { OR: [{ userId: user }, { organizationId: org }] },
      });
      await db.verification.deleteMany({
        where: { identifier: `reset_pwd_${email}` },
      });
      await db.user.update({
        where: { id: user },
        data: { disabledAt: null, email },
      });
      calls.length = 0;
      mode = "accept";
    });
    afterAll(async () => {
      await db.emailDispatchProviderReceipt.deleteMany({
        where: { eventId: `email_worker_receipt_${suffix}` },
      });
      if (server) {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
      await db.verification.deleteMany({
        where: { identifier: `reset_pwd_${email}` },
      });
      await db.authRateLimit.deleteMany({
        where: {
          OR: [
            { key: { startsWith: quotaPrefix } },
            { key: `other-${suffix}` },
          ],
        },
      });
      await db.platformScheduledJob.deleteMany({
        where: { key: observationKey },
      });
      await db.user.deleteMany({ where: { id: user } });
      await db.organization.deleteMany({
        where: { id: { in: [org, otherOrg] } },
      });
    });
    it("drains tenant and account commands only after commit, and records acceptance without delivery", async () => {
      const items = [await queued(tenant), await queued()];
      expect(await sweep()).toMatchObject({
        scanned: 2,
        accepted: 2,
        failures: 0,
      });
      expect(calls).toHaveLength(2);
      expect(
        calls.every((call) => call.committed && call.attemptCommitted),
      ).toBe(true);
      for (const item of items)
        expect(
          await db.emailDispatch.findUnique({ where: { id: item.id } }),
        ).toMatchObject({
          state: "SENT",
          acceptedAt: expect.any(Date),
          deliveredAt: null,
          attemptCount: 1,
        });
      expect(await sweep()).toMatchObject({ scanned: 0, accepted: 0 });
      expect(calls).toHaveLength(2);
    });
    it("reconciles committed signed ingress after an actual transaction failure without sending twice", async () => {
      const item = await queued();
      await sweep();
      const sent = await db.emailDispatch.findUniqueOrThrow({
        where: { id: item.id },
      });
      const secretBytes = randomBytes(32),
        secret = `whsec_${secretBytes.toString("base64")}`,
        receiptService = new EmailReceiptService({ currentSecret: secret });
      const eventId = `email_worker_receipt_${suffix}`,
        timestamp = String(Math.floor(Date.now() / 1000));
      const raw = Buffer.from(
        JSON.stringify({
          type: "email.delivered",
          created_at: new Date().toISOString(),
          data: {
            email_id: sent.providerMessageId,
            created_at: sent.firstAttemptAt!.toISOString(),
            to: [email],
            tags: { stuvin_journal: sent.deliveryKey },
          },
        }),
      );
      const signature = `v1,${createHmac("sha256", secretBytes).update(`${eventId}.${timestamp}.`).update(raw).digest("base64")}`;
      const owner = new PrismaClient({
          datasources: { db: { url: process.env.DATABASE_URL ?? "" } },
        }),
        fault = `email_worker_receipt_fault_${suffix}`;
      try {
        await owner.$executeRawUnsafe(
          `CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id='${item.id}' THEN RAISE EXCEPTION 'Declared receipt worker recovery fault'; END IF; RETURN NEW; END $$`,
        );
        await owner.$executeRawUnsafe(
          `CREATE TRIGGER ${fault} BEFORE UPDATE ON email_dispatches FOR EACH ROW EXECUTE FUNCTION ${fault}()`,
        );
        await expect(
          receiptService.handle(raw, { id: eventId, timestamp, signature }),
        ).rejects.toThrow();
        expect(
          await db.emailDispatchProviderReceipt.findUnique({
            where: { provider_eventId: { provider: "RESEND", eventId } },
          }),
        ).toMatchObject({ status: "RECEIVED", processedAt: null });
        expect(
          await db.emailDispatch.findUnique({ where: { id: item.id } }),
        ).toMatchObject({ state: "SENT", deliveredAt: null });
        await owner.$executeRawUnsafe(
          `DROP TRIGGER ${fault} ON email_dispatches`,
        );
        await owner.$executeRawUnsafe(`DROP FUNCTION ${fault}()`);
        expect(await processEmailJournalJob()).toMatchObject({
          receiptsApplied: 1,
          receiptFailures: 0,
          failures: 0,
          accepted: 0,
        });
        expect(
          await db.emailDispatch.findUnique({ where: { id: item.id } }),
        ).toMatchObject({
          state: "DELIVERED",
          attemptCount: 1,
          deliveredAt: expect.any(Date),
        });
        expect(await processEmailJournalJob()).toMatchObject({
          receiptsApplied: 0,
          failures: 0,
        });
        expect(calls).toHaveLength(1);
      } finally {
        await owner.$executeRawUnsafe(
          `DROP TRIGGER IF EXISTS ${fault} ON email_dispatches`,
        );
        await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`);
        await owner.$disconnect();
      }
    });
    it("does not duplicate HTTP or attempts when two sweeps race with a foreground dispatch", async () => {
      const item = await queued();
      await Promise.all([
        sweep(),
        sweep(),
        journal.dispatch(account, item.id, transport),
      ]);
      expect(calls.map((call) => call.id)).toEqual([item.id]);
      expect(
        await db.emailDispatchAttempt.count({ where: { dispatchId: item.id } }),
      ).toBe(1);
    });
    it("checks the current reset digest before sending the actual encrypted fragment link", async () => {
      const item = await resetFixture();
      expect(await sweep()).toMatchObject({ accepted: 1, cancelled: 0 });
      expect(calls.map((call) => call.id)).toEqual([item.id]);
      expect(
        await db.verification.count({
          where: { identifier: `reset_pwd_${email}` },
        }),
      ).toBe(1);
    });
    it("waits for a concurrent reset consumer's user lock and rechecks the credential after commit", async () => {
      const item = await resetFixture();
      let dispatch: ReturnType<EmailJournal["dispatch"]> | undefined;
      await db.$transaction(async (tx) => {
        const [{ pid }] = await tx.$queryRaw<
          Array<{ pid: number }>
        >`SELECT pg_backend_pid() AS pid`;
        await tx.$queryRaw`SELECT id FROM users WHERE id=${user} FOR UPDATE`;
        dispatch = journal.dispatch(account, item.id, transport);
        const deadline = Date.now() + 2000;
        let blocked = false;
        while (Date.now() < deadline) {
          const [row] = await db.$queryRaw<
            Array<{ count: number }>
          >`SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname=current_database() AND ${pid}::int = ANY(pg_blocking_pids(pid))`;
          if (row!.count > 0) {
            blocked = true;
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        expect(blocked).toBe(true);
        expect(calls).toHaveLength(0);
        await tx.verification.deleteMany({
          where: { identifier: `reset_pwd_${email}` },
        });
      });
      expect(await dispatch).toMatchObject({
        state: "CANCELLED",
        errorCode: "RESET_CREDENTIAL_NOT_CURRENT",
      });
      expect(calls).toHaveLength(0);
      expect(
        await db.emailDispatchAttempt.count({ where: { dispatchId: item.id } }),
      ).toBe(0);
    });

    it.each([
      "consumed",
      "expired",
      "replaced",
      "disabled",
      "email-changed",
      "malformed",
    ])(
      "cancels a %s reset without a provider request or sending attempt",
      async (variant) => {
        const item = await resetFixture(variant);
        expect(await sweep()).toMatchObject({ accepted: 0, cancelled: 1 });
        expect(calls).toHaveLength(0);
        expect(
          await db.emailDispatch.findUnique({ where: { id: item.id } }),
        ).toMatchObject({
          state: "CANCELLED",
          payloadCiphertext: null,
          attemptCount: 0,
          errorCode: "RESET_CREDENTIAL_NOT_CURRENT",
        });
        expect(
          await db.emailDispatchAttempt.count({
            where: { dispatchId: item.id },
          }),
        ).toBe(0);
      },
    );
    it("rejects reset delivery with tenant authority and isolates maintenance under RLS", async () => {
      const item = await resetFixture("valid", tenant);
      await expect(
        maintenance.run({ kind: "TENANT", organizationId: otherOrg }, item.id),
      ).rejects.toThrow("EMAIL_DISPATCH_NOT_FOUND");
      expect(await sweep()).toMatchObject({ accepted: 0, cancelled: 1 });
      expect(calls).toHaveLength(0);
    });
    it("recovers a stale claim as UNKNOWN, clears expired ciphertext and never sends it again", async () => {
      const item = await queued(),
        leaseToken = randomUUID();
      await db.emailDispatch.update({
        where: { id: item.id },
        data: {
          state: "PROCESSING",
          leaseToken,
          leaseExpiresAt: new Date(Date.now() - 60000),
          payloadExpiresAt: new Date(Date.now() - 60000),
          attemptCount: 1,
        },
      });
      await db.emailDispatchAttempt.create({
        data: { dispatchId: item.id, number: 1, leaseToken },
      });
      expect(await processEmailJournalJob()).toMatchObject({
        recovered: 1,
        purged: 1,
        failures: 0,
      });
      expect(
        await db.emailDispatch.findUnique({ where: { id: item.id } }),
      ).toMatchObject({
        state: "UNKNOWN",
        payloadCiphertext: null,
        leaseToken: null,
        attemptCount: 1,
        errorCode: "WORKER_LEASE_EXPIRED",
      });
      expect(
        await db.emailDispatchAttempt.findUnique({ where: { leaseToken } }),
      ).toMatchObject({ state: "UNKNOWN", completedAt: expect.any(Date) });
      expect(await sweep()).toMatchObject({ scanned: 0 });
      expect(calls).toHaveLength(0);
    });
    it("preserves an active lease and expires unsent payloads without requiring a provider key", async () => {
      const pending = await queued(),
        rejected = await queued(),
        active = await queued();
      const expiredAt = new Date(Date.now() - 60000);
      await db.emailDispatch.update({
        where: { id: pending.id },
        data: { payloadExpiresAt: expiredAt },
      });
      await db.emailDispatch.update({
        where: { id: rejected.id },
        data: { payloadExpiresAt: expiredAt, state: "REJECTED" },
      });
      await db.emailDispatch.update({
        where: { id: active.id },
        data: {
          payloadExpiresAt: expiredAt,
          state: "PROCESSING",
          leaseToken: randomUUID(),
          leaseExpiresAt: new Date(Date.now() + 60000),
        },
      });
      expect(await processEmailJournalJob()).toMatchObject({
        scanned: 2,
        purged: 2,
        failures: 0,
      });
      for (const item of [pending, rejected])
        expect(
          await db.emailDispatch.findUnique({ where: { id: item.id } }),
        ).toMatchObject({
          state: "EXPIRED",
          payloadCiphertext: null,
          attemptCount: 0,
        });
      expect(
        await db.emailDispatch.findUnique({ where: { id: active.id } }),
      ).toMatchObject({
        state: "PROCESSING",
        payloadCiphertext: expect.any(String),
      });
      expect(calls).toHaveLength(0);
    });
    it("clears expired accepted content while retaining its provider evidence", async () => {
      const item = await queued();
      await sweep();
      const accepted = await db.emailDispatch.findUniqueOrThrow({
        where: { id: item.id },
      });
      await db.emailDispatch.update({
        where: { id: item.id },
        data: { payloadExpiresAt: new Date(Date.now() - 60000) },
      });
      expect(await processEmailJournalJob()).toMatchObject({
        accepted: 0,
        purged: 1,
      });
      expect(
        await db.emailDispatch.findUnique({ where: { id: item.id } }),
      ).toMatchObject({
        state: "SENT",
        acceptedAt: accepted.acceptedAt,
        providerMessageId: accepted.providerMessageId,
        deliveredAt: null,
        payloadCiphertext: null,
        attemptCount: 1,
      });
    });
    it("leaves unconfigured commands pending and sends only after a real runtime is available", async () => {
      const item = await queued();
      await expect(processEmailJournalJob()).rejects.toMatchObject({
        result: { failures: 1, accepted: 0 },
      });
      expect(
        await db.emailDispatch.findUnique({ where: { id: item.id } }),
      ).toMatchObject({
        state: "PENDING",
        attemptCount: 0,
        errorCode: "EMAIL_WORKER_CONFIG_REQUIRED",
      });
      expect(await sweep()).toMatchObject({ accepted: 1 });
      expect(calls).toHaveLength(1);
    });
    it.each(["reject", "drop"] as const)(
      "records %s outcomes for attention and never automatically retries them",
      async (value) => {
        mode = value;
        const item = await queued();
        await expect(sweep()).rejects.toMatchObject({
          result: { failures: 1, accepted: 0 },
        });
        expect(
          await db.emailDispatch.findUnique({ where: { id: item.id } }),
        ).toMatchObject({
          state: value === "reject" ? "REJECTED" : "UNKNOWN",
          attemptCount: 1,
        });
        mode = "accept";
        expect(await sweep()).toMatchObject({ scanned: 0 });
        expect(calls).toHaveLength(1);
      },
    );
    it("moves unreadable commands behind new work without losing their original payload", async () => {
      const badJournal = new EmailJournal({
        currentId: "retired",
        keys: { retired: randomBytes(32).toString("hex") },
      });
      const bad = await badJournal.enqueue(account, {
        commandKey: randomUUID(),
        purpose: "key_rotation_fixture",
        payload: {
          from: "STUVIN <test@example.invalid>",
          to: email,
          subject: "STUVIN rotation fixture",
          text: "Preserved body",
        },
        expiresAt: new Date(Date.now() + 3600_000),
      });
      await db.emailDispatch.update({
        where: { id: bad.id },
        data: { updatedAt: new Date(Date.now() - 60000) },
      });
      const good = await queued(),
        original = await db.emailDispatch.findUniqueOrThrow({
          where: { id: bad.id },
        });
      await expect(
        processEmailJournalJob({ batchSize: 1 }, options),
      ).rejects.toMatchObject({ result: { failures: 1 } });
      expect(
        await processEmailJournalJob({ batchSize: 1 }, options),
      ).toMatchObject({ accepted: 1 });
      expect(calls.map((call) => call.id)).toEqual([good.id]);
      expect(
        await db.emailDispatch.findUnique({ where: { id: bad.id } }),
      ).toMatchObject({
        state: "PENDING",
        payloadCiphertext: original.payloadCiphertext,
        attemptCount: 0,
        errorCode: "EMAIL_WORKER_PROCESSING_FAILED",
      });
    });
    it("purges only stale reset quota metadata, preserving current windows and other auth namespaces", async () => {
      const old = BigInt(Date.now() - 8 * 86400_000),
        current = BigInt(Date.now());
      await db.authRateLimit.createMany({
        data: [
          { key: `${quotaPrefix}:old`, count: 3, lastRequest: old },
          { key: `${quotaPrefix}:current`, count: 3, lastRequest: current },
          { key: `other-${suffix}`, count: 3, lastRequest: old },
        ],
      });
      expect(await processEmailJournalJob()).toMatchObject({ quotaPurged: 1 });
      expect(
        await db.authRateLimit.findUnique({
          where: { key: `${quotaPrefix}:old` },
        }),
      ).toBeNull();
      expect(
        await db.authRateLimit.count({
          where: { key: { in: [`${quotaPrefix}:current`, `other-${suffix}`] } },
        }),
      ).toBe(2);
    });
    it("runs Redis jobs, records actual health and registers the repeat schedule", async () => {
      const connection = getRedisConnectionOptions(),
        queue = new Queue(QUEUE_NAMES.EMAIL_JOURNAL, { connection, prefix }),
        events = new QueueEvents(QUEUE_NAMES.EMAIL_JOURNAL, {
          connection,
          prefix,
        });
      const worker = createEmailJournalWorker(connection, {
        ...options,
        prefix,
        observationKey,
      });
      try {
        await Promise.all([
          queue.waitUntilReady(),
          events.waitUntilReady(),
          worker.waitUntilReady(),
        ]);
        const invalid = await queue.add(
          "invalid-payload",
          { batchSize: 0 },
          { attempts: 1 },
        );
        await expect(invalid.waitUntilFinished(events, 15000)).rejects.toThrow(
          "Email journal sweep requires attention",
        );
        expect(
          await db.platformScheduledJob.findUnique({
            where: { key: observationKey },
          }),
        ).toMatchObject({
          status: "FAILED",
          failureCount: 1,
          processedCount: 0,
          lastSuccessAt: null,
        });
        await queued();
        const job = await queue.add("drain-committed", {}, { attempts: 1 });
        expect(await job.waitUntilFinished(events, 15000)).toMatchObject({
          accepted: 1,
          failures: 0,
        });
        expect(
          await db.platformScheduledJob.findUnique({
            where: { key: observationKey },
          }),
        ).toMatchObject({
          status: "OK",
          failureCount: 1,
          processedCount: 1,
          lastSuccessAt: expect.any(Date),
          metadata: { acceptanceIsDelivery: false, accepted: 1 },
        });
        await scheduleEmailJournalCron(queue);
        expect(
          (await queue.getRepeatableJobs()).some(
            (row) => row.pattern === "*/30 * * * * *",
          ),
        ).toBe(true);
      } finally {
        await worker.close();
        await events.close();
        await queue.obliterate({ force: true });
        await queue.close();
      }
    });
    it("rejects unsupported selectors and unbounded batch sizes", async () => {
      await expect(processEmailJournalJob({ batchSize: 101 })).rejects.toThrow(
        "batch size",
      );
      // Deliberately exercise the runtime boundary that an untyped Redis producer can reach.
      await expect(
        processEmailJournalJob(JSON.parse('{"organizationId":"foreign"}')),
      ).rejects.toThrow("only select");
      expect(calls).toHaveLength(0);
    });
  },
);
