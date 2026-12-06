import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { NextRequest } from "next/server";
import {
  auth,
  hashPassword,
  verifyPassword,
  createAdminCredentialSession,
  CredentialLoginError,
  passwordResetTokenDigest,
} from "@stuvin/auth";
import { prisma, platformPrisma as db, PrismaClient } from "@stuvin/db";
import { POST } from "../app/api/auth/reset-password/route";
import { POST as forgotPassword } from "../app/api/auth/forgot-password/route";
import { isolatedCustomerFixtureEnabled } from "./helpers/customer-fixture";

import { emailDeliveryFixture } from "./helpers/email-delivery-fixture";
import type { EmailDeliveryRuntime } from "../lib/email-delivery-service";
import {
  resetSubjectRateKey,
  resetSourceRateKey,
} from "../lib/password-reset-issuer";

// Only provider selection is adapted to actual loopback HTTP; identity, issuer and DB stay real.
const { runtimeHolder } = vi.hoisted(() => ({
  runtimeHolder: { current: null as EmailDeliveryRuntime | null },
}));
vi.mock("@/lib/email-delivery-service", async () => ({
  ...(await vi.importActual<Record<string, unknown>>(
    "@/lib/email-delivery-service",
  )),
  createEmailDeliveryRuntime: () => {
    if (!runtimeHolder.current)
      throw new Error("Provider fixture not initialized");
    return runtimeHolder.current;
  },
}));

// Real HTTP -> application route / Better Auth -> PostgreSQL app role.
describe.skipIf(!isolatedCustomerFixtureEnabled)(
  "STUVIN reset credential authority and atomicity",
  () => {
    const suffix = randomUUID().replaceAll("-", ""),
      userId = `reset_runtime_${suffix}`,
      otherId = `reset_other_${suffix}`;
    const email = `${userId}@example.invalid`,
      oldPassword = `Before-${suffix}`,
      newPassword = `After-${suffix}`;
    const credentialId = `reset_credential_${suffix}`,
      oauthId = `reset_oauth_${suffix}`,
      fault = `reset_fault_${suffix}`,
      hold = `reset_hold_${suffix}`;
    const owner = new PrismaClient({
      datasources: { db: { url: process.env.DATABASE_URL! } },
    });
    const delivery = emailDeliveryFixture("reset_privacy");
    const proxySecret = randomBytes(32).toString("hex");
    const proxyIp = `fd00:${suffix.slice(0, 28).match(/.{4}/g)!.join(":")}`;
    const sourceRateKey = resetSourceRateKey(
      `ingress:${new URL(`http://[${proxyIp}]/`).hostname}`,
    );
    const subjectRateKey = resetSubjectRateKey(email);
    const lockKey = Number.parseInt(suffix.slice(0, 7), 16);
    const ownedChallenges = new Set<string>();
    let server: Server | undefined,
      base = "",
      token = "",
      sessionId = "",
      adminSessionId = "",
      originalHash = "",
      setupPromise: Promise<void> | undefined;

    async function dropFaults() {
      for (const table of [
        "accounts",
        "sessions",
        "admin_sessions",
        "verifications",
      ])
        await owner.$executeRawUnsafe(
          `DROP TRIGGER IF EXISTS ${fault} ON ${table}`,
        );
      await owner.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS ${hold} ON sessions`,
      );
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`);
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${hold}()`);
    }
    async function setup() {
      vi.stubEnv("AUTH_TRUSTED_PROXY_SECRET", proxySecret);
      await delivery.setup();
      runtimeHolder.current = delivery.runtime;
      expect(await prisma.$queryRaw`SELECT current_user`).toEqual([
        { current_user: "stuvin_app" },
      ]);
      originalHash = await hashPassword(oldPassword);
      await db.user.createMany({
        data: [userId, otherId].map((id) => ({
          id,
          email: `${id}@example.invalid`,
          name: "STUVIN Reset Runtime",
          emailVerified: true,
          isSuperAdmin: true,
        })),
      });
      await db.account.create({
        data: {
          id: oauthId,
          userId,
          accountId: `google-${suffix}`,
          providerId: "google",
          accessToken: randomUUID(),
          refreshToken: randomUUID(),
        },
      });
      server = createServer(async (incoming, outgoing) => {
        try {
          let body = "";
          for await (const chunk of incoming) body += chunk.toString();
          const headers = new Headers();
          for (const [key, value] of Object.entries(incoming.headers))
            if (value)
              headers.set(key, Array.isArray(value) ? value.join(", ") : value);
          headers.set("x-stuvin-client-ip", proxyIp);
          headers.set("x-stuvin-proxy-secret", proxySecret);
          const request = new NextRequest(
            `http://localhost:4000${incoming.url}`,
            {
              method: incoming.method ?? "GET",
              headers,
              ...(body ? { body } : {}),
            },
          );
          const response =
            incoming.url === "/api/auth/reset-password"
              ? await POST(request)
              : incoming.url === "/api/auth/forgot-password"
                ? await forgotPassword(request)
                : await auth.handler(request);
          outgoing.statusCode = response.status;
          response.headers.forEach((value, key) => {
            if (key !== "set-cookie") outgoing.setHeader(key, value);
          });
          outgoing.setHeader("set-cookie", response.headers.getSetCookie());
          outgoing.end(await response.text());
        } catch {
          outgoing.statusCode = 500;
          outgoing.end("{}");
        }
      });
      await new Promise<void>((resolve) =>
        server!.listen(0, "127.0.0.1", resolve),
      );
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("No reset test listener");
      base = `http://127.0.0.1:${address.port}`;
    }
    beforeAll(() => {
      setupPromise = setup();
      return setupPromise;
    });
    beforeEach(async () => {
      delivery.wire.length = 0;
      delivery.setMode("drop");
      await db.authRateLimit.deleteMany({
        where: {
          key: { in: [`${subjectRateKey}:hour`, `${subjectRateKey}:cooldown`] },
        },
      });
      await dropFaults();
      const challenges = await db.verification.findMany({
        where: { value: { in: [userId, otherId] } },
        select: { identifier: true },
      });
      for (const row of challenges)
        if (row.identifier.startsWith("2fa-"))
          ownedChallenges.add(row.identifier);
      await db.session.deleteMany({
        where: { userId: { in: [userId, otherId] } },
      });
      await db.adminSession.deleteMany({
        where: { userId: { in: [userId, otherId] } },
      });
      await db.verification.deleteMany({
        where: {
          OR: [
            { identifier: { contains: suffix } },
            { value: { in: [userId, otherId] } },
            {
              identifier: {
                in: [...ownedChallenges].flatMap((id) => [
                  id,
                  `2fa-attempts-${id}`,
                ]),
              },
            },
          ],
        },
      });
      await db.user.update({
        where: { id: userId },
        data: {
          disabledAt: null,
          studioTwoFactorEnabled: false,
          twoFactorEnabled: false,
          isSuperAdmin: true,
        },
      });
      await db.studioTwoFactor.deleteMany({ where: { userId } });
      await db.account.deleteMany({
        where: { userId, providerId: "credential" },
      });
      await db.account.create({
        data: {
          id: credentialId,
          userId,
          accountId: userId,
          providerId: "credential",
          password: originalHash,
        },
      });
      token = `rst_${randomBytes(24).toString("hex")}`;
      await db.verification.create({
        data: {
          identifier: `reset_pwd_${email}`,
          value: passwordResetTokenDigest(userId, email, token),
          expiresAt: new Date(Date.now() + 3600000),
        },
      });
      sessionId = (
        await db.session.create({
          data: {
            userId,
            token: randomUUID(),
            expiresAt: new Date(Date.now() + 3600000),
          },
        })
      ).id;
      await db.session.create({
        data: {
          userId: otherId,
          token: randomUUID(),
          expiresAt: new Date(Date.now() + 3600000),
        },
      });
      adminSessionId = (
        await db.adminSession.create({
          data: {
            userId,
            pendingTwoFactor: false,
            twoFactorVerified: true,
            expiresAt: new Date(Date.now() + 3600000),
          },
        })
      ).id;
      await db.adminSession.create({
        data: {
          userId: otherId,
          pendingTwoFactor: false,
          twoFactorVerified: true,
          expiresAt: new Date(Date.now() + 3600000),
        },
      });
    });
    afterAll(async () => {
      await setupPromise?.catch(() => {});
      if (server) {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
      await dropFaults();
      const challenges = await db.verification.findMany({
        where: { value: { in: [userId, otherId] } },
        select: { identifier: true },
      });
      await db.verification.deleteMany({
        where: {
          OR: [
            { identifier: { contains: suffix } },
            { value: { in: [userId, otherId] } },
            {
              identifier: {
                in: [
                  ...ownedChallenges,
                  ...challenges.map((row) => row.identifier),
                ].flatMap((id) => [id, `2fa-attempts-${id}`]),
              },
            },
          ],
        },
      });
      await db.user.deleteMany({ where: { id: { in: [userId, otherId] } } });
      await db.authRateLimit.deleteMany({
        where: {
          key: {
            in: [
              sourceRateKey,
              `${subjectRateKey}:hour`,
              `${subjectRateKey}:cooldown`,
            ],
          },
        },
      });
      await delivery.cleanup();
      vi.unstubAllEnvs();
      await owner.$disconnect();
    });

    async function request(
      path: string,
      body?: unknown,
      cookie = "",
      extra: Record<string, string> = {},
    ) {
      const response = await fetch(`${base}${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:4000",
          ...(cookie ? { cookie } : {}),
          ...extra,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const jar = new Map(
        cookie
          .split(";")
          .map((pair) => pair.trim())
          .filter(Boolean)
          .map((pair) => [
            pair.slice(0, pair.indexOf("=")),
            pair.slice(pair.indexOf("=") + 1),
          ]),
      );
      for (const part of response.headers.getSetCookie()) {
        const item = part.split(";")[0]!,
          at = item.indexOf("="),
          key = item.slice(0, at);
        if (key.endsWith(".two_factor") && !/max-age=0/i.test(part)) {
          const value = decodeURIComponent(item.slice(at + 1));
          const identifier = value.slice(0, value.lastIndexOf("."));
          if (/^2fa-[A-Za-z0-9_-]+$/.test(identifier))
            ownedChallenges.add(identifier);
        }
        if (/max-age=0/i.test(part)) jar.delete(key);
        else jar.set(key, item.slice(at + 1));
      }
      return {
        response,
        status: response.status,
        data: (await response.json()) as unknown,
        cookies: [...jar].map(([key, value]) => `${key}=${value}`).join("; "),
      };
    }
    const reset = (
      overrides: Record<string, unknown> = {},
      headers: Record<string, string> = {},
    ) =>
      request(
        "/api/auth/reset-password",
        { email, token, newPassword, ...overrides },
        "",
        headers,
      );
    const login = (password = oldPassword) =>
      request("/api/auth/sign-in/email", { email, password });
    async function unchanged() {
      expect(
        (await db.account.findUniqueOrThrow({ where: { id: credentialId } }))
          .password,
      ).toBe(originalHash);
      expect(
        await db.verification.count({
          where: {
            identifier: `reset_pwd_${email}`,
            value: passwordResetTokenDigest(userId, email, token),
          },
        }),
      ).toBe(1);
      expect(await db.session.count({ where: { id: sessionId } })).toBe(1);
      expect(
        await db.adminSession.count({ where: { id: adminSessionId } }),
      ).toBe(1);
    }
    function otp(uri: string, offset = 0) {
      const secret = new URL(uri).searchParams.get("secret")!,
        alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
      const bits = [...secret]
        .map((char) => alphabet.indexOf(char).toString(2).padStart(5, "0"))
        .join("");
      const key = Buffer.from(
          (bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)),
        ),
        counter = Buffer.alloc(8);
      counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + offset));
      const digest = createHmac("sha1", key).update(counter).digest(),
        position = digest[digest.length - 1]! & 15;
      return String(
        (digest.readUInt32BE(position) & 0x7fffffff) % 1000000,
      ).padStart(6, "0");
    }
    async function enroll() {
      const signedIn = await login();
      expect(signedIn.status).toBe(200);
      const enabled = await request(
        "/api/auth/two-factor/enable",
        { password: oldPassword },
        signedIn.cookies,
      );
      expect(enabled.status).toBe(200);
      const values = enabled.data as { totpURI: string; backupCodes: string[] };
      expect(values.totpURI).toMatch(/^otpauth:/);
      const verified = await request(
        "/api/auth/two-factor/verify-totp",
        { code: otp(values.totpURI, -1) },
        enabled.cookies,
      );
      expect(verified.status).toBe(200);
      await request("/api/auth/sign-out", {}, verified.cookies);
      return values;
    }

    it("returns the same public receipt without credentials for known and unknown accounts even when email transport fails", async () => {
      const known = await request("/api/auth/forgot-password", { email });
      const missing = await request("/api/auth/forgot-password", {
        email: `missing-${suffix}@example.invalid`,
      });
      expect(known.status).toBe(200);
      expect(missing.status).toBe(known.status);
      expect(known.data).toEqual(missing.data);
      expect(known.response.headers.get("cache-control")).toBe(
        "private, no-store",
      );
      expect(missing.response.headers.get("cache-control")).toBe(
        "private, no-store",
      );
      expect(known.data).not.toHaveProperty("resetUrl");
      expect(known.data).not.toHaveProperty("token");
      expect(known.data).not.toHaveProperty("email");
      expect(JSON.stringify(known.data)).not.toContain("rst_");
      expect(delivery.wire).toHaveLength(1);
      expect(delivery.wire[0]!.committed).toBe(true);
      expect(
        await db.emailDispatch.findFirstOrThrow({ where: { userId } }),
      ).toMatchObject({ state: "UNKNOWN", deliveredAt: null });
      expect(
        await db.verification.count({
          where: { identifier: `reset_pwd_${email}` },
        }),
      ).toBe(1);
    });
    it("keeps the email template expiry consistent with the real one-hour reset token without returning it", async () => {
      expect(
        (
          await request("/api/auth/forgot-password", {
            email: ` ${email.toUpperCase()} `,
          })
        ).status,
      ).toBe(200);
      const saved = await db.verification.findFirstOrThrow({
        where: { identifier: `reset_pwd_${email}` },
      });
      expect(saved.value).toMatch(/^rst_sha256_v1_[a-f0-9]{64}$/);
      expect(saved.expiresAt.getTime() - Date.now()).toBeGreaterThan(3590_000);
      expect(saved.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(
        3600_000,
      );
      expect(delivery.wire).toHaveLength(1);
      expect(delivery.wire[0]!.body.html).toContain("1 giờ");
      const rawToken =
        delivery.wire[0]!.body.html!.match(/rst_[a-f0-9]{48}/)![0];
      expect(saved.value).toBe(
        passwordResetTokenDigest(userId, email, rawToken),
      );
    });
    it("changes only credential password, consumes every reset link and revokes real sessions", async () => {
      const oauth = await db.account.findUniqueOrThrow({
          where: { id: oauthId },
        }),
        signedIn = await login();
      expect(signedIn.status).toBe(200);
      expect(
        (await request("/api/auth/get-session", undefined, signedIn.cookies))
          .data,
      ).toMatchObject({ user: { id: userId } });
      await db.verification.create({
        data: {
          identifier: `reset_pwd_${email}`,
          value: passwordResetTokenDigest(
            userId,
            email,
            `rst_${randomBytes(24).toString("hex")}`,
          ),
          expiresAt: new Date(Date.now() + 3600000),
        },
      });
      const result = await reset();
      expect(result.status).toBe(200);
      expect(result.data).toMatchObject({ success: true });
      expect(result.response.headers.get("cache-control")).toBe(
        "private, no-store",
      );
      expect(result.response.headers.get("referrer-policy")).toBe(
        "no-referrer",
      );
      expect(JSON.stringify(result.data)).not.toContain(token);
      expect(
        await db.account.findUniqueOrThrow({ where: { id: oauthId } }),
      ).toEqual(oauth);
      const credential = await db.account.findUniqueOrThrow({
        where: { id: credentialId },
      });
      expect(await verifyPassword(newPassword, credential.password!)).toBe(
        true,
      );
      expect(await verifyPassword(oldPassword, credential.password!)).toBe(
        false,
      );
      expect(
        await db.verification.count({
          where: { identifier: `reset_pwd_${email}` },
        }),
      ).toBe(0);
      expect(await db.session.count({ where: { userId } })).toBe(0);
      expect(await db.session.count({ where: { userId: otherId } })).toBe(1);
      expect(await db.adminSession.count({ where: { userId } })).toBe(0);
      expect(await db.adminSession.count({ where: { userId: otherId } })).toBe(
        1,
      );
      expect(
        (await request("/api/auth/get-session", undefined, signedIn.cookies))
          .data,
      ).toBeNull();
      expect((await login()).status).toBe(401);
      expect((await login(newPassword)).status).toBe(200);
    });
    it("allows exactly one of twelve concurrent requests to consume the token", async () => {
      const results = await Promise.all(
        Array.from({ length: 12 }, () => reset()),
      );
      expect(results.map((row) => row.status).sort()).toEqual([
        200,
        ...Array(11).fill(400),
      ]);
      expect(
        await db.verification.count({
          where: { identifier: `reset_pwd_${email}` },
        }),
      ).toBe(0);
      expect(await db.session.count({ where: { userId } })).toBe(0);
      expect(
        await verifyPassword(
          newPassword,
          (await db.account.findUniqueOrThrow({ where: { id: credentialId } }))
            .password!,
        ),
      ).toBe(true);
    });
    it("creates a credential account for an OAuth-only identity without overwriting OAuth secrets", async () => {
      await db.account.delete({ where: { id: credentialId } });
      const oauth = await db.account.findUniqueOrThrow({
        where: { id: oauthId },
      });
      expect((await reset()).status).toBe(200);
      expect(
        await db.account.findUniqueOrThrow({ where: { id: oauthId } }),
      ).toEqual(oauth);
      expect(
        await db.account.count({ where: { userId, providerId: "credential" } }),
      ).toBe(1);
      expect((await login(newPassword)).status).toBe(200);
    });
    it("refuses ambiguous duplicate credential accounts without picking one", async () => {
      await db.account.create({
        data: {
          userId,
          providerId: "credential",
          accountId: `duplicate-${suffix}`,
          password: originalHash,
        },
      });
      expect((await reset()).status).toBe(409);
      await unchanged();
      expect((await login()).status).toBe(401);
    });
    it("does not authenticate disabled identities or consume their reset token", async () => {
      await db.user.update({
        where: { id: userId },
        data: { disabledAt: new Date() },
      });
      expect((await reset()).status).toBe(400);
      expect((await login()).status).toBe(401);
      await unchanged();
    });
    it.each([
      { token: `rst_${"0".repeat(48)}` },
      { email: `${otherId}@example.invalid` },
      { email: "missing@example.invalid" },
      { token: "rst_short" },
      { newPassword: "short" },
      { newPassword: "a".repeat(73) },
      { newPassword: "ộ".repeat(25) },
      { userId: otherId },
      { organizationId: "fabricated" },
    ])("rejects invalid or cross-subject request %j", async (change) => {
      expect((await reset(change)).status).toBe(400);
      await unchanged();
    });
    it("rejects an expired token and does not delete an active session", async () => {
      await db.verification.updateMany({
        where: { identifier: `reset_pwd_${email}` },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      expect((await reset()).status).toBe(400);
      await unchanged();
    });
    it("does not reuse a token after a committed reset", async () => {
      expect((await reset()).status).toBe(200);
      expect(
        (await reset({ newPassword: `${newPassword}-again` })).status,
      ).toBe(400);
      expect((await login(newPassword)).status).toBe(200);
    });
    it.each(["https://untrusted.example.invalid", "null"])(
      "rejects cross-origin %s before mutation",
      async (origin) => {
        expect((await reset({}, { origin })).status).toBe(403);
        await unchanged();
      },
    );
    it("rejects malformed JSON and oversized requests without exposing internals", async () => {
      const malformed = await fetch(`${base}/api/auth/reset-password`, {
        method: "POST",
        headers: { origin: "http://localhost:4000" },
        body: "{",
      });
      expect(malformed.status).toBe(400);
      const oversized = await request("/api/auth/reset-password", {
        email,
        token,
        newPassword: "a".repeat(9000),
      });
      expect(oversized.status).toBe(413);
      await unchanged();
    });
    it("revokes trusted devices and pending challenges while preserving enrolled two-factor credentials", async () => {
      const values = await enroll(),
        challenge = await login();
      expect(challenge.data).toMatchObject({ twoFactorRedirect: true });
      const verified = await request(
        "/api/auth/two-factor/verify-totp",
        { code: otp(values.totpURI), trustDevice: true },
        challenge.cookies,
      );
      expect(verified.status).toBe(200);
      const pending = await login();
      expect(pending.data).toMatchObject({ twoFactorRedirect: true });
      expect(
        await db.verification.count({
          where: { value: userId, identifier: { startsWith: "trust-device-" } },
        }),
      ).toBeGreaterThan(0);
      const factor = await db.studioTwoFactor.findUniqueOrThrow({
        where: { userId },
      });
      expect((await reset()).status).toBe(200);
      expect(
        await db.studioTwoFactor.findUniqueOrThrow({ where: { userId } }),
      ).toEqual(factor);
      expect(
        (await db.user.findUniqueOrThrow({ where: { id: userId } }))
          .studioTwoFactorEnabled,
      ).toBe(true);
      expect(
        await db.verification.count({
          where: {
            value: userId,
            OR: [
              { identifier: { startsWith: "2fa-" } },
              { identifier: { startsWith: "trust-device-" } },
            ],
          },
        }),
      ).toBe(0);
      expect(
        (
          await request(
            "/api/auth/two-factor/verify-backup-code",
            { code: values.backupCodes[0] },
            pending.cookies,
          )
        ).status,
      ).toBe(401);
      const next = await request(
        "/api/auth/sign-in/email",
        { email, password: newPassword },
        verified.cookies,
      );
      expect(next.data).toMatchObject({ twoFactorRedirect: true });
      expect(
        (await request("/api/auth/get-session", undefined, next.cookies)).data,
      ).toBeNull();
    });
    it.each([
      ["accounts", "UPDATE"],
      ["accounts", "INSERT"],
      ["sessions", "DELETE"],
      ["admin_sessions", "DELETE"],
      ["verifications", "DELETE"],
    ] as const)(
      "rolls back every change when %s %s fails",
      async (table, operation) => {
        if (operation === "INSERT")
          await db.account.delete({ where: { id: credentialId } });
        const check =
          table === "verifications"
            ? `OLD.identifier='reset_pwd_${email}'`
            : `${operation === "DELETE" ? "OLD" : "NEW"}."userId"='${userId}'`;
        await owner.$executeRawUnsafe(
          `CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF ${check} THEN RAISE EXCEPTION 'STUVIN reset atomicity fault'; END IF; RETURN ${operation === "DELETE" ? "OLD" : "NEW"}; END $$`,
        );
        await owner.$executeRawUnsafe(
          `CREATE TRIGGER ${fault} BEFORE ${operation} ON ${table} FOR EACH ROW EXECUTE FUNCTION ${fault}()`,
        );
        const result = await reset();
        expect(result.status).toBe(500);
        expect(result.data).toEqual({
          error: "Không thể đặt lại mật khẩu. Vui lòng thử lại.",
          code: "RESET_FAILED",
        });
        await dropFaults();
        if (operation === "INSERT")
          expect(
            await db.account.count({
              where: { userId, providerId: "credential" },
            }),
          ).toBe(0);
        else await unchanged();
        expect(
          await db.verification.count({
            where: {
              identifier: `reset_pwd_${email}`,
              value: passwordResetTokenDigest(userId, email, token),
            },
          }),
        ).toBe(1);
        expect(await db.session.count({ where: { id: sessionId } })).toBe(1);
      },
    );

    it("revokes both full and pending Admin sessions without changing the Admin two-factor requirement", async () => {
      await db.user.update({
        where: { id: userId },
        data: { twoFactorEnabled: true },
      });
      const partial = await createAdminCredentialSession({
        email,
        password: oldPassword,
      });
      expect(partial.requiresTwoFactor).toBe(true);
      expect(
        await db.adminSession.findUniqueOrThrow({
          where: { id: partial.sessionId },
        }),
      ).toMatchObject({ pendingTwoFactor: true, twoFactorVerified: false });
      expect(await db.adminSession.count({ where: { userId } })).toBe(2);
      expect((await reset()).status).toBe(200);
      expect(await db.adminSession.count({ where: { userId } })).toBe(0);
      expect(await db.adminSession.count({ where: { userId: otherId } })).toBe(
        1,
      );
      expect(
        (await db.user.findUniqueOrThrow({ where: { id: userId } }))
          .twoFactorEnabled,
      ).toBe(true);
    });
    it("serializes concurrent Admin login and keeps the configured maximum of three sessions", async () => {
      const results = await Promise.all(
        Array.from({ length: 8 }, () =>
          createAdminCredentialSession({ email, password: oldPassword }),
        ),
      );
      expect(results).toHaveLength(8);
      expect(results.every((result) => !result.requiresTwoFactor)).toBe(true);
      expect(await db.adminSession.count({ where: { userId } })).toBe(3);
      expect(await db.adminSession.count({ where: { userId: otherId } })).toBe(
        1,
      );
    });
    it("does not create an Admin session for a non-admin or disabled user with the correct password", async () => {
      await db.user.update({
        where: { id: userId },
        data: { isSuperAdmin: false },
      });
      await expect(
        createAdminCredentialSession({ email, password: oldPassword }),
      ).rejects.toBeInstanceOf(CredentialLoginError);
      await db.user.update({
        where: { id: userId },
        data: { isSuperAdmin: true, disabledAt: new Date() },
      });
      await expect(
        createAdminCredentialSession({ email, password: oldPassword }),
      ).rejects.toBeInstanceOf(CredentialLoginError);
      expect(await db.adminSession.count({ where: { userId } })).toBe(1);
    });
    it("rejects an Admin login with an old password when queued behind reset on the same user lock", async () => {
      let ready!: () => void, release!: () => void;
      const locked = new Promise<void>((resolve) => {
          ready = resolve;
        }),
        unlocked = new Promise<void>((resolve) => {
          release = resolve;
        });
      const holder = owner.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM users WHERE id=${userId} FOR UPDATE`;
          ready();
          await unlocked;
        },
        { timeout: 5000 },
      );
      await Promise.race([locked, holder]);
      const resetting = reset();
      let attempt: Promise<unknown> | undefined;
      try {
        await waitForLock("users");
        attempt = createAdminCredentialSession({
          email,
          password: oldPassword,
        }).then(
          (value) => value,
          (error) => error,
        );
        await waitForLock("users", "stuvin_platform_admin");
      } finally {
        release();
        await holder;
      }
      expect((await resetting).status).toBe(200);
      expect(await attempt).toBeInstanceOf(CredentialLoginError);
      expect(await db.adminSession.count({ where: { userId } })).toBe(0);
      const valid = await createAdminCredentialSession({
        email,
        password: newPassword,
      });
      expect(
        await db.adminSession.count({ where: { id: valid.sessionId, userId } }),
      ).toBe(1);
    });

    async function waitForLock(fragment: string, role = "stuvin_app") {
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline) {
        const [row] = await owner.$queryRaw<
          { count: bigint }[]
        >`SELECT count(*)::bigint AS count FROM pg_stat_activity WHERE datname=current_database() AND usename=${role} AND wait_event_type='Lock' AND query ILIKE ${`%${fragment}%`}`;
        if (Number(row!.count) > 0) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      throw new Error("Expected PostgreSQL lock wait was not observed");
    }
    async function proveStaleSessionIsRejected(
      startRequest: () => ReturnType<typeof login>,
    ) {
      await owner.$executeRawUnsafe(
        `CREATE FUNCTION ${hold}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."userId"='${userId}' THEN PERFORM pg_advisory_xact_lock(193712,${lockKey}); END IF; RETURN NEW; END $$`,
      );
      await owner.$executeRawUnsafe(
        `CREATE TRIGGER ${hold} BEFORE INSERT ON sessions FOR EACH ROW EXECUTE FUNCTION ${hold}()`,
      );
      let ready!: () => void, release!: () => void;
      const locked = new Promise<void>((resolve) => {
          ready = resolve;
        }),
        unlocked = new Promise<void>((resolve) => {
          release = resolve;
        });
      const holder = owner.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(193712,${lockKey}::integer)`;
          ready();
          await unlocked;
        },
        { timeout: 5000 },
      );
      await Promise.race([locked, holder]);
      const signingIn = startRequest();
      try {
        await waitForLock("sessions");
        expect((await reset()).status).toBe(200);
      } finally {
        release();
        await holder;
      }
      const stale = await signingIn;
      expect(stale.status).toBe(401);
      expect(stale.data).toMatchObject({ code: "CREDENTIALS_CHANGED" });
      expect(await db.session.count({ where: { userId } })).toBe(0);
      expect(
        await db.verification.count({
          where: { value: userId, identifier: { startsWith: "2fa-" } },
        }),
      ).toBe(0);
      await dropFaults();
    }
    it.each([false, true])(
      "rejects an old-password login released after the reset commits, with two-factor %s",
      async (twoFactor) => {
        if (twoFactor) await enroll();
        await proveStaleSessionIsRejected(() => login());
        expect((await login(newPassword)).status).toBe(200);
      },
    );
    it.each(["totp", "backup"] as const)(
      "rejects an in-flight %s session issued after the reset commits",
      async (method) => {
        const values = await enroll(),
          challenge = await login();
        expect(challenge.data).toMatchObject({ twoFactorRedirect: true });
        await proveStaleSessionIsRejected(() =>
          request(
            `/api/auth/two-factor/verify-${method === "totp" ? "totp" : "backup-code"}`,
            {
              code:
                method === "totp" ? otp(values.totpURI) : values.backupCodes[0],
            },
            challenge.cookies,
          ),
        );
        expect((await login(newPassword)).data).toMatchObject({
          twoFactorRedirect: true,
        });
        expect(
          (await db.user.findUniqueOrThrow({ where: { id: userId } }))
            .studioTwoFactorEnabled,
        ).toBe(true);
      },
    );
    it("rechecks token expiry after waiting for a real session row lock and rolls back the password", async () => {
      const expiresAt = new Date(Date.now() + 1800);
      await db.verification.updateMany({
        where: { identifier: `reset_pwd_${email}` },
        data: { expiresAt },
      });
      let ready!: () => void, release!: () => void;
      const locked = new Promise<void>((resolve) => {
          ready = resolve;
        }),
        unlocked = new Promise<void>((resolve) => {
          release = resolve;
        });
      const holder = owner.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM sessions WHERE id=${sessionId} FOR UPDATE`;
          ready();
          await unlocked;
        },
        { timeout: 5000 },
      );
      await Promise.race([locked, holder]);
      const resetting = reset();
      try {
        await waitForLock("sessions");
        await new Promise((resolve) =>
          setTimeout(
            resolve,
            Math.max(0, expiresAt.getTime() - Date.now() + 25),
          ),
        );
      } finally {
        release();
        await holder;
      }
      expect((await resetting).status).toBe(400);
      await unchanged();
    });
  },
);
