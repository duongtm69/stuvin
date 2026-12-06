import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { platformPrisma as db } from "@stuvin/db";
import { isolatedCustomerFixtureEnabled } from "../tests/helpers/customer-fixture";

const bcrypt = createRequire(
  new URL("../../../packages/auth/package.json", import.meta.url),
)("bcryptjs") as { hash(value: string, rounds: number): Promise<string> };
test.skip(
  !isolatedCustomerFixtureEnabled ||
    process.env.STUVIN_TEST_SERVER_ENV !== "production",
  "Requires isolated PostgreSQL and standalone production HTTP",
);
test.use({ locale: "vi-VN" });
test.describe("STUVIN responsive navigation through actual authentication and PostgreSQL", () => {
  const nonce = randomUUID().replaceAll("-", ""),
    org = `nav_browser_org_${nonce}`,
    slug = `nav-browser-${nonce}`,
    foreignOrg = `nav_browser_org_foreign_${nonce}`,
    foreignSlug = `nav-browser-foreign-${nonce}`,
    admin = `nav_browser_admin_${nonce}`,
    staff = `nav_browser_staff_${nonce}`,
    password = `STUVIN-${nonce}`;
  const base = `http://localhost:${process.env.STUVIN_TEST_SERVER_PORT || "4127"}`;
  const cookies = new Map<
    string,
    Parameters<BrowserContext["addCookies"]>[0]
  >();
  test.beforeAll(async ({ browser }) => {
    await db.organization.create({
      data: {
        id: org,
        slug,
        name: "STUVIN Navigation Studio",
        timezone: "Asia/Ho_Chi_Minh",
        planTier: "PRO",
        onboardingCompleted: true,
        settings: {
          customRoles: [
            {
              id: "navigation-class-reader",
              name: "STUVIN Class Reader",
              permissions: ["class.read"],
            },
          ],
        },
      },
    });
    await db.organization.create({
      data: {
        id: foreignOrg,
        slug: foreignSlug,
        name: "STUVIN Foreign Navigation Studio",
        timezone: "Asia/Ho_Chi_Minh",
        planTier: "PRO",
        onboardingCompleted: true,
      },
    });
    const now = new Date(),
      end = new Date(now.getTime() + 14 * 86400000);
    await db.platformSubscription.create({
      data: {
        organizationId: org,
        planTier: "PRO",
        billingCycle: "MONTHLY",
        status: "TRIAL",
        currentPeriodStart: now,
        currentPeriodEnd: end,
        trialEndsAt: end,
      },
    });
    await db.platformSubscription.create({
      data: {
        organizationId: foreignOrg,
        planTier: "PRO",
        billingCycle: "MONTHLY",
        status: "TRIAL",
        currentPeriodStart: now,
        currentPeriodEnd: end,
        trialEndsAt: end,
      },
    });
    const hash = await bcrypt.hash(password, 10);
    for (const userId of [admin, staff]) {
      await db.user.create({
        data: {
          id: userId,
          email: `${userId}@example.invalid`,
          name: "STUVIN Navigation Tester",
          emailVerified: true,
          accounts: {
            create: {
              providerId: "credential",
              accountId: userId,
              password: hash,
            },
          },
        },
      });
      await db.membership.create({
        data: {
          organizationId: org,
          userId,
          role: userId === admin ? "ADMIN" : "INSTRUCTOR",
          ...(userId === staff
            ? { customRoleId: "navigation-class-reader" }
            : {}),
        },
      });
    }
    await db.appActivation.createMany({
      data: ["app-classes", "app-inbox", "app-pos"].map((appId) => ({
        organizationId: org,
        appId,
        activatedBy: admin,
      })),
    });
    await db.appActivation.createMany({
      data: ["app-appointments", "app-self-checkin"].map((appId) => ({
        organizationId: org,
        appId,
        activatedBy: admin,
        deactivatedAt: new Date(),
      })),
    });
    for (const userId of [admin]) {
      const context = await browser.newContext({
        extraHTTPHeaders: { "x-tenant-slug": slug },
      });
      try {
        const response = await context.request.post(
          `${base}/api/auth/sign-in/email`,
          {
            headers: { origin: base },
            data: { email: `${userId}@example.invalid`, password },
          },
        );
        expect(response.status()).toBe(200);
        cookies.set(userId, await context.cookies());
      } finally {
        await context.close();
      }
    }
  });
  test.afterAll(async () => {
    await db.auditLogBusiness.deleteMany({
      where: { organizationId: { in: [org, foreignOrg] } },
    });
    await db.platformSubscription.deleteMany({
      where: { organizationId: { in: [org, foreignOrg] } },
    });
    await db.user.deleteMany({ where: { id: { in: [admin, staff] } } });
    await db.organization.deleteMany({
      where: { id: { in: [org, foreignOrg] } },
    });
  });
  async function open(
    page: Page,
    context: BrowserContext,
    who = admin,
    path = "/inbox",
  ) {
    await context.setExtraHTTPHeaders({ "x-tenant-slug": slug });
    await context.addCookies([
      ...(cookies.get(who) ?? []),
      { name: "stuvin_locale", value: "vi", url: base },
    ]);
    await context.route("**/*", (route) =>
      new URL(route.request().url()).hostname === "localhost"
        ? route.continue()
        : route.abort(),
    );
    await page.goto(`${base}${path}`);
    await expect(page).toHaveURL(`${base}${path}`);
  }
  const menu = (page: Page) =>
    page.getByRole("button", {
      name: /Open Navigation Drawer|Mở menu điều hướng/,
    });
  async function authenticateStaff(context: BrowserContext) {
    if (cookies.has(staff)) return;
    await context.setExtraHTTPHeaders({ "x-tenant-slug": slug });
    const login = await context.request.post(`${base}/api/auth/sign-in/email`, {
      headers: { origin: base },
      data: { email: `${staff}@example.invalid`, password },
    });
    expect(login.status()).toBe(200);
    cookies.set(staff, await context.cookies());
  }
  test("mobile modal contains keyboard focus, restores the opener and preserves the previous scroll lock", async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, context);
    await page.evaluate(() => {
      document.body.style.overflow = "clip";
    });
    await menu(page).click();
    const dialog = page.getByRole("dialog", {
      name: "Điều hướng studio",
      exact: true,
    });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    const close = dialog.getByRole("button", {
      name: "Đóng menu điều hướng",
      exact: true,
    });
    await expect(close).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    expect(
      await dialog.evaluate((el) => el.contains(document.activeElement)),
    ).toBe(true);
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await page.evaluate(() =>
      document.querySelector<HTMLElement>("main button")?.focus(),
    );
    expect(
      await dialog.evaluate((el) => el.contains(document.activeElement)),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(menu(page)).toBeFocused();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe(
      "clip",
    );
    await menu(page).click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(385, 400);
    await expect(dialog).toHaveCount(0);
    await expect(menu(page)).toBeFocused();
    await menu(page).click();
    await expect(dialog).toBeVisible();
    await dialog.locator('a[href="/inbox"]').click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(`${base}/inbox`);
    await menu(page).click();
    await expect(dialog).toBeVisible();
    await page.evaluate(() =>
      window.history.pushState(null, "", "?navigation=history"),
    );
    await expect(page).toHaveURL(`${base}/inbox?navigation=history`);
    await expect(dialog).toHaveCount(0);
    await expect(menu(page)).toBeFocused();
  });
  test("mobile menu fits 320px and opens an allowed class submenu without inactive apps or completed onboarding", async ({
    page,
    context,
  }, info) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await open(page, context);
    await menu(page).click();
    const dialog = page.getByRole("dialog", {
      name: "Điều hướng studio",
      exact: true,
    });
    await expect(dialog).toBeVisible();
    expect(
      await dialog.evaluate(
        (el) => el.getBoundingClientRect().right <= window.innerWidth,
      ),
    ).toBe(true);
    await expect(dialog.locator('a[href="/onboarding"]')).toHaveCount(0);
    await expect(dialog.locator('a[href="/appointments"]')).toHaveCount(0);
    const expand = dialog.getByRole("button", {
      name: "Mở mục Lớp học",
      exact: true,
    });
    await expand.click();
    await expect(
      dialog.getByRole("button", { name: "Đóng mục Lớp học", exact: true }),
    ).toHaveAttribute("aria-expanded", "true");
    await expect(dialog.locator('a[href="/checkin"]')).toHaveCount(0);
    const schedule = dialog.locator('a[href="/schedule"]');
    await expect(schedule).toBeVisible();
    await schedule.click();
    await expect(page).toHaveURL(`${base}/schedule`);
    await expect(dialog).toHaveCount(0);
    await menu(page).click();
    await page.screenshot({
      path: info.outputPath("navigation-mobile-320.png"),
      animations: "disabled",
    });
    await page.keyboard.press("Escape");
  });
  test("resize closes mobile modality and exposes the tablet sidebar without keeping the page locked", async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, context);
    await menu(page).click();
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(
      page.getByRole("dialog", { name: "Điều hướng studio", exact: true }),
    ).toHaveCount(0);
    expect(await page.evaluate(() => document.body.style.overflow)).not.toBe(
      "hidden",
    );
    const sidebar = page.getByRole("complementary", {
      name: "Điều hướng studio",
      exact: true,
    });
    await expect(sidebar).toBeVisible();
    await expect(sidebar).toHaveAttribute("data-collapsed", "true");
  });
  test("tablet flyout opens with the keyboard and Escape returns focus to its trigger", async ({
    page,
    context,
  }, info) => {
    await page.setViewportSize({ width: 768, height: 800 });
    await open(page, context);
    const sidebar = page.getByRole("complementary", {
        name: "Điều hướng studio",
        exact: true,
      }),
      classes = sidebar.getByRole("button", { name: "Lớp học", exact: true });
    await classes.focus();
    await page.keyboard.press("ArrowRight");
    const flyout = page.getByRole("region", { name: "Lớp học", exact: true });
    await expect(flyout).toBeVisible();
    await expect(flyout.locator('a[href="/schedule"]')).toBeFocused();
    await expect(flyout.locator('a[href="/checkin"]')).toHaveCount(0);
    const box = await flyout.boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(768);
    await page.screenshot({
      path: info.outputPath("navigation-tablet-768.png"),
      animations: "disabled",
    });
    await page.keyboard.press("Escape");
    await expect(flyout).toHaveCount(0);
    await expect(classes).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(flyout).toBeVisible();
    await flyout.locator('a[href="/schedule"]').click();
    await expect(page).toHaveURL(`${base}/schedule`);
    await expect(flyout).toHaveCount(0);
  });
  test("desktop sidebar keeps a chosen collapsed state during ordinary desktop resize and closes flyouts outside", async ({
    page,
    context,
  }, info) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, context);
    const sidebar = page.getByRole("complementary", {
      name: "Điều hướng studio",
      exact: true,
    });
    await expect(sidebar).toHaveAttribute("data-collapsed", "false");
    await sidebar
      .getByRole("button", {
        name: /Collapse sidebar|Thu gọn thanh điều hướng/,
      })
      .click();
    await expect(sidebar).toHaveAttribute("data-collapsed", "true");
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(sidebar).toHaveAttribute("data-collapsed", "true");
    await sidebar.getByRole("button", { name: "Lớp học", exact: true }).click();
    const flyout = page.getByRole("region", { name: "Lớp học", exact: true });
    await expect(flyout).toBeVisible();
    await page.locator("main").click({ position: { x: 400, y: 10 } });
    await expect(flyout).toHaveCount(0);
    await page.screenshot({
      path: info.outputPath("navigation-desktop-1440.png"),
      animations: "disabled",
    });
  });
  test("language selection retains a usable named mobile dialog after a real page reload", async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, context);
    await page
      .getByRole("button", { name: "Đổi ngôn ngữ", exact: true })
      .click();
    const opener = page.getByRole("button", {
      name: "Open Navigation Drawer",
      exact: true,
    });
    await expect(opener).toBeVisible();
    await opener.click();
    const dialog = page.getByRole("dialog", {
      name: "Studio navigation",
      exact: true,
    });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("button", {
        name: "Close navigation drawer",
        exact: true,
      }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();
  });
  test("restricted staff sees permitted navigation on both mobile and desktop with server routes still enforced", async ({
    page,
    context,
  }) => {
    await authenticateStaff(context);
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, context, staff, "/schedule");
    await menu(page).click();
    const dialog = page.getByRole("dialog", {
      name: "Điều hướng studio",
      exact: true,
    });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('a[href="/classes"]')).toBeVisible();
    await expect(dialog.locator('a[href="/settings"]')).toHaveCount(0);
    await expect(dialog.locator('a[href="/finance"]')).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1280, height: 800 });
    const sidebar = page.getByRole("complementary", {
      name: "Điều hướng studio",
      exact: true,
    });
    await expect(
      sidebar.getByRole("button", { name: "Lớp học", exact: true }),
    ).toBeVisible();
    await expect(sidebar.locator('a[href="/settings"]')).toHaveCount(0);
    await page.goto(`${base}/settings`);
    await expect(page).toHaveURL(`${base}/dashboard`);
  });
  test("a real custom reader cannot open the create query or use tuition configuration controls", async ({
    page,
    context,
  }) => {
    await authenticateStaff(context);
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, context, staff, "/classes?create=true");
    await expect(page.locator('main [role="alert"]')).toContainText(
      "Bạn không có quyền tạo lớp học.",
    );
    const denied = await context.request.post(`${base}/api/classes`, {
      headers: { origin: base },
      data: {},
    });
    expect(denied.status()).toBe(403);
    await page
      .getByRole("button", { name: "Quay lại lịch học", exact: true })
      .click();
    await expect(page).toHaveURL(`${base}/schedule`);
    await page.goto(`${base}/classes?tab=tuition`);
    await expect(
      page.getByRole("button", { name: "Danh mục sổ học phí", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Tạo sổ học phí mới/ }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Sổ thu học viên", exact: true }),
    ).toHaveCount(0);
    for (const path of ["/api/apps", "/api/apps/integrations"]) {
      const response = await context.request.get(`${base}${path}`, {
        headers: { "x-tenant-slug": foreignSlug },
      });
      expect(response.status()).toBe(403);
      const payload = await response.json();
      expect(payload).not.toHaveProperty("activeApps");
      expect(payload).not.toHaveProperty("integrations");
    }
  });
  test("deactivating every recorded app stays disabled in desktop shortcuts, navigation and route access", async ({
    page,
    context,
  }) => {
    await db.appActivation.updateMany({
      where: { organizationId: org },
      data: { deactivatedAt: new Date() },
    });
    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await open(page, context, admin, "/dashboard");
      const applications = await context.request.get(`${base}/api/apps`);
      expect(applications.status()).toBe(200);
      expect(await applications.json()).toMatchObject({
        totalActive: 0,
        activeApps: { "app-classes": false, "app-pos": false },
      });
      const sidebar = page.getByRole("complementary", {
        name: "Điều hướng studio",
        exact: true,
      });
      await expect(
        sidebar.getByRole("button", { name: "Lớp học", exact: true }),
      ).toHaveCount(0);
      await expect(sidebar.locator('a[href="/pos"]')).toHaveCount(0);
      await expect(page.locator('header a[href="/schedule"]')).toHaveCount(0);
      await expect(page.locator('header a[href="/pos"]')).toHaveCount(0);
      await page.goto(`${base}/schedule`);
      await expect(page).toHaveURL(`${base}/dashboard`);
    } finally {
      await db.appActivation.updateMany({
        where: {
          organizationId: org,
          appId: { in: ["app-classes", "app-inbox", "app-pos"] },
        },
        data: { deactivatedAt: null },
      });
    }
  });
});
