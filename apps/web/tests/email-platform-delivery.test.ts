import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { platformPrisma as adminClient } from "@stuvin/db";
import { sendStuvinPlatformEmail } from "../lib/email-delivery-service";
import { emailDeliveryFixture } from "./helpers/email-delivery-fixture";
import { isolatedCustomerFixtureEnabled } from "./helpers/customer-fixture";

// Template assertions are retained; acceptance uses actual HTTP + app-role PostgreSQL.
describe.skipIf(!isolatedCustomerFixtureEnabled)(
  "STUVIN email-platform-delivery through real journal and loopback provider",
  () => {
    const fixture = emailDeliveryFixture("email_platform_delivery");
    const testRecipient = fixture.recipient;
    beforeAll(() => fixture.setup());
    afterAll(() => fixture.cleanup());
    afterEach(() => fixture.setMode("accept"));

    it("1. Dispatches platform_plan_upgraded with account scope and STUVIN brand headers", async () => {
      const result = await sendStuvinPlatformEmail(
        {
          authority: { kind: "ACCOUNT" as const, userId: fixture.user },
          commandKey: "template-case-1",
          templateKey: "platform_plan_upgraded",
          to: testRecipient,
          locale: "vi",
          variables: {
            studioOwnerName: "Dương Trịnh",
            studioName: "Pilot Studio Vietnam",
            planTier: "PRO",
            billingCycle: "monthly",
            amount: "799.000",
            currency: "VND",
            effectiveDate: "06/09/2026",
            featuresUnlocked: [
              "Không giới hạn chi nhánh và lớp học",
              "Cổng thanh toán VietQR tự động 24/7",
              "Báo cáo dòng tiền và phân quyền đa vai trò",
            ],
            dashboardUrl: "http://pilot-studio.localhost:4000/dashboard",
            invoiceUrl:
              "http://pilot-studio.localhost:4000/dashboard/settings/billing",
          },
        },
        fixture.runtime,
      );

      expect(result.success).toBe(true);
      expect(result.logId).toBeDefined();
      expect(result.status).toBe("SENT");
      expect(result.rendered.subject).toBe(
        "[STUVIN] Chúc mừng Pilot Studio Vietnam đã nâng cấp thành công gói PRO!",
      );
      expect(result.rendered.html).toContain("STUVIN");
      expect(result.rendered.html).toContain("Dương Trịnh");
      expect(result.rendered.html).toContain("799.000 VND");
      expect(result.rendered.html).toContain(
        "Cổng thanh toán VietQR tự động 24/7",
      );

      // Verify DB log
      const dbLog = await adminClient.emailDispatch.findUnique({
        where: { id: result.logId },
      });
      expect(dbLog).not.toBeNull();
      expect(
        fixture.wire.find((call) => call.key === `email/${result.logId}`)?.body
          .to,
      ).toEqual([testRecipient]);
      expect(dbLog?.payloadCiphertext).not.toContain(testRecipient);
      expect(dbLog?.organizationId).toBeNull();
      expect(dbLog?.userId).toBe(fixture.user);
      expect(dbLog?.state).toBe("SENT");
      expect(
        fixture.wire.find((call) => call.key === `email/${result.logId}`)?.body
          .subject,
      ).toContain("[STUVIN] Chúc mừng Pilot Studio Vietnam");
    });

    it("2. Dispatches platform_saas_invoice_receipt in English with invoice breakdown and PDF receipt link", async () => {
      const result = await sendStuvinPlatformEmail(
        {
          authority: { kind: "ACCOUNT" as const, userId: fixture.user },
          commandKey: "template-case-2",
          templateKey: "platform_saas_invoice_receipt",
          to: testRecipient,
          locale: "en",
          variables: {
            studioOwnerName: "Sarah Jenkins",
            studioName: "Brooklyn Dance Project",
            invoiceNumber: "STV-INV-2026-0901",
            planTier: "SCALE",
            periodStart: "Sep 01, 2026",
            periodEnd: "Sep 30, 2026",
            amount: "59.00",
            currency: "USD",
            paymentMethod: "Mastercard ending in 4242",
            paidAt: "Sep 01, 2026 09:15 UTC",
            receiptUrl: "https://stuvin.com/receipts/STV-INV-2026-0901.pdf",
            dashboardBillingUrl:
              "https://bdp.stuvin.com/dashboard/settings/billing",
          },
        },
        fixture.runtime,
      );

      expect(result.success).toBe(true);
      expect(result.rendered.subject).toBe(
        "[STUVIN] Platform SaaS Invoice #STV-INV-2026-0901 for Brooklyn Dance Project",
      );
      expect(result.rendered.html).toContain("Dear Sarah Jenkins,");
      expect(result.rendered.html).toContain("STV-INV-2026-0901");
      expect(result.rendered.html).toContain("59.00 USD");
      expect(result.rendered.html).toContain("Mastercard ending in 4242");

      const dbLog = await adminClient.emailDispatch.findUnique({
        where: { id: result.logId },
      });
      expect(dbLog?.state).toBe("SENT");
    });

    it("3. Dispatches platform_payout_settlement with net payout, fees, and bank summary", async () => {
      const result = await sendStuvinPlatformEmail(
        {
          authority: { kind: "ACCOUNT" as const, userId: fixture.user },
          commandKey: "template-case-3",
          templateKey: "platform_payout_settlement",
          to: testRecipient,
          locale: "vi",
          variables: {
            studioOwnerName: "Nguyễn Văn A",
            studioName: "Saigon Yoga Shala",
            payoutAmount: "44.550.000",
            currency: "VND",
            payoutReference: "STUVIN-PAYOUT-W36",
            bankName: "Techcombank",
            accountNumberMasked: "•••• 8899",
            periodSummary: "25/08/2026 - 31/08/2026",
            statementUrl:
              "http://saigon-yoga.localhost:4000/dashboard/finance/payouts",
          },
        },
        fixture.runtime,
      );

      expect(result.success).toBe(true);
      expect(result.rendered.subject).toBe(
        "[STUVIN] Quyết toán doanh thu 44.550.000 VND đã được chuyển tới Saigon Yoga Shala",
      );
      expect(result.rendered.html).toContain("44.550.000 VND");
      expect(result.rendered.html).toContain("Techcombank");
      expect(result.rendered.html).toContain("•••• 8899");
      expect(result.rendered.html).toContain("STUVIN-PAYOUT-W36");

      const dbLog = await adminClient.emailDispatch.findUnique({
        where: { id: result.logId },
      });
      expect(dbLog?.state).toBe("SENT");
    });

    it("4. Dispatches platform_kyc_approved with payout activation confirmation", async () => {
      const result = await sendStuvinPlatformEmail(
        {
          authority: { kind: "ACCOUNT" as const, userId: fixture.user },
          commandKey: "template-case-4",
          templateKey: "platform_kyc_approved",
          to: testRecipient,
          locale: "vi",
          variables: {
            studioOwnerName: "Trần Thị B",
            studioName: "Danang Fitness Hub",
            bankName: "Vietcombank",
            bankAccountNumberMasked: "•••• 4455",
            approvedAt: "06/09/2026 10:30 (GMT+7)",
            payoutSettingsUrl:
              "http://danang-fitness.localhost:4000/dashboard/finance",
          },
        },
        fixture.runtime,
      );

      expect(result.success).toBe(true);
      expect(result.rendered.subject).toBe(
        "[STUVIN] Tài khoản nhận tiền và thanh toán của Danang Fitness Hub đã được phê duyệt!",
      );
      expect(result.rendered.html).toContain("Vietcombank");
      expect(result.rendered.html).toContain("•••• 4455");
    });

    it("5. Dispatches platform_payment_failed_dunning with grace period and update card action", async () => {
      const result = await sendStuvinPlatformEmail(
        {
          authority: { kind: "ACCOUNT" as const, userId: fixture.user },
          commandKey: "template-case-5",
          templateKey: "platform_payment_failed_dunning",
          to: testRecipient,
          locale: "en",
          variables: {
            studioOwnerName: "Michael Chang",
            studioName: "Apex Boxing Club",
            planTier: "BUSINESS",
            amount: "199.00",
            currency: "USD",
            attemptCount: 2,
            gracePeriodEndDate: "Sep 12, 2026",
            retryPaymentUrl:
              "https://apex.stuvin.com/dashboard/settings/billing/payment-methods",
            failureReason: "Card issuer declined (insufficient funds)",
          },
        },
        fixture.runtime,
      );

      expect(result.success).toBe(true);
      expect(result.rendered.subject).toBe(
        "[STUVIN Urgent] Payment failed for Apex Boxing Club platform subscription",
      );
      expect(result.rendered.html).toContain("Sep 12, 2026");
      expect(result.rendered.html).toContain("199.00 USD");
      expect(result.rendered.html).toContain(
        "Update Payment Method &amp; Retry",
      );
    });

    it("6. Dispatches platform_system_maintenance notice with window and impact", async () => {
      const result = await sendStuvinPlatformEmail(
        {
          authority: { kind: "ACCOUNT" as const, userId: fixture.user },
          commandKey: "template-case-6",
          templateKey: "platform_system_maintenance",
          to: testRecipient,
          locale: "vi",
          variables: {
            recipientName: "Quý đối tác Studio",
            maintenanceWindow:
              "Chủ Nhật, 15/09/2026 từ 02:00 đến 04:00 AM (GMT+7)",
            expectedDowntime: "15 phút",
            affectedServices: [
              "Hệ thống quản lý Studio Dashboard",
              "Cổng thanh toán tự động VietQR",
              "Cổng đặt lớp cho học viên trực tuyến",
            ],
            statusPageUrl: "https://status.stuvin.com",
          },
        },
        fixture.runtime,
      );

      expect(result.success).toBe(true);
      expect(result.rendered.subject).toContain(
        "[STUVIN] Thông báo lịch bảo trì & nâng cấp hệ thống định kỳ",
      );
      expect(result.rendered.html).toContain("15 phút");
      expect(result.rendered.html).toContain("https://status.stuvin.com");
    });
  },
);
