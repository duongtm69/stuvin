import { test, expect } from "@playwright/test";
import { passwordResetTokenDigest } from "../../../packages/auth/src/password-reset-token";
import {
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { createRequire } from "node:module";
import { platformPrisma as db, type EmailDispatch } from "@stuvin/db";
import { isolatedCustomerFixtureEnabled } from "../tests/helpers/customer-fixture";

// Use the runtime's actual bcrypt dependency without initializing an Auth server in Playwright.
const bcrypt = createRequire(
  new URL("../../../packages/auth/package.json", import.meta.url),
)("bcryptjs") as {
  hash(password: string, rounds: number): Promise<string>;
  compare(password: string, hash: string): Promise<boolean>;
};

test.skip(
  !isolatedCustomerFixtureEnabled ||
    process.env.STUVIN_TEST_SERVER_ENV !== "production",
  "Requires isolated PostgreSQL and standalone production HTTP",
);
test.use({ locale: "vi-VN" });

test.describe("STUVIN password reset production authority", () => {
  const suffix = randomUUID().replaceAll("-", ""),
    userId = `reset_browser_${suffix}`,
    email = `${userId}@example.invalid`;
  const oldPassword = `Before-${suffix}`,
    newPassword = `After-${suffix}`,
    credentialId = `reset_browser_credential_${suffix}`,
    oauthId = `reset_browser_oauth_${suffix}`;
  const base = `http://localhost:${process.env.STUVIN_TEST_SERVER_PORT || "4127"}`;
  let token = "",
    oldHash = "",
    setupPromise: Promise<void> | undefined;
  async function setup() {
    oldHash = await bcrypt.hash(oldPassword, 10);
    await db.user.create({
      data: {
        id: userId,
        email,
        name: "STUVIN Password Reset Browser",
        emailVerified: true,
        isSuperAdmin: true,
      },
    });
    await db.account.createMany({
      data: [
        {
          id: oauthId,
          userId,
          accountId: `google-${suffix}`,
          providerId: "google",
          accessToken: randomUUID(),
        },
        {
          id: credentialId,
          userId,
          accountId: userId,
          providerId: "credential",
          password: oldHash,
        },
      ],
    });
  }
  test.beforeAll(() => {
    setupPromise = setup();
    return setupPromise;
  });
  test.beforeEach(async ({ context }) => {
    await db.emailDispatch.deleteMany({ where: { userId } });
    await db.session.deleteMany({ where: { userId } });
    await db.verification.deleteMany({
      where: { identifier: `reset_pwd_${email}` },
    });
    await db.account.update({
      where: { id: credentialId },
      data: { password: oldHash },
    });
    token = `rst_${randomBytes(24).toString("hex")}`;
    await db.verification.create({
      data: {
        identifier: `reset_pwd_${email}`,
        value: passwordResetTokenDigest(userId, email, token),
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
    await context.addCookies([{ name: "NEXT_LOCALE", value: "vi", url: base }]);
    await context.route("**/*", (route) =>
      new URL(route.request().url()).hostname === "localhost"
        ? route.continue()
        : route.abort(),
    );
  });
  test.afterAll(async () => {
    await setupPromise?.catch(() => {});
    await db.verification.deleteMany({
      where: { identifier: `reset_pwd_${email}` },
    });
    await db.user.deleteMany({ where: { id: userId } });
    await db.emailDeliveryLog.deleteMany({ where: { recipientEmail: email } });
    const subject = `password-reset:v1:subject:${createHash("sha256").update(email.trim().toLowerCase()).digest("hex")}`;
    await db.authRateLimit.deleteMany({
      where: { key: { in: [`${subject}:hour`, `${subject}:cooldown`] } },
    });
  });

  // Inspect only this fixture's real encrypted mail, using the isolated server's purpose key.
  function fixtureEmail(row: EmailDispatch): { html: string; text: string } {
    const key = process.env.STUVIN_TEST_EMAIL_PAYLOAD_ENCRYPTION_KEY;
    if (!key || !/^[a-f0-9]{64}$/i.test(key))
      throw new Error("Isolated email payload key required");
    expect(row.payloadKeyId).toBe("isolated-email-v1");
    const envelope = JSON.parse(row.payloadCiphertext!) as {
      iv: string;
      tag: string;
      ciphertext: string;
    };
    const decipher = createDecipheriv(
      "aes-256-gcm",
      Buffer.from(key, "hex"),
      Buffer.from(envelope.iv, "base64url"),
    );
    decipher.setAAD(
      Buffer.from(
        JSON.stringify([
          "STUVIN_EMAIL_PAYLOAD_V1",
          row.scopeKey,
          row.id,
          row.purpose,
          row.payloadHash,
          row.payloadKeyId,
        ]),
      ),
    );
    decipher.setAuthTag(Buffer.from(envelope.tag, "base64url"));
    return JSON.parse(
      Buffer.concat([
        decipher.update(Buffer.from(envelope.ciphertext, "base64url")),
        decipher.final(),
      ]).toString("utf8"),
    );
  }

  test("issues the actual encrypted email through the public UI and consumes its fragment credential once", async ({
    page,
  }) => {
    await page.goto(`${base}/forgot-password`);
    await page.locator('input[type="email"]').fill(email);
    const issuedResponse = page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname === "/api/auth/forgot-password" &&
        res.request().method() === "POST",
    );
    await page
      .getByRole("button", { name: "Gửi liên kết đặt lại", exact: true })
      .click();
    const response = await issuedResponse;
    expect(response.status()).toBe(200);
    expect(await response.json()).not.toHaveProperty("resetUrl");
    const journal = await db.emailDispatch.findFirstOrThrow({
      where: { userId, purpose: "password_reset_request" },
    });
    expect(journal).toMatchObject({
      scope: "ACCOUNT",
      organizationId: null,
      state: "PENDING",
      attemptCount: 0,
      providerMessageId: null,
      deliveredAt: null,
    });
    expect(
      await db.emailDispatchAttempt.count({
        where: { dispatchId: journal.id },
      }),
    ).toBe(0);
    const content = fixtureEmail(journal);
    const link = content.html
      .match(/http:\/\/localhost:\d+\/reset-password#[^\s"<]+/)![0]
      .replaceAll("&amp;", "&");
    const url = new URL(link);
    expect(url.origin).toBe(base);
    expect(url.search).toBe("");
    const rawToken = new URLSearchParams(url.hash.slice(1)).get("token")!;
    expect(rawToken).toMatch(/^rst_[a-f0-9]{48}$/);
    expect(
      (
        await db.verification.findFirstOrThrow({
          where: { identifier: `reset_pwd_${email}` },
        })
      ).value,
    ).toBe(passwordResetTokenDigest(userId, email, rawToken));
    const navigated: string[] = [];
    page.on("request", (req) => {
      if (req.isNavigationRequest()) navigated.push(req.url());
    });
    await page.goto(link);
    await expect(page).toHaveURL(`${base}/reset-password`);
    expect(navigated.every((value) => !value.includes(rawToken))).toBe(true);
    await page.getByLabel("Mật khẩu mới", { exact: true }).fill(newPassword);
    await page
      .getByLabel("Xác nhận mật khẩu mới", { exact: true })
      .fill(newPassword);
    const resetResponse = page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname === "/api/auth/reset-password" &&
        res.request().method() === "POST",
    );
    await page
      .getByRole("button", { name: "Cập nhật mật khẩu", exact: true })
      .click();
    expect((await resetResponse).status()).toBe(200);
    expect(
      await db.verification.count({
        where: { identifier: `reset_pwd_${email}` },
      }),
    ).toBe(0);
    const account = await db.account.findUniqueOrThrow({
      where: { id: credentialId },
    });
    expect(await bcrypt.compare(newPassword, account.password!)).toBe(true);
    expect(
      await db.account.findUniqueOrThrow({ where: { id: oauthId } }),
    ).toMatchObject({ providerId: "google" });
  });

  test("commits once from the actual UI, revokes the prior cookie and preserves the OAuth account", async ({
    page,
    request,
  }, testInfo) => {
    const oauth = await db.account.findUniqueOrThrow({
      where: { id: oauthId },
    });
    const login = await request.post(`${base}/api/auth/sign-in/email`, {
      headers: { origin: base },
      data: { email, password: oldPassword },
    });
    expect(login.status()).toBe(200);
    const oldCookies = login
      .headersArray()
      .filter((row) => row.name.toLowerCase() === "set-cookie")
      .map((row) => row.value.split(";")[0])
      .join("; ");
    expect(oldCookies).toContain("session_token=");
    const errors: string[] = [],
      assetReferrers: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (req) => {
      if (new URL(req.url()).pathname.startsWith("/_next/"))
        assetReferrers.push(req.headers().referer ?? "");
    });
    const opened = await page.goto(
      `${base}/reset-password#${new URLSearchParams({ token, email }).toString()}`,
    );
    await expect(page).toHaveURL(`${base}/reset-password`);
    expect(opened?.headers()["referrer-policy"]).toBe("no-referrer");
    expect(opened?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    await page.getByLabel("Mật khẩu mới", { exact: true }).fill(newPassword);
    await page
      .getByLabel("Xác nhận mật khẩu mới", { exact: true })
      .fill(newPassword);
    let posts = 0;
    page.on("request", (req) => {
      if (
        req.method() === "POST" &&
        new URL(req.url()).pathname === "/api/auth/reset-password"
      )
        posts++;
    });
    const response = page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname === "/api/auth/reset-password" &&
        res.request().method() === "POST",
    );
    await page
      .getByRole("button", { name: "Cập nhật mật khẩu", exact: true })
      .evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
    expect((await response).status()).toBe(200);
    await expect(
      page.getByRole("heading", {
        name: "Đổi mật khẩu thành công",
        exact: true,
      }),
    ).toBeVisible();
    expect(posts).toBe(1);
    expect(
      await db.account.findUniqueOrThrow({ where: { id: oauthId } }),
    ).toEqual(oauth);
    const password = (
      await db.account.findUniqueOrThrow({ where: { id: credentialId } })
    ).password!;
    expect(await bcrypt.compare(newPassword, password)).toBe(true);
    expect(await bcrypt.compare(oldPassword, password)).toBe(false);
    expect(await db.session.count({ where: { userId } })).toBe(0);
    expect(
      await db.verification.count({
        where: { identifier: `reset_pwd_${email}` },
      }),
    ).toBe(0);
    const oldSession = await request.get(`${base}/api/auth/get-session`, {
      headers: { cookie: oldCookies },
    });
    expect(await oldSession.json()).toBeNull();
    expect(assetReferrers.some((value) => value.includes(token))).toBe(false);
    expect(errors).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath("password-reset-committed.png"),
    });
  });

  test("keeps a rejected or expired token from showing success", async ({
    page,
  }) => {
    await db.verification.updateMany({
      where: { identifier: `reset_pwd_${email}` },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await page.goto(
      `${base}/reset-password#${new URLSearchParams({ token, email }).toString()}`,
    );
    await page.getByLabel("Mật khẩu mới", { exact: true }).fill(newPassword);
    await page
      .getByLabel("Xác nhận mật khẩu mới", { exact: true })
      .fill(newPassword);
    await page
      .getByRole("button", { name: "Cập nhật mật khẩu", exact: true })
      .click();
    await expect(page.locator("form").getByRole("alert")).toContainText(
      "Liên kết đặt lại mật khẩu không hợp lệ",
    );
    await expect(
      page.getByRole("heading", {
        name: "Đổi mật khẩu thành công",
        exact: true,
      }),
    ).toHaveCount(0);
    expect(
      (await db.account.findUniqueOrThrow({ where: { id: credentialId } }))
        .password,
    ).toBe(oldHash);
  });

  test("reads a fresh fragment in the same tab after a rejected link and scrubs the URL again", async ({
    page,
  }) => {
    const invalid = `rst_${"0".repeat(48)}`;
    await page.goto(
      `${base}/reset-password#${new URLSearchParams({ token: invalid, email }).toString()}`,
    );
    await expect(page).toHaveURL(`${base}/reset-password`);
    await page.getByLabel("Mật khẩu mới", { exact: true }).fill(newPassword);
    await page
      .getByLabel("Xác nhận mật khẩu mới", { exact: true })
      .fill(newPassword);
    await page
      .getByRole("button", { name: "Cập nhật mật khẩu", exact: true })
      .click();
    await expect(page.locator("form").getByRole("alert")).toContainText(
      "Liên kết đặt lại mật khẩu không hợp lệ",
    );
    await page.evaluate((hash) => {
      window.location.hash = hash;
    }, new URLSearchParams({ token, email }).toString());
    await expect(page).toHaveURL(`${base}/reset-password`);
    await expect(page.locator("form").getByRole("alert")).toHaveCount(0);
    const accepted = page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname === "/api/auth/reset-password" &&
        res.request().method() === "POST",
    );
    await page
      .getByRole("button", { name: "Cập nhật mật khẩu", exact: true })
      .click();
    expect((await accepted).status()).toBe(200);
    expect(
      await db.verification.count({
        where: { identifier: `reset_pwd_${email}` },
      }),
    ).toBe(0);
  });

  test("requires a real success receipt and permits retry after a malformed HTTP success", async ({
    page,
  }) => {
    let first = true;
    await page.route("**/api/auth/reset-password", async (route) => {
      if (first) {
        first = false;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: "{}",
        });
      } else await route.continue();
    });
    await page.goto(
      `${base}/reset-password#${new URLSearchParams({ token, email }).toString()}`,
    );
    await page.getByLabel("Mật khẩu mới", { exact: true }).fill(newPassword);
    await page
      .getByLabel("Xác nhận mật khẩu mới", { exact: true })
      .fill(newPassword);
    const submit = page.getByRole("button", {
      name: "Cập nhật mật khẩu",
      exact: true,
    });
    await submit.click();
    await expect(page.locator("form").getByRole("alert")).toContainText(
      "Đặt lại mật khẩu thất bại",
    );
    await expect(submit).toBeEnabled();
    expect(
      (await db.account.findUniqueOrThrow({ where: { id: credentialId } }))
        .password,
    ).toBe(oldHash);
    await submit.click();
    await expect(
      page.getByRole("heading", {
        name: "Đổi mật khẩu thành công",
        exact: true,
      }),
    ).toBeVisible();
    expect(
      await db.verification.count({
        where: { identifier: `reset_pwd_${email}` },
      }),
    ).toBe(0);
  });

  test("does not expose a reset link on either public forgot-password screen", async ({
    page,
  }) => {
    await page.goto(`${base}/forgot-password`);
    await page.locator('input[type="email"]').fill(email);
    const response = page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname === "/api/auth/forgot-password" &&
        res.request().method() === "POST",
    );
    await page
      .getByRole("button", { name: "Gửi liên kết đặt lại", exact: true })
      .click();
    const receipt = await response;
    expect(receipt.status()).toBe(200);
    expect(await receipt.json()).not.toHaveProperty("resetUrl");
    await expect(
      page.getByRole("heading", {
        name: "Kiểm tra email của bạn",
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.locator('a[href*="/reset-password?token="]')).toHaveCount(
      0,
    );
    await expect(
      page.getByText("Dev Environment Quick Link:", { exact: true }),
    ).toHaveCount(0);
    await page.goto(`${base}/login`);
    await page
      .getByRole("button", { name: "Quên mật khẩu?", exact: true })
      .click();
    await page.locator('input[type="email"]').last().fill(email);
    const modalResponse = page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname === "/api/auth/forgot-password" &&
        res.request().method() === "POST",
    );
    await page
      .getByRole("button", { name: "Gửi liên kết đặt lại", exact: true })
      .click();
    const modalReceipt = await modalResponse;
    expect(modalReceipt.status()).toBe(200);
    expect(await modalReceipt.json()).not.toHaveProperty("resetUrl");
    await expect(
      page.getByRole("heading", {
        name: "Kiểm tra email của bạn",
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.locator('a[href*="/reset-password?token="]')).toHaveCount(
      0,
    );
    await expect(
      page.getByText("Dev Quick Reset Link:", { exact: true }),
    ).toHaveCount(0);
  });
  test("revokes the actual Admin cookie across the Web and Admin standalone servers", async ({
    request,
  }) => {
    const adminBase = `http://localhost:${process.env.STUVIN_TEST_ADMIN_SERVER_PORT || "4128"}`;
    expect(
      (
        await request.post(`${adminBase}/api/auth/login`, {
          headers: { origin: "https://untrusted.example.invalid" },
          data: { email, password: oldPassword },
        })
      ).status(),
    ).toBe(403);
    const signedIn = await request.post(`${adminBase}/api/auth/login`, {
      headers: { origin: adminBase },
      data: { email, password: oldPassword },
    });
    expect(signedIn.status()).toBe(200);
    expect(await signedIn.json()).toMatchObject({
      success: true,
      requiresTwoFactor: false,
    });
    const cookie = signedIn
      .headersArray()
      .filter((row) => row.name.toLowerCase() === "set-cookie")
      .map((row) => row.value.split(";")[0])
      .find((value) => value?.startsWith("admin_session="));
    expect(cookie).toBeTruthy();
    const sessionId = cookie!.slice("admin_session=".length);
    expect(
      await db.adminSession.findUnique({ where: { id: sessionId } }),
    ).toMatchObject({
      userId,
      twoFactorVerified: true,
      pendingTwoFactor: false,
    });
    const changed = await request.post(`${base}/api/auth/reset-password`, {
      headers: { origin: base },
      data: { email, token, newPassword },
    });
    expect(changed.status()).toBe(200);
    expect(
      await db.adminSession.findUnique({ where: { id: sessionId } }),
    ).toBeNull();
    const revoked = await request.get(`${adminBase}/api/users`, {
      headers: { cookie: cookie! },
    });
    expect(revoked.status()).toBe(401);
    expect(
      (
        await request.post(`${adminBase}/api/auth/login`, {
          headers: { origin: adminBase },
          data: { email, password: oldPassword },
        })
      ).status(),
    ).toBe(401);
    expect(
      (
        await request.post(`${adminBase}/api/auth/login`, {
          headers: { origin: adminBase },
          data: { email, password: newPassword },
        })
      ).status(),
    ).toBe(200);
  });
});
