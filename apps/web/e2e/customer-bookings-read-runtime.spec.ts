import { test, expect } from "@playwright/test";
import {
  customerFixture,
  isolatedCustomerFixtureEnabled,
} from "../tests/helpers/customer-fixture";

test.skip(
  !isolatedCustomerFixtureEnabled ||
    process.env.STUVIN_TEST_SERVER_ENV !== "production",
  "Requires isolated PostgreSQL roles and production standalone HTTP",
);
test.use({ locale: "vi-VN", timezoneId: "America/Los_Angeles" });

test.describe("STUVIN bookings read production UI", () => {
  const fixture = customerFixture(),
    secondary = customerFixture();
  const state = fixture.state,
    db = state.db;
  const base = `http://localhost:${process.env.STUVIN_TEST_SERVER_PORT || "4127"}`;
  let setupPromise: Promise<void> | undefined,
    firstId = "";
  const day = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const startAt = new Date(`${day}T03:00:00.000Z`);
  async function setup() {
    await fixture.setup();
    await secondary.setup();
    await db.organization.update({
      where: { id: state.organizationId },
      data: {
        timezone: "Australia/Sydney",
        currency: "AUD",
        onboardingCompleted: true,
      },
    });
    await db.customerPortalAccess.create({
      data: {
        organizationId: secondary.state.organizationId,
        userId: state.userId,
        customerProfileId: secondary.state.customerId,
      },
    });
    const offering = await db.offering.create({
      data: {
        organizationId: state.organizationId,
        name: "STUVIN Read Appointment",
        type: "SERVICE",
        status: "ACTIVE",
      },
    });
    const locationId = (
      await db.classSchedule.findUniqueOrThrow({
        where: { id: state.scheduleId },
      })
    ).locationId!;
    const common = {
      organizationId: state.organizationId,
      customerId: state.customerId,
      customerProfileId: state.customerId,
      offeringId: offering.id,
      instructorProfileId: state.instructorId,
      locationId,
      durationMinutes: 60,
      currency: "AUD",
      priceAmount: "125.25",
    };
    firstId = (
      await db.appointment.create({
        data: {
          ...common,
          status: "REQUESTED",
          startAt,
          endAt: new Date(startAt.getTime() + 3600000),
          notes: "STUVIN authorized appointment note",
        },
      })
    ).id;
    await db.appointment.createMany({
      data: Array.from({ length: 51 }, (_, index) => ({
        ...common,
        status: "CONFIRMED" as const,
        startAt: new Date(startAt.getTime() + (index + 1) * 86400000),
        endAt: new Date(startAt.getTime() + (index + 1) * 86400000 + 3600000),
      })),
    });
    await db.appointment.create({
      data: {
        ...common,
        status: "REQUESTED",
        priceAmount: null,
        startAt: new Date(Date.now() - 2 * 86400000),
        endAt: new Date(Date.now() - 2 * 86400000 + 3600000),
      },
    });
    await db.appointment.create({
      data: {
        ...common,
        status: "HELD",
        holdExpiresAt: new Date(Date.now() - 60000),
        startAt: new Date(startAt.getTime() + 80 * 86400000),
        endAt: new Date(startAt.getTime() + 80 * 86400000 + 3600000),
      },
    });
    await db.appointment.create({
      data: {
        ...common,
        status: "NO_SHOW",
        startAt: new Date(startAt.getTime() + 81 * 86400000),
        endAt: new Date(startAt.getTime() + 81 * 86400000 + 3600000),
      },
    });
  }
  test.beforeAll(() => {
    setupPromise = setup();
    return setupPromise;
  });
  test.beforeEach(async ({ context }) => {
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
    await db.appointment.deleteMany({
      where: { organizationId: state.organizationId },
    });
    await db.offering.deleteMany({
      where: { organizationId: state.organizationId },
    });
    await fixture.cleanup();
    await secondary.cleanup();
  });
  test("renders studio time in card and detail, paginates, and preserves stored statuses", async ({
    page,
  }, testInfo) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${base}/customer/appointments`);
    const first = page
      .locator("div.p-5")
      .filter({
        has: page.getByRole("heading", {
          name: "STUVIN Read Appointment",
          exact: true,
        }),
      })
      .first();
    await expect(first).toContainText("14:00");
    await expect(first).toContainText("Australia/Sydney");
    await expect(first).toContainText("Chờ studio xác nhận");
    await first.getByRole("button", { name: "Xem chi tiết" }).click();
    const detail = page.getByRole("dialog", { name: "Chi tiết lịch hẹn" });
    await expect(detail).toContainText("14:00");
    await expect(detail).toContainText("STUVIN authorized appointment note");
    await page.screenshot({
      path: testInfo.outputPath("bookings-detail-studio-time.png"),
    });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Xem thêm lịch hẹn" }).click();
    await expect(page.getByText(/Đã tải 55 lịch hẹn/)).toBeVisible();
    await expect(
      page.getByRole("heading", {
        name: "STUVIN Read Appointment",
        exact: true,
      }),
    ).toHaveCount(55);
    await expect(
      page.getByText("Hết hạn giữ lịch", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Vắng mặt", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Đã hoàn thành \(0\)/ }),
    ).toBeVisible();
    expect(
      (await db.appointment.findUniqueOrThrow({ where: { id: firstId } }))
        .status,
    ).toBe("REQUESTED");
    await page.screenshot({
      path: testInfo.outputPath("bookings-studio-time-statuses.png"),
    });
    expect(errors).toEqual([]);
  });
  test("closes the current detail on a studio switch", async ({ page }) => {
    await page.goto(`${base}/customer/appointments`);
    await page.getByRole("button", { name: "Xem chi tiết" }).first().click();
    await expect(
      page.getByRole("dialog", { name: "Chi tiết lịch hẹn" }),
    ).toBeVisible();
    await page.locator("select").selectOption(secondary.state.organizationId);
    await expect(
      page.getByRole("dialog", { name: "Chi tiết lịch hẹn" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", {
        name: "STUVIN Read Appointment",
        exact: true,
      }),
    ).toHaveCount(0);
  });
  test("removes an open detail after a real permission error and exposes retry", async ({
    page,
  }) => {
    await page.goto(`${base}/customer/appointments`);
    await page.locator("select").selectOption(state.organizationId);
    await page.getByRole("button", { name: "Xem chi tiết" }).first().click();
    await expect(
      page.getByRole("dialog", { name: "Chi tiết lịch hẹn" }),
    ).toBeVisible();
    await db.customerPortalAccess.updateMany({
      where: { organizationId: state.organizationId },
      data: { status: "REVOKED" },
    });
    try {
      const rejected = page.waitForResponse(
        (response) =>
          response.url().includes("/api/customer/bookings?") &&
          response.status() === 403,
      );
      await page.evaluate(() => {
        window.dispatchEvent(new Event("visibilitychange"));
      });
      await rejected;
      const readError = page
        .getByRole("alert")
        .filter({ hasText: "Không thể tải lịch hẹn" });
      await expect(readError).toContainText("Không thể tải lịch hẹn");
      await expect(
        page.getByRole("dialog", { name: "Chi tiết lịch hẹn" }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("heading", {
          name: "STUVIN Read Appointment",
          exact: true,
        }),
      ).toHaveCount(0);
      await db.customerPortalAccess.updateMany({
        where: { organizationId: state.organizationId },
        data: { status: "ACTIVE" },
      });
      await page.getByRole("button", { name: "Thử lại", exact: true }).click();
      await expect(readError).toHaveCount(0);
      await expect(
        page.getByRole("dialog", { name: "Chi tiết lịch hẹn" }),
      ).toHaveCount(0);
      await expect(
        page
          .getByRole("heading", {
            name: "STUVIN Read Appointment",
            exact: true,
          })
          .first(),
      ).toBeVisible();
    } finally {
      await db.customerPortalAccess.updateMany({
        where: { organizationId: state.organizationId },
        data: { status: "ACTIVE" },
      });
    }
  });
});
