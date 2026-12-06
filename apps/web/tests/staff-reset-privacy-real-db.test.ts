import { randomBytes, randomUUID } from "node:crypto";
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
import { auth, hashPassword } from "@stuvin/auth";
import { prisma, platformPrisma as db } from "@stuvin/db";
import { POST } from "../app/api/staff-accounts/[id]/route";
import { POST as teacherReset } from "../app/api/teachers/[id]/reset-password/route";
import { POST as accountReset } from "../app/api/customer/account/reset-password/route";
import { POST as settingsReset } from "../app/api/me/reset-password/route";
import { isolatedCustomerFixtureEnabled } from "./helpers/customer-fixture";
import { emailDeliveryFixture } from "./helpers/email-delivery-fixture";
import type { EmailDeliveryRuntime } from "../lib/email-delivery-service";
import {
  resetSubjectRateKey,
  resetSourceRateKey,
} from "../lib/password-reset-issuer";
const { runtimeHolder } = vi.hoisted(() => ({
  runtimeHolder: { current: null as EmailDeliveryRuntime | null },
}));

const { requestScope } = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  return { requestScope: new AsyncLocalStorage<Headers>() };
});
// Adapt Next request headers and select the declared loopback provider; all issuer/DB work stays real.
// Identity, permission lookup, token generation, tenant RLS and PostgreSQL remain real.
vi.mock("next/headers", () => ({
  headers: async () => requestScope.getStore() ?? new Headers(),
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

describe.skipIf(!isolatedCustomerFixtureEnabled)(
  "STUVIN staff reset receipt privacy with real auth and PostgreSQL",
  () => {
    const suffix = randomUUID().replaceAll("-", ""),
      org = `staff_reset_org_${suffix}`,
      foreign = `staff_reset_foreign_${suffix}`;
    const actor = `staff_reset_actor_${suffix}`,
      subject = `staff_reset_subject_${suffix}`,
      password = `STUVIN-${suffix}`;
    const delivery = emailDeliveryFixture("staff_reset_privacy");
    const proxySecret = randomBytes(32).toString("hex");
    const proxyIp = `fd00:${suffix.slice(0, 28).match(/.{4}/g)!.join(":")}`;
    const sourceRateKey = resetSourceRateKey(
      `ingress:${new URL(`http://[${proxyIp}]/`).hostname}`,
    );
    const subjectRateKey = resetSubjectRateKey(`${subject}@example.invalid`);
    let server: Server | undefined,
      base = "",
      ownMembership = "",
      foreignMembership = "",
      cookie = "",
      sessionId = "";
    const ownTeacher = `${subject}_teacher`, foreignTeacher = `${subject}_foreign_teacher`;
    beforeAll(async () => {
      vi.stubEnv("AUTH_TRUSTED_PROXY_SECRET", proxySecret);
      await delivery.setup();
      delivery.setMode("drop");
      runtimeHolder.current = delivery.runtime;
      expect(await prisma.$queryRaw`SELECT current_user`).toEqual([
        { current_user: "stuvin_app" },
      ]);
      await db.organization.createMany({
        data: [org, foreign].map((id) => ({
          id,
          slug: id,
          name: "STUVIN staff reset privacy gate",
        })),
      });
      await db.user.createMany({
        data: [actor, subject].map((id) => ({
          id,
          email: `${id}@example.invalid`,
          name: "STUVIN reset privacy",
          emailVerified: true,
        })),
      });
      await db.account.create({
        data: {
          userId: actor,
          accountId: actor,
          providerId: "credential",
          password: await hashPassword(password),
        },
      });
      await db.membership.create({
        data: { userId: actor, organizationId: org, role: "ADMIN" },
      });
      ownMembership = (
        await db.membership.create({
          data: { userId: subject, organizationId: org, role: "INSTRUCTOR" },
        })
      ).id;
      foreignMembership = (
        await db.membership.create({
          data: {
            userId: subject,
            organizationId: foreign,
            role: "INSTRUCTOR",
          },
        })
      ).id;
      for (const [organizationId, id] of [[org, ownTeacher], [foreign, foreignTeacher]]) {
        const staff = await db.staffProfile.create({ data: { organizationId: organizationId!, userId: subject,
          fullName: "STUVIN linked teacher", email: `${subject}+contact@example.invalid` } });
        await db.instructorProfile.create({ data: { id: id!, organizationId: organizationId!, userId: subject,
          staffProfileId: staff.id, fullName: "STUVIN linked teacher" } });
      }
      server = createServer(async (incoming, outgoing) => {
        try {
          let body = "";
          for await (const chunk of incoming) body += chunk.toString();
          const headers = new Headers();
          for (const [key, value] of Object.entries(incoming.headers))
            if (value)
              headers.set(key, Array.isArray(value) ? value.join(", ") : value);
          // Emulate the trusted middleware's resolved studio, never a client-selected org.
          headers.set("x-org-id", org);
          headers.set("x-stuvin-client-ip", proxyIp);
          headers.set("x-stuvin-proxy-secret", proxySecret);
          const request = new NextRequest(
            `http://localhost:4000${incoming.url}`,
            {
              method: incoming.method ?? "POST",
              headers,
              ...(body ? { body } : {}),
            },
          );
          const response = await requestScope.run(headers, () =>
            incoming.url?.startsWith("/api/auth/")
              ? auth.handler(request)
              : incoming.url?.startsWith("/api/teachers/")
                ? teacherReset(request, { params: Promise.resolve({ id: incoming.url.split("/")[3]! }) })
              : incoming.url === "/api/customer/account/reset-password"
                ? accountReset(request)
                : incoming.url === "/api/me/reset-password"
                  ? settingsReset(request)
                  : POST(request, {
                      params: Promise.resolve({
                        id: incoming.url!.split("/").at(-1)!,
                      }),
                    }),
          );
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
        throw new Error("No staff reset fixture listener");
      base = `http://127.0.0.1:${address.port}`;
      const signed = await fetch(`${base}/api/auth/sign-in/email`, {
        method: "POST",
        headers: {
          origin: "http://localhost:4000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ email: `${actor}@example.invalid`, password }),
      });
      expect(signed.status).toBe(200);
      cookie = signed.headers
        .getSetCookie()
        .map((value) => value.split(";")[0])
        .join("; ");
      expect(cookie).toContain("session_token=");
      const current = await fetch(`${base}/api/auth/get-session`, { headers: { cookie } });
      expect(current.status).toBe(200);
      const actual = await current.json();
      expect(actual.user.id).toBe(actor);
      sessionId = actual.session.id;
      expect(sessionId).not.toBe("");
    });
    afterAll(async () => {
      if (server) {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
      await db.verification.deleteMany({
        where: {
          identifier: {
            in: [
              `reset_pwd_${subject}@example.invalid`,
              `reset_pwd_${actor}@example.invalid`,
            ],
          },
        },
      });
      await db.authRateLimit.deleteMany({
        where: {
          key: {
            in: [
              sourceRateKey,
              `${subjectRateKey}:hour`,
              `${subjectRateKey}:cooldown`,
              `${resetSubjectRateKey(`${actor}@example.invalid`)}:hour`,
              `${resetSubjectRateKey(`${actor}@example.invalid`)}:cooldown`,
            ],
          },
        },
      });
      await db.auditLogBusiness.deleteMany({ where: { organizationId: org, entity: "TeacherPasswordReset" } });
      await db.instructorProfile.deleteMany({ where: { id: { in: [ownTeacher, foreignTeacher] } } });
      await db.staffProfile.deleteMany({ where: { userId: subject, organizationId: { in: [org, foreign] } } });
      await db.user.deleteMany({ where: { id: { in: [actor, subject] } } });
      await db.organization.deleteMany({
        where: { id: { in: [org, foreign] } },
      });
      await delivery.cleanup();
      vi.unstubAllEnvs();
    });
    const reset = (id: string, authenticated = true) =>
      fetch(`${base}/api/staff-accounts/${id}`, {
        method: "POST",
        headers: {
          origin: "http://localhost:4000",
          "content-type": "application/json",
          ...(authenticated ? { cookie } : {}),
        },
        body: JSON.stringify({ action: "reset-password" }),
      });
    beforeEach(async () => {
      delivery.wire.length = 0;
      await db.emailDispatch.deleteMany({
        where: { userId: { in: [actor, subject] } },
      });
      await db.verification.deleteMany({
        where: {
          identifier: {
            in: [
              `reset_pwd_${actor}@example.invalid`,
              `reset_pwd_${subject}@example.invalid`,
            ],
          },
        },
      });
      await db.authRateLimit.deleteMany({
        where: {
          key: {
            in: [
              subjectRateKey,
              resetSubjectRateKey(`${actor}@example.invalid`),
            ].flatMap((key) => [`${key}:hour`, `${key}:cooldown`]),
          },
        },
      });
    });
    it("rejects unauthenticated reset without creating a token", async () => {
      expect((await reset(ownMembership, false)).status).toBe(401);
      expect(
        await db.verification.count({
          where: { identifier: `reset_pwd_${subject}@example.invalid` },
        }),
      ).toBe(0);
    });
    it("cannot reset a membership outside the resolved studio", async () => {
      expect((await reset(foreignMembership)).status).toBe(404);
      expect(
        await db.verification.count({
          where: { identifier: `reset_pwd_${subject}@example.invalid` },
        }),
      ).toBe(0);
    });
    it.each(["/api/customer/account/reset-password", "/api/me/reset-password"])(
      "requires a real session for the account issuer %s",
      async (path) => {
        const response = await fetch(`${base}${path}`, {
          method: "POST",
          headers: { origin: "http://localhost:4000" },
        });
        expect(response.status).toBe(401);
        expect(
          await db.verification.count({
            where: { identifier: `reset_pwd_${actor}@example.invalid` },
          }),
        ).toBe(0);
      },
    );
    it("rejects Origin/subject selectors and issues only for the authenticated account, including an empty-body retry", async () => {
      const url = `${base}/api/customer/account/reset-password`;
      expect(
        (
          await fetch(url, {
            method: "POST",
            headers: { cookie, origin: "https://evil.example.invalid" },
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await fetch(url, {
            method: "POST",
            headers: {
              cookie,
              origin: "http://localhost:4000",
              "content-type": "application/json",
            },
            body: JSON.stringify({ userId: subject }),
          })
        ).status,
      ).toBe(400);
      expect(
        await db.verification.count({
          where: { identifier: `reset_pwd_${actor}@example.invalid` },
        }),
      ).toBe(0);
      const response = await fetch(url, {
        method: "POST",
        headers: { cookie, origin: "http://localhost:4000" },
      });
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      const receipt = await response.json();
      expect(receipt.success).toBe(true);
      expect(receipt).not.toHaveProperty("token");
      expect(receipt).not.toHaveProperty("resetUrl");
      const saved = await db.verification.findFirstOrThrow({
        where: { identifier: `reset_pwd_${actor}@example.invalid` },
      });
      expect(saved.value).toMatch(/^rst_sha256_v1_[a-f0-9]{64}$/);
      expect(
        await db.verification.count({
          where: { identifier: `reset_pwd_${subject}@example.invalid` },
        }),
      ).toBe(0);
      expect(
        await db.emailDispatch.findFirstOrThrow({ where: { userId: actor } }),
      ).toMatchObject({
        scope: "ACCOUNT",
        organizationId: null,
        state: "UNKNOWN",
        deliveredAt: null,
      });
      expect(delivery.wire).toHaveLength(1);
      const repeated = await fetch(url, {
        method: "POST",
        headers: { cookie, origin: "http://localhost:4000" },
      });
      expect(repeated.status).toBe(200);
      expect(await repeated.json()).toEqual(receipt);
      expect(
        await db.verification.findFirstOrThrow({ where: { id: saved.id } }),
      ).toEqual(saved);
      expect(delivery.wire).toHaveLength(1);
    });
    it("shares the committed account credential with the Account settings alias and never reports delivered", async () => {
      const primed = await fetch(
        `${base}/api/customer/account/reset-password`,
        {
          method: "POST",
          headers: { cookie, origin: "http://localhost:4000" },
        },
      );
      expect(primed.status).toBe(200);
      const saved = await db.verification.findFirstOrThrow({
        where: { identifier: `reset_pwd_${actor}@example.invalid` },
      });
      const result = await fetch(`${base}/api/me/reset-password`, {
        method: "POST",
        headers: { cookie, origin: "http://localhost:4000" },
      });
      expect(result.status).toBe(200);
      expect(result.headers.get("cache-control")).toBe("private, no-store");
      expect(await result.json()).toEqual({
        success: true,
        message: "Hướng dẫn đặt lại mật khẩu đã được yêu cầu.",
      });
      expect(
        await db.verification.findFirstOrThrow({ where: { id: saved.id } }),
      ).toEqual(saved);
      expect(await db.emailDispatch.count({ where: { userId: actor } })).toBe(
        1,
      );
      expect(delivery.wire).toHaveLength(1);
      const denied = await fetch(`${base}/api/me/reset-password`, {
        method: "POST",
        headers: { cookie, origin: "https://evil.example.invalid" },
      });
      expect(denied.status).toBe(403);
    });
    const teacherRequest = (id = ownTeacher, overrides: Record<string, string> = {}, body = "{}") =>
      fetch(`${base}/api/teachers/${id}/reset-password`, { method: "POST", headers: {
        cookie, origin: "http://localhost:4000", "content-type": "application/json",
        "x-stuvin-expected-organization-id": org, "x-stuvin-expected-user-id": actor,
        "x-stuvin-expected-session-id": sessionId, ...overrides,
      }, body });
    const teacherTokenCount = () => db.verification.count({ where: { identifier: `reset_pwd_${subject}@example.invalid` } });
    it("Teacher reset rejects missing auth, stale scope/session and foreign origins over actual HTTP", async () => {
      for (const [overrides, status] of [
        [{ cookie: "" }, 401], [{ "x-stuvin-expected-organization-id": "foreign" }, 409],
        [{ "x-stuvin-expected-user-id": "other" }, 409], [{ "x-stuvin-expected-session-id": "" }, 409],
        [{ origin: "https://foreign.example.invalid" }, 403],
      ] as Array<[Record<string, string>, number]>) {
        const response = await teacherRequest(ownTeacher, overrides);
        expect(response.status).toBe(status);
        expect(response.headers.get("cache-control")).toBe("private, no-store");
        expect(await response.json()).not.toHaveProperty("success", true);
      }
      expect(await teacherTokenCount()).toBe(0);
    });
    it("Teacher reset rejects body-selected recipients and malformed bodies without issuing credentials", async () => {
      for (const body of ['{"email":"other@example.invalid"}', '{"userId":"other"}', '{', '{"unexpected":true}']) {
        expect((await teacherRequest(ownTeacher, {}, body)).status).toBe(400);
      }
      expect(await teacherTokenCount()).toBe(0);
    });
    it("Teacher reset refuses foreign and deleted profiles even when their user has an active membership", async () => {
      expect((await teacherRequest(foreignTeacher)).status).toBe(404);
      await db.instructorProfile.update({ where: { id: ownTeacher }, data: { deletedAt: new Date() } });
      try { expect((await teacherRequest()).status).toBe(404); }
      finally { await db.instructorProfile.update({ where: { id: ownTeacher }, data: { deletedAt: null } }); }
      expect(await teacherTokenCount()).toBe(0);
    });
    it("Teacher reset uses current member-management permission, not Instructor membership alone", async () => {
      await db.membership.updateMany({ where: { organizationId: org, userId: actor }, data: { role: "INSTRUCTOR" } });
      try { expect((await teacherRequest()).status).toBe(403); }
      finally { await db.membership.updateMany({ where: { organizationId: org, userId: actor }, data: { role: "ADMIN" } }); }
      expect(await teacherTokenCount()).toBe(0);
    });
    it("Teacher reset rejects an expired actual login session without creating a credential", async () => {
      await db.session.update({ where: { id: sessionId }, data: { expiresAt: new Date(Date.now() - 1000) } });
      try { expect((await teacherRequest()).status).toBe(401); }
      finally {
        const signed = await fetch(`${base}/api/auth/sign-in/email`, { method: "POST",
          headers: { origin: "http://localhost:4000", "content-type": "application/json" },
          body: JSON.stringify({ email: `${actor}@example.invalid`, password }),
        });
        expect(signed.status).toBe(200);
        cookie = signed.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
        const current = await fetch(`${base}/api/auth/get-session`, { headers: { cookie } });
        expect(current.status).toBe(200);
        const actual = await current.json();
        expect(actual.user.id).toBe(actor);
        sessionId = actual.session.id;
      }
      expect(await teacherTokenCount()).toBe(0);
    });
    it("Teacher reset applies the real ingress source limit with a private retry receipt", async () => {
      await db.authRateLimit.upsert({ where: { key: sourceRateKey },
        create: { key: sourceRateKey, count: 60, lastRequest: BigInt(Date.now()) },
        update: { count: 60, lastRequest: BigInt(Date.now()) },
      });
      try {
        const response = await teacherRequest();
        expect(response.status).toBe(429);
        expect(response.headers.get("retry-after")).toBe("600");
        expect(response.headers.get("cache-control")).toBe("private, no-store");
        expect(await response.json()).toMatchObject({ code: "RESET_RATE_LIMITED" });
        expect(await teacherTokenCount()).toBe(0);
      } finally { await db.authRateLimit.deleteMany({ where: { key: sourceRateKey } }); }
    });
    it("Teacher reset targets the linked login email and preserves one journal after provider acknowledgement loss", async () => {
      const before = await db.auditLogBusiness.count({ where: { organizationId: org, entity: "TeacherPasswordReset", entityId: ownTeacher } });
      const response = await teacherRequest();
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      const receipt = await response.json();
      expect(receipt.success).toBe(true);
      expect(JSON.stringify(receipt)).not.toMatch(/rst_|dispatchId|resetUrl|deliveredAt|@example/);
      expect(await teacherTokenCount()).toBe(1);
      expect(delivery.wire).toHaveLength(1);
      expect(delivery.wire[0]!.body.to).toEqual([`${subject}@example.invalid`]);
      expect(delivery.wire[0]!.committed).toBe(true);
      expect(await db.emailDispatch.findFirstOrThrow({ where: { userId: subject } })).toMatchObject({ scope: "ACCOUNT", state: "UNKNOWN", deliveredAt: null });
      const audit = await db.auditLogBusiness.findMany({ where: { organizationId: org, entity: "TeacherPasswordReset", entityId: ownTeacher } });
      expect(audit).toHaveLength(before + 1);
      const retry = await teacherRequest();
      expect(retry.status).toBe(200);
      expect(await retry.json()).toEqual(receipt);
      expect(await teacherTokenCount()).toBe(1);
      expect(delivery.wire).toHaveLength(1);
    });
    it("Teacher reset rejects absent provider configuration before creating a token or journal", async () => {
      runtimeHolder.current = { ...delivery.runtime, transport: null };
      try {
        const response = await teacherRequest();
        expect(response.status).toBe(503);
        expect(await response.json()).toMatchObject({ code: "RESET_PROVIDER_NOT_CONFIGURED" });
        expect(await teacherTokenCount()).toBe(0);
        expect(await db.emailDispatch.count({ where: { userId: subject } })).toBe(0);
      } finally { runtimeHolder.current = delivery.runtime; }
    });
    it("never returns the reset credential even when email transport fails", async () => {
      const response = await reset(ownMembership);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      const receipt = await response.json();
      expect(receipt).toEqual({
        success: true,
        message: "Password reset instructions requested.",
      });
      const tokens = await db.verification.findMany({
        where: { identifier: `reset_pwd_${subject}@example.invalid` },
      });
      expect(tokens).toHaveLength(1);
      expect(tokens[0]?.value).toMatch(/^rst_sha256_v1_[a-f0-9]{64}$/);
      expect(delivery.wire).toHaveLength(1);
      expect(
        await db.emailDispatch.findFirstOrThrow({ where: { userId: subject } }),
      ).toMatchObject({
        scope: "ACCOUNT",
        state: "UNKNOWN",
        deliveredAt: null,
      });
      const rawToken =
        delivery.wire[0]!.body.html!.match(/rst_[a-f0-9]{48}/)![0];
      expect(JSON.stringify(receipt)).not.toContain(rawToken);
      expect(JSON.stringify(receipt)).not.toContain(tokens[0]!.value);
      expect(receipt).not.toHaveProperty("resetUrl");
      expect(receipt).not.toHaveProperty("token");
    });
  },
);
