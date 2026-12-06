import { createHmac, randomUUID } from "node:crypto";
import { beforeAll, afterAll, describe, expect } from "vitest";
import { prisma, platformPrisma as db } from "@stuvin/db";
import { auth, hashPassword } from "../src/auth";
import { betterAuth } from "better-auth";
import { drainedTest } from "./helpers/drained-test.ts";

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

// Real password hashing, Better Auth HTTP handler, cookies, encrypted credentials and PostgreSQL app role.
describe.skipIf(!enabled)(
  "STUVIN studio two-factor authentication through real PostgreSQL",
  () => {
    const { it, drain, track } = drainedTest();
    const suffix = randomUUID().replaceAll("-", "");
    const users: string[] = [];
    const challenges = new Set<string>();
    const password = `STUVIN-${suffix}`;
    let passwordHash = "";
    beforeAll(() =>
      track(
        (async () => {
          expect(await prisma.$queryRaw`SELECT current_user`).toEqual([
            { current_user: "stuvin_app" },
          ]);
          passwordHash = await hashPassword(password);
        })(),
      ),
    );
    afterAll(async () => {
      await drain();
      await db.verification.deleteMany({
        where: {
          OR: [
            { value: { in: users } },
            {
              identifier: {
                in: [...challenges].flatMap((identifier) => [
                  identifier,
                  `2fa-attempts-${identifier}`,
                ]),
              },
            },
          ],
        },
      });
      await db.user.deleteMany({ where: { id: { in: users } } });
    });
    class Browser {
      constructor(
        private handler = auth.handler,
        private ip?: string,
      ) {}
      cookies = new Map<string, string>();
      headers(origin = "http://localhost:4000") {
        return new Headers({
          "content-type": "application/json",
          origin,
          ...(this.ip ? { "x-forwarded-for": this.ip } : {}),
          cookie: [...this.cookies]
            .map(([key, value]) => `${key}=${value}`)
            .join("; "),
        });
      }
      async request(path: string, body?: unknown, origin?: string) {
        const response = await this.handler(
          new Request(`http://localhost:4000/api/auth${path}`, {
            method: body === undefined ? "GET" : "POST",
            headers: this.headers(origin),
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          }),
        );
        for (const cookie of response.headers.getSetCookie()) {
          const [pair] = cookie.split(";"),
            index = pair!.indexOf("=");
          const key = pair!.slice(0, index),
            value = pair!.slice(index + 1);
          if (key.endsWith(".two_factor") && value)
            challenges.add(decodeURIComponent(value).split(".")[0]!);
          if (value) this.cookies.set(key, value);
          else this.cookies.delete(key);
        }
        return response;
      }
      async session() {
        return (await this.request("/get-session")).json();
      }
    }
    async function fixture() {
      const id = `studio_2fa_${users.length}_${suffix}`;
      users.push(id);
      const email = `${id}@example.invalid`;
      await db.user.create({
        data: {
          id,
          name: "STUVIN factor gate",
          email,
          emailVerified: true,
          accounts: {
            create: {
              accountId: id,
              providerId: "credential",
              password: passwordHash,
            },
          },
        },
      });
      const browser = new Browser();
      const signedIn = await browser.request("/sign-in/email", {
        email,
        password,
      });
      expect(signedIn.status).toBe(200);
      expect(await browser.session()).toMatchObject({ user: { id } });
      return { id, email, browser };
    }
    // Independent RFC 4226/6238 implementation, decoding the URI's Base32 secret.
    function otp(uri: string, offset = 0) {
      const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
      const encoded = new URL(uri).searchParams.get("secret")!;
      const bits = [...encoded]
        .map((char) => alphabet.indexOf(char).toString(2).padStart(5, "0"))
        .join("");
      const bytes = Buffer.from(
        (bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)),
      );
      const counter = Buffer.alloc(8);
      counter.writeBigUInt64BE(
        BigInt(Math.floor(Date.now() / 30_000) + offset),
      );
      const hash = createHmac("sha1", bytes).update(counter).digest(),
        index = hash[hash.length - 1]! & 15;
      return String(
        (hash.readUInt32BE(index) & 0x7fffffff) % 1_000_000,
      ).padStart(6, "0");
    }
    async function enrollment() {
      const account = await fixture();
      const response = await account.browser.request("/two-factor/enable", {
        password,
      });
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        totpURI: string;
        backupCodes: string[];
      };
      return { ...account, ...body };
    }
    async function enrolled() {
      const account = await enrollment();
      expect(
        (
          await account.browser.request("/two-factor/verify-totp", {
            code: otp(account.totpURI, -1),
          })
        ).status,
      ).toBe(200);
      return account;
    }
    async function challenge(email: string) {
      const browser = new Browser();
      const response = await browser.request("/sign-in/email", {
        email,
        password,
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        twoFactorRedirect: true,
        twoFactorMethods: ["totp"],
      });
      expect(await browser.session()).toBeNull();
      return browser;
    }

    it("requires the current password and rejects cross-origin enrollment", async () => {
      const { browser, id } = await fixture();
      expect((await browser.request("/two-factor/enable", {})).status).toBe(
        400,
      );
      expect(
        (await browser.request("/two-factor/enable", { password: "wrong" }))
          .status,
      ).toBe(400);
      expect(
        (
          await browser.request(
            "/two-factor/enable",
            { password },
            "https://attacker.invalid",
          )
        ).status,
      ).toBe(403);
      expect(await db.studioTwoFactor.count({ where: { userId: id } })).toBe(0);
    });
    it("encrypts pending secrets and backup codes without enabling the factor prematurely", async () => {
      const { id, browser, totpURI, backupCodes } = await enrollment();
      const factor = await db.studioTwoFactor.findUniqueOrThrow({
        where: { userId: id },
      });
      expect(factor.verified).toBe(false);
      expect(backupCodes).toHaveLength(10);
      expect(factor.backupCodes).not.toContain(backupCodes[0]);
      expect(factor.secret).not.toContain(
        new URL(totpURI).searchParams.get("secret"),
      );
      expect(
        (await db.user.findUniqueOrThrow({ where: { id } }))
          .studioTwoFactorEnabled,
      ).toBe(false);
      expect(
        (
          await browser.request("/two-factor/verify-backup-code", {
            code: backupCodes[0],
          })
        ).status,
      ).toBe(400);
    });
    it("rejects incorrect and expired enrollment codes without claiming protection", async () => {
      const { id, browser, totpURI } = await enrollment();
      const invalid = ["000000", "000001", "000002", "000003"].find(
        (code) => ![-1, 0, 1].some((offset) => otp(totpURI, offset) === code),
      )!;
      expect(
        (await browser.request("/two-factor/verify-totp", { code: invalid }))
          .status,
      ).toBe(401);
      await db.studioTwoFactor.update({
        where: { userId: id },
        data: { createdAt: new Date(Date.now() - 16 * 60_000) },
      });
      const expired = await browser.request("/two-factor/verify-totp", {
        code: otp(totpURI),
      });
      expect(expired.status).toBe(400);
      expect(await expired.json()).toMatchObject({
        code: "TWO_FACTOR_ENROLLMENT_EXPIRED",
      });
      expect(
        (await db.user.findUniqueOrThrow({ where: { id } }))
          .studioTwoFactorEnabled,
      ).toBe(false);
    });
    it("activates only after a real OTP, rotates cookies, revokes older sessions, and keeps admin 2FA independent", async () => {
      const { id, browser, totpURI } = await enrollment();
      const old = new Browser();
      old.cookies = new Map(browser.cookies);
      const other = new Browser();
      const email = (await db.user.findUniqueOrThrow({ where: { id } })).email;
      expect(
        (await other.request("/sign-in/email", { email, password })).status,
      ).toBe(200);
      await db.user.update({ where: { id }, data: { twoFactorEnabled: true } });
      expect(
        (
          await browser.request("/two-factor/verify-totp", {
            code: otp(totpURI, -1),
          })
        ).status,
      ).toBe(200);
      expect(await browser.session()).toMatchObject({
        user: { id, twoFactorEnabled: true },
      });
      expect(await old.session()).toBeNull();
      expect(await other.session()).toBeNull();
      expect(await db.user.findUniqueOrThrow({ where: { id } })).toMatchObject({
        studioTwoFactorEnabled: true,
        twoFactorEnabled: true,
      });
      expect(
        (await browser.request("/two-factor/enable", { password })).status,
      ).toBe(400);
    });
    it("withholds authenticated sessions until OTP succeeds and rejects reuse across new challenges", async () => {
      const account = await enrolled();
      const login = await challenge(account.email);
      const code = otp(account.totpURI);
      expect(
        (await login.request("/two-factor/verify-totp", { code })).status,
      ).toBe(200);
      expect(await login.session()).toMatchObject({ user: { id: account.id } });
      const consumed = await db.studioTwoFactor.findUniqueOrThrow({
        where: { userId: account.id },
      });
      const again = await challenge(account.email);
      // Replay the identical submitted value even when the real clock crosses a 30-second boundary.
      const replay = await again.request("/two-factor/verify-totp", { code });
      expect(replay.status).toBe(401);
      expect(await replay.json()).toMatchObject({
        code: "TWO_FACTOR_CODE_REUSED",
      });
      expect(await again.session()).toBeNull();
      expect(
        (
          await db.studioTwoFactor.findUniqueOrThrow({
            where: { userId: account.id },
          })
        ).lastUsedStep,
      ).toBe(consumed.lastUsedStep);
    });
    it("rejects an expired sign-in challenge", async () => {
      const started = performance.now();
      const marks: Record<string, number> = {};
      const mark = (name: string) => {
        marks[name] = Math.round(performance.now() - started);
      };
      try {
        const account = await enrolled();
        mark("enrolled");
        const login = await challenge(account.email);
        mark("challenge");
        await db.verification.updateMany({
          where: { value: account.id, identifier: { startsWith: "2fa-" } },
          data: { expiresAt: new Date(Date.now() - 1_000) },
        });
        mark("expired-in-database");
        expect(
          (
            await login.request("/two-factor/verify-totp", {
              code: otp(account.totpURI),
            })
          ).status,
        ).toBe(401);
        mark("rejected");
        expect(await login.session()).toBeNull();
        mark("session-checked");
      } finally {
        if (process.env.STUVIN_TEST_TRACE_AUTH_TIMING === "true")
          console.info("STUVIN expired-challenge timing", marks);
      }
    });
    it("consumes a backup code once even across concurrent challenges", async () => {
      const account = await enrolled();
      const [left, right] = await Promise.all([
        challenge(account.email),
        challenge(account.email),
      ]);
      const responses = await Promise.all([
        left.request("/two-factor/verify-backup-code", {
          code: account.backupCodes[0],
        }),
        right.request("/two-factor/verify-backup-code", {
          code: account.backupCodes[0],
        }),
      ]);
      expect(
        responses.filter((response) => response.status === 200),
      ).toHaveLength(1);
      expect(
        responses.filter((response) => response.status !== 200),
      ).toHaveLength(1);
      const reuse = await challenge(account.email);
      expect(
        (
          await reuse.request("/two-factor/verify-backup-code", {
            code: account.backupCodes[0],
          })
        ).status,
      ).toBe(401);
      expect(await reuse.session()).toBeNull();
    });
    it("persists an account lockout across newly issued challenges", async () => {
      const account = await enrolled();
      const invalid = ["000000", "000001", "000002", "000003"].find(
        (code) =>
          ![-1, 0, 1].some((offset) => otp(account.totpURI, offset) === code),
      )!;
      for (let challengeIndex = 0; challengeIndex < 2; challengeIndex++) {
        const login = await challenge(account.email);
        for (let attempt = 0; attempt < 5; attempt++)
          expect(
            (await login.request("/two-factor/verify-totp", { code: invalid }))
              .status,
          ).toBe(401);
      }
      const locked = await challenge(account.email);
      expect(
        (
          await locked.request("/two-factor/verify-totp", {
            code: otp(account.totpURI),
          })
        ).status,
      ).toBe(429);
      expect(
        (
          await db.studioTwoFactor.findUniqueOrThrow({
            where: { userId: account.id },
          })
        ).lockedUntil!.getTime(),
      ).toBeGreaterThan(Date.now());
      expect(await locked.session()).toBeNull();
    });
    it("requires the current password to disable, revokes sessions, and removes only studio factors", async () => {
      const account = await enrolled(),
        old = new Browser();
      old.cookies = new Map(account.browser.cookies);
      await db.user.update({
        where: { id: account.id },
        data: { twoFactorEnabled: true },
      });
      expect(
        (await account.browser.request("/two-factor/disable", {})).status,
      ).toBe(400);
      expect(
        (
          await account.browser.request("/two-factor/disable", {
            password: "wrong",
          })
        ).status,
      ).toBe(400);
      expect(
        (await account.browser.request("/two-factor/disable", { password }))
          .status,
      ).toBe(200);
      expect(await account.browser.session()).toMatchObject({
        user: { id: account.id, twoFactorEnabled: false },
      });
      expect(await old.session()).toBeNull();
      expect(
        await db.studioTwoFactor.count({ where: { userId: account.id } }),
      ).toBe(0);
      expect(
        await db.user.findUniqueOrThrow({ where: { id: account.id } }),
      ).toMatchObject({
        studioTwoFactorEnabled: false,
        twoFactorEnabled: true,
      });
      const normal = new Browser();
      const response = await normal.request("/sign-in/email", {
        email: account.email,
        password,
      });
      expect(await response.json()).not.toHaveProperty("twoFactorRedirect");
      expect(await normal.session()).toMatchObject({
        user: { id: account.id },
      });
    });
    it("revokes previously trusted devices when a factor is disabled and enrolled again", async () => {
      const account = await enrolled(),
        login = await challenge(account.email);
      expect(
        (
          await login.request("/two-factor/verify-totp", {
            code: otp(account.totpURI),
            trustDevice: true,
          })
        ).status,
      ).toBe(200);
      const trusted = new Browser();
      for (const [name, value] of login.cookies)
        if (name.endsWith(".trust_device")) trusted.cookies.set(name, value);
      expect(trusted.cookies.size).toBe(1);
      const bypass = await trusted.request("/sign-in/email", {
        email: account.email,
        password,
      });
      expect(bypass.status).toBe(200);
      expect(await bypass.json()).not.toHaveProperty("twoFactorRedirect");
      const oldTrust = new Map(
        [...trusted.cookies].filter(([name]) => name.endsWith(".trust_device")),
      );
      expect(
        (await account.browser.request("/two-factor/disable", { password }))
          .status,
      ).toBe(200);
      const setup = await account.browser.request("/two-factor/enable", {
        password,
      });
      expect(setup.status).toBe(200);
      const { totpURI } = await setup.json();
      expect(
        (
          await account.browser.request("/two-factor/verify-totp", {
            code: otp(totpURI, -1),
          })
        ).status,
      ).toBe(200);
      const revoked = new Browser();
      revoked.cookies = oldTrust;
      const result = await revoked.request("/sign-in/email", {
        email: account.email,
        password,
      });
      expect(await result.json()).toMatchObject({ twoFactorRedirect: true });
      expect(await revoked.session()).toBeNull();
    });
    it("enforces a shared atomic request budget across separate auth instances", async () => {
      const account = await fixture();
      const path = "/get-session";
      const options = {
        ...auth.options,
        rateLimit: {
          ...auth.options.rateLimit,
          enabled: true,
          customRules: { [path]: { window: 60, max: 2 } },
        },
      };
      const first = betterAuth(options),
        second = betterAuth(options);
      // Each test gets a separate key, independent of other localhost traffic.
      const ip = `2001:db8:${suffix.slice(0, 4)}:${suffix.slice(4, 8)}::1`;
      const browsers = [
        new Browser(first.handler, ip),
        new Browser(second.handler, ip),
      ];
      for (const browser of browsers)
        browser.cookies = new Map(account.browser.cookies);
      try {
        const responses = await Promise.all(
          Array.from({ length: 4 }, (_, index) =>
            browsers[index % 2]!.request(path),
          ),
        );
        expect(
          responses.filter((response) => response.status === 200),
        ).toHaveLength(2);
        expect(
          responses.filter((response) => response.status === 429),
        ).toHaveLength(2);
        const throttled = responses.find(
          (response) => response.status === 429,
        )!;
        expect(Number(throttled.headers.get("x-retry-after"))).toBeGreaterThan(
          0,
        );
      } finally {
        // Better Auth expands and masks IPv6 addresses to /64 before constructing the key.
        const normalized = `2001:0db8:${suffix.slice(0, 4)}:${suffix.slice(4, 8)}:0000:0000:0000:0000|${path}`;
        await db.authRateLimit.deleteMany({ where: { key: normalized } });
      }
    });
  },
);
