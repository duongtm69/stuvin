import { randomUUID } from "node:crypto";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { NextRequest } from "next/server";
import { PrismaClient, prisma, withTenantContext } from "@stuvin/db";
import { PortalAccessService, PortalBookingService } from "@stuvin/portal";
import {
  customerFixture,
  isolatedCustomerFixtureEnabled,
} from "./helpers/customer-fixture";

const { browser } = vi.hoisted(() => ({ browser: { cookie: "" } }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ cookie: browser.cookie }),
}));
import { GET } from "../app/api/customer/classes/route";
import { POST as book } from "../app/api/customer/book/route";

describe.skipIf(!isolatedCustomerFixtureEnabled)(
  "Customer Class catalog and booking authorization with real session and tenant PostgreSQL",
  () => {
    const fixture = customerFixture(),
      other = customerFixture(),
      state = fixture.state,
      db = state.db;
    const owner = new PrismaClient({
      datasourceUrl: process.env.DATABASE_URL ?? "",
    });
    const fault = `catalog_read_${randomUUID().replaceAll("-", "")}`;
    let pendingSetup: Promise<void> | undefined;
    let privateId = "",
      sessionA = "",
      sessionB = "",
      childId = "",
      guardianId = "",
      holdId = "",
      overrideRoom = "",
      overrideInstructor = "",
      overrideLocation = "";
    const request = (query = "", headers: Record<string, string> = {}) =>
      new NextRequest(`http://localhost:4000/api/customer/classes${query}`, {
        headers,
      });
    const read = async (query = "") => {
      const response = await GET(request(query));
      expect(response.status).toBe(200);
      return response.json();
    };
    const postBooking = (
      extra: Record<string, unknown> = {},
      headers: Record<string, string> = {},
    ) =>
      book(
        new NextRequest("http://localhost:4000/api/customer/book", {
          method: "POST",
          headers: { origin: "http://localhost:4000", ...headers },
          body: JSON.stringify({
            classScheduleId: privateId,
            classSessionId: sessionA,
            ...extra,
          }),
        }),
      );
    const ctx = () => ({
      userId: state.userId,
      organizationId: state.organizationId,
      permissions: ["customer_portal.access", "customer_booking.create"],
    });
    async function clearFault() {
      await owner.$executeRawUnsafe(
        `DROP POLICY IF EXISTS ${fault} ON class_schedules`,
      );
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`);
    }
    async function setup() {
      await fixture.setup();
      await other.setup();
      expect(await prisma.$queryRaw`SELECT current_user`).toEqual([
        { current_user: "stuvin_app" },
      ]);
      const organizationId = state.organizationId;
      await db.organization.update({
        where: { id: organizationId },
        data: { currency: "AUD", timezone: "Australia/Sydney" },
      });
      const schedule = await db.classSchedule.findUniqueOrThrow({
        where: { id: state.scheduleId },
      });
      privateId = (
        await db.classSchedule.create({
          data: {
            organizationId,
            name: "STUVIN Private Class",
            classType: "PRIVATE_CLASS",
            isPrivate: true,
            maxCapacity: 6,
            startAt: schedule.startAt,
            endAt: schedule.endAt,
            enrollmentFeeAmount: 90,
            enrollmentFeeCurrency: "AUD",
          },
        })
      ).id;
      sessionA = (
        await db.classSession.create({
          data: {
            organizationId,
            classScheduleId: privateId,
            startsAt: schedule.startAt,
            endsAt: schedule.endAt,
          },
        })
      ).id;
      sessionB = (
        await db.classSession.create({
          data: {
            organizationId,
            classScheduleId: privateId,
            startsAt: new Date(schedule.startAt.getTime() + 86400000),
            endsAt: new Date(schedule.endAt.getTime() + 86400000),
          },
        })
      ).id;
      for (const status of [
        "ACTIVE",
        "BOOKED",
        "ATTENDED",
        "WAITLISTED",
        "CANCELLED",
      ] as const) {
        const customer = await db.customerProfile.create({
          data: { organizationId, fullName: `STUVIN ${status} participant` },
        });
        if (status === "WAITLISTED") childId = customer.id;
        await db.enrollment.create({
          data: {
            organizationId,
            customerProfileId: customer.id,
            classScheduleId: privateId,
            classSessionId: sessionA,
            status,
          },
        });
      }
      holdId = (
        await db.onlineCheckoutSession.create({
          data: {
            organizationId,
            userId: state.userId,
            customerProfileId: state.customerId,
            classSessionId: sessionA,
            classScheduleId: privateId,
            sessionType: "CLASS_ENROLLMENT",
            status: "HELD",
            holdExpiresAt: new Date(Date.now() + 3600000),
            totalAmount: 90,
            itemSnapshot: {},
          },
        })
      ).id;
      await db.onlineCheckoutSession.create({
        data: {
          organizationId,
          userId: state.userId,
          customerProfileId: state.customerId,
          classSessionId: sessionA,
          classScheduleId: privateId,
          sessionType: "CLASS_ENROLLMENT",
          status: "HELD",
          holdExpiresAt: new Date(Date.now() - 1000),
          totalAmount: 90,
          itemSnapshot: {},
        },
      });
      guardianId = (
        await db.customerRelationship.create({
          data: {
            organizationId,
            customerId: state.customerId,
            relatedCustomerId: childId,
            relationshipType: "GUARDIAN",
            endDate: new Date(Date.now() - 1000),
          },
        })
      ).id;
      overrideLocation = (
        await db.location.create({
          data: {
            organizationId,
            name: "STUVIN Private Location",
            address: "PRIVATE ADDRESS FOR BOOKED CUSTOMERS",
          },
        })
      ).id;
      overrideRoom = (
        await db.room.create({
          data: {
            organizationId,
            locationId: overrideLocation,
            name: "STUVIN Override Room",
          },
        })
      ).id;
      const staff = await db.staffProfile.create({
        data: {
          organizationId,
          fullName: "STUVIN Override Coach",
          notes: "PRIVATE STAFF NOTES",
        },
      });
      overrideInstructor = (
        await db.instructorProfile.create({
          data: {
            organizationId,
            staffProfileId: staff.id,
            fullName: "STUVIN Override Coach",
          },
        })
      ).id;
    }
    beforeAll(() => {
      pendingSetup = setup();
      return pendingSetup;
    });
    beforeEach(() => {
      browser.cookie = state.cookie;
    });
    afterAll(async () => {
      browser.cookie = "";
      await pendingSetup?.catch(() => {});
      await clearFault();
      await other.cleanup();
      await fixture.cleanup();
      await owner.$disconnect();
    });
    it("keeps Private Class hidden from the calendar but supports its studio-scoped share link and real capacity", async () => {
      const calendar = await read();
      expect(
        calendar.classes.some((item: { id: string }) => item.id === privateId),
      ).toBe(false);
      const response = await GET(request(`?classScheduleId=${privateId}`));
      expect(response.headers.get("cache-control")).toContain("no-store");
      const result = await response.json();
      expect(result.classes).toHaveLength(2);
      expect(result.classes[0]).toMatchObject({
        id: privateId,
        classSessionId: sessionA,
        maxCapacity: 6,
        bookedCount: 3,
        availableSpots: 2,
        bookedByMe: false,
        price: 90,
        currency: "AUD",
        timezone: "Australia/Sydney",
        teacher: null,
        room: null,
        location: null,
      });
      expect(result.classes[1]).toMatchObject({
        classSessionId: sessionB,
        availableSpots: 6,
      });
      await db.onlineCheckoutSession.update({
        where: { id: holdId },
        data: { holdExpiresAt: new Date(Date.now() - 1000) },
      });
      try {
        expect(
          (await read(`?classScheduleId=${privateId}`)).classes[0]
            .availableSpots,
        ).toBe(3);
      } finally {
        await db.onlineCheckoutSession.update({
          where: { id: holdId },
          data: { holdExpiresAt: new Date(Date.now() + 3600000) },
        });
      }
    });
    it("uses a live guardian relationship for the correct occurrence and ignores expired/archived dependents", async () => {
      expect(
        (await read()).classes.some(
          (item: { id: string }) => item.id === privateId,
        ),
      ).toBe(false);
      await db.customerRelationship.update({
        where: { id: guardianId },
        data: { endDate: null },
      });
      try {
        const classes = (await read()).classes.filter(
          (item: { id: string }) => item.id === privateId,
        );
        expect(classes).toHaveLength(1);
        expect(classes[0]).toMatchObject({
          classSessionId: sessionA,
          bookedByMe: true,
        });
        await expect(
          new PortalAccessService().assertDependentAuthorized(
            ctx(),
            state.customerId,
            childId,
          ),
        ).resolves.toBeUndefined();
        await db.customerProfile.update({
          where: { id: childId },
          data: { status: "ARCHIVED" },
        });
        expect(
          (await read()).classes.some(
            (item: { id: string }) => item.id === privateId,
          ),
        ).toBe(false);
        await expect(
          new PortalAccessService().assertDependentAuthorized(
            ctx(),
            state.customerId,
            childId,
          ),
        ).rejects.toThrow("not active");
      } finally {
        await db.customerProfile.update({
          where: { id: childId },
          data: { status: "ACTIVE" },
        });
        await db.customerRelationship.update({
          where: { id: guardianId },
          data: { endDate: new Date(Date.now() - 1000) },
        });
      }
    });
    it("uses occurrence room/instructor and never serializes a location configured for private delivery", async () => {
      await db.classSession.update({
        where: { id: sessionA },
        data: {
          overrideRoomId: overrideRoom,
          overrideInstructorProfileId: overrideInstructor,
        },
      });
      try {
        const view = (await read(`?classScheduleId=${privateId}`)).classes[0];
        expect(view).toMatchObject({
          room: { id: overrideRoom },
          location: { id: overrideLocation },
          teacher: {
            id: overrideInstructor,
            fullName: "STUVIN Override Coach",
          },
        });
        expect(JSON.stringify(view)).not.toContain("PRIVATE STAFF NOTES");
        await db.classSchedule.update({
          where: { id: privateId },
          data: { manuallySendLocation: true },
        });
        const hidden = (await read(`?classScheduleId=${privateId}`)).classes[0];
        expect(hidden).toMatchObject({
          room: null,
          location: null,
          locationProvidedAfterBooking: true,
        });
        expect(JSON.stringify(hidden)).not.toContain(overrideRoom);
        expect(JSON.stringify(hidden)).not.toContain("PRIVATE ADDRESS");
      } finally {
        await db.classSchedule.update({
          where: { id: privateId },
          data: { manuallySendLocation: false },
        });
        await db.classSession.update({
          where: { id: sessionA },
          data: { overrideRoomId: null, overrideInstructorProfileId: null },
        });
      }
    });
    it("denies forged studio selectors and rejects conflicting or invalid page input", async () => {
      expect(
        (await GET(request(`?organizationId=${other.state.organizationId}`)))
          .status,
      ).toBe(403);
      expect(
        (
          await GET(
            request(`?organizationId=${state.organizationId}`, {
              "x-organization-id": other.state.organizationId,
            }),
          )
        ).status,
      ).toBe(400);
      expect((await GET(request("?limit=0"))).status).toBe(400);
      expect((await GET(request("?cursor=invalid"))).status).toBe(400);
      expect(
        (await read(`?classScheduleId=${other.state.scheduleId}`)).classes,
      ).toEqual([]);
      browser.cookie = "";
      expect((await GET(request())).status).toBe(401);
    });
    it("never reactivates revoked portal access when a caller bypasses the catalog and posts a booking", async () => {
      await db.customerPortalAccess.updateMany({
        where: { organizationId: state.organizationId, userId: state.userId },
        data: { status: "REVOKED" },
      });
      const before = await db.enrollment.count({
        where: { organizationId: state.organizationId },
      });
      try {
        expect(
          (await GET(request(`?organizationId=${state.organizationId}`)))
            .status,
        ).toBe(403);
        expect((await postBooking()).status).toBe(403);
        expect(
          await db.enrollment.count({
            where: { organizationId: state.organizationId },
          }),
        ).toBe(before);
        expect(
          (
            await db.customerPortalAccess.findFirstOrThrow({
              where: {
                organizationId: state.organizationId,
                userId: state.userId,
              },
            })
          ).status,
        ).toBe("REVOKED");
      } finally {
        await db.customerPortalAccess.updateMany({
          where: { organizationId: state.organizationId, userId: state.userId },
          data: { status: "ACTIVE" },
        });
      }
    });
    it("requires persisted portal activation rather than creating a new grant from a booking request", async () => {
      await db.customerPortalAccess.deleteMany({
        where: { organizationId: state.organizationId, userId: state.userId },
      });
      try {
        expect((await postBooking()).status).toBe(403);
        expect(
          await db.customerPortalAccess.count({
            where: {
              organizationId: state.organizationId,
              userId: state.userId,
            },
          }),
        ).toBe(0);
      } finally {
        await db.customerPortalAccess.create({
          data: {
            organizationId: state.organizationId,
            userId: state.userId,
            customerProfileId: state.customerId,
          },
        });
      }
    });
    it("rejects archived profiles, disabled identities and deleted studios for reads and booking", async () => {
      await db.customerProfile.update({
        where: { id: state.customerId },
        data: { status: "ARCHIVED" },
      });
      try {
        expect(
          (await GET(request(`?organizationId=${state.organizationId}`)))
            .status,
        ).toBe(403);
        expect((await postBooking()).status).toBe(403);
      } finally {
        await db.customerProfile.update({
          where: { id: state.customerId },
          data: { status: "ACTIVE" },
        });
      }
      await db.user.update({
        where: { id: state.userId },
        data: { disabledAt: new Date() },
      });
      try {
        expect((await GET(request())).status).toBe(401);
        expect((await postBooking()).status).toBe(403);
      } finally {
        await db.user.update({
          where: { id: state.userId },
          data: { disabledAt: null },
        });
      }
      await db.organization.update({
        where: { id: state.organizationId },
        data: { deletedAt: new Date() },
      });
      try {
        expect((await postBooking()).status).toBe(403);
      } finally {
        await db.organization.update({
          where: { id: state.organizationId },
          data: { deletedAt: null },
        });
      }
    });
    it("paginates authorized studios with a stable occurrence cursor and never invents a session", async () => {
      const own = await db.classSession.findUniqueOrThrow({
        where: { id: state.sessionId },
      });
      await db.classSession.update({
        where: { id: other.state.sessionId },
        data: { startsAt: own.startsAt, endsAt: own.endsAt },
      });
      const access = await db.customerPortalAccess.create({
        data: {
          organizationId: other.state.organizationId,
          userId: state.userId,
          customerProfileId: other.state.customerId,
        },
      });
      try {
        const first = await read("?limit=1");
        expect(first.classes).toHaveLength(1);
        expect(first.nextCursor).toBeTypeOf("string");
        const second = await read(`?limit=1&cursor=${first.nextCursor}`);
        expect(second.classes).toHaveLength(1);
        expect(second.nextCursor).toBeNull();
        expect(
          new Set([
            first.classes[0].classSessionId,
            second.classes[0].classSessionId,
          ]),
        ).toEqual(new Set([state.sessionId, other.state.sessionId]));
        const scheduled = await db.classSchedule.findUniqueOrThrow({
          where: { id: state.scheduleId },
        });
        const missing = await db.classSchedule.create({
          data: {
            organizationId: state.organizationId,
            name: "STUVIN Unmaterialized",
            startAt: scheduled.startAt,
            endAt: scheduled.endAt,
          },
        });
        expect((await read(`?classScheduleId=${missing.id}`)).classes).toEqual(
          [],
        );
      } finally {
        await db.customerPortalAccess.delete({ where: { id: access.id } });
      }
    });
    it("preserves unconfigured/zero prices, unlimited capacity and terminal schedule/session filtering", async () => {
      const original = await db.classSchedule.findUniqueOrThrow({
        where: { id: state.scheduleId },
      });
      await db.classSchedule.update({
        where: { id: state.scheduleId },
        data: {
          maxCapacity: null,
          enrollmentFeeAmount: null,
          enrollmentFeeCurrency: null,
        },
      });
      try {
        expect((await read()).classes[0]).toMatchObject({
          maxCapacity: null,
          availableSpots: null,
          price: null,
          currency: "AUD",
        });
        await db.classSchedule.update({
          where: { id: state.scheduleId },
          data: { enrollmentFeeAmount: 0 },
        });
        expect((await read()).classes[0].price).toBe(0);
        await db.classSchedule.update({
          where: { id: state.scheduleId },
          data: { status: "COMPLETED" },
        });
        expect((await read()).classes).toEqual([]);
        await db.classSchedule.update({
          where: { id: state.scheduleId },
          data: { status: "SCHEDULED" },
        });
        await db.classSession.update({
          where: { id: state.sessionId },
          data: { status: "CANCELLED" },
        });
        expect((await read()).classes).toEqual([]);
      } finally {
        await db.classSchedule.update({
          where: { id: state.scheduleId },
          data: {
            maxCapacity: original.maxCapacity,
            enrollmentFeeAmount: original.enrollmentFeeAmount,
            enrollmentFeeCurrency: original.enrollmentFeeCurrency,
            status: original.status,
          },
        });
        await db.classSession.update({
          where: { id: state.sessionId },
          data: { status: "SCHEDULED" },
        });
      }
    });
    it("denies cross-origin booking and enforces guardian dates in the booking transaction", async () => {
      expect(
        (await postBooking({}, { origin: "https://foreign.example.invalid" }))
          .status,
      ).toBe(403);
      await expect(
        withTenantContext(state.organizationId, (tx) =>
          new PortalAccessService().assertDependentAuthorized(
            ctx(),
            state.customerId,
            childId,
            tx,
          ),
        ),
      ).rejects.toThrow("not authorized");
    });
    it("requires checkout for paid direct booking, rejects unconfigured pricing and preserves an explicitly free booking", async () => {
      const booking = new PortalBookingService();
      const dto = {
        customerProfileId: state.customerId,
        classScheduleId: privateId,
        classSessionId: sessionB,
        useCredit: false,
      };
      await expect(booking.bookClass(ctx(), dto)).rejects.toMatchObject({
        code: "CHECKOUT_REQUIRED",
      });
      await db.classSchedule.update({
        where: { id: privateId },
        data: { enrollmentFeeAmount: null },
      });
      try {
        await expect(booking.bookClass(ctx(), dto)).rejects.toMatchObject({
          code: "PRICING_NOT_CONFIGURED",
        });
        expect(
          await db.enrollment.count({ where: { classSessionId: sessionB } }),
        ).toBe(0);
        await db.classSchedule.update({
          where: { id: privateId },
          data: { enrollmentFeeAmount: 0 },
        });
        const enrollment = await booking.bookClass(ctx(), dto);
        expect(enrollment).toMatchObject({
          customerProfileId: state.customerId,
          classSessionId: sessionB,
          status: "ACTIVE",
        });
        await db.enrollment.delete({ where: { id: enrollment.id } });
      } finally {
        await db.classSchedule.update({
          where: { id: privateId },
          data: { enrollmentFeeAmount: 90 },
        });
      }
    });
    it("propagates a tenant RLS read fault instead of returning a successful empty catalog", async () => {
      await owner.$executeRawUnsafe(
        `CREATE FUNCTION ${fault}() RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'STUVIN isolated catalog read fault'; END $$`,
      );
      await owner.$executeRawUnsafe(
        `CREATE POLICY ${fault} ON class_schedules AS RESTRICTIVE FOR SELECT TO stuvin_app USING ("organizationId" <> '${state.organizationId}' OR ${fault}())`,
      );
      try {
        expect((await GET(request())).status).toBe(500);
      } finally {
        await clearFault();
      }
      expect((await GET(request())).status).toBe(200);
    });
  },
);
