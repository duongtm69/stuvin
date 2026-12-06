import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { withTenantContext } from "@stuvin/db";
import { CreditService } from "../../../packages/credit/src/service.js";
import {
  customerFixture,
  isolatedCustomerFixtureEnabled,
} from "../tests/helpers/customer-fixture";

test.skip(
  !isolatedCustomerFixtureEnabled ||
    process.env.STUVIN_TEST_SERVER_ENV !== "production",
  "Requires isolated PostgreSQL roles and standalone production HTTP",
);
test.use({ locale: "vi-VN", timezoneId: "America/Los_Angeles" });
test.describe("STUVIN Class cancellation production HTTP and Chromium", () => {
  const fixture = customerFixture(),
    state = fixture.state,
    db = state.db,
    scope = { organizationId: state.organizationId };
  const base = `http://localhost:${process.env.STUVIN_TEST_SERVER_PORT || "4127"}`;
  let setupPromise: Promise<void> | undefined,
    pass = "",
    entitlement = "",
    waitingPass = "",
    waiter = "",
    waiterUser = "",
    booking = "",
    waitingId = "";
  async function setup() {
    await fixture.setup();
    await db.organization.update({
      where: { id: state.organizationId },
      data: {
        onboardingCompleted: true,
        timezone: "Australia/Sydney",
        currency: "AUD",
      },
    });
    await db.classSchedule.update({
      where: { id: state.scheduleId },
      data: {
        name: "STUVIN Private Class Cancellation",
        classType: "PRIVATE_CLASS",
        isPrivate: true,
        maxCapacity: 3,
        enableWaitlist: true,
        cancellationCutoffHours: 2,
        enrollmentFeeAmount: 100,
        enrollmentFeeCurrency: "AUD",
      },
    });
    pass = (
      await db.offering.create({
        data: {
          ...scope,
          name: "STUVIN Browser Credit",
          type: "CREDIT_PACK",
          status: "ACTIVE",
        },
      })
    ).id;
    entitlement = (
      await db.entitlement.create({
        data: {
          ...scope,
          customerId: state.customerId,
          offeringId: pass,
          status: "ACTIVE",
          initialCredits: 10,
          remainingCredits: 10,
        },
      })
    ).id;
    waiterUser = `class_browser_waiter_${randomUUID().replaceAll("-", "")}`;
    await db.user.create({
      data: {
        id: waiterUser,
        name: "STUVIN Browser Waiter",
        email: `${waiterUser}@example.invalid`,
      },
    });
    waiter = (
      await db.customerProfile.create({
        data: {
          ...scope,
          userId: waiterUser,
          fullName: "STUVIN Browser Waiter",
        },
      })
    ).id;
    await db.customerPortalAccess.create({
      data: { ...scope, userId: waiterUser, customerProfileId: waiter },
    });
    waitingPass = (
      await db.entitlement.create({
        data: {
          ...scope,
          customerId: waiter,
          offeringId: pass,
          status: "ACTIVE",
          initialCredits: 5,
          remainingCredits: 5,
        },
      })
    ).id;
    await db.featureFlag.create({
      data: { ...scope, key: "feature_customer_portal_enabled", enabled: true },
    });
  }
  test.beforeAll(() => {
    setupPromise = setup();
    return setupPromise;
  });
  test.beforeEach(async ({ context }) => {
    await db.notificationDelivery.deleteMany({ where: scope });
    await db.notification.deleteMany({ where: scope });
    await db.outboxEvent.deleteMany({ where: scope });
    await db.creditLedgerEntry.deleteMany({ where: scope });
    await db.enrollment.deleteMany({ where: scope });
    await db.entitlement.update({
      where: { id: entitlement },
      data: { remainingCredits: 10, version: 1 },
    });
    await db.entitlement.update({
      where: { id: waitingPass },
      data: { remainingCredits: 5, version: 1 },
    });
    const start = new Date(Date.now() + 48 * 3600000),
      end = new Date(start.getTime() + 3600000);
    await db.classSession.update({
      where: { id: state.sessionId },
      data: { startsAt: start, endsAt: end },
    });
    booking = (
      await db.enrollment.create({
        data: {
          ...scope,
          classScheduleId: state.scheduleId,
          classSessionId: state.sessionId,
          customerProfileId: state.customerId,
          status: "BOOKED",
          entitlementId: entitlement,
        },
      })
    ).id;
    waitingId = (
      await db.enrollment.create({
        data: {
          ...scope,
          classScheduleId: state.scheduleId,
          classSessionId: state.sessionId,
          customerProfileId: waiter,
          status: "WAITLISTED",
          waitlistPosition: 1,
        },
      })
    ).id;
    await withTenantContext(state.organizationId, (tx) =>
      CreditService.consumeCreditForBooking(tx, {
        ...scope,
        customerId: state.customerId,
        bookingId: booking,
        entitlementId: entitlement,
        idempotencyKey: `browser_debit_${booking}`,
        sessionStartTime: start,
        sessionEndTime: end,
      }),
    );
    await context.addCookies([
      {
        name: "better-auth.session_token",
        value: state.cookie.slice("better-auth.session_token=".length),
        url: base,
      },
      { name: "NEXT_LOCALE", value: "vi", url: base },
    ]);
    await context.route("**/*", (route) =>
      new URL(route.request().url()).hostname === "localhost"
        ? route.continue()
        : route.abort(),
    );
  });
  test.afterAll(async () => {
    await setupPromise?.catch(() => {});
    await db.notificationDelivery.deleteMany({ where: scope });
    await db.notification.deleteMany({ where: scope });
    await db.outboxEvent.deleteMany({ where: scope });
    await db.creditLedgerEntry.deleteMany({ where: scope });
    await db.enrollment.deleteMany({ where: scope });
    await db.entitlement.deleteMany({ where: scope });
    await db.offering.deleteMany({ where: { id: pass } });
    await db.featureFlag.deleteMany({ where: scope });
    await fixture.cleanup();
    await db.user.deleteMany({ where: { id: waiterUser } });
  });
  test("cancels from the actual UI once, restores its debit and atomically promotes a waiter while keeping capacity three", async ({
    page,
  }, testInfo) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${base}/customer/classes`);
    await page
      .getByRole("button", { name: "Hủy đặt chỗ", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Xác nhận hủy đặt chỗ" });
    await expect(dialog).toContainText("STUVIN Private Class Cancellation");
    // This rehearsal has no published store URLs. Do not invite downloads to placeholders.
    await expect(
      page.getByRole("region", {
        name: "Đặt chỗ nhanh chóng trên ứng dụng STUVIN",
      }),
    ).toHaveCount(0);
    await expect(
      page.locator('a[href="#app-store"], a[href="#google-play"]'),
    ).toHaveCount(0);
    await expect(page.locator('img[src*="qrserver.com"]')).toHaveCount(0);
    let posts = 0;
    page.on("request", (request) => {
      if (
        request.url().endsWith("/api/customer/cancel") &&
        request.method() === "POST"
      )
        posts++;
    });
    const response = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/customer/cancel") &&
        response.request().method() === "POST",
    );
    await dialog
      .getByRole("button", { name: "Xác nhận hủy", exact: true })
      .evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
    expect((await response).status()).toBe(200);
    await expect(dialog).not.toBeVisible();
    await expect(page.getByText("Đã hủy sớm", { exact: true })).toBeVisible();
    expect(posts).toBe(1);
    expect(
      await db.entitlement.findUnique({ where: { id: entitlement } }),
    ).toMatchObject({ remainingCredits: 10 });
    expect(
      await db.entitlement.findUnique({ where: { id: waitingPass } }),
    ).toMatchObject({ remainingCredits: 4 });
    expect(
      await db.enrollment.findUnique({ where: { id: waitingId } }),
    ).toMatchObject({ status: "BOOKED" });
    expect(
      await db.classSchedule.findUnique({ where: { id: state.scheduleId } }),
    ).toMatchObject({ maxCapacity: 3, isPrivate: true });
    expect(
      await db.notificationDelivery.count({
        where: { ...scope, status: "PENDING", providerMessageId: null },
      }),
    ).toBe(4);
    await page.screenshot({
      path: testInfo.outputPath("private-class-cancelled-credit-restored.png"),
    });
    expect(errors).toEqual([]);
  });
  test("retries a committed cancellation after a lost response without restoring or promoting twice", async ({
    page,
  }) => {
    await page.goto(`${base}/customer/classes`);
    await page
      .getByRole("button", { name: "Hủy đặt chỗ", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Xác nhận hủy đặt chỗ" }),
      keys: string[] = [];
    await page.route("**/api/customer/cancel", async (route) => {
      keys.push(route.request().headers()["idempotency-key"] ?? "");
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      if (keys.length === 1) await route.abort("failed");
      else await route.fulfill({ response });
    });
    const submit = dialog.getByRole("button", {
      name: "Xác nhận hủy",
      exact: true,
    });
    await submit.click();
    await expect(submit).toBeEnabled();
    expect(keys).toHaveLength(1);
    await submit.click();
    await expect(dialog).not.toBeVisible();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[0]).toBe(keys[1]);
    expect(
      await db.creditLedgerEntry.count({
        where: { ...scope, type: "CREDIT_RESTORED", sourceId: booking },
      }),
    ).toBe(1);
    expect(
      await db.creditLedgerEntry.count({
        where: { ...scope, type: "CREDIT_CONSUMED", sourceId: waitingId },
      }),
    ).toBe(1);
  });
  test("cancels through Portal middleware using the same cutoff and exact debit lineage", async ({
    request,
  }) => {
    const response = await request.post(`${base}/api/portal/bookings/cancel`, {
      headers: {
        Cookie: state.cookie,
        Origin: "stuvin://",
        "x-tenant-id": state.organizationId,
        "x-tenant-slug": state.organizationId,
        "Idempotency-Key": `portal_class_cancel_${booking}`,
      },
      data: {
        customerProfileId: state.customerId,
        bookingType: "CLASS_ENROLLMENT",
        bookingId: booking,
      },
    });
    expect(response.status()).toBe(200);
    expect((await response.json()).data).toMatchObject({
      id: booking,
      status: "CANCELLED_EARLY",
      refundedCredit: true,
    });
    expect(
      await db.entitlement.findUnique({ where: { id: entitlement } }),
    ).toMatchObject({ remainingCredits: 10 });
  });
});
