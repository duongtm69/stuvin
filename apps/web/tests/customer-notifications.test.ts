import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { platformPrisma as db, withTenantContext } from "@stuvin/db";
import {
  customerFixture,
  isolatedCustomerFixtureEnabled,
} from "./helpers/customer-fixture";

// Self-contained PostgreSQL fixtures; never upsert notifications into an existing customer's studio.
describe.skipIf(!isolatedCustomerFixtureEnabled)(
  "STUVIN Customer Notifications through actual tenant PostgreSQL",
  () => {
    const fixture = customerFixture(),
      state = fixture.state;
    const promoId = `notification_promo_${state.userId}`;
    const recipient = () => ({
      organizationId: state.organizationId,
      OR: [
        { recipientUserId: state.userId },
        { recipientCustomerProfileId: state.customerId },
      ],
      deletedAt: null,
    });

    beforeAll(async () => {
      await fixture.setup();
      const entries = [
        {
          id: `notification_welcome_${state.userId}`,
          type: "ENROLLMENT_ACTIVATED",
          title: "Chào mừng bạn đến với STUVIN Fixture Studio",
          body: "Hồ sơ hội viên đã được kích hoạt.",
          createdAt: new Date(Date.now() - 2 * 86400000),
          readAt: new Date(Date.now() - 86400000),
        },
        {
          id: `notification_payment_${state.userId}`,
          type: "PAYMENT_RECEIVED",
          title: "Xác nhận thanh toán gói tập thành công",
          body: "Studio đã xác nhận thanh toán.",
          createdAt: new Date(Date.now() - 18 * 3600000),
          readAt: null,
        },
        {
          id: `notification_class_${state.userId}`,
          type: "CLASS_SCHEDULED",
          title: "Nhắc lịch ca tập Pilates Reformer",
          body: "Lịch tập trong fixture PostgreSQL riêng.",
          createdAt: new Date(Date.now() - 4 * 3600000),
          readAt: null,
        },
        {
          id: promoId,
          type: "COMMUNITY_POST",
          title: "Thông báo hội viên STUVIN",
          body: "Nội dung kiểm thử được khai báo rõ.",
          createdAt: new Date(Date.now() - 3600000),
          readAt: null,
        },
      ];
      await db.notification.createMany({
        data: entries.map((entry) => ({
          ...entry,
          organizationId: state.organizationId,
          recipientUserId: state.userId,
          recipientCustomerProfileId: state.customerId,
        })),
      });
    });

    afterAll(async () => {
      await db.notification.deleteMany({
        where: { organizationId: state.organizationId },
      });
      await fixture.cleanup();
    });

    it("1. Retrieves real notifications for the customer from their tenant database context", async () => {
      const list = await withTenantContext(state.organizationId, (tx) =>
        tx.notification.findMany({
          where: recipient(),
          orderBy: { createdAt: "desc" },
        }),
      );
      expect(list.length).toBeGreaterThanOrEqual(4);
      const titles = list.map((n) => n.title);
      expect(titles).toContain("Xác nhận thanh toán gói tập thành công");
      expect(titles).toContain("Nhắc lịch ca tập Pilates Reformer");
    });

    it("2. Correctly counts unread notifications", async () => {
      const unread = await withTenantContext(state.organizationId, (tx) =>
        tx.notification.count({ where: { ...recipient(), readAt: null } }),
      );
      expect(unread).toBeGreaterThan(0);
    });

    it("3. Marks single notification as read in database", async () => {
      await withTenantContext(state.organizationId, async (tx) => {
        const target = await tx.notification.findFirst({
          where: { ...recipient(), id: promoId },
        });
        expect(target).toBeDefined();
        await tx.notification.update({
          where: { id: promoId },
          data: { readAt: new Date() },
        });
        const updated = await tx.notification.findUnique({
          where: { id: promoId },
        });
        expect(updated?.readAt).toBeDefined();
        expect(updated?.readAt).not.toBeNull();
      });
    });
  },
);
