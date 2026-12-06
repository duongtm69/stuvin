import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { beforeAll, afterAll, beforeEach, describe, expect, it } from "vitest";
import { platformPrisma as db, prisma, PrismaClient } from "@stuvin/db";
import {
  EmailJournal,
  EmailJournalMaintenance,
  type EmailAuthority,
} from "../src/email-journal.ts";
import { ResendJournalTransport } from "../src/email-journal.ts";
import {
  EmailReceiptService,
  verifyEmailReceiptSignature,
} from "../src/email-receipts.ts";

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
const current = `whsec_${randomBytes(32).toString("base64")}`,
  previous = `whsec_${randomBytes(32).toString("base64")}`;
function signed(
  raw: Buffer,
  id: string,
  secret = current,
  timestamp = String(Math.floor(Date.now() / 1000)),
) {
  return {
    id,
    timestamp,
    signature: `v1,${createHmac(
      "sha256",
      Buffer.from(secret.slice(6), "base64"),
    )
      .update(`${id}.${timestamp}.`)
      .update(raw)
      .digest("base64")}`,
  };
}

describe("Svix signature contract for transactional email receipts", () => {
  it("matches the official published Svix vector using its original timestamp", () => {
    expect(
      verifyEmailReceiptSignature(
        Buffer.from('{"event_type":"ping","data":{"success":true}}'),
        {
          id: "msg_loFOjxBNrRLzqYUf",
          timestamp: "1731705121",
          signature: "v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0=",
        },
        { current: "whsec_plJ3nmyCDGBKInavdOK15jsl" },
        1731705121000,
      ),
    ).toBe(true);
  });
  it("supports key rotation and multiple versioned signatures without accepting another purpose key", () => {
    const raw = Buffer.from('{"probe":"STUVIN"}'),
      headers = signed(raw, "msg_rotation", previous);
    expect(verifyEmailReceiptSignature(raw, headers, { current })).toBe(false);
    expect(
      verifyEmailReceiptSignature(
        raw,
        { ...headers, signature: `v2,ignored ${headers.signature}` },
        { current, previous },
      ),
    ).toBe(true);
  });
  it.each([
    "body",
    "id",
    "timestamp",
    "future",
    "expired",
    "signature",
    "version",
  ])("rejects a changed %s", (variant) => {
    const raw = Buffer.from('{"probe":"STUVIN"}'),
      headers = signed(raw, "msg_boundary");
    if (variant === "id") headers.id = "msg_other";
    if (variant === "timestamp")
      headers.timestamp = String(Number(headers.timestamp) - 1);
    if (variant === "future" || variant === "expired")
      Object.assign(
        headers,
        signed(
          raw,
          headers.id,
          current,
          String(
            Math.floor(Date.now() / 1000) + (variant === "future" ? 601 : -601),
          ),
        ),
      );
    if (variant === "signature") headers.signature = "v1,broken";
    if (variant === "version")
      headers.signature = headers.signature.replace("v1,", "v2,");
    expect(
      verifyEmailReceiptSignature(
        variant === "body" ? Buffer.from('{ "probe":"STUVIN"}') : raw,
        headers,
        { current },
      ),
    ).toBe(false);
  });
});

// All persistence, RLS, encryption and HTTP are real. Provider acceptance/receipts are declared loopback fixtures only.
describe.skipIf(!enabled)(
  "Signed email receipts through PostgreSQL and actual HTTP transport",
  () => {
    const suffix = randomUUID().replaceAll("-", ""),
      org = `receipt_org_${suffix}`,
      otherOrg = `receipt_other_${suffix}`,
      user = `receipt_user_${suffix}`;
    const email = `${user}@example.invalid`,
      eventPrefix = `msg_${suffix}_`,
      fault = `receipt_fault_${suffix}`;
    const tenant: EmailAuthority = { kind: "TENANT", organizationId: org },
      account: EmailAuthority = { kind: "ACCOUNT", userId: user };
    const journal = new EmailJournal({
      currentId: "receipt-v1",
      keys: { "receipt-v1": randomBytes(32).toString("hex") },
    });
    const service = new EmailReceiptService({
        currentSecret: current,
        previousSecret: previous,
      }),
      maintenance = new EmailJournalMaintenance();
    const owner = new PrismaClient({
      datasources: { db: { url: process.env.DATABASE_URL ?? "" } },
    });
    let server: Server | undefined,
      url = "",
      mode:
        | "accept"
        | "reject"
        | "drop"
        | "early"
        | "early-drop"
        | "receipt-conflict-reject"
        | "early-conflict" = "accept",
      sequence = 0;
    const calls: Array<{ id: string; raw: string; key: string }> = [];
    const transport = new ResendJournalTransport(
      "explicit-loopback-fixture",
      (_url, init) => fetch(url, init),
    );
    const providerId = (id: string) => `accepted_${id}`;
    async function queued(scope: EmailAuthority = tenant) {
      return journal.enqueue(scope, {
        commandKey: randomUUID(),
        purpose: "receipt_fixture",
        payload: {
          from: "STUVIN <test@example.invalid>",
          to: email,
          subject: "STUVIN verified receipt fixture",
          text: `Private body ${suffix}`,
        },
        expiresAt: new Date(Date.now() + 3600_000),
      });
    }
    async function eventFor(
      id: string,
      type = "email.delivered",
      overrides: {
        messageId?: string;
        to?: string;
        tag?: string | null;
        occurredAt?: Date;
      } = {},
    ) {
      const row = await db.emailDispatch.findUniqueOrThrow({ where: { id } });
      const tag = overrides.tag === undefined ? row.deliveryKey : overrides.tag;
      return {
        type,
        created_at: (overrides.occurredAt ?? new Date()).toISOString(),
        data: {
          email_id: overrides.messageId ?? providerId(id),
          created_at: (row.firstAttemptAt ?? new Date()).toISOString(),
          to: [overrides.to ?? email],
          ...(tag ? { tags: { stuvin_journal: tag } } : {}),
          subject: `Unpersisted secret ${suffix}`,
          from: "STUVIN <test@example.invalid>",
        },
      };
    }
    async function handle(
      event: Awaited<ReturnType<typeof eventFor>>,
      eventId = `${eventPrefix}${sequence++}`,
      secret = current,
    ) {
      const raw = Buffer.from(JSON.stringify(event));
      return service.handle(raw, signed(raw, eventId, secret));
    }
    async function clearFault() {
      await owner.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS ${fault} ON email_dispatches`,
      );
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`);
    }
    beforeAll(async () => {
      expect(await prisma.$queryRaw`SELECT current_user`).toEqual([
        { current_user: "stuvin_app" },
      ]);
      expect(await db.$queryRaw`SELECT current_user`).toEqual([
        { current_user: "stuvin_platform_admin" },
      ]);
      await db.organization.createMany({
        data: [org, otherOrg].map((id) => ({
          id,
          slug: id,
          name: "STUVIN Receipt Fixture",
        })),
      });
      await db.user.create({
        data: { id: user, email, name: "STUVIN Receipt Fixture" },
      });
      server = createServer(async (req, res) => {
        try {
          let raw = "";
          for await (const chunk of req) raw += chunk.toString();
          const key = String(req.headers["idempotency-key"]),
            id = key.slice("email/".length);
          calls.push({ id, raw, key });
          expect(
            await db.emailDispatch.findUnique({ where: { id } }),
          ).toMatchObject({
            state: "PROCESSING",
            attemptCount: expect.any(Number),
          });
          if (mode.startsWith("early")) await handle(await eventFor(id));
          if (mode === "receipt-conflict-reject") {
            await expect(
              handle(
                await eventFor(id, "email.delivered", {
                  to: "wrong@example.invalid",
                }),
              ),
            ).rejects.toMatchObject({ status: 409 });
          }
          if (mode === "drop" || mode === "early-drop") {
            res.destroy();
            return;
          }
          res.statusCode = ["reject", "receipt-conflict-reject"].includes(mode)
            ? 422
            : 200;
          res.setHeader("content-type", "application/json");
          res.end(
            JSON.stringify(
              ["reject", "receipt-conflict-reject"].includes(mode)
                ? { error: "Declared fixture rejection" }
                : {
                    id:
                      mode === "early-conflict"
                        ? `different_${id}`
                        : providerId(id),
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
        throw new Error("No loopback provider listener");
      url = `http://127.0.0.1:${address.port}`;
    });
    beforeEach(async () => {
      await clearFault();
      await db.emailDispatchProviderReceipt.deleteMany({
        where: { eventId: { startsWith: eventPrefix } },
      });
      await db.emailDispatch.deleteMany({
        where: { OR: [{ organizationId: org }, { userId: user }] },
      });
      calls.length = 0;
      mode = "accept";
    });
    afterAll(async () => {
      await clearFault();
      if (server) {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
      await db.emailDispatchProviderReceipt.deleteMany({
        where: { eventId: { startsWith: eventPrefix } },
      });
      await db.organization.deleteMany({
        where: { id: { in: [org, otherOrg] } },
      });
      await db.user.deleteMany({ where: { id: user } });
      await owner.$disconnect();
    });
    it.each([
      ["tenant", tenant],
      ["account", account],
    ] as const)(
      "uses verified delivery evidence for a %s command and stores no body or address",
      async (_name, scope) => {
        const item = await queued(scope);
        expect(await journal.dispatch(scope, item.id, transport)).toMatchObject(
          { state: "SENT" },
        );
        expect(await handle(await eventFor(item.id))).toEqual({
          status: "APPLIED",
        });
        expect(
          await db.emailDispatch.findUnique({ where: { id: item.id } }),
        ).toMatchObject({
          state: "DELIVERED",
          deliveredAt: expect.any(Date),
          deliveryEventAt: expect.any(Date),
          attemptCount: 1,
          leaseToken: null,
        });
        const stored = await db.emailDispatchProviderReceipt.findFirstOrThrow({
          where: { dispatchId: item.id },
        });
        expect(stored).toMatchObject({
          status: "APPLIED",
          processedAt: expect.any(Date),
          recipientHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        });
        expect(JSON.stringify(stored)).not.toContain(email);
        expect(JSON.stringify(stored)).not.toContain(`Private body ${suffix}`);
        expect(JSON.stringify(stored)).not.toContain(
          `Unpersisted secret ${suffix}`,
        );
        expect(calls).toHaveLength(1);
      },
    );
    it("applies twelve concurrent replays once and rejects a conflicting body under the same event ID", async () => {
      const item = await queued();
      await journal.dispatch(tenant, item.id, transport);
      const event = await eventFor(item.id),
        id = `${eventPrefix}replay`;
      const results = await Promise.all(
        Array.from({ length: 12 }, () => handle(event, id)),
      );
      expect(results.every((result) => result.status === "APPLIED")).toBe(true);
      expect(
        await db.emailDispatchProviderReceipt.count({ where: { eventId: id } }),
      ).toBe(1);
      await expect(
        handle({ ...event, type: "email.bounced" }, id),
      ).rejects.toMatchObject({
        code: "EMAIL_RECEIPT_EVENT_CONFLICT",
        status: 409,
      });
      expect(
        await db.emailDispatch.findUnique({ where: { id: item.id } }),
      ).toMatchObject({ state: "DELIVERED", attemptCount: 1 });
    });
    it("does not persist or mutate anything for an invalid signature", async () => {
      const item = await queued(),
        raw = Buffer.from(JSON.stringify(await eventFor(item.id))),
        headers = signed(raw, `${eventPrefix}invalid`);
      await expect(
        service.handle(Buffer.concat([raw, Buffer.from(" ")]), headers),
      ).rejects.toMatchObject({ status: 401 });
      expect(
        await db.emailDispatchProviderReceipt.count({
          where: { eventId: headers.id },
        }),
      ).toBe(0);
      expect(
        await db.emailDispatch.findUnique({ where: { id: item.id } }),
      ).toMatchObject({ state: "PENDING", attemptCount: 0 });
    });
    it.each([
      ["tenant", tenant],
      ["account", account],
    ] as const)(
      "blocks a %s retry when signed receipt evidence conflicts with the HTTP rejection",
      async (_name, scope) => {
        const item = await queued(scope);
        mode = "receipt-conflict-reject";
        expect(await journal.dispatch(scope, item.id, transport)).toMatchObject(
          { state: "REJECTED" },
        );
        expect(
          await db.emailDispatchProviderReceipt.count({
            where: { dispatchId: item.id, status: "CONFLICT" },
          }),
        ).toBe(1);
        mode = "accept";
        expect(
          await journal.retryRejected(scope, item.id, transport, randomUUID()),
        ).toMatchObject({
          state: "UNKNOWN",
          success: false,
          errorCode: "SIGNED_RECEIPT_CONFLICT",
        });
        expect(calls).toHaveLength(1);
        expect(
          await db.emailDispatch.findUnique({ where: { id: item.id } }),
        ).toMatchObject({
          deliveryConflict: true,
          state: "UNKNOWN",
          attemptCount: 1,
        });
      },
    );
    it.each([
      ["tenant", tenant],
      ["account", account],
    ] as const)(
      "blocks an unsent %s command with a conflicting signed receipt",
      async (_name, scope) => {
        const item = await queued(scope);
        await expect(
          handle(
            await eventFor(item.id, "email.delivered", {
              to: "wrong@example.invalid",
            }),
          ),
        ).rejects.toMatchObject({ status: 409 });
        expect(await journal.dispatch(scope, item.id, transport)).toMatchObject(
          {
            state: "UNKNOWN",
            success: false,
            errorCode: "SIGNED_RECEIPT_CONFLICT",
          },
        );
        expect(calls).toHaveLength(0);
        expect(
          await db.emailDispatchAttempt.count({
            where: { dispatchId: item.id },
          }),
        ).toBe(0);
      },
    );
    it("rejects provider ID/tag disagreement without modifying either target", async () => {
      const first = await queued(),
        second = await queued(account);
      await journal.dispatch(tenant, first.id, transport);
      await journal.dispatch(account, second.id, transport);
      const secondRow = await db.emailDispatch.findUniqueOrThrow({
        where: { id: second.id },
      });
      await expect(
        handle(
          await eventFor(first.id, "email.delivered", {
            tag: secondRow.deliveryKey!,
          }),
        ),
      ).rejects.toMatchObject({ status: 409 });
      expect(
        await db.emailDispatch.count({
          where: {
            id: { in: [first.id, second.id] },
            state: "SENT",
            deliveredAt: null,
          },
        }),
      ).toBe(2);
      expect(
        await db.emailDispatchProviderReceipt.count({
          where: {
            eventId: { startsWith: eventPrefix },
            status: "CONFLICT",
            dispatchId: null,
          },
        }),
      ).toBe(1);
    });
    it("rejects a wrong recipient and enforces app-role RLS and immutable ingress columns", async () => {
      const item = await queued();
      await journal.dispatch(tenant, item.id, transport);
      await expect(
        handle(
          await eventFor(item.id, "email.delivered", {
            to: "another@example.invalid",
          }),
        ),
      ).rejects.toMatchObject({ status: 409 });
      const stored = await db.emailDispatchProviderReceipt.findFirstOrThrow({
        where: { dispatchId: item.id },
      });
      expect(stored.status).toBe("CONFLICT");
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_organization_id',${otherOrg},true),set_config('app.current_user_id','',true)`;
        expect(
          await tx.emailDispatchProviderReceipt.findMany({
            where: { id: stored.id },
          }),
        ).toEqual([]);
        expect(
          await tx.emailDispatchProviderReceipt.updateMany({
            where: { id: stored.id },
            data: { status: "APPLIED" },
          }),
        ).toEqual({ count: 0 });
      });
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.current_organization_id',${org},true),set_config('app.current_user_id','',true)`;
          await tx.emailDispatchProviderReceipt.update({
            where: { id: stored.id },
            data: { providerMessageId: "forged" },
          });
        }),
      ).rejects.toThrow();
      expect(
        await db.emailDispatch.findUnique({ where: { id: item.id } }),
      ).toMatchObject({ state: "SENT", deliveredAt: null });
    });
    it("stores a receipt without inventing an attempt, then reconciles after the actual claim", async () => {
      const item = await queued();
      expect(await handle(await eventFor(item.id))).toEqual({
        status: "UNMATCHED",
      });
      expect(
        await db.emailDispatch.findUnique({ where: { id: item.id } }),
      ).toMatchObject({ state: "PENDING", attemptCount: 0 });
      await journal.dispatch(tenant, item.id, transport);
      expect(await service.reconcilePending()).toMatchObject({
        applied: 1,
        failures: 0,
        unmatched: 0,
      });
      expect(
        await db.emailDispatch.findUnique({ where: { id: item.id } }),
      ).toMatchObject({ state: "DELIVERED", attemptCount: 1 });
      expect(calls).toHaveLength(1);
    });
    it("resolves an actual dropped HTTP response with signed evidence, preserving UNKNOWN transport history", async () => {
      mode = "drop";
      const item = await queued();
      expect(await journal.dispatch(tenant, item.id, transport)).toMatchObject({
        state: "UNKNOWN",
      });
      expect(await handle(await eventFor(item.id))).toEqual({
        status: "APPLIED",
      });
      expect(await journal.dispatch(tenant, item.id, transport)).toMatchObject({
        state: "DELIVERED",
      });
      expect(
        await db.emailDispatchAttempt.findFirst({
          where: { dispatchId: item.id },
        }),
      ).toMatchObject({
        state: "UNKNOWN",
        errorCode: "PROVIDER_RESPONSE_UNKNOWN",
      });
      expect(calls).toHaveLength(1);
    });
    it.each(["early", "early-drop"] as const)(
      "keeps delivery when a signed receipt wins the %s HTTP response race",
      async (value) => {
        mode = value;
        const item = await queued();
        expect(
          await journal.dispatch(tenant, item.id, transport),
        ).toMatchObject({
          state: "DELIVERED",
          providerMessageId: providerId(item.id),
        });
        expect(
          await db.emailDispatchAttempt.findFirst({
            where: { dispatchId: item.id },
          }),
        ).toMatchObject({
          state: value === "early" ? "SENT" : "UNKNOWN",
          completedAt: expect.any(Date),
        });
        expect(
          await db.emailDispatchAttempt.count({
            where: { dispatchId: item.id, state: "PROCESSING" },
          }),
        ).toBe(0);
        expect(calls).toHaveLength(1);
      },
    );
    it("quarantines contradictory HTTP and webhook provider IDs instead of claiming success", async () => {
      mode = "early-conflict";
      const item = await queued();
      expect(await journal.dispatch(tenant, item.id, transport)).toMatchObject({
        state: "UNKNOWN",
        success: false,
        errorCode: "PROVIDER_ID_CONFLICT",
      });
      expect(
        await db.emailDispatch.findUnique({ where: { id: item.id } }),
      ).toMatchObject({ deliveryConflict: true, state: "UNKNOWN" });
      await expect(handle(await eventFor(item.id))).rejects.toMatchObject({
        status: 409,
      });
      expect(await journal.dispatch(tenant, item.id, transport)).toMatchObject({
        state: "UNKNOWN",
      });
      expect(calls).toHaveLength(1);
    });
    it("keeps terminal failure/complaint evidence despite newer or out-of-order sent/delivered events", async () => {
      const item = await queued();
      await journal.dispatch(tenant, item.id, transport);
      const now = Date.now(),
        sequence = [
          ["email.delivered", 0],
          ["email.sent", 1000],
          ["email.failed", -1000],
          ["email.bounced", -2000],
          ["email.complained", -3000],
          ["email.delivered", 2000],
          ["email.sent", 3000],
        ] as const;
      for (const [type, offset] of sequence)
        await handle(
          await eventFor(item.id, type, { occurredAt: new Date(now + offset) }),
        );
      expect(
        await db.emailDispatch.findUnique({ where: { id: item.id } }),
      ).toMatchObject({
        state: "COMPLAINED",
        errorCode: "PROVIDER_COMPLAINT",
        deliveredAt: expect.any(Date),
        attemptCount: 1,
      });
      expect(
        await db.emailDispatchProviderReceipt.count({
          where: { dispatchId: item.id },
        }),
      ).toBe(7);
    });
    it("applies evidence after ciphertext expiry without requiring payload encryption keys", async () => {
      const item = await queued();
      await journal.dispatch(tenant, item.id, transport);
      await db.emailDispatch.update({
        where: { id: item.id },
        data: { payloadExpiresAt: new Date(Date.now() - 60000) },
      });
      expect(await maintenance.run(tenant, item.id)).toMatchObject({
        purged: 1,
      });
      expect(await handle(await eventFor(item.id))).toEqual({
        status: "APPLIED",
      });
      expect(
        await db.emailDispatch.findUnique({ where: { id: item.id } }),
      ).toMatchObject({ state: "DELIVERED", payloadCiphertext: null });
    });
    it("preserves version 1 bodies/keys on retry and correlates legacy acceptance by provider ID", async () => {
      const item = await queued();
      await db.emailDispatch.update({
        where: { id: item.id },
        data: { protocolVersion: 1, deliveryKey: null, recipientHash: null },
      });
      mode = "reject";
      expect(await journal.dispatch(tenant, item.id, transport)).toMatchObject({
        state: "REJECTED",
      });
      mode = "accept";
      expect(
        await journal.retryRejected(tenant, item.id, transport, randomUUID()),
      ).toMatchObject({ state: "SENT" });
      expect(calls).toHaveLength(2);
      expect(calls[0]!.raw).toBe(calls[1]!.raw);
      expect(calls[0]!.key).toBe(calls[1]!.key);
      expect(JSON.parse(calls[0]!.raw)).not.toHaveProperty("tags");
      expect(await handle(await eventFor(item.id))).toEqual({
        status: "APPLIED",
      });
      expect(
        await db.emailDispatch.findUnique({ where: { id: item.id } }),
      ).toMatchObject({ state: "DELIVERED", protocolVersion: 1 });
    });
    it("retains unmatched legacy lost acknowledgements for review without sending again", async () => {
      const item = await queued();
      await db.emailDispatch.update({
        where: { id: item.id },
        data: { protocolVersion: 1, deliveryKey: null, recipientHash: null },
      });
      mode = "drop";
      await journal.dispatch(tenant, item.id, transport);
      expect(await handle(await eventFor(item.id))).toEqual({
        status: "UNMATCHED",
      });
      expect(await service.reconcilePending()).toMatchObject({
        unmatched: 1,
        applied: 0,
      });
      expect(
        await db.emailDispatch.findUnique({ where: { id: item.id } }),
      ).toMatchObject({ state: "UNKNOWN", providerMessageId: null });
      expect(calls).toHaveLength(1);
    });
    it("commits verified ingress first and rolls back the application atomically when journal mutation fails", async () => {
      const item = await queued();
      await journal.dispatch(tenant, item.id, transport);
      await owner.$executeRawUnsafe(
        `CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id='${item.id}' THEN RAISE EXCEPTION 'Declared receipt transaction fault'; END IF; RETURN NEW; END $$`,
      );
      await owner.$executeRawUnsafe(
        `CREATE TRIGGER ${fault} BEFORE UPDATE ON email_dispatches FOR EACH ROW EXECUTE FUNCTION ${fault}()`,
      );
      await expect(handle(await eventFor(item.id))).rejects.toThrow();
      expect(
        await db.emailDispatchProviderReceipt.findFirst({
          where: { dispatchId: item.id },
        }),
      ).toMatchObject({ status: "RECEIVED", processedAt: null });
      expect(
        await db.emailDispatch.findUnique({ where: { id: item.id } }),
      ).toMatchObject({ state: "SENT", deliveredAt: null });
      await clearFault();
      expect(await service.reconcilePending()).toMatchObject({
        applied: 1,
        failures: 0,
      });
      expect(
        await db.emailDispatch.findUnique({ where: { id: item.id } }),
      ).toMatchObject({ state: "DELIVERED" });
      expect(calls).toHaveLength(1);
    });
  },
);
