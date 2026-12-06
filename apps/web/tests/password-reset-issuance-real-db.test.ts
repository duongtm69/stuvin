import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma, platformPrisma as db, PrismaClient } from "@stuvin/db";
import {
  passwordResetTokenDigest,
  resetPasswordWithToken,
  getUserPermissions,
  requestPermissionStore,
} from "@stuvin/auth";
import {
  PasswordResetIssuer,
  resetSourceRateKey,
  resetSubjectRateKey,
  type ResetSubject,
} from "../lib/password-reset-issuer";
import { emailDeliveryFixture } from "./helpers/email-delivery-fixture";
import { isolatedCustomerFixtureEnabled } from "./helpers/customer-fixture";

describe.skipIf(!isolatedCustomerFixtureEnabled)(
  "STUVIN atomic reset issuance, actual PostgreSQL and declared HTTP provider",
  () => {
    const f = emailDeliveryFixture("reset_issue"),
      suffix = randomUUID().replaceAll("-", "");
    const source = `reset-issuer-fixture:${suffix}`,
      fault = `reset_issuer_fault_${suffix}`;
    const identifier = `reset_pwd_${f.recipient}`,
      rateKey = resetSubjectRateKey(f.recipient);
    const owner = new PrismaClient({
      datasources: { db: { url: process.env.DATABASE_URL! } },
    });
    const issuer = new PasswordResetIssuer(
      "https://auth.example.invalid",
      f.runtime,
    );
    let memberId = "",
      foreignId = "";
    const deniedId = `email_helper_reset_denied_${suffix}`;
    const subject: ResetSubject = { kind: "PUBLIC", email: f.recipient };
    async function dropFault() {
      for (const table of ["verifications", "email_dispatches"])
        await owner.$executeRawUnsafe(
          `DROP TRIGGER IF EXISTS ${fault} ON ${table}`,
        );
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`);
    }
    async function installFault(
      table: "verifications" | "email_dispatches",
      operation: "INSERT" | "DELETE",
    ) {
      const row = operation === "DELETE" ? "OLD" : "NEW";
      const condition =
        table === "verifications"
          ? `${row}.identifier='${identifier}'`
          : `${row}."userId"='${f.user}'`;
      await owner.$executeRawUnsafe(
        `CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $body$ BEGIN IF ${condition} THEN RAISE EXCEPTION 'reset_issuance_fault'; END IF; RETURN ${row}; END $body$`,
      );
      await owner.$executeRawUnsafe(
        `CREATE TRIGGER ${fault} BEFORE ${operation} ON ${table} FOR EACH ROW EXECUTE FUNCTION ${fault}()`,
      );
    }
    function credential(index = f.wire.length - 1) {
      const html = f.wire[index]?.body.html || "";
      const match = html.match(
        /https:\/\/auth\.example\.invalid\/reset-password#[^\s"<]+/,
      );
      expect(match).not.toBeNull();
      const url = new URL(match![0].replaceAll("&amp;", "&"));
      const fields = new URLSearchParams(url.hash.slice(1));
      expect(url.search).toBe("");
      expect(fields.get("email")).toBe(f.recipient);
      const token = fields.get("token")!;
      expect(token).toMatch(/^rst_[a-f0-9]{48}$/);
      return token;
    }
    beforeAll(async () => {
      await f.setup();
      expect(await prisma.$queryRaw`SELECT current_user`).toEqual([
        { current_user: "stuvin_app" },
      ]);
      memberId = (
        await db.membership.create({
          data: { organizationId: f.org, userId: f.user, role: "ADMIN" },
        })
      ).id;
      foreignId = (
        await db.membership.create({
          data: { organizationId: f.enOrg, userId: f.user, role: "ADMIN" },
        })
      ).id;
      await db.user.create({
        data: {
          id: deniedId,
          email: `${deniedId}@example.invalid`,
          name: "STUVIN restricted issuer",
        },
      });
      await db.membership.create({
        data: { organizationId: f.org, userId: deniedId, role: "INSTRUCTOR" },
      });
    });
    beforeEach(async () => {
      await dropFault();
      await db.emailDispatch.deleteMany({ where: { userId: f.user } });
      await db.verification.deleteMany({ where: { identifier } });
      await db.authRateLimit.deleteMany({
        where: {
          key: {
            in: [
              resetSourceRateKey(source),
              `${rateKey}:hour`,
              `${rateKey}:cooldown`,
            ],
          },
        },
      });
      await db.user.update({
        where: { id: f.user },
        data: { disabledAt: null },
      });
      await db.membership.update({
        where: { id: memberId },
        data: { role: "ADMIN" },
      });
      f.wire.length = 0;
      f.setMode("accept");
    });
    afterAll(async () => {
      await dropFault();
      await db.verification.deleteMany({ where: { identifier } });
      await db.authRateLimit.deleteMany({
        where: {
          key: {
            in: [
              resetSourceRateKey(source),
              `${rateKey}:hour`,
              `${rateKey}:cooldown`,
            ],
          },
        },
      });
      await db.user.deleteMany({ where: { id: deniedId } });
      await f.cleanup();
      await owner.$disconnect();
    });

    it("commits a user-bound digest and encrypted email before actual HTTP; one-hour link uses a fragment", async () => {
      const transport = f.runtime.transport!;
      const runtime = {
        ...f.runtime,
        transport: {
          provider: transport.provider,
          async send(...args: Parameters<typeof transport.send>) {
            const rows = await db.verification.findMany({
              where: { identifier },
            });
            expect(rows).toHaveLength(1);
            expect(rows[0]!.value).toMatch(/^rst_sha256_v1_[a-f0-9]{64}$/);
            return transport.send(...args);
          },
        },
      };
      const result = await new PasswordResetIssuer(
        issuer.origin,
        runtime,
      ).request(subject, source);
      expect(result.outcome).toBe("QUEUED");
      if (result.outcome !== "QUEUED") throw new Error("Reset was not queued");
      expect(f.wire).toHaveLength(1);
      expect(f.wire[0]!.committed).toBe(true);
      const token = credential();
      const row = await db.verification.findFirstOrThrow({
        where: { identifier },
      });
      expect(row.value).toBe(
        passwordResetTokenDigest(f.user, f.recipient, token),
      );
      expect(row.value).not.toContain(token);
      expect(row.expiresAt.getTime() - Date.now()).toBeGreaterThan(3590_000);
      expect(row.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(
        3600_000,
      );
      const journal = await db.emailDispatch.findUniqueOrThrow({
        where: { id: result.dispatchId },
      });
      expect(journal).toMatchObject({
        scope: "ACCOUNT",
        userId: f.user,
        organizationId: null,
        state: "SENT",
        deliveredAt: null,
        attemptCount: 1,
      });
      expect(journal.payloadExpiresAt).toEqual(row.expiresAt);
      expect(journal.payloadCiphertext).not.toContain(token);
      expect(journal.payloadCiphertext).not.toContain(f.recipient);
    });
    it("stores a real PENDING journal when the provider is absent without claiming delivery", async () => {
      const result = await new PasswordResetIssuer(issuer.origin, {
        ...f.runtime,
        transport: null,
      }).request(subject, source);
      expect(result.outcome).toBe("QUEUED");
      if (result.outcome !== "QUEUED") throw new Error("Reset was not queued");
      expect(f.wire).toHaveLength(0);
      expect(
        await db.emailDispatch.findUniqueOrThrow({
          where: { id: result.dispatchId },
        }),
      ).toMatchObject({
        state: "PENDING",
        attemptCount: 0,
        providerMessageId: null,
        deliveredAt: null,
      });
      expect(await db.verification.count({ where: { identifier } })).toBe(1);
    });
    it("serializes twelve public/account/staff requests into one usable credential and one provider request", async () => {
      const subjects: ResetSubject[] = [
        subject,
        { kind: "ACCOUNT", userId: f.user },
        {
          kind: "STAFF",
          actorId: f.user,
          organizationId: f.org,
          membershipId: memberId,
        },
      ];
      const results = await Promise.allSettled(
        Array.from({ length: 12 }, (_, i) =>
          issuer.request(subjects[i % 3]!, source),
        ),
      );
      expect(results.filter((r) => r.status === "rejected")).toEqual([]);
      expect(
        results.filter(
          (r) => r.status === "fulfilled" && r.value.outcome === "QUEUED",
        ),
      ).toHaveLength(1);
      expect(
        results.filter(
          (r) => r.status === "fulfilled" && r.value.outcome === "SUPPRESSED",
        ),
      ).toHaveLength(11);
      expect(await db.verification.count({ where: { identifier } })).toBe(1);
      expect(await db.emailDispatch.count({ where: { userId: f.user } })).toBe(
        1,
      );
      expect(f.wire).toHaveLength(1);
      expect(
        (await db.verification.findFirstOrThrow({ where: { identifier } }))
          .value,
      ).toBe(passwordResetTokenDigest(f.user, f.recipient, credential()));
    });
    it.each([
      ["verifications", "DELETE"],
      ["verifications", "INSERT"],
      ["email_dispatches", "INSERT"],
    ] as const)(
      "rolls back replacement, cancellation and quota if %s %s fails",
      async (table, operation) => {
        const oldToken = `rst_${randomBytes(24).toString("hex")}`;
        const old = await db.verification.create({
          data: {
            identifier,
            value: passwordResetTokenDigest(f.user, f.recipient, oldToken),
            expiresAt: new Date(Date.now() + 3600_000),
          },
        });
        const queued = await f.runtime.journal.enqueue(
          { kind: "ACCOUNT", userId: f.user },
          {
            commandKey: `old:${suffix}`,
            purpose: "password_reset_request",
            expiresAt: old.expiresAt,
            payload: {
              from: f.runtime.sender,
              to: f.recipient,
              subject: "STUVIN original reset",
              text: oldToken,
            },
          },
        );
        const before = await db.emailDispatch.findUniqueOrThrow({
          where: { id: queued.id },
        });
        await installFault(table, operation);
        await expect(issuer.request(subject, source)).rejects.toThrow();
        expect(
          await db.verification.findMany({ where: { identifier } }),
        ).toEqual([old]);
        expect(
          await db.emailDispatch.findMany({ where: { userId: f.user } }),
        ).toEqual([before]);
        expect(
          await db.authRateLimit.count({
            where: { key: { in: [`${rateKey}:hour`, `${rateKey}:cooldown`] } },
          }),
        ).toBe(0);
        expect(f.wire).toHaveLength(0);
      },
    );
    it.each([
      ["reject", "REJECTED"],
      ["drop", "UNKNOWN"],
    ] as const)(
      "preserves the committed token and journal after provider %s, without a new send on repeated issuance",
      async (mode, state) => {
        f.setMode(mode);
        const issued = await issuer.request(subject, source);
        expect(issued.outcome).toBe("QUEUED");
        if (issued.outcome !== "QUEUED")
          throw new Error("Reset was not queued");
        const before = await db.verification.findFirstOrThrow({
          where: { identifier },
        });
        expect(await issuer.request(subject, source)).toEqual({
          outcome: "SUPPRESSED",
        });
        expect(
          await db.verification.findFirstOrThrow({ where: { identifier } }),
        ).toEqual(before);
        expect(
          await db.emailDispatch.findUniqueOrThrow({
            where: { id: issued.dispatchId },
          }),
        ).toMatchObject({ state, deliveredAt: null });
        expect(f.wire).toHaveLength(1);
      },
    );
    it("cancels an unsent superseded email in the same transaction and rejects the old credential", async () => {
      const oldToken = `rst_${randomBytes(24).toString("hex")}`;
      await db.verification.create({
        data: {
          identifier,
          value: passwordResetTokenDigest(f.user, f.recipient, oldToken),
          expiresAt: new Date(Date.now() + 3600_000),
        },
      });
      const queued = await f.runtime.journal.enqueue(
        { kind: "ACCOUNT", userId: f.user },
        {
          commandKey: `superseded:${suffix}`,
          purpose: "password_reset_request",
          expiresAt: new Date(Date.now() + 3600_000),
          payload: {
            from: f.runtime.sender,
            to: f.recipient,
            subject: "STUVIN original reset",
            text: oldToken,
          },
        },
      );
      await issuer.request(subject, source);
      expect(
        await db.emailDispatch.findUniqueOrThrow({ where: { id: queued.id } }),
      ).toMatchObject({
        state: "CANCELLED",
        payloadCiphertext: null,
        errorCode: "EMAIL_SUPERSEDED",
      });
      await expect(
        resetPasswordWithToken({
          email: f.recipient,
          token: oldToken,
          newPassword: `STUVIN-${suffix}`,
        }),
      ).rejects.toMatchObject({ code: "INVALID_RESET_TOKEN" });
      expect(
        (await db.verification.findFirstOrThrow({ where: { identifier } }))
          .value,
      ).toBe(passwordResetTokenDigest(f.user, f.recipient, credential()));
    });
    it("enforces a shared three-per-hour subject quota after each persisted cooldown", async () => {
      for (let i = 0; i < 3; i++) {
        expect((await issuer.request(subject, source)).outcome).toBe("QUEUED");
        await db.authRateLimit.update({
          where: { key: `${rateKey}:cooldown` },
          data: { lastRequest: BigInt(Date.now() - 61_000) },
        });
      }
      const before = await db.verification.findFirstOrThrow({
        where: { identifier },
      });
      expect(
        (await issuer.request({ kind: "ACCOUNT", userId: f.user }, source))
          .outcome,
      ).toBe("SUPPRESSED");
      expect(
        await db.verification.findFirstOrThrow({ where: { identifier } }),
      ).toEqual(before);
      expect(f.wire).toHaveLength(3);
    });
    it("bounds a source even when every email does not exist", async () => {
      const missing = {
        kind: "PUBLIC" as const,
        email: `missing-${suffix}@example.invalid`,
      };
      for (let i = 0; i < 60; i++)
        expect(await issuer.request(missing, source)).toEqual({
          outcome: "NOT_FOUND",
        });
      await expect(issuer.request(missing, source)).rejects.toMatchObject({
        code: "RESET_RATE_LIMITED",
        status: 429,
      });
      expect(f.wire).toHaveLength(0);
      expect(await db.emailDispatch.count({ where: { userId: f.user } })).toBe(
        0,
      );
    }, 15_000);
    it("rejects foreign staff membership and an actor without management permission", async () => {
      expect(
        await issuer.request(
          {
            kind: "STAFF",
            actorId: f.user,
            organizationId: f.org,
            membershipId: foreignId,
          },
          source,
        ),
      ).toEqual({ outcome: "NOT_FOUND" });
      await expect(
        issuer.request(
          {
            kind: "STAFF",
            actorId: deniedId,
            organizationId: f.org,
            membershipId: memberId,
          },
          source,
        ),
      ).rejects.toMatchObject({ name: "ForbiddenError" });
      expect(await db.verification.count({ where: { identifier } })).toBe(0);
      expect(f.wire).toHaveLength(0);
    });
    it("never issues a credential for a disabled account", async () => {
      await db.user.update({
        where: { id: f.user },
        data: { disabledAt: new Date() },
      });
      expect(await issuer.request(subject, source)).toEqual({
        outcome: "NOT_FOUND",
      });
      expect(await db.verification.count({ where: { identifier } })).toBe(0);
      expect(f.wire).toHaveLength(0);
    });
    it("rechecks staff permission in the issuance transaction even when the request cache still grants ADMIN", async () => {
      const previous = requestPermissionStore.getStore();
      requestPermissionStore.enterWith(
        new Map([[`${f.user}:${f.org}`, ["*"]]]),
      );
      try {
        expect(await getUserPermissions(f.user, f.org)).toContain("*");
        await db.membership.update({
          where: { id: memberId },
          data: { role: "INSTRUCTOR" },
        });
        // The optimistic precheck sees the cached ADMIN grant. The locked transaction must reject.
        expect(await getUserPermissions(f.user, f.org)).toContain("*");
        await expect(
          issuer.request(
            {
              kind: "STAFF",
              actorId: f.user,
              organizationId: f.org,
              membershipId: memberId,
            },
            source,
          ),
        ).rejects.toMatchObject({ name: "ForbiddenError" });
      } finally {
        requestPermissionStore.enterWith(previous ?? new Map());
      }
      expect(await db.verification.count({ where: { identifier } })).toBe(0);
      expect(await db.emailDispatch.count({ where: { userId: f.user } })).toBe(
        0,
      );
      expect(f.wire).toHaveLength(0);
    });

    it("fails closed for legacy plaintext and for a digest bound to another user", async () => {
      const token = `rst_${randomBytes(24).toString("hex")}`;
      const input = {
        email: f.recipient,
        token,
        newPassword: `STUVIN-${suffix}`,
      };
      await db.verification.create({
        data: {
          identifier,
          value: token,
          expiresAt: new Date(Date.now() + 3600_000),
        },
      });
      await expect(resetPasswordWithToken(input)).rejects.toMatchObject({
        code: "INVALID_RESET_TOKEN",
      });
      await db.verification.updateMany({
        where: { identifier },
        data: { value: passwordResetTokenDigest(deniedId, f.recipient, token) },
      });
      await expect(resetPasswordWithToken(input)).rejects.toMatchObject({
        code: "INVALID_RESET_TOKEN",
      });
      expect(await db.verification.count({ where: { identifier } })).toBe(1);
    });
  },
);
