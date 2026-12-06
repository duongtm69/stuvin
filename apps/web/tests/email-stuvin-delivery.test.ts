import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { platformPrisma as adminClient } from "@stuvin/db";
import { sendStuvinEmail } from "../lib/email-delivery-service";
import { emailDeliveryFixture } from "./helpers/email-delivery-fixture";
import { isolatedCustomerFixtureEnabled } from "./helpers/customer-fixture";
import { randomBytes, randomUUID } from "node:crypto";
import { passwordResetTokenDigest } from "@stuvin/crypto";

// Template assertions are retained; acceptance uses actual HTTP + app-role PostgreSQL.
describe.skipIf(!isolatedCustomerFixtureEnabled)(
  "STUVIN email-stuvin-delivery through real journal and loopback provider",
  () => {
    const fixture = emailDeliveryFixture("email_stuvin_delivery");
    const testRecipient = fixture.recipient;
    const testOrgId = fixture.org,
      enOrgId = fixture.enOrg,
      viOrgId = fixture.viOrg;
    beforeAll(() => fixture.setup());
    afterAll(() => fixture.cleanup());
    afterEach(() => fixture.setMode("accept"));

    it("1. Dispatches class_booking_confirmation and creates a journal with SENT evidence", async () => {
      const result = await sendStuvinEmail(
        {
          authority: { kind: "TENANT" as const, organizationId: testOrgId },
          commandKey: "template-case-1",
          templateKey: "class_booking_confirmation",
          to: testRecipient,
          locale: "vi",
          variables: {
            customerName: "Học viên Test",
            className: "Pilates Reformer VIP",
            classDateTime: "Thứ Hai, 14 tháng 9, 2026 lúc 17:00",
            calendarUrl:
              "https://calendar.google.com/calendar/render?action=TEMPLATE&text=Pilates",
            studioName: "Pilot Studio",
            unsubscribeUrl: "http://localhost:4000/unsubscribe",
          },
        },
        fixture.runtime,
      );

      expect(result.success).toBe(true);
      expect(result.logId).toBeDefined();
      expect(result.status).toBe("SENT");
      expect(result.rendered.subject).toContain(
        "Pilot Studio - Xác nhận đăng ký lớp Pilates Reformer VIP",
      );
      expect(result.rendered.html).toContain("Học viên Test");
      expect(result.rendered.html).toContain("Được hỗ trợ bởi STUVIN");
      expect(result.rendered.text).toContain(
        "Thứ Hai, 14 tháng 9, 2026 lúc 17:00",
      );

      // Verify database record
      const dbLog = await adminClient.emailDispatch.findUnique({
        where: { id: result.logId },
      });

      expect(dbLog).not.toBeNull();
      expect(
        fixture.wire.find((call) => call.key === `email/${result.logId}`)?.body
          .to,
      ).toEqual([testRecipient]);
      expect(dbLog?.payloadCiphertext).not.toContain(testRecipient);
      expect(dbLog?.organizationId).toBe(testOrgId);
      expect(dbLog?.state).toBe("SENT");
      expect(dbLog?.providerMessageId).toBeDefined();
    });

    it("2. Dispatches password_reset_request with account scope and encrypted audit logging", async () => {
      const token = `rst_${randomBytes(24).toString("hex")}`;
      const resetUrl = new URL("http://localhost:4000/reset-password");
      resetUrl.hash = new URLSearchParams({
        token,
        email: testRecipient,
      }).toString();
      await adminClient.verification.create({
        data: {
          id: randomUUID(),
          identifier: `reset_pwd_${testRecipient}`,
          value: passwordResetTokenDigest(fixture.user, testRecipient, token),
          expiresAt: new Date(Date.now() + 3600_000),
        },
      });
      const result = await sendStuvinEmail(
        {
          authority: { kind: "ACCOUNT" as const, userId: fixture.user },
          commandKey: "template-case-2",
          expiresAt: new Date(Date.now() + 3600_000),
          templateKey: "password_reset_request",
          to: testRecipient,
          locale: "vi",
          variables: {
            userName: "Admin User",
            resetUrl: resetUrl.toString(),
            requestedBy: "STUVIN Support",
            expirationHours: 1,
          },
        },
        fixture.runtime,
      );

      expect(result.success).toBe(true);
      expect(result.rendered.subject).toBe("Yêu cầu đặt lại mật khẩu");
      expect(result.rendered.html).toContain(
        resetUrl.toString().replaceAll("&", "&amp;"),
      );
      expect(result.rendered.html).toContain("1 giờ");

      // Account email has no invented studio identity.
      const dbLog = await adminClient.emailDispatch.findUnique({
        where: { id: result.logId },
      });

      expect(dbLog).not.toBeNull();
      expect(dbLog?.organizationId).toBeNull();
      expect(dbLog?.userId).toBe(fixture.user);
      expect(dbLog?.state).toBe("SENT");
    });

    it("3. Dispatches host_new_booking_notification with class, teacher and location details", async () => {
      const result = await sendStuvinEmail(
        {
          authority: { kind: "TENANT" as const, organizationId: testOrgId },
          commandKey: "template-case-3",
          templateKey: "host_new_booking_notification",
          to: testRecipient,
          locale: "en",
          variables: {
            customerName: "Alice Nguyen",
            className: "Hiphop choreography",
            classDateTime: "Mon, Sep 14, 2026 5:00 PM",
            locationName: "Studio Room 1",
            teacherName: "Teacher Son",
            dashboardUrl:
              "http://pilot-studio.localhost:4000/dashboard/classes",
          },
        },
        fixture.runtime,
      );

      expect(result.success).toBe(true);
      expect(result.rendered.subject).toBe(
        "New booking for Hiphop choreography",
      );
      expect(result.rendered.html).toContain(
        "<strong>Alice Nguyen</strong> just booked a spot",
      );
      expect(result.rendered.html).toContain("Teacher Son");
      expect(result.rendered.html).toContain(
        "Note: You can disable these emails under settings in your dashboard.",
      );
    });

    it("4. records an explicit HTTP provider rejection without simulating a domain failure", async () => {
      fixture.setMode("reject");
      const result = await sendStuvinEmail(
        {
          authority: { kind: "ACCOUNT" as const, userId: fixture.user },
          commandKey: "template-case-4",
          templateKey: "customer_registration_confirmation",
          to: "invalid-bounce@stuvin.local",
          locale: "en",
          variables: {
            customerName: "Invalid User",
            loginUrl: "http://localhost:4000/login",
          },
        },
        fixture.runtime,
      );

      expect(result.success).toBe(false);
      expect(result.status).toBe("REJECTED");

      const dbLog = await adminClient.emailDispatch.findUnique({
        where: { id: result.logId },
      });

      expect(dbLog?.state).toBe("REJECTED");
      expect(dbLog?.errorCode).toBe("PROVIDER_HTTP_422");
    });

    it("5. Automatically selects English email when studio locale is en-US and locale param is omitted", async () => {
      const result = await sendStuvinEmail(
        {
          authority: { kind: "TENANT" as const, organizationId: enOrgId },
          commandKey: "template-case-5",
          templateKey: "class_booking_confirmation",
          to: testRecipient,
          variables: {
            customerName: "Sarah Connor",
            className: "Contemporary Dance",
            classDateTime: "Sep 18, 2026 at 4:00 PM",
            calendarUrl:
              "https://calendar.google.com/calendar/render?action=TEMPLATE&text=Dance",
            studioName: "Brooklyn Dance Project",
            unsubscribeUrl: "https://bdp.stuvin.com/unsubscribe",
          },
        },
        fixture.runtime,
      );

      expect(result.success).toBe(true);
      // English subject
      expect(result.rendered.subject).toBe(
        "Thank you for signing up for Contemporary Dance",
      );
      // English body copy
      expect(result.rendered.html).toContain("Hi Sarah Connor,");
      expect(result.rendered.html).toContain(
        "Thank you for signing up for <strong>Contemporary Dance</strong>",
      );
      expect(result.rendered.html).toContain("Add to GCal");
      expect(result.rendered.html).toContain("Powered by STUVIN");
    });

    it("6. Automatically selects Vietnamese email when studio locale is vi-VN and locale param is omitted", async () => {
      const result = await sendStuvinEmail(
        {
          authority: { kind: "TENANT" as const, organizationId: viOrgId },
          commandKey: "template-case-6",
          templateKey: "class_booking_confirmation",
          to: testRecipient,
          variables: {
            customerName: "Trang Tran",
            className: "Yin Yoga Tĩnh Tâm",
            classDateTime: "18 tháng 9, 2026 lúc 18:30",
            calendarUrl:
              "https://calendar.google.com/calendar/render?action=TEMPLATE&text=Yoga",
            studioName: "Saigon Yoga Shala",
            unsubscribeUrl: "https://sys.stuvin.com/unsubscribe",
          },
        },
        fixture.runtime,
      );

      expect(result.success).toBe(true);
      // Vietnamese subject
      expect(result.rendered.subject).toBe(
        "Saigon Yoga Shala - Xác nhận đăng ký lớp Yin Yoga Tĩnh Tâm",
      );
      // Vietnamese body copy
      expect(result.rendered.html).toContain("Xin chào Trang Tran,");
      expect(result.rendered.html).toContain(
        "Cảm ơn bạn đã đăng ký <strong>Yin Yoga Tĩnh Tâm</strong>",
      );
      expect(result.rendered.html).toContain("Thêm vào Google Lịch");
      expect(result.rendered.html).toContain("Được hỗ trợ bởi STUVIN");
    });

    it("7. Dispatches class_cancellation_customer with reason and audit log", async () => {
      const result = await sendStuvinEmail(
        {
          authority: { kind: "TENANT" as const, organizationId: viOrgId },
          commandKey: "template-case-7",
          templateKey: "class_cancellation_customer",
          to: testRecipient,
          variables: {
            customerName: "Học viên Hủy",
            className: "Hatha Yoga Buổi Sáng",
            classDateTime: "19 tháng 9, 2026 lúc 06:30",
            studioName: "Saigon Yoga Shala",
            reason: "Bận việc gia đình đột xuất",
            refundNote: "1 lượt tập đã được hoàn lại vào thẻ tập của bạn.",
            scheduleUrl: "http://localhost:4000/customer/classes",
            unsubscribeUrl: "http://localhost:4000/unsubscribe",
          },
        },
        fixture.runtime,
      );

      expect(result.success).toBe(true);
      expect(result.rendered.subject).toContain(
        "Saigon Yoga Shala - Thông báo hủy đặt chỗ lớp Hatha Yoga Buổi Sáng",
      );
      expect(result.rendered.html).toContain("Học viên Hủy");
      expect(result.rendered.html).toContain("Bận việc gia đình đột xuất");
      expect(result.rendered.html).toContain("1 lượt tập đã được hoàn lại");

      const dbLog = await adminClient.emailDispatch.findUnique({
        where: { id: result.logId },
      });
      expect(dbLog?.state).toBe("SENT");
    });

    it("8. Dispatches waitlist_spot_opened with promotion details", async () => {
      const result = await sendStuvinEmail(
        {
          authority: { kind: "TENANT" as const, organizationId: enOrgId },
          commandKey: "template-case-8",
          templateKey: "waitlist_spot_opened",
          to: testRecipient,
          variables: {
            customerName: "John Doe",
            className: "Urban Choreo Masterclass",
            classDateTime: "Sep 20, 2026 at 8:00 PM",
            studioName: "Brooklyn Dance Project",
            calendarUrl: "https://calendar.google.com/calendar",
            unsubscribeUrl: "https://bdp.stuvin.com/unsubscribe",
          },
        },
        fixture.runtime,
      );

      expect(result.success).toBe(true);
      expect(result.rendered.subject).toBe(
        "A spot opened up for Urban Choreo Masterclass!",
      );
      expect(result.rendered.html).toContain(
        "Great news! A spot opened up and you have been moved from the waitlist",
      );
    });

    it("9. Dispatches appointment_booking_confirmation for an appointment service", async () => {
      const result = await sendStuvinEmail(
        {
          authority: { kind: "TENANT" as const, organizationId: enOrgId },
          commandKey: "template-case-9",
          templateKey: "appointment_booking_confirmation",
          to: testRecipient,
          variables: {
            customerName: "David Beckham",
            serviceName: "Private Conditioning Session",
            teacherName: "Trainer Alex",
            appointmentDateTime: "Sep 22, 2026 at 2:00 PM",
            locationName: "VIP Training Suite",
            studioName: "Brooklyn Dance Project",
            calendarUrl: "https://calendar.google.com/calendar",
            unsubscribeUrl: "https://bdp.stuvin.com/unsubscribe",
          },
        },
        fixture.runtime,
      );

      expect(result.success).toBe(true);
      expect(result.rendered.subject).toBe(
        "Appointment confirmed: Private Conditioning Session",
      );
      expect(result.rendered.html).toContain(
        "Thank you for booking <strong>Private Conditioning Session</strong>",
      );
      expect(result.rendered.html).toContain("Trainer Alex");
    });

    it("10. Dispatches payment_receipt with item breakdown and invoice link", async () => {
      const result = await sendStuvinEmail(
        {
          authority: { kind: "TENANT" as const, organizationId: viOrgId },
          commandKey: "template-case-10",
          templateKey: "payment_receipt",
          to: testRecipient,
          variables: {
            customerName: "Chị Mai",
            amount: "2,800,000 VND",
            itemName: "Gói Unlimited 1 Tháng",
            receiptNumber: "REC-2026-9901",
            paymentMethod: "Chuyển khoản VietQR",
            studioName: "Saigon Yoga Shala",
            receiptUrl: "https://sys.stuvin.com/invoices/REC-2026-9901",
            unsubscribeUrl: "https://sys.stuvin.com/unsubscribe",
          },
        },
        fixture.runtime,
      );

      expect(result.success).toBe(true);
      expect(result.rendered.subject).toContain(
        "Saigon Yoga Shala - Biên lai thanh toán thành công #REC-2026-9901",
      );
      expect(result.rendered.html).toContain("2,800,000 VND");
      expect(result.rendered.html).toContain("Gói Unlimited 1 Tháng");
      expect(result.rendered.html).toContain("Chuyển khoản VietQR");
    });

    it("11. Dispatches membership_welcome with benefits summary", async () => {
      const result = await sendStuvinEmail(
        {
          authority: { kind: "TENANT" as const, organizationId: viOrgId },
          commandKey: "template-case-11",
          templateKey: "membership_welcome",
          to: testRecipient,
          variables: {
            customerName: "Anh Tuấn",
            membershipName: "Thẻ Hội Viên VIP Diamond",
            studioName: "Saigon Yoga Shala",
            startDate: "01/10/2026",
            benefitsSummary:
              "• Không giới hạn ca tập\n• Đặt chỗ trước 14 ngày\n• Tặng 2 vé mời bạn bè mỗi tháng",
            portalUrl: "http://localhost:4000/customer/portal",
            unsubscribeUrl: "http://localhost:4000/unsubscribe",
          },
        },
        fixture.runtime,
      );

      expect(result.success).toBe(true);
      expect(result.rendered.subject).toContain(
        "Chào mừng bạn đến với gói Thẻ Hội Viên VIP Diamond tại Saigon Yoga Shala",
      );
      expect(result.rendered.html).toContain("Thẻ Hội Viên VIP Diamond");
      expect(result.rendered.html).toContain("Không giới hạn ca tập");
    });

    it("12. Dispatches appointment_cancellation with teacher and reason details", async () => {
      const result = await sendStuvinEmail(
        {
          authority: { kind: "TENANT" as const, organizationId: enOrgId },
          commandKey: "template-case-12",
          templateKey: "appointment_cancellation",
          to: testRecipient,
          variables: {
            customerName: "Jessica Alba",
            serviceName: "Pilates Reformer 1:1",
            appointmentDateTime: "Sep 23, 2026 at 11:00 AM",
            teacherName: "Instructor Clara",
            studioName: "Brooklyn Dance Project",
            reason: "Client travel commitments",
            refundNote: "1 appointment credit restored to profile.",
            scheduleUrl: "https://bdp.stuvin.com/appointments",
            unsubscribeUrl: "https://bdp.stuvin.com/unsubscribe",
          },
        },
        fixture.runtime,
      );

      expect(result.success).toBe(true);
      expect(result.rendered.subject).toBe(
        "Appointment cancelled: Pilates Reformer 1:1",
      );
      expect(result.rendered.html).toContain("Client travel commitments");
      expect(result.rendered.html).toContain(
        "1 appointment credit restored to profile.",
      );
    });
  },
);
