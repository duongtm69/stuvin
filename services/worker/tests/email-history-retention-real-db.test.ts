import { randomBytes, randomUUID, createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import {
  platformPrisma as db,
  prisma,
  PrismaClient,
  type EmailDispatchState,
} from "@stuvin/db";
import {
  EmailJournal,
  EmailJournalMaintenance,
  EmailReceiptService,
  EmailHistoryRetention,
  EmailProviderVerification,
  ResendEmailLookup,
  ResendJournalTransport,
  type EmailAuthority,
} from "@stuvin/notification";
import { processEmailJournalJob } from "../src/email-journal.worker";

const enabled = (() => {
  try {
    const urls = [
      "DATABASE_URL",
      "APP_DATABASE_URL",
      "PLATFORM_DATABASE_URL",
    ].map((key) => new URL(process.env[key] ?? ""));
    return (
      process.env.TEST_USE_APP_ROLE === "true" &&
      urls[1]?.username === "stuvin_app" &&
      urls[2]?.username === "stuvin_platform_admin" &&
      urls.every(
        (url) =>
          ["localhost", "127.0.0.1"].includes(url.hostname) &&
          /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) &&
          url.pathname === urls[0]?.pathname,
      )
    );
  } catch {
    return false;
  }
})();
describe.skipIf(!enabled)(
  "180-day email history retention through actual PostgreSQL and signed receipts",
  () => {
    const nonce = randomUUID().replaceAll("-", ""),
      org = `history_org_${nonce}`,
      user = `history_user_${nonce}`,
      email = `${user}@example.invalid`;
    const eventPrefix = `msg_history_${nonce}_`,
      fault = `history_fault_${nonce}`,
      started = new Date();
    const owner = new PrismaClient({
      datasources: { db: { url: process.env.DATABASE_URL ?? "" } },
    });
    const keys = {
      currentId: "history-v1",
      keys: { "history-v1": randomBytes(32).toString("hex") },
    };
    const journal = new EmailJournal(keys),
      maintenance = new EmailJournalMaintenance(),
      retention = new EmailHistoryRetention();
    const secret = randomBytes(32),
      service = new EmailReceiptService({
        currentSecret: `whsec_${secret.toString("base64")}`,
      });
    const tenant: EmailAuthority = { kind: "TENANT", organizationId: org },
      account: EmailAuthority = { kind: "ACCOUNT", userId: user };
    let server: Server | undefined,
      url = "",
      calls = 0,
      sequence = 0;
    const transport = new ResendJournalTransport(
      "explicit-history-loopback",
      (_url, init) => fetch(url, init),
    );
    const ids: string[] = [];
    const running = new Set<Promise<void>>();
    function trackedIt(name: string, task: () => Promise<void>) {
      it(name, () => {
        const operation = task();
        running.add(operation);
        void operation.then(
          () => running.delete(operation),
          () => running.delete(operation),
        );
        return operation;
      });
    }
    async function queued(scope: EmailAuthority = tenant) {
      const row = await journal.enqueue(scope, {
        commandKey: randomUUID(),
        purpose: "history_fixture",
        expiresAt: new Date(Date.now() + 3600000),
        payload: {
          from: "STUVIN <test@example.invalid>",
          to: email,
          subject: "STUVIN history fixture",
          text: "Private history body",
        },
      });
      ids.push(row.id);
      return row;
    }
    async function receipt(
      id: string,
      type = "email.delivered",
      occurredAt = new Date(),
      recipient = email,
    ) {
      const row = await db.emailDispatch.findUniqueOrThrow({ where: { id } });
      const body = Buffer.from(
        JSON.stringify({
          type,
          created_at: occurredAt.toISOString(),
          data: {
            email_id: row.providerMessageId ?? `accepted_${id}`,
            created_at: row.firstAttemptAt!.toISOString(),
            to: [recipient],
            tags: { stuvin_journal: row.deliveryKey },
          },
        }),
      );
      const eventId = `${eventPrefix}${sequence++}`,
        timestamp = String(Math.floor(Date.now() / 1000));
      return service.handle(body, {
        id: eventId,
        timestamp,
        signature: `v1,${createHmac("sha256", secret).update(`${eventId}.${timestamp}.`).update(body).digest("base64")}`,
      });
    }
    async function closed(scope: EmailAuthority = tenant, days = 181) {
      const row = await queued(scope);
      await journal.dispatch(scope, row.id, transport);
      // Historical timestamps are explicit persisted test fixtures; the send and signature verification are real.
      const old = new Date(Date.now() - days * 86400000);
      await db.emailDispatch.update({
        where: { id: row.id },
        data: {
          firstAttemptAt: old,
          acceptedAt: old,
          createdAt: old,
          payloadExpiresAt: old,
        },
      });
      await db.emailDispatchAttempt.updateMany({
        where: { dispatchId: row.id },
        data: { startedAt: old, completedAt: old },
      });
      await receipt(row.id, "email.delivered", old);
      await db.emailDispatchProviderReceipt.updateMany({
        where: { dispatchId: row.id },
        data: { receivedAt: old, processedAt: old, updatedAt: old },
      });
      await db.emailDispatch.update({
        where: { id: row.id },
        data: { historyClosedAt: old },
      });
      await maintenance.run(scope, row.id);
      return await db.emailDispatch.findUniqueOrThrow({
        where: { id: row.id },
      });
    }
    async function clearFault() {
      await owner.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS ${fault} ON admin_audit_logs`,
      );
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`);
    }
    async function cleanup() {
      await clearFault();
      await db.emailDispatchProviderReceipt.deleteMany({
        where: { eventId: { startsWith: eventPrefix } },
      });
      await db.emailDispatch.deleteMany({ where: { id: { in: ids } } });
      await db.auditLogBusiness.deleteMany({
        where: {
          organizationId: org,
          actorId: user,
          entity: "EmailDispatch",
          entityId: { in: ids },
          action: {
            in: ["email.provider_verified", "email.provider_conflict_detected"],
          },
        },
      });
      await db.adminAuditLog.deleteMany({
        where: {
          actorId: "system:email-history-retention",
          createdAt: { gte: started },
          OR: [
            { targetOrgId: org },
            { targetId: { in: [...ids, "closed-orphan-receipts"] } },
          ],
        },
      });
      ids.length = 0;
    }
    beforeAll(async () => {
      expect(await prisma.$queryRaw`SELECT current_user`).toEqual([
        { current_user: "stuvin_app" },
      ]);
      await db.organization.create({
        data: { id: org, slug: org, name: "STUVIN history retention fixture" },
      });
      await db.user.create({
        data: { id: user, email, name: "STUVIN history retention fixture" },
      });
      server = createServer(async (req, res) => {
        for await (const _chunk of req) {
          /* consume actual HTTP */
        }
        if (req.method === "GET") {
          const messageId = decodeURIComponent(
            req.url!.slice("/lookup/".length),
          );
          const row = await db.emailDispatch.findFirstOrThrow({
            where: { providerMessageId: messageId },
          });
          res.setHeader("content-type", "application/json");
          res.end(
            JSON.stringify({
              object: "email",
              id: messageId,
              to: [email],
              cc: [],
              bcc: [],
              created_at: row.firstAttemptAt!.toISOString(),
              last_event: "delivered",
              tags: [{ name: "stuvin_journal", value: row.deliveryKey }],
            }),
          );
          return;
        }
        calls++;
        const id = String(req.headers["idempotency-key"]).slice(
          "email/".length,
        );
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ id: `accepted_${id}` }));
      });
      await new Promise<void>((resolve) =>
        server!.listen(0, "127.0.0.1", resolve),
      );
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("No loopback provider address");
      url = `http://127.0.0.1:${address.port}`;
    });
    beforeEach(async () => {
      await cleanup();
      calls = 0;
    });
    afterEach(async () => {
      await Promise.allSettled([...running]);
      await cleanup();
    });
    afterAll(async () => {
      await cleanup();
      if (server) {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
      await db.organization.deleteMany({ where: { id: org } });
      await db.user.deleteMany({ where: { id: user } });
      await owner.$disconnect();
    });
    for (const [name, scope] of [
      ["tenant", tenant],
      ["account", account],
    ] as const)
      trackedIt(
        `purges closed ${name} history after 180 days, retains proof/idempotency and can apply a later signed complaint`,
        async () => {
          const row = await closed(scope),
            beforeCalls = calls;
          expect(await retention.run()).toMatchObject({
            journals: 1,
            attempts: 1,
            receipts: 1,
          });
          expect(
            await db.emailDispatchAttempt.count({
              where: { dispatchId: row.id },
            }),
          ).toBe(0);
          const stored = await db.emailDispatch.findUniqueOrThrow({
            where: { id: row.id },
          });
          expect(stored).toMatchObject({
            historyPurgedAt: expect.any(Date),
            attemptProofRegistered: true,
            payloadCiphertext: null,
            state: "DELIVERED",
            payloadHash: row.payloadHash,
            commandKey: row.commandKey,
            deliveredAt: row.deliveredAt,
            updatedAt: row.updatedAt,
          });
          expect(
            await journal.dispatch(scope, row.id, transport),
          ).toMatchObject({
            state: "DELIVERED",
          });
          expect(calls).toBe(beforeCalls);
          expect(
            await journal.enqueue(scope, {
              commandKey: row.commandKey,
              purpose: row.purpose,
              expiresAt: new Date(Date.now() + 3600000),
              payload: {
                from: "STUVIN <test@example.invalid>",
                to: email,
                subject: "STUVIN history fixture",
                text: "Private history body",
              },
            }),
          ).toMatchObject({ id: row.id, state: "DELIVERED" });
          expect(calls).toBe(beforeCalls);
          expect(await retention.run()).toMatchObject({ journals: 0 });
          expect(await receipt(row.id, "email.complained")).toMatchObject({
            status: "APPLIED",
          });
          expect(
            await db.emailDispatch.findUnique({ where: { id: row.id } }),
          ).toMatchObject({
            state: "COMPLAINED",
            deliveredAt: row.deliveredAt,
            attemptCount: 1,
          });
          expect(
            await db.emailDispatchAttempt.count({
              where: { dispatchId: row.id },
            }),
          ).toBe(0);
          expect((await retention.run()).journals).toBe(0);
          expect(
            await db.adminAuditLog.count({
              where: { targetId: row.id, action: "email.history_purged" },
            }),
          ).toBe(1);
        },
      );
    trackedIt(
      "keeps attached receipt history for 180 days after a late ignored event is processed",
      async () => {
        const row = await closed();
        expect(
          await receipt(row.id, "email.sent", row.firstAttemptAt!),
        ).toMatchObject({ status: "IGNORED" });
        expect((await retention.run()).journals).toBe(0);
        expect(
          await db.emailDispatchAttempt.count({
            where: { dispatchId: row.id },
          }),
        ).toBe(1);
        expect(
          await db.emailDispatchProviderReceipt.count({
            where: { dispatchId: row.id },
          }),
        ).toBe(2);
        const old = new Date(Date.now() - 181 * 86400000);
        await db.emailDispatchProviderReceipt.updateMany({
          where: { dispatchId: row.id },
          data: { receivedAt: old, processedAt: old, updatedAt: old },
        });
        expect(await retention.run()).toMatchObject({
          journals: 1,
          receipts: 2,
        });
      },
    );
    trackedIt(
      "holds transport evidence while provider verification is pending or waiting to be applied",
      async () => {
        const row = await closed();
        let release!: () => void, observed!: () => void;
        const released = new Promise<void>((resolve) => {
          release = resolve;
        });
        const lookupStarted = new Promise<void>((resolve) => {
          observed = resolve;
        });
        const verification = new EmailProviderVerification(
          new ResendEmailLookup(
            "explicit-history-loopback",
            async (remoteUrl, init) => {
              observed();
              await released;
              const messageId = new URL(String(remoteUrl)).pathname
                .split("/")
                .at(-1)!;
              return fetch(url + "/lookup/" + messageId, init);
            },
          ),
        );
        const pending = verification.verify(tenant, row.id, user);
        try {
          await lookupStarted;
          expect(
            await db.emailDispatchVerification.findMany({
              where: { dispatchId: row.id },
              select: { outcome: true },
            }),
          ).toEqual([{ outcome: "PENDING" }]);
          expect((await retention.run()).journals).toBe(0);
          release();
          const proof = await pending;
          expect(proof.outcome).toBe("VERIFIED");
          expect((await retention.run()).journals).toBe(0);
          expect(
            await db.emailDispatchAttempt.count({
              where: { dispatchId: row.id },
            }),
          ).toBe(1);
          expect(
            await db.emailDispatchProviderReceipt.count({
              where: { dispatchId: row.id },
            }),
          ).toBe(1);
          expect(
            await verification.apply(tenant, row.id, proof.id, user),
          ).toMatchObject({
            resultState: "DELIVERED",
            appliedAt: expect.any(Date),
          });
          expect((await retention.run()).journals).toBe(0);
        } finally {
          release();
          await pending.catch(() => {});
        }
      },
    );
    trackedIt(
      "does not hold a closed case forever for an abandoned expired provider check",
      async () => {
        const row = await closed();
        const old = new Date(Date.now() - 181 * 86400000);
        // Explicit historical request fixture; the expired proof cannot be applied.
        await db.emailDispatchVerification.create({
          data: {
            dispatchId: row.id,
            scopeKey: row.scopeKey,
            actorId: user,
            snapshotHash: "0".repeat(64),
            createdAt: old,
            expiresAt: old,
          },
        });
        expect(await retention.run()).toMatchObject({
          journals: 1,
          verifications: 1,
        });
        expect(
          await db.emailDispatchVerification.count({
            where: { dispatchId: row.id },
          }),
        ).toBe(0);
      },
    );
    trackedIt(
      "holds a record with missing transport proof without starving other closed cases",
      async () => {
        const broken = await closed(),
          healthy = await closed();
        await db.emailDispatchAttempt.deleteMany({
          where: { dispatchId: broken.id },
        });
        expect(await retention.run()).toMatchObject({ journals: 1, held: 1 });
        expect(
          await db.emailDispatch.findUnique({ where: { id: broken.id } }),
        ).toMatchObject({
          historyPurgedAt: null,
          attemptProofRegistered: false,
          errorCode: "EMAIL_HISTORY_PROOF_MISSING",
        });
        expect(
          await db.emailDispatchProviderReceipt.count({
            where: { dispatchId: broken.id },
          }),
        ).toBe(1);
        expect(
          await db.emailDispatch.findUnique({ where: { id: healthy.id } }),
        ).toMatchObject({ historyPurgedAt: expect.any(Date) });
        expect(await retention.run()).toMatchObject({ journals: 0, held: 0 });
        expect(
          await db.adminAuditLog.count({
            where: {
              targetId: broken.id,
              action: "email.history_retention_held",
            },
          }),
        ).toBe(1);
      },
    );
    trackedIt(
      "runs retention in the real journal sweep without a send provider or payload key",
      async () => {
        const row = await closed();
        let runtimeCalls = 0;
        const result = await processEmailJournalJob(
          { batchSize: 5 },
          {
            runtime: () => {
              runtimeCalls++;
              throw new Error("Sending is deliberately unavailable");
            },
          },
        );
        expect(result).toMatchObject({
          historiesPurged: 1,
          historyAttemptsPurged: 1,
          historyReceiptsPurged: 1,
          failures: 0,
        });
        expect(runtimeCalls).toBe(0);
        expect(
          await db.emailDispatch.findUnique({ where: { id: row.id } }),
        ).toMatchObject({
          historyPurgedAt: expect.any(Date),
          attemptProofRegistered: true,
        });
      },
    );
    trackedIt(
      "starts the 180-day clock when an old provider outcome is actually confirmed",
      async () => {
        const row = await closed(),
          began = new Date();
        await receipt(row.id, "email.bounced", row.deliveredAt!);
        const confirmed = await db.emailDispatch.findUniqueOrThrow({
          where: { id: row.id },
        });
        expect(confirmed.state).toBe("BOUNCED");
        expect(confirmed.historyClosedAt!.getTime()).toBeGreaterThanOrEqual(
          began.getTime(),
        );
        expect((await retention.run()).journals).toBe(0);
        expect(
          await db.emailDispatchAttempt.count({
            where: { dispatchId: row.id },
          }),
        ).toBe(1);
      },
    );
    trackedIt(
      "keeps recent history and every active, uncertain, pending-receipt or conflicting case",
      async () => {
        const recent = await closed(tenant, 179);
        for (const state of [
          "PENDING",
          "PROCESSING",
          "SENT",
          "REJECTED",
          "UNKNOWN",
        ] as EmailDispatchState[]) {
          const row = await closed();
          await db.emailDispatch.update({
            where: { id: row.id },
            data: { state },
          });
        }
        const conflict = await closed();
        await expect(
          receipt(
            conflict.id,
            "email.delivered",
            new Date(),
            "wrong@example.invalid",
          ),
        ).rejects.toMatchObject({ status: 409 });
        const flagged = await closed();
        await db.emailDispatch.update({
          where: { id: flagged.id },
          data: { deliveryConflict: true },
        });
        const pending = await closed();
        await db.emailDispatchProviderReceipt.updateMany({
          where: { dispatchId: pending.id },
          data: { status: "RECEIVED" },
        });
        expect(await retention.run()).toMatchObject({
          journals: 0,
          attempts: 0,
          receipts: 0,
        });
        expect(
          await db.emailDispatchAttempt.count({
            where: { dispatchId: { in: ids } },
          }),
        ).toBe(ids.length);
        expect(
          await db.emailDispatch.findUnique({ where: { id: recent.id } }),
        ).toMatchObject({ historyPurgedAt: null });
      },
    );
    trackedIt(
      "rolls metadata deletion, proof marker and audit back together on an injected audit failure",
      async () => {
        const row = await closed();
        await owner.$executeRawUnsafe(
          `CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."targetId"='${row.id}' THEN RAISE EXCEPTION 'Isolated history audit failure'; END IF; RETURN NEW; END $$`,
        );
        await owner.$executeRawUnsafe(
          `CREATE TRIGGER ${fault} BEFORE INSERT ON admin_audit_logs FOR EACH ROW EXECUTE FUNCTION ${fault}()`,
        );
        await expect(retention.run()).rejects.toThrow();
        expect(
          await db.emailDispatchAttempt.count({
            where: { dispatchId: row.id },
          }),
        ).toBe(1);
        expect(
          await db.emailDispatchProviderReceipt.count({
            where: { dispatchId: row.id },
          }),
        ).toBe(1);
        expect(
          await db.emailDispatch.findUnique({ where: { id: row.id } }),
        ).toMatchObject({
          historyPurgedAt: null,
          attemptProofRegistered: false,
        });
        await clearFault();
        expect((await retention.run()).journals).toBe(1);
      },
    );
    trackedIt(
      "bounds each journal purge to 1000 rows and allows concurrent repeat sweeps without duplicate audits",
      async () => {
        const row = await closed(),
          old = new Date(Date.now() - 181 * 86400000);
        // Bulk archived attempt records exercise the housekeeping bound; no provider delivery is fabricated by runtime.
        await db.$executeRaw`INSERT INTO email_dispatch_attempts (id,"dispatchId",number,"leaseToken",state,"startedAt","completedAt")
        SELECT ${row.id} || ':' || n,${row.id},n,${nonce} || ':' || n,'REJECTED'::"EmailDispatchState",${old},${old}
        FROM generate_series(2,1002) n`;
        await db.emailDispatch.update({
          where: { id: row.id },
          data: { attemptCount: 1002 },
        });
        const first = await retention.run(1);
        expect(first.attempts).toBe(1000);
        const repeats = await Promise.all([retention.run(1), retention.run(1)]);
        expect(repeats.reduce((sum, result) => sum + result.attempts, 0)).toBe(
          2,
        );
        expect(
          await db.adminAuditLog.count({
            where: { targetId: row.id, action: "email.history_purged" },
          }),
        ).toBe(2);
        expect((await retention.run()).journals).toBe(0);
      },
    );
    trackedIt(
      "purges only old closed orphan receipts and retains unmatched/conflict ingress",
      async () => {
        const row = await closed(),
          old = new Date(Date.now() - 181 * 86400000);
        await receipt(row.id, "email.sent", old);
        const receipts = await db.emailDispatchProviderReceipt.findMany({
          where: { dispatchId: row.id },
        });
        await db.emailDispatch.delete({ where: { id: row.id } });
        await db.emailDispatchProviderReceipt.updateMany({
          where: { id: { in: receipts.map((value) => value.id) } },
          data: { receivedAt: old, processedAt: old, updatedAt: old },
        });
        await db.emailDispatchProviderReceipt.update({
          where: { id: receipts[0]!.id },
          data: { status: "CONFLICT" },
        });
        expect((await retention.run()).orphanReceipts).toBe(1);
        expect(
          await db.emailDispatchProviderReceipt.count({
            where: { id: receipts[0]!.id },
          }),
        ).toBe(1);
      },
    );
    trackedIt(
      "retains old orphan receipts that were only closed recently",
      async () => {
        const row = await closed(),
          old = new Date(Date.now() - 181 * 86400000);
        const receipts = await db.emailDispatchProviderReceipt.findMany({
          where: { dispatchId: row.id },
        });
        await db.emailDispatch.delete({ where: { id: row.id } });
        await db.emailDispatchProviderReceipt.updateMany({
          where: { id: { in: receipts.map((value) => value.id) } },
          data: { receivedAt: old },
        });
        expect((await retention.run()).orphanReceipts).toBe(0);
        expect(
          await db.emailDispatchProviderReceipt.count({
            where: { id: { in: receipts.map((value) => value.id) } },
          }),
        ).toBe(receipts.length);
        await db.emailDispatchProviderReceipt.updateMany({
          where: { id: { in: receipts.map((value) => value.id) } },
          data: { processedAt: old },
        });
        expect((await retention.run()).orphanReceipts).toBe(0);
      },
    );
    trackedIt(
      "rejects invalid batch limits and cannot manufacture compacted attempt proof without registered history",
      async () => {
        for (const limit of [0, 101, NaN, 1.5])
          await expect(retention.run(limit)).rejects.toThrow();
        const row = await queued();
        await expect(
          db.$executeRaw`UPDATE email_dispatches SET "historyPurgedAt"=now(),"attemptProofRegistered"=true WHERE id=${row.id}`,
        ).rejects.toMatchObject({ code: "P2010", meta: { code: "23514" } });
      },
    );
  },
);
