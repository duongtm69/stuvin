import { createServer, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PrismaClient, prisma } from "@stuvin/db";
import { createApiClient, type ApiClient } from "@stuvin/api-client";
import {
  customerFixture,
  isolatedCustomerFixtureEnabled,
} from "./helpers/customer-fixture";

const { context } = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  return { context: new AsyncLocalStorage<Headers>() };
});
vi.mock("next/headers", () => ({
  headers: async () => context.getStore() ?? new Headers(),
}));
import { GET } from "../app/api/customer/bookings/route";
import { GET as studiosGET } from "../app/api/customer/studios/route";

describe.skipIf(!isolatedCustomerFixtureEnabled)(
  "Customer bookings through real SDK/HTTP, Better Auth and PostgreSQL tenant role",
  () => {
    const fixture = customerFixture(),
      secondary = customerFixture(),
      state = fixture.state,
      db = state.db;
    const owner = new PrismaClient({
        datasourceUrl: process.env.DATABASE_URL ?? "",
      }),
      suffix = randomUUID().replaceAll("-", ""),
      policy = `bookings_scope_${suffix}`;
    let server: Server | undefined,
      base = "",
      client: ApiClient,
      setupPromise: Promise<void> | undefined;
    let offering = "",
      child = "",
      peer = "",
      childBooking = "",
      peerBooking = "",
      relationship = "",
      past = "",
      overrideTeacher = "",
      overrideRoom = "",
      location = "";
    const deniedOrg = `bookings_denied_${suffix}`;
    const future = (days: number) => new Date(Date.now() + days * 86400000);
    async function request(query = "", headers: Record<string, string> = {}) {
      return fetch(`${base}/api/customer/bookings${query}`, {
        headers: { Cookie: state.cookie, ...headers },
      });
    }
    async function setup() {
      await fixture.setup();
      await secondary.setup();
      expect(await prisma.$queryRaw`SELECT current_user`).toEqual([
        { current_user: "stuvin_app" },
      ]);
      await db.customerPortalAccess.create({
        data: {
          organizationId: secondary.state.organizationId,
          userId: state.userId,
          customerProfileId: secondary.state.customerId,
          accessRole: "GUARDIAN",
        },
      });
      await db.organization.create({
        data: {
          id: deniedOrg,
          slug: deniedOrg,
          name: "STUVIN Unlinked Studio",
        },
      });
      await db.organization.update({
        where: { id: state.organizationId },
        data: { timezone: "Australia/Sydney", currency: "AUD" },
      });
      const schedule = await db.classSchedule.findUniqueOrThrow({
        where: { id: state.scheduleId },
      });
      location = schedule.locationId!;
      await db.staffProfile.updateMany({
        where: { organizationId: state.organizationId },
        data: { phone: "STUVIN_PRIVATE_STAFF_PHONE" },
      });
      overrideTeacher = (
        await db.instructorProfile.create({
          data: {
            organizationId: state.organizationId,
            fullName: "STUVIN Override Coach",
          },
        })
      ).id;
      overrideRoom = (
        await db.room.create({
          data: {
            organizationId: state.organizationId,
            locationId: location,
            name: "STUVIN Override Room",
          },
        })
      ).id;
      await db.classSession.update({
        where: { id: state.sessionId },
        data: {
          overrideInstructorProfileId: overrideTeacher,
          overrideRoomId: overrideRoom,
        },
      });
      for (let index = 0; index < 55; index++) {
        const startsAt = new Date(
            schedule.startAt.getTime() + (index + 1) * 86400000,
          ),
          endsAt = new Date(startsAt.getTime() + 3600000);
        const occurrence = await db.classSession.create({
          data: {
            organizationId: state.organizationId,
            classScheduleId: state.scheduleId,
            startsAt,
            endsAt,
          },
        });
        await db.enrollment.create({
          data: {
            organizationId: state.organizationId,
            customerProfileId: state.customerId,
            classScheduleId: state.scheduleId,
            classSessionId: occurrence.id,
            status: "BOOKED",
          },
        });
      }
      child = (
        await db.customerProfile.create({
          data: {
            organizationId: state.organizationId,
            fullName: "STUVIN Read Dependent",
          },
        })
      ).id;
      peer = (
        await db.customerProfile.create({
          data: {
            organizationId: state.organizationId,
            fullName: "STUVIN Unrelated Participant",
          },
        })
      ).id;
      relationship = (
        await db.customerRelationship.create({
          data: {
            organizationId: state.organizationId,
            customerId: state.customerId,
            relatedCustomerId: child,
            relationshipType: "GUARDIAN",
            effectiveDate: new Date(Date.now() - 86400000),
          },
        })
      ).id;
      offering = (
        await db.offering.create({
          data: {
            organizationId: state.organizationId,
            type: "SERVICE",
            status: "ACTIVE",
            name: "STUVIN Read Service",
          },
        })
      ).id;
      const shared = {
        organizationId: state.organizationId,
        customerId: state.customerId,
        offeringId: offering,
        instructorProfileId: state.instructorId,
        locationId: location,
        durationMinutes: 60,
        currency: "AUD",
      };
      childBooking = (
        await db.appointment.create({
          data: {
            ...shared,
            customerProfileId: child,
            status: "CONFIRMED",
            startAt: future(1),
            endAt: new Date(future(1).getTime() + 3600000),
            priceAmount: "999999999999999.99",
          },
        })
      ).id;
      // Buyer alone never grants access to a different participant's appointment.
      peerBooking = (
        await db.appointment.create({
          data: {
            ...shared,
            customerProfileId: peer,
            status: "CONFIRMED",
            startAt: future(3),
            endAt: new Date(future(3).getTime() + 3600000),
            notes: "STUVIN_PRIVATE_PEER_NOTE",
          },
        })
      ).id;
      past = (
        await db.appointment.create({
          data: {
            ...shared,
            customerProfileId: state.customerId,
            status: "REQUESTED",
            startAt: future(-1),
            endAt: new Date(future(-1).getTime() + 3600000),
            priceAmount: null,
            notes: "STUVIN own request note",
          },
        })
      ).id;
      server = createServer(async (incoming, outgoing) => {
        const headers = new Headers();
        for (const [key, value] of Object.entries(incoming.headers))
          if (value)
            headers.set(key, Array.isArray(value) ? value.join(", ") : value);
        try {
          const response = await context.run(headers, () =>
            (incoming.url?.startsWith("/api/customer/studios")
              ? studiosGET
              : GET)(new NextRequest(`${base}${incoming.url}`, { headers })),
          );
          outgoing.writeHead(
            response.status,
            Object.fromEntries(response.headers),
          );
          outgoing.end(Buffer.from(await response.arrayBuffer()));
        } catch {
          outgoing.writeHead(500);
          outgoing.end();
        }
      });
      await new Promise<void>((resolve) =>
        server!.listen(0, "127.0.0.1", resolve),
      );
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("STUVIN HTTP fixture missing");
      base = `http://127.0.0.1:${address.port}`;
      client = createApiClient({
        baseUrl: base,
        getHeaders: () => ({ Cookie: state.cookie }),
      });
    }
    beforeAll(() => {
      setupPromise = setup();
      return setupPromise;
    });
    afterAll(async () => {
      await setupPromise?.catch(() => {});
      if (server) {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
      await owner.$executeRawUnsafe(
        `DROP POLICY IF EXISTS ${policy} ON appointments`,
      );
      await owner.$executeRawUnsafe(
        `DROP POLICY IF EXISTS ${policy} ON customer_portal_accesses`,
      );
      await owner.$executeRawUnsafe(
        `DROP FUNCTION IF EXISTS ${policy}_error(text)`,
      );
      await db.appointment.deleteMany({
        where: { organizationId: state.organizationId },
      });
      await db.offering.deleteMany({ where: { id: offering } });
      await db.customerRelationship.deleteMany({ where: { id: relationship } });
      await db.organization.deleteMany({ where: { id: deniedOrg } });
      await fixture.cleanup();
      await secondary.cleanup();
      await owner.$disconnect();
    });

    it("paginates mixed bookings across studios without conflating occurrences of one schedule", async () => {
      const ids: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await client.portal.bookings({
          limit: 13,
          ...(cursor ? { cursor } : {}),
        });
        ids.push(...page.bookings.map((row) => `${row.type}:${row.id}`));
        expect(page.hasMore).toBe(Boolean(page.nextCursor));
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      expect(ids).toHaveLength(59);
      expect(new Set(ids).size).toBe(59);
      expect(ids.at(-1)).toBe(`APPOINTMENT:${past}`);
      expect(ids).toContain(`APPOINTMENT:${childBooking}`);
      expect(ids).not.toContain(`APPOINTMENT:${peerBooking}`);
    });
    it("returns occurrence overrides and stored money/timezone without guessing missing currency or exposing private staff fields", async () => {
      const page = await client.portal.bookings({
        organizationId: state.organizationId,
        type: "CLASS",
      });
      const first = page.bookings.find(
        (row) => row.classSessionId === state.sessionId,
      );
      expect(first).toMatchObject({
        teacherName: "STUVIN Override Coach",
        roomName: "STUVIN Override Room",
        timezone: "Australia/Sydney",
        currency: null,
        isUpcoming: true,
        canCancel: true,
        priceAmount: null,
      });
      expect(JSON.stringify(page)).not.toContain("STUVIN_PRIVATE_STAFF_PHONE");
      expect(JSON.stringify(page)).not.toContain("STUVIN_PRIVATE_PEER_NOTE");
      expect(first).not.toHaveProperty("teacherPhone");
    });
    it("preserves an exact large decimal price and never labels a past request as completed or a missing price as free", async () => {
      const page = await client.portal.bookings({
        organizationId: state.organizationId,
        type: "APPOINTMENT",
      });
      expect(page.bookings.find((row) => row.id === past)).toMatchObject({
        status: "REQUESTED",
        isUpcoming: false,
        canCancel: false,
        priceAmount: null,
        notes: "STUVIN own request note",
      });
      expect(
        page.bookings.find((row) => row.id === childBooking),
      ).toMatchObject({
        status: "CONFIRMED",
        priceAmount: "999999999999999.9900",
        currency: "AUD",
      });
    });
    it("hides manually supplied class location bytes even for an enrolled customer", async () => {
      await db.classSchedule.update({
        where: { id: state.scheduleId },
        data: { manuallySendLocation: true },
      });
      try {
        const page = await client.portal.bookings({
          organizationId: state.organizationId,
          type: "CLASS",
        });
        expect(
          page.bookings.every(
            (row) =>
              row.locationProvidedAfterBooking &&
              row.locationName === null &&
              row.locationAddress === null &&
              row.roomName === null,
          ),
        ).toBe(true);
        expect(JSON.stringify(page)).not.toContain("Fixture address");
        expect(JSON.stringify(page)).not.toContain("STUVIN Override Room");
      } finally {
        await db.classSchedule.update({
          where: { id: state.scheduleId },
          data: { manuallySendLocation: false },
        });
      }
    });
    it.each(["REVOKED", "SUSPENDED"])(
      "denies %s portal grants and does not restore them",
      async (status) => {
        await db.customerPortalAccess.updateMany({
          where: { organizationId: state.organizationId, userId: state.userId },
          data: { status: status as "REVOKED" | "SUSPENDED" },
        });
        try {
          await expect(
            client.portal.bookings({ organizationId: state.organizationId }),
          ).rejects.toMatchObject({
            status: 403,
            rawCode: "STUDIO_ACCESS_DENIED",
          });
          const unscoped = await client.portal.bookings();
          expect(
            unscoped.bookings.every(
              (row) => row.organizationId === secondary.state.organizationId,
            ),
          ).toBe(true);
          expect(
            await db.customerPortalAccess.count({
              where: {
                organizationId: state.organizationId,
                userId: state.userId,
                status: "ACTIVE",
              },
            }),
          ).toBe(0);
        } finally {
          await db.customerPortalAccess.updateMany({
            where: {
              organizationId: state.organizationId,
              userId: state.userId,
            },
            data: { status: "ACTIVE" },
          });
        }
      },
    );
    it("denies archived base profiles without removing access to another studio", async () => {
      await db.customerProfile.update({
        where: { id: state.customerId },
        data: { status: "ARCHIVED" },
      });
      try {
        await expect(
          client.portal.bookings({ organizationId: state.organizationId }),
        ).rejects.toMatchObject({ status: 403 });
        expect(
          (await client.portal.bookings()).bookings.every(
            (row) => row.organizationId !== state.organizationId,
          ),
        ).toBe(true);
      } finally {
        await db.customerProfile.update({
          where: { id: state.customerId },
          data: { status: "ACTIVE" },
        });
      }
    });
    it.each(["ended", "future", "spouse", "deleted"])(
      "removes dependent authority when the relation is %s",
      async (condition) => {
        await db.customerRelationship.update({
          where: { id: relationship },
          data:
            condition === "ended"
              ? { endDate: new Date(Date.now() - 1) }
              : condition === "future"
                ? { effectiveDate: future(1) }
                : condition === "spouse"
                  ? { relationshipType: "SPOUSE" }
                  : { deletedAt: new Date() },
        });
        try {
          expect(
            (
              await client.portal.bookings({
                organizationId: state.organizationId,
                type: "APPOINTMENT",
              })
            ).bookings.map((row) => row.id),
          ).not.toContain(childBooking);
        } finally {
          await db.customerRelationship.update({
            where: { id: relationship },
            data: {
              endDate: null,
              effectiveDate: new Date(Date.now() - 86400000),
              relationshipType: "GUARDIAN",
              status: "ACTIVE",
              deletedAt: null,
            },
          });
        }
      },
    );
    it("does not infer a portal grant from an owned profile alone", async () => {
      const profile = await db.customerProfile.create({
        data: {
          organizationId: deniedOrg,
          userId: state.userId,
          fullName: "STUVIN Unlinked Owned Profile",
        },
      });
      try {
        expect((await request(`?organizationId=${deniedOrg}`)).status).toBe(
          403,
        );
        expect(
          await db.customerPortalAccess.count({
            where: { customerProfileId: profile.id },
          }),
        ).toBe(0);
      } finally {
        await db.customerProfile.delete({ where: { id: profile.id } });
      }
    });
    it("omits a deleted studio from the combined feed while rejecting direct selection", async () => {
      await db.organization.update({
        where: { id: secondary.state.organizationId },
        data: { deletedAt: new Date() },
      });
      try {
        await expect(
          client.portal.bookings({
            organizationId: secondary.state.organizationId,
          }),
        ).rejects.toMatchObject({ status: 403 });
        expect(
          (await client.portal.bookings()).bookings.every(
            (row) => row.organizationId === state.organizationId,
          ),
        ).toBe(true);
      } finally {
        await db.organization.update({
          where: { id: secondary.state.organizationId },
          data: { deletedAt: null },
        });
      }
    });
    it("shows an expired hold as expired without rewriting the stored state, and never calls a future no-show upcoming", async () => {
      const shared = {
        organizationId: state.organizationId,
        customerId: state.customerId,
        customerProfileId: state.customerId,
        offeringId: offering,
        locationId: location,
        durationMinutes: 60,
        startAt: future(1),
        endAt: new Date(future(1).getTime() + 3600000),
      };
      const expired = await db.appointment.create({
        data: {
          ...shared,
          status: "HELD",
          holdExpiresAt: new Date(Date.now() - 1),
        },
      });
      const noShow = await db.appointment.create({
        data: { ...shared, status: "NO_SHOW" },
      });
      try {
        const page = await client.portal.bookings({
          organizationId: state.organizationId,
          type: "APPOINTMENT",
        });
        expect(
          page.bookings.find((row) => row.id === expired.id),
        ).toMatchObject({
          status: "HELD",
          displayStatus: "EXPIRED",
          isUpcoming: false,
          canCancel: false,
        });
        expect(page.bookings.find((row) => row.id === noShow.id)).toMatchObject(
          {
            status: "NO_SHOW",
            displayStatus: "NO_SHOW",
            isUpcoming: false,
            canCancel: false,
          },
        );
        expect(
          (
            await db.appointment.findUniqueOrThrow({
              where: { id: expired.id },
            })
          ).status,
        ).toBe("HELD");
      } finally {
        await db.appointment.deleteMany({
          where: { id: { in: [expired.id, noShow.id] } },
        });
      }
    });
    it("discovers explicitly granted studios through tenant RLS and never exposes private organization settings", async () => {
      const response = await fetch(`${base}/api/customer/studios`, {
        headers: { Cookie: state.cookie },
      });
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toContain("no-store");
      const data = await response.json();
      expect(
        data.studios.map((studio: { id: string }) => studio.id).sort(),
      ).toEqual([state.organizationId, secondary.state.organizationId].sort());
      expect(
        data.studios.every(
          (studio: Record<string, unknown>) =>
            !("settings" in studio) && !("phone" in studio),
        ),
      ).toBe(true);
      await db.customerPortalAccess.updateMany({
        where: {
          organizationId: secondary.state.organizationId,
          userId: state.userId,
        },
        data: { status: "REVOKED" },
      });
      try {
        const revoked = await fetch(`${base}/api/customer/studios`, {
          headers: { Cookie: state.cookie },
        });
        expect(
          (await revoked.json()).studios.map(
            (studio: { id: string }) => studio.id,
          ),
        ).toEqual([state.organizationId]);
      } finally {
        await db.customerPortalAccess.updateMany({
          where: {
            organizationId: secondary.state.organizationId,
            userId: state.userId,
          },
          data: { status: "ACTIVE" },
        });
      }
    });
    it("applies tenant app-role RLS to studio metadata after platform discovery", async () => {
      await owner.$executeRawUnsafe(
        `CREATE POLICY ${policy} ON customer_portal_accesses AS RESTRICTIVE FOR SELECT TO stuvin_app USING ("organizationId" <> '${secondary.state.organizationId}')`,
      );
      try {
        expect(
          await db.customerPortalAccess.count({
            where: {
              userId: state.userId,
              organizationId: secondary.state.organizationId,
              status: "ACTIVE",
            },
          }),
        ).toBe(1);
        const response = await fetch(`${base}/api/customer/studios`, {
          headers: { Cookie: state.cookie },
        });
        expect(response.status).toBe(200);
        expect(
          (await response.json()).studios.map(
            (studio: { id: string }) => studio.id,
          ),
        ).toEqual([state.organizationId]);
      } finally {
        await owner.$executeRawUnsafe(
          `DROP POLICY IF EXISTS ${policy} ON customer_portal_accesses`,
        );
      }
    });
    it("rejects bookings when the studio disables the customer portal", async () => {
      const flag = await db.featureFlag.create({
        data: {
          organizationId: state.organizationId,
          key: "feature_customer_portal_enabled",
          enabled: false,
        },
      });
      try {
        const response = await request(
          `?organizationId=${state.organizationId}`,
        );
        expect(response.status).toBe(403);
        expect((await response.json()).code).toBe("FEATURE_DISABLED");
        const studios = await fetch(`${base}/api/customer/studios`, {
          headers: { Cookie: state.cookie },
        });
        expect(
          (await studios.json()).studios.map(
            (studio: { id: string }) => studio.id,
          ),
        ).not.toContain(state.organizationId);
      } finally {
        await db.featureFlag.delete({ where: { id: flag.id } });
      }
    });
    it("rejects an ACTIVE grant that has been soft deleted", async () => {
      await db.customerPortalAccess.updateMany({
        where: { organizationId: state.organizationId, userId: state.userId },
        data: { deletedAt: new Date() },
      });
      try {
        await expect(
          client.portal.bookings({ organizationId: state.organizationId }),
        ).rejects.toMatchObject({ status: 403 });
      } finally {
        await db.customerPortalAccess.updateMany({
          where: {
            organizationId: state.organizationId,
            userId: state.userId,
          },
          data: { deletedAt: null },
        });
      }
    });
    it("returns an actionable error when the studio timezone is invalid", async () => {
      await db.organization.update({
        where: { id: state.organizationId },
        data: { timezone: "Not/A_Real_Zone" },
      });
      try {
        const response = await request(
          `?organizationId=${state.organizationId}`,
        );
        expect(response.status).toBe(500);
        expect((await response.json()).code).toBe("STUDIO_TIMEZONE_INVALID");
      } finally {
        await db.organization.update({
          where: { id: state.organizationId },
          data: { timezone: "Australia/Sydney" },
        });
      }
    });
    it("does not turn a PostgreSQL read failure into a successful empty schedule", async () => {
      await owner.$executeRawUnsafe(
        `CREATE FUNCTION ${policy}_error(text) RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN IF $1='${state.organizationId}' THEN RAISE EXCEPTION 'STUVIN isolated bookings read fault'; END IF; RETURN true; END $$`,
      );
      await owner.$executeRawUnsafe(
        `CREATE POLICY ${policy} ON appointments AS RESTRICTIVE FOR SELECT TO stuvin_app USING (${policy}_error("organizationId"))`,
      );
      try {
        const response = await request(
          `?organizationId=${state.organizationId}&type=APPOINTMENT`,
        );
        expect(response.status).toBe(500);
        expect(response.headers.get("cache-control")).toContain("no-store");
        expect((await response.json()).success).not.toBe(true);
      } finally {
        await owner.$executeRawUnsafe(
          `DROP POLICY IF EXISTS ${policy} ON appointments`,
        );
        await owner.$executeRawUnsafe(
          `DROP FUNCTION IF EXISTS ${policy}_error(text)`,
        );
      }
    });
    it("checks disabled users even with a still-valid Better Auth cookie", async () => {
      await db.user.update({
        where: { id: state.userId },
        data: { disabledAt: new Date() },
      });
      try {
        await expect(client.portal.bookings()).rejects.toMatchObject({
          status: 401,
        });
        expect(
          (
            await fetch(`${base}/api/customer/studios`, {
              headers: { Cookie: state.cookie },
            })
          ).status,
        ).toBe(401);
      } finally {
        await db.user.update({
          where: { id: state.userId },
          data: { disabledAt: null },
        });
      }
    });
    it("rejects unlinked studios and inconsistent selectors with private no-store errors", async () => {
      const denial = await request(`?organizationId=${deniedOrg}`);
      expect(denial.status).toBe(403);
      expect((await denial.json()).code).toBe("STUDIO_ACCESS_DENIED");
      expect(denial.headers.get("cache-control")).toContain("no-store");
      expect(
        (
          await request(`?organizationId=${state.organizationId}`, {
            "x-tenant-id": secondary.state.organizationId,
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await request("", {
            Cookie: secondary.state.cookie,
            "x-tenant-id": state.organizationId,
          })
        ).status,
      ).toBe(403);
    });
    it.each([
      "?cursor=",
      "?cursor=invalid-cursor",
      "?limit=0",
      "?limit=101",
      "?limit=1&limit=2",
      "?type=UNKNOWN",
      "?type=CLASS&type=APPOINTMENT",
    ])("rejects invalid pagination %s", async (query) =>
      expect((await request(query)).status).toBe(400),
    );
    it("binds cursors to both the studio and booking filter", async () => {
      const first = await client.portal.bookings({
        organizationId: state.organizationId,
        type: "CLASS",
        limit: 1,
      });
      await expect(
        client.portal.bookings({
          organizationId: secondary.state.organizationId,
          type: "CLASS",
          cursor: first.nextCursor!,
        }),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        client.portal.bookings({
          organizationId: state.organizationId,
          type: "APPOINTMENT",
          cursor: first.nextCursor!,
        }),
      ).rejects.toMatchObject({ status: 400 });
    });
    it("uses tenant app-role reads so restrictive PostgreSQL RLS hides protected rows", async () => {
      await owner.$executeRawUnsafe(
        `CREATE POLICY ${policy} ON appointments AS RESTRICTIVE FOR SELECT TO stuvin_app USING ("organizationId" <> '${state.organizationId}')`,
      );
      try {
        expect(
          (
            await client.portal.bookings({
              organizationId: state.organizationId,
              type: "APPOINTMENT",
            })
          ).bookings,
        ).toEqual([]);
      } finally {
        await owner.$executeRawUnsafe(
          `DROP POLICY IF EXISTS ${policy} ON appointments`,
        );
      }
    });
  },
);
