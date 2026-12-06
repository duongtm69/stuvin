import { configureAppointmentCatalogFixture, cleanupAppointmentCatalogFixture } from '../tests/helpers/appointment-catalog-fixture';
import { createHash, createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { test, expect, type Page, type Locator } from "@playwright/test";
import { createApiClient, type ApiClient, type CustomerBookingsPage } from "@stuvin/api-client";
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

test.describe("STUVIN Appointment production HTTP and Chromium", () => {
  const fixture = customerFixture(),
    state = fixture.state,
    db = state.db;
  const base = `http://localhost:${process.env.STUVIN_TEST_SERVER_PORT || "4127"}`;
  let serviceProfileId = "", boardId = "";
  let staffSessionId = "";
  let offering = "",
    price = "",
    location = "",
    client: ApiClient,
    setupPromise: Promise<void> | undefined;
  const day = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  async function setup() {
    await fixture.setup();
    await db.organization.update({
      where: { id: state.organizationId },
      data: {
        currency: "AUD",
        timezone: "Australia/Sydney",
        onboardingCompleted: true,
      },
    });
    location = (
      await db.classSchedule.findUniqueOrThrow({
        where: { id: state.scheduleId },
      })
    ).locationId!;
    offering = (
      await db.offering.create({
        data: {
          organizationId: state.organizationId,
          name: "STUVIN Production Appointment",
          type: "SERVICE",
          status: "ACTIVE",
        },
      })
    ).id;
    price = (
      await db.offeringPrice.create({
        data: {
          organizationId: state.organizationId,
          offeringId: offering,
          amount: "125.25",
          currency: "AUD",
          effectiveFrom: new Date(Date.now() - 86400000),
        },
      })
    ).id;
    await db.membership.create({
      data: {
        organizationId: state.organizationId,
        userId: state.staffId,
        role: "ADMIN",
      },
    });
    await db.featureFlag.createMany({ data: ['feature_appointments_enabled', 'feature_customer_portal_enabled'].map(key => ({ organizationId: state.organizationId, key, enabled: true })) });
    const configured = await configureAppointmentCatalogFixture(db, state.organizationId, state.staffId, offering,{instructorId:state.instructorId,locationId:location});
    serviceProfileId = configured.id;boardId=configured.boardId;
    staffSessionId = configured.staffSessionId;
    client = createApiClient({
      baseUrl: base,
      getHeaders: () => ({
        Cookie: state.cookie,
        Origin: "stuvin://",
        "x-tenant-id": state.organizationId,
        "x-tenant-slug": state.organizationId,
      }),
    });
  }
  async function quotedInput(startAt: string) {
    const response = await client.portal.appointmentQuote({ organizationId: state.organizationId, boardId, serviceId: serviceProfileId,
      instructorId: state.instructorId, locationId: location, roomId: null, resourceIds: [], addons: [], startAt });
    return { appointmentServiceId: offering, teacherId: state.instructorId, organizationId: state.organizationId, locationId: location,
      startAt: response.data.terms.startAt, durationMinutes: response.data.terms.durationMinutes, catalogQuoteId: response.data.id, catalogQuoteHash: response.data.hash };
  }
  async function quoteSelection(page: Page, dialog: Locator, startAt: string) {
    const response = page.waitForResponse(response => response.url().endsWith('/api/customer/appointment-quotes') && response.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'Xem giá và kiểm tra khung giờ', exact: true }).click();
    const quoted = await response;
    expect(quoted.status()).toBe(201);
    const { data } = await quoted.json();
    expect(data).toMatchObject({ available: true, terms: { amount: '125.2500', currency: 'AUD', durationMinutes: 60, startAt } });
    await expect(dialog.getByText('Khung giờ đang trống. Hệ thống sẽ kiểm tra lại khi đặt lịch.', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Xác nhận gửi yêu cầu', exact: true })).toBeEnabled();
    return data;
  }
  async function chooseLiveSlot(page: Page, dialog: Locator, startAt: string) {
    const quoteCount = await db.appointmentCatalogQuote.count({ where: { organizationId: state.organizationId } });
    const appointmentCount = await db.appointment.count({ where: { organizationId: state.organizationId } });
    const response = page.waitForResponse(response => response.url().endsWith('/api/customer/appointment-slots')
      && response.request().method()==='POST' && response.request().postDataJSON()?.date===day);
    await dialog.getByLabel('Ngày tập hẹn').fill(day);
    const actual = await response;
    expect(actual.status()).toBe(200);
    expect(actual.headers()['cache-control']).toBe('private, no-store');
    const { data } = await actual.json();
    expect(data).toMatchObject({ organizationId: state.organizationId, date: day, durationMinutes: 60,
      board: { id: boardId, timezone: 'Australia/Sydney' } });
    expect(data.slots).toEqual(expect.arrayContaining([expect.objectContaining({ startAt, utcOffsetMinutes: 660 })]));
    expect(await db.appointmentCatalogQuote.count({ where: { organizationId: state.organizationId } })).toBe(quoteCount);
    expect(await db.appointment.count({ where: { organizationId: state.organizationId } })).toBe(appointmentCount);
    await dialog.getByLabel('Khung giờ trống tại studio').selectOption(startAt);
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
    await cleanupAppointmentCatalogFixture(state.organizationId);
    const scope = { organizationId: state.organizationId };
    await db.notificationDelivery.deleteMany({ where: scope });
    await db.notification.deleteMany({ where: scope });
    await db.outboxEvent.deleteMany({ where: scope });
    await db.appointmentResource.deleteMany({ where: scope });
    await db.appointment.deleteMany({ where: scope });
    await db.offeringPrice.deleteMany({ where: scope });
    await db.offering.deleteMany({ where: scope });
    await db.featureFlag.deleteMany({ where: scope });
    await fixture.cleanup();
  });
  test("books once from the real UI with studio timezone and pending delivery commands", async ({
    page,
  }, testInfo) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${base}/customer/appointments`);
    await page
      .getByRole("button", { name: "Đặt lịch hẹn dịch vụ", exact: true })
      .first()
      .click();
    const dialog = page.getByRole("dialog", { name: "Đặt lịch dịch vụ" });
    await dialog.getByLabel("Bảng lịch đặt hẹn").selectOption(boardId);
    await expect(
      dialog.getByRole("button", { name: /STUVIN Production Appointment/ }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: /STUVIN Fixture Coach/ }).click();
    await chooseLiveSlot(page, dialog, `${day}T03:00:00.000Z`);
    await expect(dialog.getByText(/Giờ theo Australia\/Sydney/)).toBeVisible();
    await expect(dialog.getByText(`${day} (14:00 (UTC+11:00)) · Australia/Sydney`, {exact:true})).toBeVisible();
    await quoteSelection(page, dialog, `${day}T03:00:00.000Z`);
    let posts = 0;
    page.on("request", (request) => {
      if (
        request.url().endsWith("/api/customer/book") &&
        request.method() === "POST"
      )
        posts++;
    });
    const response = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/customer/book") &&
        response.request().method() === "POST",
    );
    await dialog
      .getByRole("button", { name: "Xác nhận gửi yêu cầu", exact: true })
      .evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
    const saved = await response;
    expect(saved.status()).toBe(200);
    const result = await saved.json();
    await expect(dialog).not.toBeVisible();
    expect(posts).toBe(1);
    const appointment = await db.appointment.findUniqueOrThrow({
      where: { id: result.bookingId },
    });
    expect(appointment.startAt.toISOString()).toBe(`${day}T03:00:00.000Z`);
    expect(appointment).toMatchObject({ status: "REQUESTED", currency: "AUD" });
    expect(appointment.priceAmount?.toString()).toBe("125.25");
    expect(
      await db.notificationDelivery.count({
        where: {
          organizationId: state.organizationId,
          status: "PENDING",
          notification: { sourceEventId: appointment.id },
        },
      }),
    ).toBe(4);
    await page.screenshot({
      path: testInfo.outputPath("appointment-request-saved.png"),
    });
    await page.setViewportSize({ width: 375, height: 812 });
    const card = page.locator('div.p-5').filter({
      has: page.getByRole('heading', { name: 'STUVIN Production Appointment', exact: true }),
    }).filter({ hasText: '14:00' });
    const viewDetail = card.getByRole('button', { name: 'Xem chi tiết', exact: true });
    await viewDetail.click();
    const detail = page.getByRole('dialog', { name: 'Chi tiết lịch hẹn', exact: true });
    await expect(detail).toBeVisible();
    // Explicit install-capability event fixture; booking and catalog remain actual HTTP/PostgreSQL.
    await page.evaluate(() => window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true })));
    await expect(page.locator('aside[aria-label="Cài đặt ứng dụng STUVIN"]')).toBeVisible();
    await detail.getByRole('button', { name: 'Đóng', exact: true }).click();
    await expect(detail).not.toBeVisible();
    await expect(viewDetail).toBeFocused();
    expect(errors).toEqual([]);
  });
  test("recovers the exact committed receipt after a response is lost without another booking POST", async ({
    page,
  }) => {
    await page.goto(`${base}/customer/appointments`);
    await page
      .getByRole("button", { name: "Đặt lịch hẹn dịch vụ", exact: true })
      .first()
      .click();
    const dialog = page.getByRole("dialog", { name: "Đặt lịch dịch vụ" });
    await dialog.getByLabel("Bảng lịch đặt hẹn").selectOption(boardId);
    await dialog.getByRole("button", { name: /STUVIN Fixture Coach/ }).click();
    await chooseLiveSlot(page, dialog, `${day}T05:00:00.000Z`);
    const quote = await quoteSelection(page, dialog, `${day}T05:00:00.000Z`);
    const keys: string[] = [];
    let bookingId = '';
    await page.route("**/api/customer/book", async (route) => {
      keys.push(route.request().headers()["idempotency-key"] ?? "");
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      bookingId = (await response.json()).bookingId;
      if (keys.length === 1) await route.abort("failed");
      else await route.fulfill({ response });
    });
    const submit = dialog.getByRole("button", {
      name: "Xác nhận gửi yêu cầu",
      exact: true,
    });
    await submit.click();
    await expect(dialog.getByRole('button', { name: 'Thử lại cùng yêu cầu', exact: true })).toBeEnabled();
    const recovery = dialog.getByRole('region', { name: 'Khôi phục yêu cầu đặt lịch' });
    await expect(recovery.getByRole('button', { name: 'Kiểm tra yêu cầu', exact: true })).toBeEnabled();
    expect(keys).toHaveLength(1);
    const checked = page.waitForResponse(response => response.url().endsWith('/api/customer/appointment-recovery') && response.request().method() === 'POST');
    await recovery.getByRole('button', { name: 'Kiểm tra yêu cầu', exact: true }).click();
    const receipt = await checked;
    expect(receipt.status()).toBe(200);
    expect(receipt.request().postDataJSON()).toMatchObject({ quoteId: quote.id, quoteHash: quote.hash, commandKey: keys[0], action: 'CHECK' });
    const expectedReceipt = { state: 'RECORDED', appointmentId: bookingId, quoteId: quote.id, quoteHash: quote.hash, matchesCommand: true, matchesIntent: true, status: 'REQUESTED', removed: false };
    expect((await receipt.json()).data).toMatchObject(expectedReceipt);
    await expect(recovery.getByText(/Yêu cầu trước đã được ghi nhận:/)).toBeVisible();
    await expect(submit).toBeDisabled();
    expect(keys).toHaveLength(1);
    expect(keys[0]).toBeTruthy();
    const refreshedList = page.waitForResponse(response => new URL(response.url()).pathname === '/api/customer/bookings' && response.request().method() === 'GET');
    await recovery.getByRole('button', { name: 'Xem lịch đặt', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    const listed = await refreshedList;
    expect(listed.status()).toBe(200);
    const list: CustomerBookingsPage = await listed.json();
    expect(list.success).toBe(true);
    expect(list.bookings.filter(row => row.id === bookingId)).toEqual([
      expect.objectContaining({ id: bookingId, type: 'APPOINTMENT', title: 'STUVIN Production Appointment', startAt: `${day}T05:00:00.000Z`, status: 'REQUESTED', timezone: 'Australia/Sydney' }),
    ]);
    const card = page.locator('div.p-5').filter({
      has: page.getByRole('heading', { name: 'STUVIN Production Appointment', exact: true }),
    }).filter({ hasText: '16:00' });
    await expect(card).toHaveCount(1);
    await expect(card).toBeVisible();
    await page.reload();
    await expect(card).toHaveCount(1);
    await expect(card).toBeVisible();
    const reopenedReceipt = page.waitForResponse(response => response.url().endsWith('/api/customer/appointment-recovery') && response.request().method() === 'POST' && response.request().postDataJSON().quoteId === quote.id);
    await page.getByRole('button', { name: 'Đặt lịch hẹn dịch vụ', exact: true }).first().click();
    const reopened = await reopenedReceipt;
    expect(reopened.status()).toBe(200);
    expect(reopened.request().postDataJSON()).toMatchObject({ quoteId: quote.id, quoteHash: quote.hash, commandKey: keys[0], action: 'CHECK' });
    expect((await reopened.json()).data).toMatchObject(expectedReceipt);
    await expect(dialog).toBeVisible();
    await expect(recovery.getByText(/Yêu cầu trước đã được ghi nhận:/)).toBeVisible();
    await expect(submit).toBeDisabled();
    expect(keys).toHaveLength(1);
    expect(
      await db.appointment.count({
        where: {
          organizationId: state.organizationId,
          startAt: new Date(`${day}T05:00:00.000Z`),
        },
      }),
    ).toBe(1);
    const storedKey = `portal-appointment:${createHash('sha256').update(JSON.stringify([state.organizationId, state.userId, state.customerId, keys[0]])).digest('hex')}`;
    expect(await db.appointment.findUniqueOrThrow({ where: { id: bookingId } })).toMatchObject({ catalogQuoteId: quote.id, idempotencyKey: storedKey, status: 'REQUESTED' });
  });
  test("cancels once from the real UI and displays the stored cancellation", async ({
    page,
  }, testInfo) => {
    const saved = await client.portal.bookAppointment(
      await quotedInput(`${day}T06:00:00.000Z`),
      { idempotencyKey: `cancel_ui_${state.organizationId}` },
    );
    await page.goto(`${base}/customer/appointments`);
    await expect(
      page.getByRole("region", { name: "Đặt chỗ nhanh chóng trên ứng dụng STUVIN" }),
    ).toHaveCount(0);
    await expect(
      page.locator('a[href="#app-store"], a[href="#google-play"]'),
    ).toHaveCount(0);
    await expect(page.locator('img[src*="qrserver.com"]')).toHaveCount(0);
    const card = page
      .locator("div.p-5")
      .filter({
        has: page.getByRole("heading", {
          name: "STUVIN Production Appointment",
          exact: true,
        }),
      })
      .filter({ hasText: "17:00" });
    await card
      .getByRole("button", { name: "Hủy lịch hẹn", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Xác nhận hủy lịch hẹn" });
    let writes = 0;
    page.on("request", (request) => {
      if (
        request.url().endsWith("/api/customer/cancel") &&
        request.method() === "POST"
      )
        writes++;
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
    await expect(card).toContainText("Đã hủy");
    expect(writes).toBe(1);
    expect(
      await db.appointment.findUnique({ where: { id: saved.bookingId } }),
    ).toMatchObject({
      status: "CANCELLED",
      version: 2,
      cancelledAt: expect.any(Date),
    });
    expect(
      await db.notificationDelivery.count({
        where: {
          organizationId: state.organizationId,
          status: "PENDING",
          providerMessageId: null,
          notification: {
            sourceEventId: saved.bookingId,
            sourceEventType: "appointment.cancelled",
          },
        },
      }),
    ).toBe(4);
    await page.screenshot({
      path: testInfo.outputPath("appointment-cancelled-from-ui.png"),
    });
  });
  test("retries a lost cancellation response using the same intent without another notification", async ({
    page,
  }) => {
    const saved = await client.portal.bookAppointment(
      await quotedInput(`${day}T08:00:00.000Z`),
      { idempotencyKey: `cancel_lost_${state.organizationId}` },
    );
    await page.goto(`${base}/customer/appointments`);
    const card = page
      .locator("div.p-5")
      .filter({
        has: page.getByRole("heading", {
          name: "STUVIN Production Appointment",
          exact: true,
        }),
      })
      .filter({ hasText: "19:00" });
    await card
      .getByRole("button", { name: "Hủy lịch hẹn", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Xác nhận hủy lịch hẹn" }),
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
      await db.appointment.findUnique({ where: { id: saved.bookingId } }),
    ).toMatchObject({ status: "CANCELLED", version: 2 });
    expect(
      await db.notification.count({
        where: {
          organizationId: state.organizationId,
          sourceEventId: saved.bookingId,
          sourceEventType: "appointment.cancelled",
        },
      }),
    ).toBe(2);
  });
  test("cancels through Portal HTTP with actual tenant middleware and no staff role", async ({
    request,
  }) => {
    const saved = await client.portal.bookAppointment(
      await quotedInput(`${day}T10:00:00.000Z`),
      { idempotencyKey: `cancel_portal_${state.organizationId}` },
    );
    await db.featureFlag.upsert({
      where: {
        organizationId_key: {
          organizationId: state.organizationId,
          key: "feature_customer_portal_enabled",
        },
      },
      create: {
        organizationId: state.organizationId,
        key: "feature_customer_portal_enabled",
        enabled: true,
      },
      update: { enabled: true },
    });
    expect(
      await db.membership.count({
        where: { organizationId: state.organizationId, userId: state.userId },
      }),
    ).toBe(0);
    const response = await request.post(`${base}/api/portal/bookings/cancel`, {
      headers: {
        Cookie: state.cookie,
        Origin: "stuvin://",
        "x-tenant-id": state.organizationId,
        "x-tenant-slug": state.organizationId,
        "Idempotency-Key": `cancel_portal_intent_${state.organizationId}`,
      },
      data: {
        customerProfileId: state.customerId,
        bookingType: "APPOINTMENT",
        bookingId: saved.bookingId,
      },
    });
    expect(response.status()).toBe(200);
    expect((await response.json()).data).toMatchObject({
      id: saved.bookingId,
      status: "CANCELLED",
    });
  });
  test("recovers an unpaid Appointment checkout after a lost response and displays actual staff collection and Worker fulfillment", async ({ page, request }) => {
    const saved = await client.portal.bookAppointment(await quotedInput(`${day}T12:00:00.000Z`), { idempotencyKey: `customer_payment_${state.organizationId}` });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`${base}/customer/appointments`);
    const dismissInstall = page.getByRole('button', { name: 'Đóng thông báo', exact: true });
    if (await dismissInstall.isVisible()) await dismissInstall.click();
    const card = page.locator('div.p-5').filter({ has: page.getByRole('heading', { name: 'STUVIN Production Appointment', exact: true }) }).filter({ hasText: '23:00' });
    await card.getByRole('button', { name: 'Thanh toán / xem đơn', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Thanh toán lịch hẹn', exact: true });
    await expect(dialog.getByText('Đang chờ studio xác nhận lịch hẹn. Chưa yêu cầu thanh toán.', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Tạo đơn và xem hướng dẫn', exact: true })).toHaveCount(0);
    expect(await db.invoice.count({ where: { organizationId: state.organizationId, pricingSourceId: saved.bookingId } })).toBe(0);
    await dialog.getByRole('button', { name: 'Đóng', exact: true }).click();
    const staffSession = await db.session.findUniqueOrThrow({ where: { id: staffSessionId } });
    const signature = createHmac('sha256', process.env.BETTER_AUTH_SECRET!).update(staffSession.token).digest('base64');
    const staffHeaders = { Cookie: `better-auth.session_token=${staffSession.token}.${encodeURIComponent(signature)}`, Origin: base, 'x-tenant-slug': state.organizationId,
      'x-stuvin-expected-organization-id': state.organizationId, 'x-stuvin-expected-user-id': state.staffId };
    const approved = await request.post(`${base}/api/appointments/${saved.bookingId}/confirm`, { headers: staffHeaders, data: { expectedVersion: 1 } });
    expect(approved.status()).toBe(200);
    expect((await db.appointment.findUniqueOrThrow({ where: { id: saved.bookingId } })).status).toBe('CONFIRMED');
    const oversized = await request.post(`${base}/api/customer/appointment-purchases`, { headers: { Cookie: state.cookie, Origin: base,
      'x-tenant-slug': state.organizationId, 'x-stuvin-expected-organization-id': state.organizationId, 'x-stuvin-expected-user-id': state.userId },
      data: { organizationId: state.organizationId, appointmentId: saved.bookingId, padding: 'x'.repeat(8192) } });
    expect(oversized.status()).toBe(413);
    expect(await db.invoice.count({ where: { organizationId: state.organizationId, pricingSourceId: saved.bookingId } })).toBe(0);
    await page.reload();
    await card.getByRole('button', { name: 'Thanh toán / xem đơn', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Tạo đơn và xem hướng dẫn', exact: true })).toBeEnabled();
    let posts = 0;
    await page.route('**/api/customer/appointment-purchases*', async route => {
      if (route.request().method() !== 'POST') return route.continue();
      posts++;
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      await route.abort('failed');
    });
    await dialog.getByRole('button', { name: 'Tạo đơn và xem hướng dẫn', exact: true }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    expect(posts).toBe(1);
    const checkout = await db.onlineCheckoutSession.findFirstOrThrow({ where: { organizationId: state.organizationId, appointmentId: saved.bookingId, sessionType: 'APPOINTMENT' } });
    expect(await db.invoice.count({ where: { organizationId: state.organizationId, pricingSourceId: saved.bookingId } })).toBe(1);
    expect(await db.payment.count({ where: { organizationId: state.organizationId, invoiceId: checkout.invoiceId! } })).toBe(0);
    await dialog.getByRole('button', { name: 'Kiểm tra thanh toán', exact: true }).click();
    await expect(dialog.getByText(checkout.invoiceId!, { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Tạo đơn và xem hướng dẫn', exact: true })).toHaveCount(0);
    await page.reload();
    await card.getByRole('button', { name: 'Thanh toán / xem đơn', exact: true }).click();
    await expect(dialog.getByText(checkout.invoiceId!, { exact: true })).toBeVisible();
    expect(posts).toBe(1);
    await page.context().setOffline(true);
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog.getByText(checkout.invoiceId!, { exact: true })).toHaveCount(0);
    await page.context().setOffline(false);
    await expect(dialog.getByText(checkout.invoiceId!, { exact: true })).toBeVisible();
    expect(posts).toBe(1);
    expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    const endpoint = `${base}/api/finance/invoices/${checkout.invoiceId}/confirm-payment`;
    const quoteResponse = await request.get(endpoint, { headers: staffHeaders });
    expect(quoteResponse.status()).toBe(200);
    const quote = await quoteResponse.json(), commandKey = crypto.randomUUID();
    const collected = await request.post(endpoint, { headers: { ...staffHeaders, 'idempotency-key': commandKey }, data: { amount: '125.25', currency: 'AUD', paymentMethod: 'CASH', quoteHash: quote.quoteHash, commandKey, confirmed: true, note: 'STUVIN explicit isolated E2E cash fixture' } });
    expect(collected.status()).toBe(200);
    await dialog.getByRole('button', { name: 'Kiểm tra thanh toán', exact: true }).click();
    await expect(dialog.getByText('Đã nhận đủ tiền. Studio đang hoàn tất cập nhật lịch.', { exact: true })).toBeVisible();
    const tsx = createRequire(new URL('../../../services/worker/package.json', import.meta.url)).resolve('tsx/cli');
    const worker = spawn(process.execPath, [tsx, 'scratch/tuition-finance-20261020/appointment-customer-ui-worker-20261102.mts', state.organizationId, checkout.invoiceId!, checkout.id], { cwd: new URL('../../../', import.meta.url), env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', errors = '';
    worker.stdout.on('data', chunk => output += chunk); worker.stderr.on('data', chunk => errors += chunk);
    const code = await new Promise<number|null>((resolve, reject) => { worker.once('error', reject); worker.once('exit', resolve); });
    expect(code, errors).toBe(0);
    expect(JSON.parse(output.trim().split('\n').at(-1)!)).toMatchObject({ actualClaimHandlerRetryAck: true, appointmentVersionUnchanged: true, paymentCount: 1 });
    await dialog.getByRole('button', { name: 'Kiểm tra thanh toán', exact: true }).click();
    await expect(dialog.getByText('Đã nhận đủ tiền và hoàn tất đơn thanh toán.', { exact: true })).toBeVisible();
    expect(posts).toBe(1);
    expect(await db.onlineCheckoutSession.count({ where: { organizationId: state.organizationId, appointmentId: saved.bookingId } })).toBe(1);
    expect(await db.payment.count({ where: { organizationId: state.organizationId, invoiceId: checkout.invoiceId! } })).toBe(1);
    expect((await db.appointment.findUniqueOrThrow({ where: { id: saved.bookingId } })).version).toBe(2);
  });
  test("does not display missing prices as free and rejects stale submissions after portal revocation", async ({
    page,
  }) => {
    await db.offeringPrice.update({
      where: { id: price },
      data: { deletedAt: new Date() },
    });
    try {
      await page.goto(`${base}/customer/appointments`);
      await page
        .getByRole("button", { name: "Đặt lịch hẹn dịch vụ", exact: true })
        .first()
        .click();
      const dialog = page.getByRole("dialog", { name: "Đặt lịch dịch vụ" });
      await dialog.getByLabel("Bảng lịch đặt hẹn").selectOption(boardId);
      await expect(
        dialog.getByRole("button", { name: /STUVIN Production Appointment/ }),
      ).toBeDisabled();
      await expect(dialog.getByText("Chưa có giá hợp lệ")).toBeVisible();
      await expect(
        dialog.getByRole("button", {
          name: "Xác nhận gửi yêu cầu",
          exact: true,
        }),
      ).toBeDisabled();
    } finally {
      await db.offeringPrice.update({
        where: { id: price },
        data: { deletedAt: null },
      });
    }
    const staleInput = await quotedInput(`${day}T08:00:00.000Z`);
    await db.customerPortalAccess.updateMany({
      where: { organizationId: state.organizationId },
      data: { status: "REVOKED" },
    });
    await expect(
      client.portal.appointmentServices(state.organizationId),
    ).rejects.toMatchObject({ status: 403, rawCode: "STUDIO_ACCESS_DENIED" });
    await expect(
      client.portal.bookAppointment(
        staleInput,
        { idempotencyKey: `revoked_${state.organizationId}` },
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(
      await db.customerPortalAccess.count({
        where: { organizationId: state.organizationId, status: "ACTIVE" },
      }),
    ).toBe(0);
  });
});
