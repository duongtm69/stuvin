import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma, platformPrisma as owner } from "@stuvin/db";
import { emailDeliveryKey } from "../src/email-protocol.ts";
import {
  EmailJournal,
  EmailJournalError,
  ResendJournalTransport,
  emailPayloadKeys,
  type EmailAuthority,
} from "../src/email-journal.ts";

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

// Actual app-role RLS, PostgreSQL transactions, AES-GCM and HTTP. Only the provider
// is an explicitly declared loopback fixture; no email is sent outside this process.
describe.skipIf(!enabled)(
  "STUVIN durable email journal through PostgreSQL and HTTP",
  () => {
    const suffix = randomUUID().replaceAll("-", ""),
      orgA = `email_journal_a_${suffix}`,
      orgB = `email_journal_b_${suffix}`;
    const userA = `email_journal_user_a_${suffix}`,
      userB = `email_journal_user_b_${suffix}`;
    const tenant: EmailAuthority = { kind: "TENANT", organizationId: orgA },
      account: EmailAuthority = { kind: "ACCOUNT", userId: userA };
    const keys = {
      currentId: "email-v1",
      keys: { "email-v1": randomBytes(32).toString("hex") },
    };
    const journal = new EmailJournal(keys),
      fault = `email_journal_fault_${suffix}`;
    const payload = {
      from: "STUVIN <noreply@stuvin.com>",
      to: `email_journal_${suffix}@example.invalid`,
      subject: "STUVIN credential instructions",
      html: `<p>secret_${suffix}</p>`,
      text: `secret_${suffix}`,
    };
    const input = (commandKey: string = randomUUID()) => ({
      commandKey,
      purpose: "customer_registration_confirmation",
      payload,
      expiresAt: new Date(Date.now() + 3600_000),
    });
    let server: Server | undefined,
      url = "",
      mode: "accept" | "reject" | "drop" | "server-error" | "invalid" =
        "accept";
    const calls: {
      key: string;
      body: unknown;
      journalVisible: boolean;
      attemptVisible: boolean;
    }[] = [];
    let transport: ResendJournalTransport;
    // The platform fixture client cannot create DDL; use the isolated schema-owner connection only for fault injection.
    let schemaOwner: import("@stuvin/db").PrismaClient;
    beforeAll(async () => {
      const { PrismaClient } = await import("@stuvin/db");
      schemaOwner = new PrismaClient({
        datasources: { db: { url: process.env.DATABASE_URL! } },
      });
      expect(await prisma.$queryRaw`SELECT current_user`).toEqual([
        { current_user: "stuvin_app" },
      ]);
      await owner.organization.createMany({
        data: [orgA, orgB].map((id) => ({
          id,
          name: "STUVIN email journal gate",
          slug: id,
        })),
      });
      await owner.user.createMany({
        data: [userA, userB].map((id) => ({
          id,
          email: `${id}@example.invalid`,
          name: "STUVIN email journal gate",
        })),
      });
      server = createServer(async (req, res) => {
        try {
          let raw = "";
          for await (const chunk of req) raw += chunk.toString();
          const key = String(req.headers["idempotency-key"] ?? ""),
            id = key.slice("email/".length);
          const row = await owner.emailDispatch.findUnique({ where: { id } });
          calls.push({
            key,
            body: JSON.parse(raw),
            journalVisible: row?.state === "PROCESSING",
            attemptVisible:
              (await owner.emailDispatchAttempt.count({
                where: { dispatchId: id, state: "PROCESSING" },
              })) === 1,
          });
          if (mode === "drop") {
            res.destroy();
            return;
          }
          res.setHeader("content-type", "application/json");
          res.statusCode =
            mode === "reject" ? 429 : mode === "server-error" ? 503 : 200;
          res.end(
            JSON.stringify(
              mode === "invalid"
                ? {}
                : res.statusCode === 200
                  ? { id: `provider_${id}` }
                  : {
                      error: `provider body must not persist secret_${suffix}`,
                    },
            ),
          );
        } catch {
          res.statusCode = 500;
          res.end("{}");
        }
      });
      await new Promise<void>((resolve) =>
        server!.listen(0, "127.0.0.1", resolve),
      );
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("No provider fixture listener");
      url = `http://127.0.0.1:${address.port}`;
      transport = new ResendJournalTransport(
        "isolated_provider_key",
        (_destination, init) => fetch(url, init),
      );
    });
    beforeEach(async () => {
      mode = "accept";
      calls.length = 0;
      await schemaOwner.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS ${fault} ON email_dispatches`,
      );
      await schemaOwner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`);
      await owner.emailDispatch.deleteMany({
        where: {
          OR: [
            { organizationId: { in: [orgA, orgB] } },
            { userId: { in: [userA, userB] } },
          ],
        },
      });
    });
    afterAll(async () => {
      if (schemaOwner) {
        await schemaOwner.$executeRawUnsafe(
          `DROP TRIGGER IF EXISTS ${fault} ON email_dispatches`,
        );
        await schemaOwner.$executeRawUnsafe(
          `DROP FUNCTION IF EXISTS ${fault}()`,
        );
        await schemaOwner.$disconnect();
      }
      await new Promise<void>((resolve, reject) =>
        server
          ? server.close((err) => (err ? reject(err) : resolve()))
          : resolve(),
      );
      await owner.user.deleteMany({ where: { id: { in: [userA, userB] } } });
      await owner.organization.deleteMany({
        where: { id: { in: [orgA, orgB] } },
      });
    });

    it.each([
      ["tenant", tenant],
      ["account", account],
    ] as const)(
      "encrypts %s payload and journals before provider acceptance",
      async (_label, scope) => {
        const queued = await journal.enqueue(scope, input());
        expect(queued).toMatchObject({
          state: "PENDING",
          success: false,
          providerMessageId: null,
        });
        const row = await owner.emailDispatch.findUniqueOrThrow({
          where: { id: queued.id },
        });
        expect(row.payloadCiphertext).not.toContain(`secret_${suffix}`);
        expect(row.payloadCiphertext).not.toContain(payload.to);
        expect(row.attemptCount).toBe(0);
        const result = await journal.dispatch(scope, queued.id, transport);
        expect(result).toMatchObject({
          state: "SENT",
          success: true,
          providerMessageId: `provider_${queued.id}`,
        });
        expect(calls).toEqual([
          {
            key: `email/${queued.id}`,
            body: {
              ...payload,
              to: [payload.to],
              tags: [
                { name: "stuvin_journal", value: emailDeliveryKey(queued.id) },
              ],
            },
            journalVisible: true,
            attemptVisible: true,
          },
        ]);
        expect(
          (
            await owner.emailDispatch.findUniqueOrThrow({
              where: { id: queued.id },
            })
          ).deliveredAt,
        ).toBeNull();
        expect(
          await owner.emailDispatchAttempt.findMany({
            where: { dispatchId: queued.id },
          }),
        ).toMatchObject([
          {
            state: "SENT",
            number: 1,
            providerMessageId: `provider_${queued.id}`,
          },
        ]);
        await journal.dispatch(scope, queued.id, transport);
        expect(calls).toHaveLength(1);
      },
    );
    it("serializes twelve equal commands and rejects conflicting content without another row", async () => {
      const command = input("same-command"),
        results = await Promise.all(
          Array.from({ length: 12 }, () => journal.enqueue(tenant, command)),
        );
      expect(new Set(results.map((row) => row.id)).size).toBe(1);
      await expect(
        journal.enqueue(tenant, {
          ...command,
          payload: { ...payload, subject: "Changed" },
        }),
      ).rejects.toMatchObject({ code: "EMAIL_COMMAND_CONFLICT" });
      expect(
        await owner.emailDispatch.count({ where: { organizationId: orgA } }),
      ).toBe(1);
      expect(calls).toHaveLength(0);
    });
    it("lets only one concurrent dispatcher claim the provider call", async () => {
      const queued = await journal.enqueue(tenant, input());
      const results = await Promise.all(
        Array.from({ length: 8 }, () =>
          journal.dispatch(tenant, queued.id, transport),
        ),
      );
      expect(
        results.every(
          (row) => row.state === "PROCESSING" || row.state === "SENT",
        ),
      ).toBe(true);
      expect(calls).toHaveLength(1);
      expect(await journal.get(tenant, queued.id)).toMatchObject({
        state: "SENT",
      });
      expect(
        await owner.emailDispatchAttempt.count({
          where: { dispatchId: queued.id },
        }),
      ).toBe(1);
    });
    it("enforces missing context, cross-tenant and cross-account RLS on journals and attempts", async () => {
      const a = await journal.enqueue(tenant, input()),
        b = await journal.enqueue(account, input());
      await journal.dispatch(tenant, a.id, transport);
      expect(await prisma.emailDispatch.count()).toBe(0);
      expect(await prisma.emailDispatchAttempt.count()).toBe(0);
      for (const [scope, id] of [
        [{ kind: "TENANT", organizationId: orgB }, a.id],
        [{ kind: "ACCOUNT", userId: userB }, b.id],
        [account, a.id],
        [tenant, b.id],
      ] as const)
        await expect(journal.get(scope, id)).rejects.toMatchObject({
          code: "EMAIL_DISPATCH_NOT_FOUND",
        });
      await expect(
        journal.dispatch(
          { kind: "TENANT", organizationId: orgB },
          a.id,
          transport,
        ),
      ).rejects.toMatchObject({ code: "EMAIL_DISPATCH_NOT_FOUND" });
      expect(calls).toHaveLength(1);
    });
    it("rejects an account enqueue inside a tenant-only transaction", async () => {
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.current_organization_id',${orgA},true)`;
          return journal.enqueueInTransaction(tx, account, input());
        }),
      ).rejects.toThrow();
      expect(
        await owner.emailDispatch.count({ where: { userId: userA } }),
      ).toBe(0);
    });
    it.each(["drop", "server-error", "invalid"] as const)(
      "keeps %s outcome UNKNOWN and never retries it automatically",
      async (faultMode) => {
        mode = faultMode;
        const queued = await journal.enqueue(tenant, input());
        expect(
          await journal.dispatch(tenant, queued.id, transport),
        ).toMatchObject({ state: "UNKNOWN", success: false });
        await journal.dispatch(tenant, queued.id, transport);
        await expect(
          journal.retryRejected(tenant, queued.id, transport, "retry-command"),
        ).rejects.toMatchObject({ code: "EMAIL_RETRY_NOT_ALLOWED" });
        expect(calls).toHaveLength(1);
        expect(
          (
            await owner.emailDispatch.findUniqueOrThrow({
              where: { id: queued.id },
            })
          ).errorCode,
        ).not.toContain(`secret_${suffix}`);
      },
    );
    it("retries a definite rejection using precisely the same original payload and provider key", async () => {
      mode = "reject";
      const queued = await journal.enqueue(tenant, input());
      expect(
        await journal.dispatch(tenant, queued.id, transport),
      ).toMatchObject({ state: "REJECTED", errorCode: "PROVIDER_HTTP_429" });
      mode = "accept";
      expect(
        await journal.retryRejected(
          tenant,
          queued.id,
          transport,
          "retry-command",
        ),
      ).toMatchObject({ state: "SENT" });
      expect(calls).toHaveLength(2);
      expect(calls[0]?.body).toEqual(calls[1]?.body);
      expect(calls[0]?.key).toBe(calls[1]?.key);
      expect(
        await owner.emailDispatchAttempt.findMany({
          where: { dispatchId: queued.id },
          orderBy: { number: "asc" },
        }),
      ).toMatchObject([
        { state: "REJECTED", number: 1 },
        { state: "SENT", number: 2 },
      ]);
      expect(
        (
          await owner.emailDispatch.findUniqueOrThrow({
            where: { id: queued.id },
          })
        ).deliveredAt,
      ).toBeNull();
    });
    it("rejects retry past the provider idempotency window", async () => {
      mode = "reject";
      const queued = await journal.enqueue(tenant, input());
      await journal.dispatch(tenant, queued.id, transport);
      await owner.emailDispatch.update({
        where: { id: queued.id },
        data: { replayUntil: new Date(Date.now() - 1) },
      });
      await expect(
        journal.retryRejected(tenant, queued.id, transport, "retry-command"),
      ).rejects.toMatchObject({ code: "EMAIL_RETRY_WINDOW_EXPIRED" });
      expect(calls).toHaveLength(1);
    });
    it("expires unsent payload and purges expired accepted payload without claiming delivery", async () => {
      const unsent = await journal.enqueue(tenant, input()),
        accepted = await journal.enqueue(tenant, input());
      await journal.dispatch(tenant, accepted.id, transport);
      await owner.emailDispatch.updateMany({
        where: { id: { in: [unsent.id, accepted.id] } },
        data: { payloadExpiresAt: new Date(Date.now() - 1) },
      });
      expect(
        await journal.dispatch(tenant, unsent.id, transport),
      ).toMatchObject({ state: "EXPIRED", success: false });
      expect(await journal.purgeExpiredPayloads(tenant)).toBe(1);
      expect(
        await owner.emailDispatch.findUniqueOrThrow({
          where: { id: accepted.id },
        }),
      ).toMatchObject({
        state: "SENT",
        payloadCiphertext: null,
        deliveredAt: null,
      });
      expect(calls).toHaveLength(1);
    });
    it("detects ciphertext transplanted to a different journal command before HTTP", async () => {
      const first = await journal.enqueue(tenant, input()),
        second = await journal.enqueue(tenant, input());
      const encrypted = (
        await owner.emailDispatch.findUniqueOrThrow({ where: { id: first.id } })
      ).payloadCiphertext;
      await owner.emailDispatch.update({
        where: { id: second.id },
        data: { payloadCiphertext: encrypted },
      });
      await expect(
        journal.dispatch(tenant, second.id, transport),
      ).rejects.toMatchObject({ code: "EMAIL_PAYLOAD_UNREADABLE" });
      expect(calls).toHaveLength(0);
      expect(
        (
          await owner.emailDispatch.findUniqueOrThrow({
            where: { id: second.id },
          })
        ).state,
      ).toBe("PENDING");
    });
    it("does not leave an expired unsent command in PENDING after payload retention runs", async () => {
      const queued = await journal.enqueue(account, input());
      await owner.emailDispatch.update({
        where: { id: queued.id },
        data: { payloadExpiresAt: new Date(Date.now() - 1) },
      });
      expect(await journal.purgeExpiredPayloads(account)).toBe(1);
      expect(await journal.get(account, queued.id)).toMatchObject({
        state: "EXPIRED",
        success: false,
      });
      expect(
        (
          await owner.emailDispatch.findUniqueOrThrow({
            where: { id: queued.id },
          })
        ).payloadCiphertext,
      ).toBeNull();
      expect(calls).toHaveLength(0);
    });
    it("supports key rotation only when the original purpose key remains available", async () => {
      const queued = await journal.enqueue(account, input());
      const newKey = randomBytes(32).toString("hex"),
        rotated = new EmailJournal({
          currentId: "email-v2",
          keys: { ...keys.keys, "email-v2": newKey },
        });
      await expect(
        new EmailJournal({
          currentId: "email-v2",
          keys: { "email-v2": newKey },
        }).dispatch(account, queued.id, transport),
      ).rejects.toMatchObject({ code: "EMAIL_PAYLOAD_UNREADABLE" });
      expect(
        await rotated.dispatch(account, queued.id, transport),
      ).toMatchObject({ state: "SENT" });
      expect(calls).toHaveLength(1);
    });
    it("rolls back token issuance and journal together when the enclosing transaction fails", async () => {
      const identifier = `email_journal_token_${suffix}`;
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.current_user_id',${userA},true)`;
          await tx.verification.create({
            data: {
              identifier,
              value: "digest-only-fixture",
              expiresAt: new Date(Date.now() + 3600_000),
            },
          });
          await journal.enqueueInTransaction(tx, account, input());
          throw new EmailJournalError("ISSUANCE_FAULT");
        }),
      ).rejects.toMatchObject({ code: "ISSUANCE_FAULT" });
      expect(await owner.verification.count({ where: { identifier } })).toBe(0);
      expect(
        await owner.emailDispatch.count({ where: { userId: userA } }),
      ).toBe(0);
      expect(calls).toHaveLength(0);
    });
    it("retains a committed attempt after provider acceptance but failed DB acknowledgement, then reconciles expired lease without resending", async () => {
      const queued = await journal.enqueue(tenant, input());
      await schemaOwner.$executeRawUnsafe(
        `CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id='${queued.id}' AND NEW.state='SENT' THEN RAISE EXCEPTION 'STUVIN email acceptance fault'; END IF; RETURN NEW; END $$`,
      );
      await schemaOwner.$executeRawUnsafe(
        `CREATE TRIGGER ${fault} BEFORE UPDATE ON email_dispatches FOR EACH ROW EXECUTE FUNCTION ${fault}()`,
      );
      await expect(
        journal.dispatch(tenant, queued.id, transport),
      ).rejects.toThrow();
      await schemaOwner.$executeRawUnsafe(
        `DROP TRIGGER ${fault} ON email_dispatches`,
      );
      await schemaOwner.$executeRawUnsafe(`DROP FUNCTION ${fault}()`);
      expect(calls).toHaveLength(1);
      expect(
        await owner.emailDispatch.findUniqueOrThrow({
          where: { id: queued.id },
        }),
      ).toMatchObject({ state: "PROCESSING", attemptCount: 1 });
      await owner.emailDispatch.update({
        where: { id: queued.id },
        data: { leaseExpiresAt: new Date(Date.now() - 1) },
      });
      expect(
        await journal.dispatch(tenant, queued.id, transport),
      ).toMatchObject({ state: "UNKNOWN", errorCode: "WORKER_LEASE_EXPIRED" });
      expect(calls).toHaveLength(1);
      expect(
        await owner.emailDispatchAttempt.findFirstOrThrow({
          where: { dispatchId: queued.id },
        }),
      ).toMatchObject({ state: "UNKNOWN", errorCode: "WORKER_LEASE_EXPIRED" });
    });
    it("requires an explicit encryption purpose key and configured provider", () => {
      expect(() => emailPayloadKeys({})).toThrow("EMAIL_PAYLOAD_KEY_REQUIRED");
      expect(() => new ResendJournalTransport("")).toThrow(
        "EMAIL_PROVIDER_NOT_CONFIGURED",
      );
      expect(() =>
        emailPayloadKeys({
          EMAIL_PAYLOAD_ENCRYPTION_KEY_ID: "email-v1",
          EMAIL_PAYLOAD_ENCRYPTION_KEY: keys.keys["email-v1"],
          EMAIL_PAYLOAD_PREVIOUS_KEYS: "invalid",
        }),
      ).toThrow("EMAIL_PAYLOAD_KEYRING_INVALID");
    });
  },
);
