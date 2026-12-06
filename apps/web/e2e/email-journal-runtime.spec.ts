import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import {
  EmailJournal,
  EmailJournalMaintenance,
  EmailHistoryRetention,
  ResendJournalTransport,
} from "@stuvin/notification";
import { createRequire } from "node:module";
import { platformPrisma as db } from "@stuvin/db";
import { isolatedCustomerFixtureEnabled } from "../tests/helpers/customer-fixture";

const bcrypt = createRequire(
  new URL("../../../packages/auth/package.json", import.meta.url),
)("bcryptjs") as { hash(password: string, rounds: number): Promise<string> };
test.skip(
  !isolatedCustomerFixtureEnabled ||
    process.env.STUVIN_TEST_SERVER_ENV !== "production",
  "Requires isolated PostgreSQL and standalone production HTTP",
);
test.use({ locale: "vi-VN" });
test.describe("STUVIN journal email production UI and PostgreSQL", () => {
  const suffix = randomUUID().replaceAll("-", ""),
    organizationId = `email_browser_org_${suffix}`,
    userId = `email_browser_user_${suffix}`,
    slug = `email-browser-${suffix}`;
  const teacherId = `email_browser_teacher_${suffix}`;
  let instructorId = "";
  let authCookies: Parameters<BrowserContext["addCookies"]>[0] = [];
  const email = `${userId}@example.invalid`,
    password = `STUVIN-${suffix}`;
  const base = `http://localhost:${process.env.STUVIN_TEST_SERVER_PORT || "4127"}`;
  test.beforeAll(async ({ browser }) => {
    await db.organization.create({
      data: {
        id: organizationId,
        slug,
        name: "STUVIN Email Browser",
        planTier: "PRO",
        onboardingCompleted: true,
        timezone: "Australia/Sydney",
      },
    });
    await db.user.create({
      data: {
        id: userId,
        email,
        emailVerified: true,
        name: "STUVIN Email Browser",
        accounts: {
          create: {
            accountId: userId,
            providerId: "credential",
            password: await bcrypt.hash(password, 10),
          },
        },
      },
    });
    await db.membership.create({
      data: { organizationId, userId, role: "ADMIN" },
    });
    await db.appActivation.createMany({
      data: ["app-inbox", "app-classes", "app-tuitions"].map((appId) => ({
        organizationId,
        appId,
        activatedBy: userId,
      })),
    });
    await db.user.create({
      data: {
        id: teacherId,
        email: `${teacherId}@example.invalid`,
        name: "STUVIN Email Coach",
      },
    });
    await db.membership.create({
      data: { organizationId, userId: teacherId, role: "INSTRUCTOR" },
    });
    const staff = await db.staffProfile.create({
      data: {
        organizationId,
        userId: teacherId,
        fullName: "STUVIN Email Coach",
        email: `${teacherId}@example.invalid`,
      },
    });
    instructorId = (
      await db.instructorProfile.create({
        data: {
          organizationId,
          staffProfileId: staff.id,
          fullName: "STUVIN Email Coach",
        },
      })
    ).id;
    const loginContext = await browser.newContext({
      extraHTTPHeaders: { "x-tenant-slug": slug },
    });
    try {
      const login = await loginContext.request.post(
        `${base}/api/auth/sign-in/email`,
        { headers: { origin: base }, data: { email, password } },
      );
      expect(login.status()).toBe(200);
      authCookies = await loginContext.cookies();
      expect(
        authCookies.some((cookie) => cookie.name.endsWith("session_token")),
      ).toBe(true);
    } finally {
      await loginContext.close();
    }
  });
  test.beforeEach(async ({ context }) => {
    await db.emailDispatchProviderReceipt.deleteMany({
      where: { eventId: { startsWith: `msg_email_browser_${suffix}` } },
    });
    await db.emailDispatch.deleteMany({ where: { organizationId } });
    await context.setExtraHTTPHeaders({ "x-tenant-slug": slug });
    await context.addCookies([
      ...authCookies,
      { name: "stuvin_locale", value: "vi", url: base },
    ]);
    await context.route("**/*", (route) =>
      new URL(route.request().url()).hostname === "localhost"
        ? route.continue()
        : route.abort(),
    );
  });
  test.afterAll(async () => {
    await db.adminAuditLog.deleteMany({
      where: {
        targetOrgId: organizationId,
        actorId: "system:email-history-retention",
      },
    });
    await db.emailDispatchProviderReceipt.deleteMany({
      where: { eventId: { startsWith: `msg_email_browser_${suffix}` } },
    });
    await db.emailDispatch.deleteMany({ where: { organizationId } });
    await db.tuitionConfigurationRevision.deleteMany({
      where: { organizationId },
    });
    await db.tuitionLedger.deleteMany({ where: { organizationId } });
    await db.classSession.deleteMany({ where: { organizationId } });
    await db.classSchedule.deleteMany({ where: { organizationId } });
    await db.instructorProfile.deleteMany({ where: { organizationId } });
    await db.staffProfile.deleteMany({ where: { organizationId } });
    await db.auditLogBusiness.deleteMany({ where: { organizationId } });
    await db.outboxEvent.deleteMany({ where: { organizationId } });
    await db.usageCounter.deleteMany({ where: { organizationId } });
    await db.user.deleteMany({ where: { id: { in: [userId, teacherId] } } });
    await db.organization.deleteMany({ where: { id: organizationId } });
  });
  async function open(page: Page) {
    await page.goto(`${base}/inbox`);
    await expect(page).toHaveURL(`${base}/inbox`);
    await page.getByTitle("Gửi tin nhắn nhóm", { exact: true }).click();
    await expect(
      page.getByRole("heading", {
        name: "Gửi tin nhắn cho khách hàng",
        exact: true,
      }),
    ).toBeVisible();
    const form = page.locator("form").last();
    await form.locator('input[type="email"]').fill(email);
    const button = form.getByRole("button", {
      name: `Gửi email thử nghiệm tới ${email}`,
      exact: true,
    });
    await expect(button).toBeEnabled();
    const bounds = await button.boundingBox(),
      formBounds = await form.boundingBox();
    expect(bounds).not.toBeNull();
    expect(formBounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(formBounds!.x);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(
      formBounds!.x + formBounds!.width,
    );
    expect(
      await button.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    return button;
  }
  test("double click queues one real command and never claims provider acceptance or delivery", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const button = await open(page),
      keys: string[] = [];
    await button.scrollIntoViewIfNeeded();
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        new URL(request.url()).pathname === "/api/inbox/delivery-logs"
      )
        keys.push(request.headers()["idempotency-key"] ?? "");
    });
    const receipt = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/inbox/delivery-logs" &&
        response.request().method() === "POST",
    );
    await button.evaluate((element: HTMLButtonElement) => {
      element.click();
      element.click();
    });
    const response = await receipt;
    expect(response.status()).toBe(202);
    expect(await response.json()).toMatchObject({
      status: "PENDING",
      success: false,
      queued: true,
      deliveryConfirmed: false,
      providerMessageId: null,
    });
    await expect(page.getByRole("status")).toContainText(
      "Yêu cầu email đã được lưu và đang chờ gửi.",
    );
    const notice = page.getByRole("status");
    await notice.evaluate(async (element) => {
      await Promise.all(
        element.getAnimations().map((animation) => animation.finished),
      );
    });
    expect(
      await notice.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const visible = document.elementFromPoint(
          bounds.x + bounds.width / 2,
          bounds.y + bounds.height / 2,
        );
        return (
          bounds.x >= 0 &&
          bounds.right <= window.innerWidth &&
          bounds.y >= 0 &&
          bounds.bottom <= window.innerHeight &&
          (visible === element || element.contains(visible))
        );
      }),
    ).toBe(true);
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^[a-f0-9-]{36}$/);
    const rows = await db.emailDispatch.findMany({ where: { organizationId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      state: "PENDING",
      attemptCount: 0,
      providerMessageId: null,
      deliveredAt: null,
    });
    expect(rows[0]!.payloadCiphertext).not.toContain(email);
    expect(
      await db.emailDispatchAttempt.count({
        where: { dispatchId: rows[0]!.id },
      }),
    ).toBe(0);
    await page.screenshot({
      path: testInfo.outputPath("email-queued-not-delivered.png"),
      animations: "disabled",
    });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.screenshot({
      path: testInfo.outputPath("email-queued-desktop.png"),
      animations: "disabled",
    });
  });
  test("shows verified delivery after actual signed HTTP ingress wins the send response race", async ({
    page,
    request,
  }, testInfo) => {
    const secret = process.env.STUVIN_TEST_EMAIL_RECEIPT_WEBHOOK_SECRET,
      key = process.env.STUVIN_TEST_EMAIL_PAYLOAD_ENCRYPTION_KEY;
    if (!secret?.startsWith("whsec_") || !key || !/^[a-f0-9]{64}$/.test(key))
      throw new Error(
        "Requires isolated receipt signing and payload encryption keys",
      );
    const button = await open(page);
    const queuedResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/inbox/delivery-logs" &&
        response.request().method() === "POST",
    );
    await button.click();
    const queued = await queuedResponse;
    expect(queued.status()).toBe(202);
    const { logId } = (await queued.json()) as { logId: string };
    const scope = { kind: "TENANT" as const, organizationId },
      journal = new EmailJournal({
        currentId: "isolated-email-v1",
        keys: { "isolated-email-v1": key },
      });
    let webhookStatus = 0,
      providerRequests = 0,
      signedBody = "",
      signedHeaders: Record<string, string> = {};
    const provider = createServer(async (req, res) => {
      try {
        let raw = "";
        for await (const chunk of req) raw += chunk.toString();
        const outgoing = JSON.parse(raw) as {
          to: string[];
          tags: Array<{ name: string; value: string }>;
        };
        providerRequests++;
        const id = String(req.headers["idempotency-key"]).slice(
            "email/".length,
          ),
          messageId = `http_receipt_${id}`;
        signedBody = JSON.stringify({
          type: "email.delivered",
          created_at: new Date().toISOString(),
          data: {
            email_id: messageId,
            created_at: new Date().toISOString(),
            to: outgoing.to,
            tags: {
              stuvin_journal: outgoing.tags.find(
                (tag) => tag.name === "stuvin_journal",
              )!.value,
            },
          },
        });
        const eventId = `msg_email_browser_${suffix}`,
          timestamp = String(Math.floor(Date.now() / 1000));
        signedHeaders = {
          "content-type": "application/json",
          "svix-id": eventId,
          "svix-timestamp": timestamp,
          "svix-signature": `v1,${createHmac(
            "sha256",
            Buffer.from(secret.slice(6), "base64"),
          )
            .update(`${eventId}.${timestamp}.${signedBody}`)
            .digest("base64")}`,
        };
        const receipt = await fetch(`${base}/api/webhooks/email/delivery`, {
          method: "POST",
          headers: signedHeaders,
          body: signedBody,
        });
        webhookStatus = receipt.status;
        await receipt.arrayBuffer();
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ id: messageId }));
      } catch {
        res.statusCode = 500;
        res.end("{}");
      }
    });
    try {
      await new Promise<void>((resolve) =>
        provider.listen(0, "127.0.0.1", resolve),
      );
      const address = provider.address();
      if (!address || typeof address === "string")
        throw new Error("No loopback provider fixture listener");
      const transport = new ResendJournalTransport(
        "explicit-browser-loopback-fixture",
        (_url, init) => fetch(`http://127.0.0.1:${address.port}`, init),
      );
      expect(await journal.dispatch(scope, logId, transport)).toMatchObject({
        state: "DELIVERED",
        success: true,
      });
      expect(webhookStatus).toBe(200);
      expect(providerRequests).toBe(1);
      const resumeResponse = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/inbox/delivery-logs" &&
          response.request().method() === "POST",
      );
      await button.click();
      const resumed = await resumeResponse;
      expect(resumed.status()).toBe(200);
      expect(await resumed.json()).toMatchObject({
        logId,
        status: "DELIVERED",
        success: true,
        deliveryConfirmed: true,
        providerMessageId: `http_receipt_${logId}`,
      });
      await expect(page.getByRole("status")).toHaveText(
        "Dịch vụ email đã xác nhận giao thư.",
      );
      const duplicate = await request.post(
        `${base}/api/webhooks/email/delivery`,
        { headers: signedHeaders, data: signedBody },
      );
      expect(duplicate.status()).toBe(200);
      expect(
        (
          await request.post(`${base}/api/webhooks/email/delivery`, {
            headers: signedHeaders,
            data: `${signedBody} `,
          })
        ).status(),
      ).toBe(401);
      expect(
        await db.emailDispatchProviderReceipt.count({
          where: { dispatchId: logId },
        }),
      ).toBe(1);
      expect(
        await db.emailDispatchAttempt.count({ where: { dispatchId: logId } }),
      ).toBe(1);
      expect(
        await db.emailDispatch.findUnique({ where: { id: logId } }),
      ).toMatchObject({
        state: "DELIVERED",
        deliveredAt: expect.any(Date),
        attemptCount: 1,
      });
      await page.screenshot({
        path: testInfo.outputPath("email-verified-delivery.png"),
        animations: "disabled",
      });
      await page
        .getByRole("button", { name: "Đóng cửa sổ soạn tin", exact: true })
        .click();
      await page
        .getByRole("link", { name: "Đối soát email", exact: true })
        .click();
      await expect(
        page.getByRole("heading", { name: "Đối soát email", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("row").filter({ hasText: "Đã giao" }),
      ).toHaveCount(1);
      await page
        .getByRole("button", { name: "Đối chiếu", exact: true })
        .click();
      await expect(
        page.getByRole("heading", { name: "Bằng chứng gửi và giao thư" }),
      ).toBeVisible();
      await expect(
        page.getByText(`http_receipt_${logId}`, { exact: true }).first(),
      ).toBeVisible();
      await expect(
        page.getByText("email.delivered · Đã cập nhật", { exact: true }),
      ).toBeVisible();

      const conflicting = JSON.parse(signedBody);
      conflicting.data.to = ["wrong@example.invalid"];
      const conflictBody = JSON.stringify(conflicting),
        conflictId = `msg_email_browser_${suffix}_conflict`,
        conflictTime = String(Math.floor(Date.now() / 1000));
      const conflict = await request.post(
        `${base}/api/webhooks/email/delivery`,
        {
          data: conflictBody,
          headers: {
            "content-type": "application/json",
            "svix-id": conflictId,
            "svix-timestamp": conflictTime,
            "svix-signature": `v1,${createHmac(
              "sha256",
              Buffer.from(secret.slice(6), "base64"),
            )
              .update(`${conflictId}.${conflictTime}.${conflictBody}`)
              .digest("base64")}`,
          },
        },
      );
      expect(conflict.status()).toBe(409);
      await page.getByRole("combobox").selectOption("ATTENTION");
      await expect(
        page.getByRole("row").filter({ hasText: "Cần đối soát" }),
      ).toHaveCount(1);
      await page
        .getByRole("button", { name: "Đối chiếu", exact: true })
        .click();
      await expect(
        page.getByText("email.delivered · Thông tin mâu thuẫn", {
          exact: true,
        }),
      ).toBeVisible();
      expect(providerRequests).toBe(1);
      expect(
        await db.emailDispatchAttempt.count({ where: { dispatchId: logId } }),
      ).toBe(1);
      await page.screenshot({
        path: testInfo.outputPath("email-review-desktop.png"),
        animations: "disabled",
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(
        page.getByRole("heading", { name: "Đối soát email", exact: true }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Đóng chi tiết", exact: true })
        .click();
      const mobileHistory = page.getByRole("list", {
        name: "Nhật ký email",
        exact: true,
      });
      await expect(
        mobileHistory.getByText("Đã giao", { exact: true }),
      ).toBeVisible();
      await expect(
        mobileHistory.getByText("Cần đối soát", { exact: true }),
      ).toBeVisible();
      await mobileHistory.scrollIntoViewIfNeeded();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: testInfo.outputPath("email-review-mobile.png"),
        animations: "disabled",
      });
      await mobileHistory
        .getByRole("button", { name: "Đối chiếu", exact: true })
        .click();
      await expect(
        page.getByText("email.delivered · Thông tin mâu thuẫn", {
          exact: true,
        }),
      ).toBeVisible();
    } finally {
      provider.closeAllConnections();
      await new Promise<void>((resolve) => provider.close(() => resolve()));
    }
  });
  test("checks the real provider record and applies an audited conflict resolution without resending", async ({
    page,
    request,
  }, testInfo) => {
    const endpoint = new URL(
      process.env.STUVIN_TEST_EMAIL_LOOKUP_ENDPOINT ?? "",
    );
    expect(["127.0.0.1", "localhost"]).toContain(endpoint.hostname);
    expect(endpoint.protocol).toBe("http:");
    const headers = {
      authorization: "Bearer isolated-read-only-lookup-fixture",
    };
    const before = await (
      await request.get(`${endpoint.origin}/stats`, { headers })
    ).json();
    const button = await open(page);
    await button.click();
    await expect(page.getByRole("status")).toContainText(
      "Yêu cầu email đã được lưu và đang chờ gửi.",
    );
    const row = await db.emailDispatch.findFirstOrThrow({
        where: { organizationId },
      }),
      key = process.env.STUVIN_TEST_EMAIL_PAYLOAD_ENCRYPTION_KEY!;
    const journal = new EmailJournal({
      currentId: "isolated-email-v1",
      keys: { "isolated-email-v1": key },
    });
    await journal.dispatch(
      { kind: "TENANT", organizationId },
      row.id,
      new ResendJournalTransport(
        "isolated-read-only-lookup-fixture",
        (_url, init) => fetch(`${endpoint.origin}/emails`, init),
      ),
    );
    const sent = await db.emailDispatch.findUniqueOrThrow({
        where: { id: row.id },
      }),
      eventId = `msg_email_browser_${suffix}_provider_conflict`,
      time = String(Math.floor(Date.now() / 1000));
    const raw = JSON.stringify({
      type: "email.delivered",
      created_at: new Date().toISOString(),
      data: {
        email_id: sent.providerMessageId,
        created_at: sent.firstAttemptAt!.toISOString(),
        to: ["wrong@example.invalid"],
        tags: { stuvin_journal: sent.deliveryKey },
      },
    });
    const signing = process.env.STUVIN_TEST_EMAIL_RECEIPT_WEBHOOK_SECRET!;
    expect(
      (
        await request.post(`${base}/api/webhooks/email/delivery`, {
          data: raw,
          headers: {
            "content-type": "application/json",
            "svix-id": eventId,
            "svix-timestamp": time,
            "svix-signature": `v1,${createHmac(
              "sha256",
              Buffer.from(signing.slice(6), "base64"),
            )
              .update(`${eventId}.${time}.${raw}`)
              .digest("base64")}`,
          },
        })
      ).status(),
    ).toBe(409);
    await page
      .getByRole("button", { name: "Đóng cửa sổ soạn tin", exact: true })
      .click();
    await page
      .getByRole("link", { name: "Đối soát email", exact: true })
      .click();
    await page.getByRole("button", { name: "Đối chiếu", exact: true }).click();
    await expect(
      page.getByText("email.delivered · Thông tin mâu thuẫn", { exact: true }),
    ).toBeVisible();
    const providerReview = page.getByRole("region", {
      name: "Xác minh với nhà cung cấp",
      exact: true,
    });
    await providerReview
      .getByRole("button", { name: "Kiểm tra với nhà cung cấp", exact: true })
      .click();
    await expect(providerReview.getByRole("status")).toContainText(
      "Bằng chứng provider khớp.",
    );
    expect(
      (await db.emailDispatch.findUniqueOrThrow({ where: { id: row.id } }))
        .state,
    ).toBe("SENT");
    await providerReview
      .getByRole("button", { name: "Áp dụng kết quả đã xác minh", exact: true })
      .click();
    await expect(providerReview.getByRole("status")).toContainText(
      "Đã áp dụng kết quả xác minh và lưu audit.",
    );
    await expect(
      page.getByRole("row").filter({ hasText: "Đã giao" }),
    ).toHaveCount(1);
    expect(
      await db.emailDispatch.findUniqueOrThrow({ where: { id: row.id } }),
    ).toMatchObject({
      state: "DELIVERED",
      deliveredAt: null,
      deliveryConfirmedAt: expect.any(Date),
      attemptCount: 1,
    });
    expect(
      (
        await db.emailDispatchProviderReceipt.findFirstOrThrow({
          where: { dispatchId: row.id },
        })
      ).status,
    ).toBe("IGNORED");
    expect(
      await db.auditLogBusiness.count({
        where: {
          organizationId,
          entityId: row.id,
          action: "email.provider_verified",
        },
      }),
    ).toBe(1);
    const after = await (
      await request.get(`${endpoint.origin}/stats`, { headers })
    ).json();
    expect(after.sends - before.sends).toBe(1);
    expect(after.sendRequests - before.sendRequests).toBe(1);
    expect(after.lookups - before.lookups).toBe(1);
    await page.setViewportSize({ width: 390, height: 844 });
    await page
      .getByRole("heading", { name: "Xác minh với nhà cung cấp", exact: true })
      .scrollIntoViewIfNeeded();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath("provider-resolution-mobile.png"),
      animations: "disabled",
    });
  });
  test("shows the 180-day history purge and preserves the expired command against replay", async ({
    page,
    context,
  }) => {
    const button = await open(page),
      queuedRequest = page.waitForRequest(
        (request) =>
          new URL(request.url()).pathname === "/api/inbox/delivery-logs" &&
          request.method() === "POST",
      );
    await button.click();
    const original = await queuedRequest;
    await expect(page.getByRole("status")).toContainText(
      "Yêu cầu email đã được lưu và đang chờ gửi.",
    );
    const row = await db.emailDispatch.findFirstOrThrow({
        where: { organizationId },
      }),
      old = new Date(Date.now() - 181 * 86400000);
    await db.emailDispatch.update({
      where: { id: row.id },
      data: { payloadExpiresAt: old },
    });
    await new EmailJournalMaintenance().run(
      { kind: "TENANT", organizationId },
      row.id,
    );
    // An explicitly aged closed-case fixture; runtime retention uses its own current clock.
    await db.emailDispatch.update({
      where: { id: row.id },
      data: { historyClosedAt: old },
    });
    expect(await new EmailHistoryRetention().run(1)).toMatchObject({
      journals: 1,
    });
    await page
      .getByRole("button", { name: "Đóng cửa sổ soạn tin", exact: true })
      .click();
    await page
      .getByRole("link", { name: "Đối soát email", exact: true })
      .click();
    await expect(
      page.getByRole("row").filter({ hasText: "Hết hạn" }),
    ).toHaveCount(1);
    await page.getByRole("button", { name: "Đối chiếu", exact: true }).click();
    await expect(
      page.getByText(
        "Lịch sử chi tiết của vụ đã kết thúc này đã đến hạn lưu 180 ngày.",
        { exact: false },
      ),
    ).toBeVisible();
    const replay = await context.request.post(
      `${base}/api/inbox/delivery-logs`,
      {
        headers: {
          origin: base,
          "idempotency-key": original.headers()["idempotency-key"]!,
        },
        data: original.postDataJSON(),
      },
    );
    expect(replay.status()).toBe(410);
    expect(await db.emailDispatch.count({ where: { organizationId } })).toBe(1);
    expect(
      await db.emailDispatchAttempt.count({ where: { dispatchId: row.id } }),
    ).toBe(0);
    await db.adminAuditLog.deleteMany({
      where: { targetId: row.id, action: "email.history_purged" },
    });
  });
  test("reuses the same command after losing the actual API response without creating a second journal", async ({
    page,
  }) => {
    const button = await open(page),
      keys: string[] = [];
    let first = true;
    await page.route("**/api/inbox/delivery-logs", async (route) => {
      keys.push(route.request().headers()["idempotency-key"] ?? "");
      if (first) {
        first = false;
        const response = await route.fetch();
        expect(response.status()).toBe(202);
        await route.abort("failed");
      } else await route.continue();
    });
    await button.click();
    await expect(page.getByRole("status")).toBeVisible();
    await expect(button).toBeEnabled();
    expect(await db.emailDispatch.count({ where: { organizationId } })).toBe(1);
    await button.click();
    await expect(page.getByRole("status")).toContainText(
      "Yêu cầu email đã được lưu và đang chờ gửi.",
    );
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
    expect(await db.emailDispatch.count({ where: { organizationId } })).toBe(1);
  });
  test("rejects a malformed success receipt and permits a real retry with the original key", async ({
    page,
  }) => {
    const button = await open(page),
      keys: string[] = [];
    let first = true;
    // Declared response fault only. The next request reaches the real route and PostgreSQL.
    await page.route("**/api/inbox/delivery-logs", async (route) => {
      keys.push(route.request().headers()["idempotency-key"] ?? "");
      if (first) {
        first = false;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: "{}",
        });
      } else await route.continue();
    });
    await button.click();
    await expect(page.getByRole("status")).toContainText(
      "Không nhận được xác nhận gửi email hợp lệ.",
    );
    expect(await db.emailDispatch.count({ where: { organizationId } })).toBe(0);
    await expect(button).toBeEnabled();
    await button.click();
    await expect(page.getByRole("status")).toContainText(
      "Yêu cầu email đã được lưu và đang chờ gửi.",
    );
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
    expect(await db.emailDispatch.count({ where: { organizationId } })).toBe(1);
  });
  test("creates a capacity-three Private Class and queues the real instructor assignment under tenant RLS", async ({
    context,
  }) => {
    const start = new Date(Date.now() + 72 * 3600_000),
      end = new Date(start.getTime() + 3600_000);
    const response = await context.request.post(`${base}/api/classes`, {
      headers: { origin: base },
      data: {
        name: "STUVIN Email Private Class",
        instructorProfileId: instructorId,
        startAt: start.toISOString(),
        endAt: end.toISOString(),
        classType: "PRIVATE_CLASS",
        isPrivate: true,
        maxCapacity: 3,
      },
    });
    expect(response.status()).toBe(201);
    const schedule = await db.classSchedule.findFirstOrThrow({
      where: { organizationId, name: "STUVIN Email Private Class" },
    });
    expect(schedule).toMatchObject({
      classType: "PRIVATE_CLASS",
      isPrivate: true,
      maxCapacity: 3,
      instructorProfileId: instructorId,
    });
    const rows = await db.emailDispatch.findMany({
      where: { organizationId, purpose: "teacher_assigned_to_class" },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      scope: "TENANT",
      state: "PENDING",
      attemptCount: 0,
      deliveredAt: null,
    });
    const listed = await context.request.get(`${base}/api/inbox/delivery-logs`);
    expect(listed.status()).toBe(200);
    const item = (await listed.json()).logs.find(
      (row: { id: string }) => row.id === rows[0]!.id,
    );
    expect(item).toMatchObject({
      recipientEmail: `${teacherId}@example.invalid`,
      status: "PENDING",
      payloadAvailable: true,
    });
  });
  test("records exact partial tuition through the real UI, retains the same intent across lost response/reload and rejects a malformed acknowledgement after full collection", async ({
    page,
  }, testInfo) => {
    const start = new Date(Date.now() + 96 * 3600_000);
    const schedule = await db.classSchedule.create({
      data: {
        organizationId,
        name: "STUVIN Tuition Cash Class",
        instructorProfileId: instructorId,
        startAt: start,
        endAt: new Date(start.getTime() + 3600_000),
        maxCapacity: 3,
        classType: "PRIVATE_CLASS",
        isPrivate: true,
        enrollmentFeeAmount: "9999",
        enrollmentFeeCurrency: "VND",
      },
    });
    const payer = await db.customerProfile.create({
      data: {
        organizationId,
        fullName: "STUVIN Cash Payer",
        email: "cash-payer@example.invalid",
      },
    });
    const enrollment = await db.enrollment.create({
      data: {
        organizationId,
        customerProfileId: payer.id,
        classScheduleId: schedule.id,
        status: "ATTENDED",
        enrollmentFeeAmountSnapshot: "100.02",
        enrollmentFeeCurrencySnapshot: "USD",
      },
    });
    const invoice = await db.invoice.create({
      data: {
        organizationId,
        customerProfileId: payer.id,
        sourceType: "ENROLLMENT",
        sourceId: enrollment.id,
        sourceKey: `enrollment:${enrollment.id}:activation`,
        amount: "100.02",
        currency: "USD",
        description: "STUVIN Actual Cash Fixture",
        pricingSourceType: "CLASS_SCHEDULE",
        pricingSourceId: schedule.id,
        paymentCode: `STV${randomUUID()}`,
      },
    });
    try {
      let rosterFailed = false;
      await page.route(/\/api\/classes\/tuition\?/, async (route) => {
        if (!rosterFailed) {
          rosterFailed = true;
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({
              error: "Declared database response outage",
            }),
          });
        } else await route.continue();
      });
      const commands: unknown[] = [];
      await page.route(
        /\/api\/classes\/tuition\/[^/]+\/collect$/,
        async (route) => {
          if (route.request().method() !== "POST") {
            await route.continue();
            return;
          }
          if (route.request().postDataJSON().amount === "0.0001") {
            await route.continue();
            return;
          }
          commands.push(route.request().postDataJSON());
          if (commands.length === 1) {
            const response = await route.fetch();
            expect(response.status()).toBe(200);
            await route.abort("failed");
          } else if (commands.length === 3) {
            const response = await route.fetch();
            expect(response.status()).toBe(200);
            await route.fulfill({
              status: 200,
              contentType: "application/json",
              body: "{}",
            });
          } else await route.continue();
        },
      );
      await page.goto(`${base}/classes?tab=tuition`);
      await page
        .getByRole("button", { name: "Sổ thu học viên", exact: true })
        .click();
      await expect(
        page
          .getByRole("region", { name: "Công nợ học phí", exact: true })
          .getByRole("alert"),
      ).toContainText("Không xác minh được dữ liệu công nợ");
      await expect(
        page.getByText(
          "Chứng từ đã đối chiếu trên toàn bộ kết quả lọc, tách theo tiền tệ",
          { exact: true },
        ),
      ).toHaveCount(0);
      await page.getByRole("button", { name: "Làm mới", exact: true }).click();
      const row = page
        .getByRole("row")
        .filter({ hasText: "STUVIN Cash Payer" });
      await expect(row).toContainText("100,02 USD");
      await expect(row).not.toContainText("9.999 VND");
      await row
        .getByRole("button", { name: "Thu học phí", exact: true })
        .click();
      const modal = page.getByRole("dialog", {
        name: "Xác nhận thu học phí",
        exact: true,
      });
      await expect(modal).toBeVisible();
      await expect(
        modal.getByLabel("Phương thức thu", { exact: true }),
      ).toHaveValue("");
      await modal
        .getByLabel("Số tiền thực nhận", { exact: true })
        .fill("0.0001");
      await modal
        .getByLabel("Phương thức thu", { exact: true })
        .selectOption("CASH");
      await modal.getByRole("checkbox").check();
      await modal
        .getByRole("button", { name: "Ghi nhận tiền đã thu", exact: true })
        .click();
      await expect(modal.getByRole("alert")).toContainText(
        "Số tiền, tiền tệ hoặc phương thức thu không hợp lệ",
      );
      await expect(
        modal.getByLabel("Số tiền thực nhận", { exact: true }),
      ).not.toHaveAttribute("readonly");
      await expect(
        modal.getByLabel("Số tiền thực nhận", { exact: true }),
      ).toHaveValue("0.0001");
      await expect(modal.getByRole("checkbox")).not.toBeChecked();
      expect(
        await db.payment.count({
          where: { organizationId, invoiceId: invoice.id },
        }),
      ).toBe(0);
      await modal
        .getByLabel("Số tiền thực nhận", { exact: true })
        .fill("30.12");
      await modal.getByRole("checkbox").check();
      await modal
        .getByRole("button", { name: "Ghi nhận tiền đã thu", exact: true })
        .click();
      await expect(modal.getByRole("alert")).toBeVisible();
      expect(
        await db.payment.count({
          where: { organizationId, invoiceId: invoice.id },
        }),
      ).toBe(1);
      await modal.getByRole("button", { name: "Đóng", exact: true }).click();
      await page.reload();
      await page
        .getByRole("button", { name: "Sổ thu học viên", exact: true })
        .click();
      await row
        .getByRole("button", { name: "Đối chiếu lệnh thu", exact: true })
        .click();
      await expect(
        modal.getByLabel("Số tiền thực nhận", { exact: true }),
      ).toHaveValue("30.12");
      await expect(
        modal.getByLabel("Số tiền thực nhận", { exact: true }),
      ).toHaveAttribute("readonly", "");
      await modal
        .getByRole("button", { name: "Thử lại cùng lệnh", exact: true })
        .click();
      await expect(modal).toHaveCount(0);
      expect(commands[1]).toEqual(commands[0]);
      await expect(row).toContainText("69,9 USD");
      expect(
        await db.payment.count({
          where: { organizationId, invoiceId: invoice.id },
        }),
      ).toBe(1);
      await row
        .getByRole("button", { name: "Thu học phí", exact: true })
        .click();
      await expect(
        modal.getByLabel("Số tiền thực nhận", { exact: true }),
      ).toHaveValue("69.9000");
      await modal
        .getByLabel("Phương thức thu", { exact: true })
        .selectOption("BANK_TRANSFER_MANUAL");
      await modal.getByRole("checkbox").check();
      await modal
        .getByRole("button", { name: "Ghi nhận tiền đã thu", exact: true })
        .click();
      await expect(modal.getByRole("alert")).toContainText(
        "Chưa nhận được xác nhận thanh toán hợp lệ",
      );
      expect(
        (await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } }))
          .status,
      ).toBe("PAID");
      await modal.getByRole("button", { name: "Đóng", exact: true }).click();
      await page.reload();
      await page
        .getByRole("button", { name: "Sổ thu học viên", exact: true })
        .click();
      await row
        .getByRole("button", { name: "Đối chiếu lệnh thu", exact: true })
        .click();
      await modal
        .getByRole("button", { name: "Thử lại cùng lệnh", exact: true })
        .click();
      await expect(modal).toHaveCount(0);
      expect(commands[3]).toEqual(commands[2]);
      expect(
        await db.payment.count({
          where: { organizationId, invoiceId: invoice.id },
        }),
      ).toBe(2);
      expect(
        (
          await db.enrollment.findUniqueOrThrow({
            where: { id: enrollment.id },
          })
        ).status,
      ).toBe("ATTENDED");
      await expect(row).toContainText("Đã thanh toán");
      await expect(
        row.getByRole("button", { name: "Gửi biên lai gần nhất", exact: true }),
      ).toBeVisible();
      await page.setViewportSize({ width: 390, height: 844 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: testInfo.outputPath("tuition-roster-mobile.png"),
        fullPage: true,
      });
    } finally {
      await db.paymentTransaction.deleteMany({
        where: { organizationId, invoiceId: invoice.id },
      });
      await db.payment.deleteMany({
        where: { organizationId, invoiceId: invoice.id },
      });
      await db.invoice.delete({ where: { id: invoice.id } });
      await db.enrollment.delete({ where: { id: enrollment.id } });
      await db.customerProfile.delete({ where: { id: payer.id } });
      await db.classSchedule.delete({ where: { id: schedule.id } });
    }
  });
  for (const fault of ["lost-response", "malformed-ack"] as const) {
    test(`issues an explicitly confirmed enrollment invoice and reconciles ${fault} after reload without creating money`, async ({
      page,
    }, testInfo) => {
      const start = new Date(Date.now() + 96 * 3600_000);
      const schedule = await db.classSchedule.create({
        data: {
          organizationId,
          name: `STUVIN Invoice ${fault}`,
          instructorProfileId: instructorId,
          startAt: start,
          endAt: new Date(start.getTime() + 3600_000),
          maxCapacity: 4,
          classType: "PRIVATE_CLASS",
          isPrivate: true,
          enrollmentFeeAmount: "9999",
          enrollmentFeeCurrency: "VND",
        },
      });
      const student = await db.customerProfile.create({
        data: { organizationId, fullName: `STUVIN Invoice Student ${fault}` },
      });
      const payer = await db.customerProfile.create({
        data: { organizationId, fullName: `STUVIN Invoice Guardian ${fault}` },
      });
      const relationship = await db.customerRelationship.create({
        data: {
          organizationId,
          customerId: payer.id,
          relatedCustomerId: student.id,
          relationshipType: "GUARDIAN",
          isFinancialContact: true,
          effectiveDate: new Date("2020-01-01"),
        },
      });
      const enrollment = await db.enrollment.create({
        data: {
          organizationId,
          customerProfileId: student.id,
          classScheduleId: schedule.id,
          status: "ATTENDED",
          enrollmentFeeAmountSnapshot: "100.02",
          enrollmentFeeCurrencySnapshot: "USD",
          pricingSourceType: "CLASS_SCHEDULE",
          pricingSourceId: schedule.id,
        },
      });
      try {
        const commands: unknown[] = [];
        await page.route(
          /\/api\/classes\/tuition\/[^/]+\/invoice$/,
          async (route) => {
            if (route.request().method() !== "POST") return route.continue();
            commands.push(route.request().postDataJSON());
            if (commands.length !== 1) return route.continue();
            const response = await route.fetch();
            expect(response.status()).toBe(200);
            if (fault === "lost-response") await route.abort("failed");
            else
              await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: "{}",
              });
          },
        );
        await page.goto(`${base}/classes?tab=tuition`);
        await page
          .getByRole("button", { name: "Sổ thu học viên", exact: true })
          .click();
        const row = page.getByRole("row").filter({ hasText: student.fullName });
        await expect(row).toContainText("Chưa lập hóa đơn");
        await row
          .getByRole("button", { name: "Lập hóa đơn", exact: true })
          .click();
        const modal = page.getByRole("dialog", {
          name: "Xác nhận lập hóa đơn",
          exact: true,
        });
        const payerInput = modal.getByRole("combobox", {
          name: "Người thanh toán",
          exact: true,
        });
        const deadline = modal.getByRole("combobox", {
          name: "Thời hạn thanh toán",
          exact: true,
        });
        await expect(payerInput).toHaveValue("");
        await expect(deadline).toHaveValue("");
        await payerInput.selectOption(`relationship:${relationship.id}`);
        const dueAt =
          fault === "lost-response" ? "2026-10-24T22:15:00.000Z" : null;
        if (dueAt) {
          await deadline.selectOption("DATE");
          await modal
            .getByLabel("Ngày giờ đến hạn · Australia/Sydney", { exact: true })
            .fill("2026-10-25T09:15");
        } else await deadline.selectOption("NONE");
        await modal
          .getByLabel("Căn cứ xác nhận thông tin thanh toán", { exact: true })
          .fill("Phụ huynh đã cung cấp thông tin lập hóa đơn này.");
        await modal
          .getByRole("button", { name: "Xem trước hóa đơn", exact: true })
          .click();
        const preview = modal.getByRole("region", {
          name: "Bản xem trước hóa đơn",
          exact: true,
        });
        await expect(preview).toContainText(payer.fullName);
        await expect(preview).toContainText("100,02");
        const issueButton = preview.getByRole("button", {
          name: "Lập hóa đơn",
          exact: true,
        });
        await expect(issueButton).toBeDisabled();
        await preview.getByRole("checkbox").check();
        await page.setViewportSize({ width: 390, height: 844 });
        expect(
          await modal.evaluate(
            (element) => element.scrollWidth <= element.clientWidth,
          ),
        ).toBe(true);
        await page.screenshot({
          path: testInfo.outputPath(`invoice-preview-${fault}.png`),
          fullPage: true,
        });
        await issueButton.click();
        await expect(
          modal.getByRole("button", {
            name: "Thử lại cùng yêu cầu",
            exact: true,
          }),
        ).toBeVisible();
        await expect(modal.getByRole("alert")).toBeVisible();
        expect(commands).toHaveLength(1);
        const agreement = await db.enrollmentBillingAgreement.findUniqueOrThrow(
          {
            where: {
              enrollmentId_organizationId: {
                enrollmentId: enrollment.id,
                organizationId,
              },
            },
            include: { invoice: { include: { lines: true, payments: true } } },
          },
        );
        expect(agreement.payerCustomerProfileId).toBe(payer.id);
        expect(agreement.financialRelationshipId).toBe(relationship.id);
        expect(agreement.amount.toFixed(4)).toBe("100.0200");
        expect(agreement.currency).toBe("USD");
        expect(agreement.dueAt?.toISOString() ?? null).toBe(dueAt);
        expect(agreement.invoice.customerProfileId).toBe(payer.id);
        expect(agreement.invoice.status).toBe("PENDING");
        expect(agreement.invoice.lines).toHaveLength(1);
        expect(agreement.invoice.payments).toHaveLength(0);
        await modal.getByRole("button", { name: "Đóng", exact: true }).click();
        await page.reload();
        await page
          .getByRole("button", { name: "Sổ thu học viên", exact: true })
          .click();
        await row
          .getByRole("button", { name: "Đối chiếu lập hóa đơn", exact: true })
          .click();
        await modal
          .getByRole("button", { name: "Thử lại cùng yêu cầu", exact: true })
          .click();
        await expect(modal).toHaveCount(0);
        expect(commands).toHaveLength(2);
        expect(commands[1]).toEqual(commands[0]);
        const [agreements, invoices, state, audit, events, payments] =
          await Promise.all([
            db.enrollmentBillingAgreement.count({
              where: { organizationId, enrollmentId: enrollment.id },
            }),
            db.invoice.count({
              where: {
                organizationId,
                sourceType: "ENROLLMENT",
                sourceId: enrollment.id,
              },
            }),
            db.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } }),
            db.auditLogBusiness.count({
              where: {
                organizationId,
                entityId: agreement.invoiceId,
                action: "ENROLLMENT_BILLING_RECORDED",
              },
            }),
            db.outboxEvent.count({
              where: {
                organizationId,
                aggregateId: agreement.invoiceId,
                eventType: "billing.enrollment_invoice_issued",
              },
            }),
            db.payment.count({
              where: { organizationId, invoiceId: agreement.invoiceId },
            }),
          ]);
        expect({ agreements, invoices, audit, events, payments }).toEqual({
          agreements: 1,
          invoices: 1,
          audit: 1,
          events: 1,
          payments: 0,
        });
        expect(state.status).toBe("ATTENDED");
        await expect(
          row.getByRole("button", {
            name: "Đối chiếu lập hóa đơn",
            exact: true,
          }),
        ).toHaveCount(0);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        ).toBe(true);
      } finally {
        const invoices = {
          organizationId,
          sourceType: "ENROLLMENT" as const,
          sourceId: enrollment.id,
        };
        await db.$transaction([
          db.enrollmentBillingAgreement.deleteMany({
            where: { organizationId, enrollmentId: enrollment.id },
          }),
          db.invoiceLine.deleteMany({ where: { invoice: invoices } }),
          db.invoice.deleteMany({ where: invoices }),
          db.enrollment.delete({ where: { id: enrollment.id } }),
          db.customerRelationship.delete({ where: { id: relationship.id } }),
          db.customerProfile.deleteMany({
            where: { id: { in: [student.id, payer.id] }, organizationId },
          }),
          db.classSchedule.delete({ where: { id: schedule.id } }),
        ]);
      }
    });
  }
  for (const fault of [
    "lost-response",
    "malformed-ack",
    "inconclusive-concurrency",
  ] as const) {
    test(`preserves exact tuition configuration through ${fault} and reload`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const name = `STUVIN Exact Configuration ${fault}`;
      const commands: unknown[] = [];
      await page.route(/\/api\/tuition-ledgers$/, async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        commands.push(route.request().postDataJSON());
        if (commands.length !== 1) return route.continue();
        // Only the response is faulted, after the actual API and PostgreSQL commit.
        const response = await route.fetch();
        expect(response.status()).toBe(201);
        if (fault === "lost-response") await route.abort("failed");
        else if (fault === "inconclusive-concurrency")
          await route.fulfill({
            status: 409,
            contentType: "application/json",
            body: JSON.stringify({
              error: "Có thay đổi đồng thời. Đối chiếu lại cùng mã lưu.",
              code: "TUITION_CONCURRENT_CHANGE",
              commandRejected: true,
            }),
          });
        else
          await route.fulfill({
            status: 201,
            contentType: "application/json",
            body: "{}",
          });
      });
      try {
        await page.goto(`${base}/tuition-ledgers`);
        await page
          .getByRole("button", { name: "Tạo sổ học phí mới", exact: true })
          .click();
        await page
          .getByLabel("Tên cấu hình học phí", { exact: true })
          .fill(name);
        await page.getByLabel("Tiền tệ (mã ISO)", { exact: true }).fill("USD");
        await page
          .getByLabel("Trần học phí (trống: không giới hạn)", { exact: true })
          .fill("900719925474099.12");
        await page.getByRole("button", { name: /Thêm kỳ thu/ }).click();
        await page
          .getByLabel("Thời hạn thanh toán 1", { exact: true })
          .fill("2027-01-10T09:15");
        await page
          .getByRole("combobox", { name: "Cách chia kỳ thu 1", exact: true })
          .selectOption("AMOUNT");
        await page.getByLabel("Số tiền (USD)", { exact: true }).fill("100.02");
        await page.getByRole("button", { name: /Thêm ưu đãi/ }).click();
        const discount = page.getByRole("dialog", {
          name: "Thêm quy tắc ưu đãi",
          exact: true,
        });
        await discount.getByLabel("Mức giảm", { exact: true }).fill("12.34");
        await discount
          .getByRole("button", { name: "Xác nhận", exact: true })
          .click();
        await expect(discount).not.toBeVisible();
        expect(commands).toHaveLength(0);
        await page
          .getByLabel("Phí mỗi trẻ (USD)", { exact: true })
          .fill("100.02");
        await page
          .getByLabel("Phí tối đa mỗi phụ huynh (USD)", { exact: true })
          .fill("200.04");
        await page
          .getByRole("combobox", { name: "Thời điểm thu phí", exact: true })
          .selectOption("AT_CHECKOUT");
        await page
          .getByLabel("Khoảng miễn phí đăng ký (ngày)", { exact: true })
          .fill("180");
        await page.getByRole("button", { name: "Lưu", exact: true }).click();
        await expect(
          page.getByRole("button", {
            name: "Đối chiếu lần lưu đang chờ",
            exact: true,
          }),
        ).toBeVisible();
        await expect
          .poll(() =>
            db.tuitionLedger.count({ where: { organizationId, name } }),
          )
          .toBe(1);
        await expect(
          page.getByRole("alert").filter({ hasText: /đối chiếu/i }),
        ).toContainText(/đối chiếu/i);
        await page.screenshot({
          path: testInfo.outputPath(`tuition-configuration-${fault}.png`),
          fullPage: true,
        });
        await page.reload();
        const retry = page.getByRole("button", {
          name: "Đối chiếu lần lưu đang chờ",
          exact: true,
        });
        await expect(retry).toBeVisible();
        await retry.click();
        await expect(retry).not.toBeVisible();
        expect(commands).toHaveLength(2);
        expect(commands[1]).toEqual(commands[0]);
        const ledger = await db.tuitionLedger.findFirstOrThrow({
          where: { organizationId, name },
          include: {
            installments: true,
            discounts: true,
            configurationRevisions: true,
          },
        });
        expect(ledger.totalTuitionPriceCap?.toFixed(4)).toBe(
          "900719925474099.1200",
        );
        expect(ledger.registrationFeePerChild?.toFixed(4)).toBe("100.0200");
        expect(ledger.registrationFeeTiming).toBe("AT_CHECKOUT");
        expect(ledger.noRegistrationFeeIntervalDays).toBe(180);
        expect(ledger.installments).toHaveLength(1);
        expect(ledger.installments[0]?.allocationMode).toBe("AMOUNT");
        expect(ledger.installments[0]?.dueAt.toISOString()).toBe(
          "2027-01-09T22:15:00.000Z",
        );
        expect(ledger.installments[0]?.amount?.toFixed(4)).toBe("100.0200");
        expect(ledger.discounts[0]?.discountValue.toFixed(4)).toBe("12.3400");
        expect(ledger.configurationVersion).toBe(1);
        expect(ledger.configurationRevisions).toHaveLength(1);
        expect(
          await db.auditLogBusiness.count({
            where: {
              organizationId,
              entityId: ledger.id,
              action: "TUITION_CONFIGURATION_CREATE",
            },
          }),
        ).toBe(1);
        expect(
          await db.outboxEvent.count({
            where: {
              organizationId,
              aggregateId: ledger.id,
              eventType: "billing.tuition_configuration_recorded",
            },
          }),
        ).toBe(1);
      } finally {
        await db.$transaction([
          db.tuitionConfigurationRevision.deleteMany({
            where: { organizationId, tuitionLedger: { name } },
          }),
          db.tuitionLedger.deleteMany({ where: { organizationId, name } }),
        ]);
      }
    });
  }

  test("toggles the real Tuitions app and protects its disabled route", async ({
    page,
  }) => {
    try {
      await page.goto(`${base}/apps`);
      await page
        .getByRole("heading", { name: "Tuitions", exact: true })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "Tuitions",
        exact: true,
      });
      await expect(dialog).toBeVisible();
      const disabledResponse = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/apps/app-tuitions" &&
          new URL(response.url()).searchParams.get("action") === "deactivate" &&
          response.request().method() === "PATCH",
      );
      await dialog
        .getByRole("button", { name: "Huỷ kích hoạt", exact: true })
        .click();
      const disabled = await disabledResponse;
      expect(disabled.status()).toBe(200);
      expect(await disabled.json()).toMatchObject({
        success: true,
        appId: "app-tuitions",
        organizationId,
        viewerUserId: userId,
        status: "INACTIVE",
      });
      await expect(dialog).not.toBeVisible();
      expect(
        (
          await db.appActivation.findUniqueOrThrow({
            where: {
              organizationId_appId: { organizationId, appId: "app-tuitions" },
            },
          })
        ).deactivatedAt,
      ).not.toBeNull();
      await page.goto(`${base}/tuition-ledgers`);
      // Dashboard layout blocks an initially disabled app before rendering its client view.
      await expect(page).toHaveURL(`${base}/dashboard`);
      await page.goto(`${base}/apps`);
      await page
        .getByRole("heading", { name: "Tuitions", exact: true })
        .click();
      await expect(dialog).toBeVisible();
      const enabledResponse = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/apps/app-tuitions" &&
          new URL(response.url()).searchParams.get("action") === "activate" &&
          response.request().method() === "PATCH",
      );
      await dialog
        .getByRole("button", { name: "Kích hoạt", exact: true })
        .click();
      const enabled = await enabledResponse;
      expect(enabled.status()).toBe(200);
      expect(await enabled.json()).toMatchObject({
        success: true,
        appId: "app-tuitions",
        organizationId,
        viewerUserId: userId,
        status: "ACTIVE",
      });
      await expect(
        dialog.getByRole("link", { name: "Mở ứng dụng", exact: true }),
      ).toBeVisible();
      await dialog
        .getByRole("link", { name: "Mở ứng dụng", exact: true })
        .click();
      await expect(page).toHaveURL(`${base}/tuition-ledgers`);
      await expect(
        page.getByRole("button", { name: "Tạo sổ học phí mới", exact: true }),
      ).toBeVisible();
      expect(
        (
          await db.appActivation.findUniqueOrThrow({
            where: {
              organizationId_appId: { organizationId, appId: "app-tuitions" },
            },
          })
        ).deactivatedAt,
      ).toBeNull();
    } finally {
      await db.appActivation.update({
        where: {
          organizationId_appId: { organizationId, appId: "app-tuitions" },
        },
        data: { deactivatedAt: null },
      });
    }
  });

  test("selects real Course and Semester rows and persists one exact configuration without changing Private Class capacity", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const name = `STUVIN Course Semester Ledger ${suffix}`;
    const rows = ["COURSE", "SEMESTER", "PRIVATE_CLASS"].map((classType) => ({
      id: `tuition_browser_assignment_${classType}_${suffix}`,
      organizationId,
      name: `STUVIN Pick ${classType}`,
      classType,
      maxCapacity: 3,
      startAt: new Date("2027-01-01T00:00:00Z"),
      endAt: new Date("2027-01-01T01:00:00Z"),
    }));
    await db.classSchedule.createMany({ data: rows });
    try {
      await page.goto(`${base}/tuition-ledgers`);
      await page
        .getByRole("button", { name: "Tạo sổ học phí mới", exact: true })
        .click();
      await page.getByLabel("Tên cấu hình học phí", { exact: true }).fill(name);
      const search = page.getByLabel("Tìm theo tên", { exact: true });
      await search.fill("STUVIN Pick");
      await search.press("Enter");
      await expect(
        page.getByRole("heading", {
          name: "Tạo cấu hình học phí",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("checkbox", { name: /STUVIN Pick COURSE/ }),
      ).toBeVisible();
      await page.getByRole("checkbox", { name: /STUVIN Pick COURSE/ }).check();
      await page
        .getByRole("checkbox", { name: /STUVIN Pick SEMESTER/ })
        .check();
      await expect(
        page.getByRole("checkbox", { name: /STUVIN Pick PRIVATE_CLASS/ }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("heading", { name: "Đã chọn (2/200)", exact: true }),
      ).toBeVisible();
      expect(
        await db.tuitionLedger.count({ where: { organizationId, name } }),
      ).toBe(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: testInfo.outputPath("tuition-course-semester-390.png"),
        fullPage: true,
      });
      const responsePromise = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/tuition-ledgers" &&
          response.request().method() === "POST",
      );
      await page.getByRole("button", { name: "Lưu", exact: true }).click();
      const response = await responsePromise;
      expect(response.status()).toBe(201);
      const ack = await response.json();
      await expect(
        page.getByRole("heading", {
          name: "Tạo cấu hình học phí",
          exact: true,
        }),
      ).not.toBeVisible();
      const ledger = await db.tuitionLedger.findUniqueOrThrow({
        where: { id: ack.id },
        include: { configurationRevisions: true, classSchedules: true },
      });
      expect(ledger.configurationVersion).toBe(1);
      expect(ledger.configurationRevisions).toHaveLength(1);
      expect(ledger.classSchedules.map((row) => row.id).sort()).toEqual(
        rows
          .slice(0, 2)
          .map((row) => row.id)
          .sort(),
      );
      expect(ledger.configurationRevisions[0]!.snapshot).toMatchObject({
        assignedClassScheduleIds: rows
          .slice(0, 2)
          .map((row) => row.id)
          .sort(),
      });
      expect(
        await db.classSchedule.findUniqueOrThrow({
          where: { id: rows[2]!.id },
        }),
      ).toMatchObject({
        classType: "PRIVATE_CLASS",
        tuitionLedgerId: null,
        maxCapacity: 3,
      });
      expect(
        await db.invoice.count({ where: { organizationId, sourceId: ack.id } }),
      ).toBe(0);
      expect(
        await db.payment.count({
          where: { organizationId, invoice: { sourceId: ack.id } },
        }),
      ).toBe(0);
    } finally {
      await db.$transaction([
        db.tuitionConfigurationRevision.deleteMany({
          where: { organizationId, tuitionLedger: { name } },
        }),
        db.tuitionLedger.deleteMany({ where: { organizationId, name } }),
        db.classSchedule.deleteMany({
          where: { organizationId, id: { in: rows.map((row) => row.id) } },
        }),
      ]);
    }
  });

  test("queues a payment receipt from the real tuition UI and rejects a malformed acknowledgement", async ({
    page,
    context,
  }) => {
    const start = new Date(Date.now() + 96 * 3600_000);
    const schedule = await db.classSchedule.create({
      data: {
        organizationId,
        name: "STUVIN Tuition Receipt Class",
        instructorProfileId: instructorId,
        startAt: start,
        endAt: new Date(start.getTime() + 3600_000),
        maxCapacity: 3,
        classType: "PRIVATE_CLASS",
        isPrivate: true,
        enrollmentFeeAmount: "12345.67",
        enrollmentFeeCurrency: "USD",
      },
    });
    const customer = await db.customerProfile.create({
      data: {
        organizationId,
        fullName: "STUVIN Tuition Payer",
        email: "tuition-payer@example.invalid",
      },
    });
    const enrollment = await db.enrollment.create({
      data: {
        organizationId,
        customerProfileId: customer.id,
        classScheduleId: schedule.id,
        status: "ATTENDED",
        enrollmentFeeAmountSnapshot: "12345.67",
        enrollmentFeeCurrencySnapshot: "USD",
      },
    });
    const invoice = await db.invoice.create({
      data: {
        organizationId,
        customerProfileId: customer.id,
        sourceType: "ENROLLMENT",
        sourceId: enrollment.id,
        sourceKey: `enrollment:${enrollment.id}:activation`,
        amount: "12345.67",
        currency: "USD",
        description: "STUVIN Tuition Receipt Fixture",
        pricingSourceType: "CLASS_SCHEDULE",
        pricingSourceId: schedule.id,
        status: "PAID",
        paidAt: new Date(),
        paymentCode: `STV${randomUUID()}`,
      },
    });
    const payment = await db.payment.create({
      data: {
        organizationId,
        invoiceId: invoice.id,
        amount: "12345.67",
        provider: "MANUAL",
        externalTransactionId: `tuition-ui:${randomUUID()}`,
        receivedAt: new Date(),
        metadata: { confirmedBy: userId },
      },
    });
    try {
      const messages: string[] = [];
      page.on("dialog", async (dialog) => {
        messages.push(dialog.message());
        await dialog.accept();
      });
      let first = true;
      await page.route(
        "**/api/classes/tuition/*/send-receipt",
        async (route) => {
          if (first) {
            first = false;
            // Explicit response fault; the subsequent request reaches the real route and PostgreSQL.
            await route.fulfill({
              status: 200,
              contentType: "application/json",
              body: "{}",
            });
          } else await route.continue();
        },
      );
      await page.goto(`${base}/classes?tab=tuition`);
      await page
        .getByRole("button", { name: "Sổ thu học viên", exact: true })
        .click();
      const row = page
        .getByRole("row")
        .filter({ hasText: "STUVIN Tuition Payer" });
      const button = row.getByRole("button", {
        name: "Gửi biên lai gần nhất",
        exact: true,
      });
      await expect(button).toBeVisible();
      await button.click();
      await expect
        .poll(() => messages.at(-1))
        .toBe("Không nhận được xác nhận email hợp lệ.");
      expect(
        await db.emailDispatch.count({
          where: { organizationId, purpose: "tuition_payment_receipt" },
        }),
      ).toBe(0);
      const responsePromise = page.waitForResponse(
        (response) =>
          response
            .url()
            .endsWith(`/api/classes/tuition/${enrollment.id}/send-receipt`) &&
          response.request().method() === "POST",
      );
      await button.click();
      const response = await responsePromise;
      expect(response.status()).toBe(202);
      const result = await response.json();
      expect(result).toMatchObject({
        queued: true,
        status: "PENDING",
        success: false,
        deliveryConfirmed: false,
      });
      await expect
        .poll(() => messages.at(-1))
        .toBe("Yêu cầu email đã được lưu và đang chờ gửi.");
      expect(
        await db.emailDispatch.findUnique({ where: { id: result.logId } }),
      ).toMatchObject({
        organizationId,
        purpose: "tuition_payment_receipt",
        state: "PENDING",
        attemptCount: 0,
        providerMessageId: null,
        deliveredAt: null,
        payloadCiphertext: expect.any(String),
      });
      expect(
        await db.auditLogBusiness.findFirst({
          where: {
            organizationId,
            entityId: result.logId,
            action: "TUITION_RECEIPT_QUEUED",
          },
        }),
      ).toMatchObject({
        metadata: expect.objectContaining({
          paymentId: payment.id,
          invoiceId: invoice.id,
          amount: "12345.67",
          currency: "USD",
        }),
      });
      const replay = await context.request.post(
        `${base}/api/classes/tuition/${enrollment.id}/send-receipt`,
        { headers: { origin: base } },
      );
      expect(replay.status()).toBe(202);
      expect(await replay.json()).toMatchObject({
        logId: result.logId,
        status: "PENDING",
      });
      expect(
        await db.emailDispatch.count({
          where: { organizationId, purpose: "tuition_payment_receipt" },
        }),
      ).toBe(1);
      expect(
        (
          await db.enrollment.findUniqueOrThrow({
            where: { id: enrollment.id },
          })
        ).status,
      ).toBe("ATTENDED");
    } finally {
      await db.payment.deleteMany({
        where: { organizationId, invoiceId: invoice.id },
      });
      await db.invoice.delete({ where: { id: invoice.id } });
      await db.enrollment.delete({ where: { id: enrollment.id } });
      await db.customerProfile.delete({ where: { id: customer.id } });
      await db.classSchedule.delete({ where: { id: schedule.id } });
    }
  });
});
