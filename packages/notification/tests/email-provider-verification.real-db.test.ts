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
import { prisma, platformPrisma as db, PrismaClient } from "@stuvin/db";
import {
  EmailJournal,
  ResendJournalTransport,
  authorityTransaction,
  type EmailAuthority,
} from "../src/email-journal.ts";
import { EmailReceiptService } from "../src/email-receipts.ts";
import { EmailHistoryRetention } from "../src/email-history-retention.ts";
import { EmailJournalMaintenance } from "../src/email-journal.ts";
import {
  EmailProviderVerification,
  ResendEmailLookup,
} from "../src/email-provider-verification.ts";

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
          ["127.0.0.1", "localhost"].includes(url.hostname) &&
          /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) &&
          url.pathname === urls[0]?.pathname,
      )
    );
  } catch {
    return false;
  }
})();
describe.skipIf(!enabled)(
  "provider verification using real PostgreSQL, HTTP lookup and signed receipts",
  () => {
    const nonce = randomUUID().replaceAll("-", ""),
      org = `verify_org_${nonce}`,
      otherOrg = `verify_other_${nonce}`,
      user = `verify_user_${nonce}`,
      email = `${user}@example.invalid`,
      prefix = `msg_verify_${nonce}_`,
      fault = `verify_fault_${nonce}`;
    const tenant: EmailAuthority = { kind: "TENANT", organizationId: org },
      account: EmailAuthority = { kind: "ACCOUNT", userId: user };
    const owner = new PrismaClient({
      datasources: { db: { url: process.env.DATABASE_URL ?? "" } },
    });
    const journal = new EmailJournal({
      currentId: "verify-v1",
      keys: { "verify-v1": randomBytes(32).toString("hex") },
    });
    const secret = randomBytes(32),
      receipts = new EmailReceiptService({
        currentSecret: `whsec_${secret.toString("base64")}`,
      });
    const ids: string[] = [],
      records = new Map<string, Record<string, unknown>>(),
      wire: string[] = [];
    let server: Server,
      base = "",
      mode = "normal",
      sequence = 0,
      duringLookup: (() => Promise<void>) | undefined;
    const transport = new ResendJournalTransport(
      "explicit-lookup-loopback",
      (_url, init) => fetch(`${base}/emails`, init),
    );
    const lookup = new ResendEmailLookup(
      "explicit-lookup-loopback",
      (url, init) => fetch(`${base}${new URL(String(url)).pathname}`, init),
    );
    const verification = new EmailProviderVerification(lookup);
    const running = new Set<Promise<void>>();
    function tracked(name: string, task: () => Promise<void>) {
      it(name, () => {
        const p = task();
        running.add(p);
        void p.then(
          () => running.delete(p),
          () => running.delete(p),
        );
        return p;
      });
    }
    async function sent(scope = tenant, lost = false, rejected = false) {
      const row = await journal.enqueue(scope, {
        commandKey: randomUUID(),
        purpose: "verification_fixture",
        expiresAt: new Date(Date.now() + 3600000),
        payload: {
          from: "STUVIN <fixture@example.invalid>",
          to: email,
          subject: "STUVIN verification fixture",
          text: "Private original fixture body",
        },
      });
      ids.push(row.id);
      mode = rejected ? "reject-post" : lost ? "lost-post" : "normal";
      await journal.dispatch(scope, row.id, transport);
      mode = "normal";
      return db.emailDispatch.findUniqueOrThrow({ where: { id: row.id } });
    }
    async function event(
      id: string,
      recipient = email,
      type = "email.delivered",
    ) {
      const row = await db.emailDispatch.findUniqueOrThrow({ where: { id } }),
        eventId = `${prefix}${sequence++}`,
        time = String(Math.floor(Date.now() / 1000));
      const raw = Buffer.from(
        JSON.stringify({
          type,
          created_at: new Date().toISOString(),
          data: {
            email_id: `proof_${id}`,
            created_at: row.firstAttemptAt!.toISOString(),
            to: [recipient],
            tags: { stuvin_journal: row.deliveryKey },
          },
        }),
      );
      return receipts.handle(raw, {
        id: eventId,
        timestamp: time,
        signature: `v1,${createHmac("sha256", secret).update(`${eventId}.${time}.`).update(raw).digest("base64")}`,
      });
    }
    async function dropFault() {
      await owner.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS ${fault} ON audit_logs_business`,
      );
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`);
    }
    async function cleanup() {
      await dropFault();
      await db.emailDispatchProviderReceipt.deleteMany({
        where: { eventId: { startsWith: prefix } },
      });
      await db.auditLogBusiness.deleteMany({
        where: { organizationId: org, entity: "EmailDispatch" },
      });
      await db.adminAuditLog.deleteMany({
        where: {
          actorId: "system:email-history-retention",
          targetId: { in: ids },
        },
      });
      await db.emailDispatch.deleteMany({ where: { id: { in: ids } } });
      ids.length = 0;
      records.clear();
      wire.length = 0;
      duringLookup = undefined;
      mode = "normal";
    }
    beforeAll(async () => {
      expect(await prisma.$queryRaw`SELECT current_user`).toEqual([
        { current_user: "stuvin_app" },
      ]);
      await db.organization.createMany({
        data: [org, otherOrg].map((id) => ({
          id,
          slug: id,
          name: "STUVIN provider verification fixture",
        })),
      });
      await db.user.create({
        data: { id: user, email, name: "STUVIN verification fixture" },
      });
      server = createServer(async (req, res) => {
        try {
          wire.push(`${req.method} ${req.url}`);
          if (req.method === "POST") {
            let raw = "";
            for await (const part of req) raw += part.toString();
            const body = JSON.parse(raw),
              id = String(req.headers["idempotency-key"]).slice(6),
              row = await db.emailDispatch.findUniqueOrThrow({ where: { id } }),
              providerId = `proof_${id}`;
            records.set(providerId, {
              object: "email",
              id: providerId,
              to: body.to,
              cc: [],
              bcc: [],
              tags: body.tags,
              created_at: row
                .firstAttemptAt!.toISOString()
                .replace("T", " ")
                .replace("Z", "+00"),
              last_event: "delivered",
              html: "Private provider body must not persist",
              subject: "Private provider subject",
            });
            if (mode === "lost-post") {
              res.destroy();
              return;
            }
            if (mode === "reject-post") {
              res.statusCode = 422;
              res.end(JSON.stringify({ error: "Declared provider rejection" }));
              return;
            }
            res.setHeader("content-type", "application/json");
            res.end(JSON.stringify({ id: providerId }));
            return;
          }
          if (duringLookup) {
            const hook = duringLookup;
            duringLookup = undefined;
            await hook();
          }
          if (mode === "http-error") {
            res.statusCode = 503;
            res.end("Private provider failure body");
            return;
          }
          if (mode === "invalid") {
            res.end("not json");
            return;
          }
          if (mode === "oversized") {
            res.end("x".repeat(2_500_001));
            return;
          }
          const value = records.get(
            decodeURIComponent(req.url!.split("/").at(-1)!),
          );
          if (!value) {
            res.statusCode = 404;
            res.end("not found");
            return;
          }
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(value));
        } catch {
          res.statusCode = 500;
          res.end();
        }
      });
      await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve),
      );
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("No local provider fixture");
      base = `http://127.0.0.1:${address.port}`;
    });
    beforeEach(cleanup);
    afterEach(async () => {
      await Promise.allSettled([...running]);
      await cleanup();
    });
    afterAll(async () => {
      await cleanup();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await db.organization.deleteMany({
        where: { id: { in: [org, otherOrg] } },
      });
      await db.user.deleteMany({ where: { id: user } });
      await owner.$disconnect();
    });

    for (const [name, scope] of [
      ["tenant", tenant],
      ["account", account],
    ] as const)
      tracked(
        `verifies and applies a lost ${name} send without inventing a delivery timestamp or resending`,
        async () => {
          const row = await sent(scope, true);
          expect(row.state).toBe("UNKNOWN");
          const proof = await verification.verify(
            scope,
            row.id,
            user,
            `proof_${row.id}`,
          );
          expect(proof).toMatchObject({
            outcome: "VERIFIED",
            proposedState: "DELIVERED",
          });
          expect(
            (
              await db.emailDispatch.findUniqueOrThrow({
                where: { id: row.id },
              })
            ).state,
          ).toBe("UNKNOWN");
          await verification.apply(scope, row.id, proof.id, user);
          const applied = await db.emailDispatch.findUniqueOrThrow({
            where: { id: row.id },
          });
          expect(applied).toMatchObject({
            state: "DELIVERED",
            deliveredAt: null,
            deliveryConfirmedAt: expect.any(Date),
            attemptCount: 1,
          });
          expect(
            await verification.apply(scope, row.id, proof.id, user),
          ).toMatchObject({
            appliedAt: expect.any(Date),
            resultState: "DELIVERED",
          });
          expect(wire.filter((item) => item.startsWith("POST"))).toHaveLength(
            1,
          );
          expect(
            await db.emailDispatchAttempt.count({
              where: { dispatchId: row.id },
            }),
          ).toBe(1);
          if (name === "tenant")
            expect(
              await db.auditLogBusiness.count({
                where: {
                  organizationId: org,
                  entityId: row.id,
                  action: "email.provider_verified",
                },
              }),
            ).toBe(1);
          const stored = await db.emailDispatchVerification.findUniqueOrThrow({
            where: { id: proof.id },
          });
          expect(JSON.stringify(stored)).not.toContain(email);
          expect(JSON.stringify(stored)).not.toContain("Private provider");
          expect(JSON.stringify(proof)).not.toContain("snapshotHash");
        },
      );
    tracked(
      "resolves a contradictory signed recipient and preserves its original immutable metadata",
      async () => {
        const row = await sent();
        await expect(
          event(row.id, "wrong@example.invalid"),
        ).rejects.toMatchObject({ code: "EMAIL_RECEIPT_CORRELATION_CONFLICT" });
        const original = await db.emailDispatchProviderReceipt.findFirstOrThrow(
            { where: { dispatchId: row.id } },
          ),
          proof = await verification.verify(tenant, row.id, user);
        await verification.apply(tenant, row.id, proof.id, user);
        expect(
          await db.emailDispatchProviderReceipt.findUniqueOrThrow({
            where: { id: original.id },
          }),
        ).toMatchObject({
          bodyHash: original.bodyHash,
          recipientHash: original.recipientHash,
          eventType: original.eventType,
          status: "IGNORED",
          errorCode: "PROVIDER_VERIFIED_MISMATCH",
        });
        expect(
          await db.emailDispatch.findUniqueOrThrow({ where: { id: row.id } }),
        ).toMatchObject({ state: "DELIVERED", deliveryConflict: false });
      },
    );
    tracked(
      "retains a real complaint and its event time when the latest provider event is only sent",
      async () => {
        const row = await sent();
        await event(row.id, email, "email.complained");
        records.get(`proof_${row.id}`)!.last_event = "sent";
        const proof = await verification.verify(tenant, row.id, user);
        expect(proof.proposedState).toBe("COMPLAINED");
        await verification.apply(tenant, row.id, proof.id, user);
        expect(
          (await db.emailDispatch.findUniqueOrThrow({ where: { id: row.id } }))
            .state,
        ).toBe("COMPLAINED");
      },
    );
    tracked(
      "rejects a proof after a new receipt arrives, including a conflict during provider HTTP",
      async () => {
        const row = await sent();
        duringLookup = async () => {
          await expect(
            event(row.id, "wrong@example.invalid"),
          ).rejects.toBeDefined();
        };
        const proof = await verification.verify(tenant, row.id, user);
        expect(proof.outcome).toBe("VERIFIED");
        await expect(
          verification.apply(tenant, row.id, proof.id, user),
        ).rejects.toMatchObject({ code: "EMAIL_VERIFICATION_STALE" });
        expect(
          (
            await db.emailDispatchProviderReceipt.findFirstOrThrow({
              where: { dispatchId: row.id },
            })
          ).status,
        ).toBe("CONFLICT");
      },
    );
    tracked(
      "rejects an expired historical proof with the original real provider snapshot",
      async () => {
        const row = await sent(),
          result = await verification.verify(tenant, row.id, user),
          proof = await db.emailDispatchVerification.findUniqueOrThrow({
            where: { id: result.id },
          });
        // Explicit historical fixture copied from a real verified lookup; no runtime clock override.
        if (!Array.isArray(proof.evidence))
          throw new Error("Expected actual provider evidence array");
        const expired = await db.emailDispatchVerification.create({
          data: {
            ...proof,
            evidence: proof.evidence,
            id: randomUUID(),
            createdAt: new Date(Date.now() - 3600000),
            expiresAt: new Date(Date.now() - 1),
          },
        });
        await expect(
          verification.apply(tenant, row.id, expired.id, user),
        ).rejects.toMatchObject({ code: "EMAIL_VERIFICATION_EXPIRED" });
      },
    );
    for (const variant of [
      "recipient",
      "tag",
      "no-tag",
      "unsupported",
      "prototype-event",
      "cc",
      "wrong-id",
      "http-error",
      "invalid",
      "oversized",
    ] as const)
      tracked(`holds the case for ${variant} provider evidence`, async () => {
        const row = await sent(),
          remote = records.get(`proof_${row.id}`)!;
        if (variant === "recipient") remote.to = ["foreign@example.invalid"];
        if (variant === "tag")
          remote.tags = [
            { name: "stuvin_journal", value: `email-${"a".repeat(64)}` },
          ];
        if (variant === "no-tag") delete remote.tags;
        if (variant === "unsupported") remote.last_event = "new_unknown_event";
        if (variant === "prototype-event") remote.last_event = "constructor";
        if (variant === "cc") remote.cc = ["foreign@example.invalid"];
        if (variant === "wrong-id") remote.id = "different-provider-id";
        if (["http-error", "invalid", "oversized"].includes(variant))
          mode = variant;
        const proof = await verification.verify(tenant, row.id, user);
        expect(proof.outcome).not.toBe("VERIFIED");
        await expect(
          verification.apply(tenant, row.id, proof.id, user),
        ).rejects.toMatchObject({ code: "EMAIL_VERIFICATION_NOT_VERIFIED" });
        expect(
          (await db.emailDispatch.findUniqueOrThrow({ where: { id: row.id } }))
            .state,
        ).toBe("SENT");
        if (proof.outcome === "CONFLICT")
          expect(
            (
              await db.emailDispatch.findUniqueOrThrow({
                where: { id: row.id },
              })
            ).deliveryConflict,
          ).toBe(true);
      });
    tracked(
      "keeps an unrelated manually entered provider ID separate from the command's own evidence",
      async () => {
        const row = await sent(tenant, true),
          other = `unrelated_${row.id}`;
        records.set(other, {
          ...records.get(`proof_${row.id}`)!,
          id: other,
          tags: [{ name: "stuvin_journal", value: `email-${"c".repeat(64)}` }],
        });
        expect(
          (await verification.verify(tenant, row.id, user, other)).outcome,
        ).toBe("CONFLICT");
        expect(
          await db.emailDispatch.findUniqueOrThrow({ where: { id: row.id } }),
        ).toMatchObject({ state: "UNKNOWN", deliveryConflict: false });
      },
    );
    tracked(
      "flags unresolved evidence tied to the command and blocks a rejected-send retry",
      async () => {
        const row = await sent(tenant, false, true);
        expect(row.state).toBe("REJECTED");
        records.get(`proof_${row.id}`)!.last_event = "unsupported_new_event";
        expect(
          (await verification.verify(tenant, row.id, user, `proof_${row.id}`))
            .outcome,
        ).toBe("CONFLICT");
        expect(
          await journal.retryRejected(tenant, row.id, transport, randomUUID()),
        ).toMatchObject({
          state: "UNKNOWN",
          errorCode: "EMAIL_PROVIDER_VERIFICATION_CONFLICT",
        });
        expect(wire.filter((value) => value.startsWith("POST"))).toHaveLength(
          1,
        );
      },
    );
    tracked(
      "does not infer delivery from opened or clicked provider events",
      async () => {
        for (const eventType of ["opened", "clicked"]) {
          const row = await sent();
          records.get(`proof_${row.id}`)!.last_event = eventType;
          const proof = await verification.verify(tenant, row.id, user);
          expect(proof).toMatchObject({
            outcome: "VERIFIED",
            proposedState: "SENT",
          });
          await verification.apply(tenant, row.id, proof.id, user);
          expect(
            await db.emailDispatch.findUniqueOrThrow({ where: { id: row.id } }),
          ).toMatchObject({
            state: "SENT",
            deliveredAt: null,
            deliveryConfirmedAt: null,
          });
        }
      },
    );
    tracked(
      "ignores signed event names inherited from Object without persisting or mutating the journal",
      async () => {
        const row = await sent();
        expect(await event(row.id, email, "constructor")).toEqual({
          status: "IGNORED",
        });
        expect(
          await db.emailDispatchProviderReceipt.count({
            where: { dispatchId: row.id },
          }),
        ).toBe(0);
        expect(
          (await db.emailDispatch.findUniqueOrThrow({ where: { id: row.id } }))
            .updatedAt,
        ).toEqual(row.updatedAt);
      },
    );
    tracked(
      "holds multiple matching provider identifiers and resolves only a definitively different tagged message",
      async () => {
        const row = await sent(),
          canonical = records.get(`proof_${row.id}`)!,
          extra = `other_${row.id}`;
        records.set(extra, { ...canonical, id: extra });
        const duplicate = await verification.verify(
          tenant,
          row.id,
          user,
          extra,
        );
        expect(duplicate).toMatchObject({
          outcome: "CONFLICT",
          errorCode: "EMAIL_PROVIDER_MULTIPLE_MATCHES",
        });
        records.set(extra, {
          ...canonical,
          id: extra,
          tags: [{ name: "stuvin_journal", value: `email-${"b".repeat(64)}` }],
        });
        const proof = await verification.verify(tenant, row.id, user, extra);
        expect(proof.outcome).toBe("VERIFIED");
        await verification.apply(tenant, row.id, proof.id, user);
      },
    );
    tracked(
      "enforces tenant/account isolation and immutable integration evidence under the app role",
      async () => {
        const row = await sent(),
          proof = await verification.verify(tenant, row.id, user);
        await expect(
          verification.verify(
            { kind: "TENANT", organizationId: otherOrg },
            row.id,
            user,
          ),
        ).rejects.toMatchObject({ code: "EMAIL_DISPATCH_NOT_FOUND" });
        await expect(
          verification.apply(account, row.id, proof.id, user),
        ).rejects.toMatchObject({ code: "EMAIL_DISPATCH_NOT_FOUND" });
        await expect(
          verification.verify(account, row.id, "someone_else"),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        expect(
          await authorityTransaction(
            prisma,
            { kind: "TENANT", organizationId: otherOrg },
            (tx) => tx.emailDispatchVerification.findMany(),
          ),
        ).toEqual([]);
        await expect(
          authorityTransaction(
            prisma,
            tenant,
            (tx) =>
              tx.$executeRaw`UPDATE email_dispatch_verifications SET outcome='VERIFIED',"providerMessageId"='forged' WHERE id=${proof.id}`,
          ),
        ).rejects.toMatchObject({ code: "P2010", meta: { code: "42501" } });
        await expect(
          db.$executeRaw`UPDATE email_dispatch_verifications SET "snapshotHash"=${"a".repeat(64)} WHERE id=${proof.id}`,
        ).rejects.toMatchObject({ code: "P2010", meta: { code: "23514" } });
      },
    );
    tracked(
      "expires only closed verification history after 180 days while retaining recent provider checks",
      async () => {
        const row = await sent(),
          result = await verification.verify(tenant, row.id, user);
        await verification.apply(tenant, row.id, result.id, user);
        const proof = await db.emailDispatchVerification.findUniqueOrThrow({
            where: { id: result.id },
          }),
          old = new Date(Date.now() - 181 * 86400000);
        if (!Array.isArray(proof.evidence))
          throw new Error("Expected actual provider evidence array");
        const archived = await db.emailDispatchVerification.create({
          data: {
            ...proof,
            id: randomUUID(),
            evidence: proof.evidence,
            createdAt: old,
            checkedAt: old,
            expiresAt: old,
            appliedAt: old,
          },
        });
        await db.emailDispatch.update({
          where: { id: row.id },
          data: { payloadExpiresAt: old, historyClosedAt: old },
        });
        await new EmailJournalMaintenance().run(tenant, row.id);
        expect(await new EmailHistoryRetention().run()).toMatchObject({
          journals: 1,
          verifications: 1,
        });
        expect(
          await db.emailDispatchVerification.findUnique({
            where: { id: archived.id },
          }),
        ).toBeNull();
        expect(
          await db.emailDispatchVerification.findUnique({
            where: { id: proof.id },
          }),
        ).not.toBeNull();
        expect((await new EmailHistoryRetention().run()).journals).toBe(0);
      },
    );
    tracked(
      "rolls back journal, receipt dispositions and applied audit when business audit fails",
      async () => {
        const row = await sent();
        await expect(
          event(row.id, "wrong@example.invalid"),
        ).rejects.toBeDefined();
        const proof = await verification.verify(tenant, row.id, user);
        await owner.$executeRawUnsafe(
          `CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${org}' AND NEW.action='email.provider_verified' THEN RAISE EXCEPTION 'Explicit verification audit fault'; END IF; RETURN NEW; END $$`,
        );
        await owner.$executeRawUnsafe(
          `CREATE TRIGGER ${fault} BEFORE INSERT ON audit_logs_business FOR EACH ROW EXECUTE FUNCTION ${fault}()`,
        );
        await expect(
          verification.apply(tenant, row.id, proof.id, user),
        ).rejects.toBeDefined();
        expect(
          (
            await db.emailDispatchProviderReceipt.findFirstOrThrow({
              where: { dispatchId: row.id },
            })
          ).status,
        ).toBe("CONFLICT");
        expect(
          (
            await db.emailDispatchVerification.findUniqueOrThrow({
              where: { id: proof.id },
            })
          ).appliedAt,
        ).toBeNull();
        await dropFault();
        await verification.apply(tenant, row.id, proof.id, user);
      },
    );
    tracked(
      "holds inconsistent attempt registry instead of clearing a missing-proof case",
      async () => {
        const row = await sent();
        await db.emailDispatch.update({
          where: { id: row.id },
          data: { attemptCount: 2, errorCode: "EMAIL_HISTORY_PROOF_MISSING" },
        });
        expect(await verification.verify(tenant, row.id, user)).toMatchObject({
          outcome: "UNAVAILABLE",
          errorCode: "EMAIL_ATTEMPT_NOT_REGISTERED",
        });
        expect(
          (await db.emailDispatch.findUniqueOrThrow({ where: { id: row.id } }))
            .errorCode,
        ).toBe("EMAIL_HISTORY_PROOF_MISSING");
      },
    );
    tracked(
      "bounds repeated provider checks before HTTP and cannot verify a command with no registered attempt",
      async () => {
        const row = await sent();
        for (let n = 0; n < 5; n++)
          await verification.verify(tenant, row.id, user);
        const before = wire.length;
        await expect(
          verification.verify(tenant, row.id, user),
        ).rejects.toMatchObject({ code: "EMAIL_VERIFICATION_RATE_LIMIT" });
        expect(wire).toHaveLength(before);
        const queued = await journal.enqueue(tenant, {
          commandKey: randomUUID(),
          purpose: "verification_fixture",
          expiresAt: new Date(Date.now() + 3600000),
          payload: {
            from: "fixture@example.invalid",
            to: email,
            subject: "STUVIN unsent fixture",
            text: "Unsent",
          },
        });
        ids.push(queued.id);
        expect(
          await verification.verify(tenant, queued.id, user),
        ).toMatchObject({
          outcome: "UNAVAILABLE",
          errorCode: "EMAIL_ATTEMPT_NOT_REGISTERED",
        });
      },
    );
  },
);
