import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { z } from "zod";
import {
  assertPasswordResetOrigin,
  canonicalPasswordResetOrigin,
  passwordResetRequestSource,
  readPasswordResetRequest,
  resetRequestFailure,
} from "../lib/password-reset-request";

const secret = randomBytes(32).toString("hex");
const production: NodeJS.ProcessEnv = {
  NODE_ENV: "production",
  BETTER_AUTH_URL: "https://auth.example.invalid",
  AUTH_TRUSTED_PROXY_SECRET: secret,
};
const request = (headers: Record<string, string> = {}, body?: string) =>
  new NextRequest("https://studio.example.invalid/api/auth/forgot-password", {
    method: "POST",
    headers,
    ...(body === undefined ? {} : { body }),
  });

describe("STUVIN reset request authority and credential privacy", () => {
  it("takes the canonical root from server configuration rather than a request host", () => {
    expect(canonicalPasswordResetOrigin(production)).toBe(
      "https://auth.example.invalid",
    );
    expect(
      canonicalPasswordResetOrigin({
        ...production,
        BETTER_AUTH_URL: "",
        NEXT_PUBLIC_APP_URL: "https://configured.example.invalid",
      }),
    ).toBe("https://configured.example.invalid");
  });
  it.each([
    "",
    "http://external.example.invalid",
    "https://name:password@example.invalid",
    "https://example.invalid/path",
    "https://example.invalid/?token=private",
    "https://example.invalid/#private",
    "javascript:alert(1)",
  ])("rejects unsafe canonical origin %s", (value) => {
    expect(() =>
      canonicalPasswordResetOrigin({ ...production, BETTER_AUTH_URL: value }),
    ).toThrow("RESET_ORIGIN_NOT_CONFIGURED");
  });
  it("allows explicit loopback production rehearsal, with the same HTTPS policy for external hosts", () => {
    expect(() =>
      canonicalPasswordResetOrigin({
        ...production,
        BETTER_AUTH_URL: "http://localhost:4127",
      }),
    ).toThrow();
    expect(
      canonicalPasswordResetOrigin({
        ...production,
        BETTER_AUTH_URL: "http://localhost:4127",
        ALLOW_LOCAL_DATABASE: "true",
      }),
    ).toBe("http://localhost:4127");
    expect(() =>
      canonicalPasswordResetOrigin({
        ...production,
        BETTER_AUTH_URL: "http://outside.example.invalid",
        ALLOW_LOCAL_DATABASE: "true",
      }),
    ).toThrow();
  });
  it("ignores client-controlled forwarding headers and requires authenticated ingress in production", () => {
    expect(() =>
      passwordResetRequestSource(
        request({
          "x-forwarded-for": "198.51.100.1",
          "x-real-ip": "198.51.100.2",
        }),
        production,
      ),
    ).toThrow("RESET_TRUSTED_SOURCE_REQUIRED");
    const local: NodeJS.ProcessEnv = {
      NODE_ENV: "test",
      BETTER_AUTH_URL: "http://localhost:4000",
    };
    expect(
      passwordResetRequestSource(
        request({ "x-forwarded-for": "198.51.100.1" }),
        local,
      ),
    ).toBe("local-unattributed");
    expect(
      passwordResetRequestSource(
        request({ "x-forwarded-for": "198.51.100.99" }),
        local,
      ),
    ).toBe("local-unattributed");
  });
  it("accepts only the ingress secret and normalizes equivalent IPv6 addresses", () => {
    const a = passwordResetRequestSource(
      request({
        "x-stuvin-proxy-secret": secret,
        "x-stuvin-client-ip": "2001:db8:0:0:0:0:0:1",
      }),
      production,
    );
    const b = passwordResetRequestSource(
      request({
        "x-stuvin-proxy-secret": secret,
        "x-stuvin-client-ip": "2001:db8::1",
      }),
      production,
    );
    expect(a).toBe(b);
    expect(
      passwordResetRequestSource(
        request({
          "x-stuvin-proxy-secret": secret,
          "x-stuvin-client-ip": "198.51.100.1",
          "x-forwarded-for": "192.0.2.4",
        }),
        production,
      ),
    ).toBe("ingress:198.51.100.1");
  });
  it.each(["wrong", "é".repeat(64), "a".repeat(64), ""])(
    "rejects an unauthenticated address without throwing a buffer-length error",
    (value) => {
      expect(() =>
        passwordResetRequestSource(
          request({
            "x-stuvin-proxy-secret": value,
            "x-stuvin-client-ip": "198.51.100.1",
          }),
          production,
        ),
      ).toThrow("RESET_SOURCE_FORBIDDEN");
    },
  );
  it("rejects malformed addresses even with the correct ingress secret", () => {
    expect(() =>
      passwordResetRequestSource(
        request({
          "x-stuvin-proxy-secret": secret,
          "x-stuvin-client-ip": "198.51.100.1, 192.0.2.4",
        }),
        production,
      ),
    ).toThrow("RESET_SOURCE_FORBIDDEN");
  });
  it("enforces browser Origin and query selectors while permitting native and nonbrowser requests", () => {
    expect(() =>
      assertPasswordResetOrigin(
        request({ origin: "https://evil.example.invalid" }),
      ),
    ).toThrow("RESET_ORIGIN_FORBIDDEN");
    expect(() =>
      assertPasswordResetOrigin(request({ "sec-fetch-site": "cross-site" })),
    ).toThrow("RESET_ORIGIN_FORBIDDEN");
    expect(() =>
      assertPasswordResetOrigin(request({ "sec-fetch-site": "same-site" })),
    ).toThrow("RESET_ORIGIN_FORBIDDEN");
    expect(() =>
      assertPasswordResetOrigin(
        new NextRequest(
          "https://studio.example.invalid/api/auth/forgot-password?userId=foreign",
        ),
      ),
    ).toThrow("RESET_REQUEST_INVALID");
    for (const headers of [
      { origin: "https://studio.example.invalid" },
      { origin: "stuvin://" },
      {},
    ])
      expect(() => assertPasswordResetOrigin(request(headers))).not.toThrow();
  });
  it("bounds actual UTF-8 bytes independently of Content-Length", async () => {
    const body = JSON.stringify({
      email: "a@example.invalid",
      padding: "🔥".repeat(2200),
    });
    await expect(
      readPasswordResetRequest(
        request({ "content-length": "1" }, body),
        z.object({ email: z.string().email() }).strict(),
      ),
    ).rejects.toMatchObject({ code: "RESET_REQUEST_TOO_LARGE", status: 413 });
  });
  it("validates JSON strictly and allows an empty account command without accepting a subject selector", async () => {
    await expect(
      readPasswordResetRequest(request({}, "{"), z.object({}).strict()),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      readPasswordResetRequest(
        request({}, '{"userId":"victim"}'),
        z.object({}).strict(),
        true,
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(
      await readPasswordResetRequest(request(), z.object({}).strict(), true),
    ).toEqual({});
    expect(
      await readPasswordResetRequest(
        request({}, "{}"),
        z.object({}).strict(),
        true,
      ),
    ).toEqual({});
  });
  it("keeps error receipts and logs free of raw reset credentials", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const raw = `rst_${randomBytes(24).toString("hex")}`;
      const response = resetRequestFailure(
        new Error(`provider failure with ${raw}`),
      );
      expect(response.status).toBe(503);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(await response.text()).not.toContain(raw);
      expect(JSON.stringify(warn.mock.calls)).not.toContain(raw);
    } finally {
      warn.mockRestore();
    }
  });
});
