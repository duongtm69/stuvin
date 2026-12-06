import { configureAppointmentCatalogFixture, cleanupAppointmentCatalogFixture, resetAppointmentBookingFixture } from './helpers/appointment-catalog-fixture';
import { createAppointmentQuote } from '@/lib/appointment-quote-handler';
import { getUserPermissions } from '@stuvin/auth';
import { createServer, type Server } from "node:http";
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
import { PrismaClient, prisma, createTenantDb, withTenantContext } from "@stuvin/db";
import { AppointmentService } from "@stuvin/location";
import { PortalBookingService } from "@stuvin/portal";
import { ResendEmailAdapter } from "@stuvin/notification";
import { createApiClient, type ApiClient } from "@stuvin/api-client";
import { processNotificationDeliveryJob } from "../../../services/worker/src/notification-worker";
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
vi.mock("@/lib/tenant", () => ({
  requireTenant: async () => ({
    organizationId: context.getStore()?.get("x-tenant-id") ?? "",
  }),
}));
import { POST as customerBook } from "../app/api/customer/book/route";
import { POST as portalBook } from "../app/api/portal/bookings/appointments/route";
import { POST as customerCancel } from "../app/api/customer/cancel/route";
import { POST as portalCancel } from "../app/api/portal/bookings/cancel/route";
import { GET as catalog } from "../app/api/customer/appointment-services/route";
import { POST as liveSlots } from "../app/api/customer/appointment-slots/route";

describe.skipIf(!isolatedCustomerFixtureEnabled)(
  "Customer and Portal Appointment through SDK/HTTP, actual Better Auth and PostgreSQL app role",
  () => {
    const fixture = customerFixture(),
      foreign = customerFixture(),
      state = fixture.state,
      db = state.db;
    const owner = new PrismaClient({
      datasourceUrl: process.env.DATABASE_URL ?? "",
    });
    const suffix = randomUUID().replaceAll("-", ""),
      fault = `appointment_fault_${suffix}`;
    let server: Server | undefined,
      base = "",
      setupPromise: Promise<void> | undefined,
      client: ApiClient;
    let serviceProfileId = "", boardId = "", customerSessionId = "", staffSessionId = "";
    let portalPermissions: string[] = [], staffPermissions: string[] = [];
    let offering = "",
      price = "",
      room = "",
      location = "",
      instructor2 = "",
      resource = "",
      child = "",
      relationship = "";
    let slot = 0,
      providerCalls: Array<{ key: string; html: string }> = [];
    const service = new PortalBookingService();
    const ctx = () => ({
      organizationId: state.organizationId,
      userId: state.userId, sessionId: customerSessionId,
      permissions: portalPermissions,
    });
    const timing = () => {
      const start = new Date(Date.now() + (10 + slot++) * 86400000);
      start.setUTCHours(10, 0, 0, 0);
      return { start, end: new Date(start.getTime() + 3600000) };
    };
    type Selection = { instructorId?: string; locationId?: string; roomId?: string; resourceIds?: string[] };
    const input = async (at = timing(), selection: Selection = {}) => {
      const selected = { instructorId: state.instructorId, locationId: location, roomId: undefined, resourceIds: [], ...selection };
      const { data: quote } = await client.portal.appointmentQuote({ organizationId: state.organizationId, boardId, serviceId: serviceProfileId,
        instructorId: selected.instructorId, locationId: selected.locationId, roomId: selected.roomId ?? null, resourceIds: selected.resourceIds, addons: [], startAt: at.start.toISOString() });
      return { appointmentServiceId: offering, organizationId: state.organizationId, teacherId: selected.instructorId, locationId: selected.locationId,
        ...(selected.roomId ? { roomId: selected.roomId } : {}), resourceIds: selected.resourceIds,
        startAt: quote.terms.startAt, endAt: quote.terms.endAt, durationMinutes: quote.terms.durationMinutes,
        catalogQuoteId: quote.id, catalogQuoteHash: quote.hash };
    };
    const dto = async (at = timing(), selection: Selection = {}) => {
      const selected = await input(at, selection);
      return { customerProfileId: state.customerId, offeringId: offering, instructorId: selected.teacherId, locationId: selected.locationId,
        ...(selected.roomId ? { roomId: selected.roomId } : {}), resourceIds: selected.resourceIds,
        startTime: selected.startAt, endTime: selected.endAt, holdDurationSeconds: 900, idempotencyKey: randomUUID(),
        catalogQuoteId: selected.catalogQuoteId, catalogQuoteHash: selected.catalogQuoteHash };
    };
    async function request(
      path: string,
      body?: unknown,
      options: {
        key?: string;
        cookie?: string;
        origin?: string;
        org?: string;
      } = {},
    ) {
      return fetch(`${base}${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          Cookie: options.cookie ?? state.cookie,
          Origin: options.origin ?? "stuvin://",
          "x-tenant-id": options.org ?? state.organizationId,
          "Content-Type": "application/json",
          ...(options.key ? { "Idempotency-Key": options.key } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    }
    async function book(body?: unknown, key = randomUUID()) {
      return request("/api/customer/book", body ?? await input(), { key });
    }
    const clearFault = async () => {
      for (const table of [
        "appointments",
        "notification_deliveries",
        "outbox_events",
      ])
        await owner.$executeRawUnsafe(
          `DROP TRIGGER IF EXISTS ${fault} ON ${table}`,
        );
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`);
    };
    async function setup() {
      await fixture.setup();
      await foreign.setup();
      expect(await prisma.$queryRaw`SELECT current_user`).toEqual([
        { current_user: "stuvin_app" },
      ]);
      const schedule = await db.classSchedule.findUniqueOrThrow({
        where: { id: state.scheduleId },
      });
      location = schedule.locationId!;
      room = schedule.roomId!;
      instructor2 = (
        await db.instructorProfile.create({
          data: {
            organizationId: state.organizationId,
            fullName: "STUVIN Second Instructor",
          },
        })
      ).id;
      resource = (
        await db.resource.create({
          data: {
            organizationId: state.organizationId,
            locationId: location,
            name: "STUVIN Shared Equipment",
          },
        })
      ).id;
      offering = (
        await db.offering.create({
          data: {
            organizationId: state.organizationId,
            name: "STUVIN <b>Service</b>",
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
            amount: "125.2500",
            currency: "AUD",
            effectiveFrom: new Date(Date.now() - 86400000),
          },
        })
      ).id;
      child = (
        await db.customerProfile.create({
          data: {
            organizationId: state.organizationId,
            fullName: "STUVIN Dependent",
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
      await db.membership.create({
        data: {
          organizationId: state.organizationId,
          userId: state.staffId,
          role: "ADMIN",
        },
      });
      const configured = await configureAppointmentCatalogFixture(db, state.organizationId, state.staffId, offering,{instructorId:state.instructorId,locationId:location,additionalInstructorIds:[instructor2]});
      serviceProfileId = configured.id;boardId=configured.boardId;
      staffSessionId = configured.staffSessionId;
      customerSessionId = (await db.session.findFirstOrThrow({ where: { userId: state.userId, expiresAt: { gt: new Date() } } })).id;
      portalPermissions = await withTenantContext(state.organizationId, tx => getUserPermissions(state.userId, state.organizationId, tx));
      staffPermissions = await withTenantContext(state.organizationId, tx => getUserPermissions(state.staffId, state.organizationId, tx));
      server = createServer(async (req, res) => {
        if (req.url === "/provider") {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.from(chunk));
          const payload = JSON.parse(Buffer.concat(chunks).toString());
          providerCalls.push({
            key: String(req.headers["idempotency-key"]),
            html: payload.html,
          });
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ id: `accepted_${providerCalls.length}` }));
          return;
        }
        const headers = new Headers();
        for (const [key, value] of Object.entries(req.headers))
          if (value)
            headers.set(key, Array.isArray(value) ? value.join(", ") : value);
        try {
          await context.run(headers, async () => {
            const chunks: Buffer[] = [];
            for await (const chunk of req) chunks.push(Buffer.from(chunk));
            const request = new NextRequest(`${base}${req.url}`, {
              method: req.method ?? "GET",
              headers,
              ...(req.method === "POST"
                ? { body: Buffer.concat(chunks).toString() }
                : {}),
            });
            const result =
              request.nextUrl.pathname === "/api/customer/cancel"
                ? await customerCancel(request)
                : request.nextUrl.pathname === "/api/portal/bookings/cancel"
                  ? await portalCancel(request)
                  : request.nextUrl.pathname === "/api/customer/book"
                    ? await customerBook(request)
                    : request.nextUrl.pathname ===
                        "/api/portal/bookings/appointments"
                      ? await portalBook(request)
                      : request.nextUrl.pathname === "/api/customer/appointment-slots"
                        ? await liveSlots(request)
                      : request.nextUrl.pathname === "/api/customer/appointment-quotes"
                        ? await createAppointmentQuote(request, "PORTAL")
                        : await catalog(request);
            res.writeHead(result.status, Object.fromEntries(result.headers));
            res.end(Buffer.from(await result.arrayBuffer()));
          });
        } catch (error) {
          res.writeHead(500);
          res.end(
            JSON.stringify({
              error: error instanceof Error ? error.name : "Unknown",
            }),
          );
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
        getHeaders: () => ({
          Cookie: state.cookie,
          Origin: "stuvin://",
          "x-tenant-id": state.organizationId,
        }),
      });
    }
    beforeAll(() => {
      setupPromise = setup();
      return setupPromise;
    });
    beforeEach(async () => {
      await clearFault();
      providerCalls = [];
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
      await resetAppointmentBookingFixture(state.organizationId);
    });
    afterAll(async () => {
      await setupPromise?.catch(() => {});
      if (server) {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
      await clearFault();
      const scope = { organizationId: state.organizationId };
      await cleanupAppointmentCatalogFixture(state.organizationId);
      await db.notificationDelivery.deleteMany({ where: scope });
      await db.notification.deleteMany({ where: scope });
      await db.outboxEvent.deleteMany({ where: scope });
      await db.appointmentResource.deleteMany({ where: scope });
      await db.appointment.deleteMany({ where: scope });
      await db.resource.deleteMany({ where: scope });
      await db.offeringLocationAvailability.deleteMany({ where: scope });
      await db.offeringPrice.deleteMany({ where: scope });
      await db.offering.deleteMany({ where: scope });
      await db.featureFlag.deleteMany({ where: scope });
      await db.customerRelationship.deleteMany({ where: scope });
      await fixture.cleanup();
      await foreign.cleanup();
      await owner.$disconnect();
    });

    async function slotSelection() {
      const options = await client.portal.appointmentServices(state.organizationId);
      const board = options.boards.find(row => row.id === boardId);
      if (!board) throw new Error("STUVIN public Board fixture missing");
      return { organizationId: state.organizationId, boardId, expectedBoardVersion: board.version,
        expectedConfigurationVersion: board.configurationVersion, serviceId: serviceProfileId,
        instructorId: state.instructorId, locationId: location, roomId: null, resourceIds: [], addons: [],
        date: new Date(Date.now() + 12 * 86400000).toISOString().slice(0,10) };
    }
    const slotBusinessCounts = async () => ({
      quotes: await db.appointmentCatalogQuote.count({ where: { organizationId: state.organizationId } }),
      appointments: await db.appointment.count({ where: { organizationId: state.organizationId } }),
      invoices: await db.invoice.count({ where: { organizationId: state.organizationId } }),
      outbox: await db.outboxEvent.count({ where: { organizationId: state.organizationId } }),
    });
    it("lists real day slots through SDK and actual Portal HTTP without creating a quote or booking", async () => {
      const selection = await slotSelection(), before = await slotBusinessCounts();
      const result = await client.portal.appointmentSlots(selection);
      expect(result.data).toMatchObject({ organizationId: state.organizationId, date: selection.date,
        durationMinutes: 60, board: { id: boardId, version: selection.expectedBoardVersion, configurationVersion: selection.expectedConfigurationVersion } });
      expect(result.data.slots.length).toBeGreaterThan(0);
      for (const slot of result.data.slots) expect(Date.parse(slot.endAt) - Date.parse(slot.startAt)).toBe(3600000);
      expect(JSON.stringify(result)).not.toContain(state.customerId);
      expect(JSON.stringify(result)).not.toContain(state.userId);
      const response = await request('/api/customer/appointment-slots', selection);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(await slotBusinessCounts()).toEqual(before);
    });
    it("rejects malformed/oversized live slot HTTP bodies with controlled400 before business queries", async () => {
      const before = await slotBusinessCounts();
      for (const body of ['', '{', 'null', 'x'.repeat(32*1024+1)]) {
        const response = await fetch(`${base}/api/customer/appointment-slots`, { method: 'POST',
          headers: { Cookie: state.cookie, Origin: 'stuvin://', 'x-tenant-id': state.organizationId, 'Content-Type': 'application/json' }, body });
        expect(response.status).toBe(400);
        expect(response.headers.get('cache-control')).toBe('private, no-store');
        expect(await response.json()).toMatchObject({ code: 'APPOINTMENT_SLOTS_INPUT_INVALID' });
      }
      expect(await slotBusinessCounts()).toEqual(before);
    });
    it("rechecks authentication, scope, origin and revoked access before returning live slots", async () => {
      const selection = await slotSelection(), before = await slotBusinessCounts();
      expect((await request('/api/customer/appointment-slots', selection, { cookie: '' })).status).toBe(401);
      expect((await request('/api/customer/appointment-slots', { ...selection, organizationId: foreign.state.organizationId })).status).toBe(409);
      expect((await request('/api/customer/appointment-slots', selection, { origin: 'https://foreign.example.invalid' })).status).toBe(403);
      expect((await request('/api/customer/appointment-slots', { ...selection, expectedConfigurationVersion: selection.expectedConfigurationVersion+1 })).status).toBe(409);
      await db.customerPortalAccess.updateMany({ where: { organizationId: state.organizationId }, data: { status: 'REVOKED' } });
      try { expect((await request('/api/customer/appointment-slots', selection)).status).toBe(403); }
      finally { await db.customerPortalAccess.updateMany({ where: { organizationId: state.organizationId }, data: { status: 'ACTIVE' } }); }
      expect(await slotBusinessCounts()).toEqual(before);
    });
    it("creates a REQUESTED appointment with exact effective price and atomic pending deliveries through the actual SDK", async () => {
      const body = (await input());
      const saved = await client.portal.bookAppointment(body, {
        idempotencyKey: randomUUID(),
      });
      const row = await db.appointment.findUniqueOrThrow({
        where: { id: saved.bookingId },
      });
      expect(row).toMatchObject({
        status: "REQUESTED",
        holdExpiresAt: null,
        customerId: state.customerId,
        customerProfileId: state.customerId,
        durationMinutes: 60,
        currency: "AUD",
      });
      expect(row.priceAmount?.toString()).toBe("125.25");
      const notifications = await db.notification.findMany({
        where: { organizationId: state.organizationId, sourceEventId: row.id },
        include: { deliveries: true },
      });
      expect(notifications.map((item) => item.recipientUserId).sort()).toEqual(
        [state.userId, state.staffId].sort(),
      );
      expect(
        notifications.every(
          (item) =>
            item.deliveries.length === 2 &&
            item.deliveries.every(
              (delivery) =>
                delivery.status === "PENDING" &&
                !delivery.providerMessageId &&
                !delivery.sentAt,
            ),
        ),
      ).toBe(true);
      expect(
        await db.outboxEvent.count({
          where: {
            organizationId: state.organizationId,
            aggregateId: row.id,
            eventType: "portal.appointment_requested",
          },
        }),
      ).toBe(1);
      expect(
        await db.payment.count({
          where: { organizationId: state.organizationId },
        }),
      ).toBe(0);
    });
    it("serializes concurrent retries into one appointment, one event and one delivery per recipient/channel", async () => {
      const body = (await input()),
        key = randomUUID();
      const responses = await Promise.all([
        book(body, key),
        book(body, key),
        book(body, key),
      ]);
      expect(responses.map((item) => item.status)).toEqual([200, 200, 200]);
      const rows = await Promise.all(responses.map((item) => item.json()));
      expect(new Set(rows.map((row) => row.bookingId)).size).toBe(1);
      expect(
        await db.appointment.count({
          where: { organizationId: state.organizationId },
        }),
      ).toBe(1);
      expect(
        await db.notificationDelivery.count({
          where: { organizationId: state.organizationId },
        }),
      ).toBe(4);
      expect(
        await db.outboxEvent.count({
          where: { organizationId: state.organizationId },
        }),
      ).toBe(1);
    });
    it("returns the stored current state after commit even after the offering becomes unavailable", async () => {
      const body = (await input()),
        key = randomUUID(),
        first = await (await book(body, key)).json();
      await owner.appointment.update({
        where: { id: first.bookingId },
        data: { status: "CONFIRMED", confirmedAt: new Date() },
      });
      await db.offering.update({
        where: { id: offering },
        data: { status: "ARCHIVED" },
      });
      try {
        const replay = await book(body, key);
        expect(replay.status).toBe(200);
        expect(await replay.json()).toMatchObject({
          bookingId: first.bookingId,
          status: "CONFIRMED",
        });
      } finally {
        await db.offering.update({
          where: { id: offering },
          data: { status: "ACTIVE" },
        });
      }
    });
    it.each(["end", "instructor", "room", "notes"])(
      "rejects a changed %s for the same operation key",
      async (changed) => {
        const body = (await input()),
          key = randomUUID();
        expect((await book(body, key)).status).toBe(200);
        const altered = {
          ...body,
          ...(changed === "end"
            ? {
                endAt: new Date(
                  new Date(body.endAt).getTime() + 60000,
                ).toISOString(),
                durationMinutes: 61,
              }
            : changed === "instructor"
              ? { teacherId: instructor2 }
              : changed === "room"
                ? { roomId: room }
                : { notes: "STUVIN changed notes" }),
        };
        expect((await book(altered, key)).status).toBe(409);
      },
    );
    it("serializes instructor conflicts across customer requests and portal holds", async () => {
      const at = timing(),
        hold = (await dto(at)),
        customer = await input(at),
        responses = await Promise.all([
          book(customer),
          request("/api/portal/bookings/appointments", hold, {
            key: hold.idempotencyKey,
          }),
        ]);
      expect(responses.map((item) => item.status).sort()).toEqual(
        expect.arrayContaining([409]),
      );
      expect(
        await db.appointment.count({
          where: { organizationId: state.organizationId },
        }),
      ).toBe(1);
    });
    it.each(["room", "resource"])(
      "serializes concurrent %s reservations with different instructors",
      async (shared) => {
        const at = timing(),
          selection = shared === "room" ? { roomId: room } : { resourceIds: [resource] },
          first = await dto(at, selection),
          second = await dto(at, { ...selection, instructorId: instructor2 });
        const results = await Promise.allSettled([
          service.bookAppointment(ctx(), first),
          service.bookAppointment(ctx(), second),
        ]);
        expect(
          results.filter((item) => item.status === "fulfilled"),
        ).toHaveLength(1);
        expect(
          results.filter((item) => item.status === "rejected"),
        ).toHaveLength(1);
      },
    );
    it("ignores an expired hold without hiding a second unexpired conflict", async () => {
      const at = timing();
      const held = await service.bookAppointment(ctx(), (await dto(at)));
      await owner.appointment.update({
        where: { id: held.id },
        data: { holdExpiresAt: new Date(Date.now() - 1) },
      });
      const actual = await service.bookAppointment(ctx(), (await dto(at)));
      expect(actual.id).not.toBe(held.id);
      await expect(
        service.bookAppointment(ctx(), (await dto(at))),
      ).rejects.toMatchObject({ statusCode: 409 });
    });
    it("replays an expired hold as EXPIRED without creating another appointment", async () => {
      const data = (await dto()),
        held = await service.bookAppointment(ctx(), data);
      await owner.appointment.update({
        where: { id: held.id },
        data: { holdExpiresAt: new Date(Date.now() - 1) },
      });
      expect(await service.bookAppointment(ctx(), data)).toMatchObject({
        id: held.id,
        status: "EXPIRED",
      });
      expect(await service.bookAppointment(ctx(), data)).toMatchObject({
        id: held.id,
        status: "EXPIRED",
      });
      expect(
        await db.appointment.count({
          where: { organizationId: state.organizationId },
        }),
      ).toBe(1);
      expect(
        await db.outboxEvent.count({
          where: {
            organizationId: state.organizationId,
            eventType: "appointment.expired",
          },
        }),
      ).toBe(1);
    });
    it("permits back-to-back half-open intervals and ignores soft-deleted appointments", async () => {
      const at = timing();
      const first = await service.bookAppointment(ctx(), (await dto(at)));
      await expect(
        service.bookAppointment(
          ctx(),
          (await dto({ start: at.end, end: new Date(at.end.getTime() + 3600000) })),
        ),
      ).resolves.toHaveProperty("status", "HELD");
      await owner.appointment.update({
        where: { id: first.id },
        data: { deletedAt: new Date() },
      });
      await expect(
        service.bookAppointment(ctx(), (await dto(at))),
      ).resolves.toHaveProperty("status", "HELD");
    });
    it("rejects a conflicting class occurrence including inherited instructor/room", async () => {
      const at = timing();
      const occurrence = await db.classSession.create({
        data: {
          organizationId: state.organizationId,
          classScheduleId: state.scheduleId,
          startsAt: at.start,
          endsAt: at.end,
        },
      });
      try {
        await expect(
          service.bookAppointment(ctx(), (await dto(at))),
        ).rejects.toMatchObject({ statusCode: 409 });
      } finally {
        await db.classSession.delete({ where: { id: occurrence.id } });
      }
    });
    it.each(["future", "expired", "missing", "overlap"])(
      "rejects %s effective pricing instead of inventing a free price",
      async (type) => {
        const body = await input();
        const original = await db.offeringPrice.findUniqueOrThrow({
          where: { id: price },
        });
        let extra = "";
        if (type === "overlap")
          extra = (
            await db.offeringPrice.create({
              data: {
                organizationId: state.organizationId,
                offeringId: offering,
                amount: 9,
                currency: "AUD",
                effectiveFrom: new Date(Date.now() - 1000),
              },
            })
          ).id;
        else
          await db.offeringPrice.update({
            where: { id: price },
            data:
              type === "future"
                ? { effectiveFrom: new Date(Date.now() + 86400000) }
                : type === "expired"
                  ? { effectiveTo: new Date(Date.now() - 1) }
                  : { deletedAt: new Date() },
          });
        try {
          expect((await book(body)).status).toBe(409);
          expect(
            await db.appointment.count({
              where: { organizationId: state.organizationId },
            }),
          ).toBe(0);
        } finally {
          if (extra) await db.offeringPrice.delete({ where: { id: extra } });
          await db.offeringPrice.update({
            where: { id: price },
            data: {
              effectiveFrom: original.effectiveFrom,
              effectiveTo: original.effectiveTo,
              deletedAt: null,
            },
          });
        }
      },
    );
    it("preserves an explicitly configured zero service price", async () => {
      await db.offeringPrice.update({
        where: { id: price },
        data: { amount: 0 },
      });
      try {
        const result = await (await book()).json();
        expect(
          (
            await db.appointment.findUniqueOrThrow({
              where: { id: result.bookingId },
            })
          ).priceAmount?.toString(),
        ).toBe("0");
      } finally {
        await db.offeringPrice.update({
          where: { id: price },
          data: { amount: "125.25" },
        });
      }
    });
    it("blocks foreign resources, wrong-location rooms and inactive instructors", async () => {
      const foreignSchedule = await db.classSchedule.findUniqueOrThrow({
        where: { id: foreign.state.scheduleId },
      });
      expect(
        (await book({ ...(await input()), roomId: foreignSchedule.roomId! })).status,
      ).toBe(404);
      const secondLocation = await db.location.create({
        data: {
          organizationId: state.organizationId,
          name: "STUVIN Other Branch",
        },
      });
      try {
        expect(
          (
            await book({
              ...(await input()),
              roomId: room,
              locationId: secondLocation.id,
            })
          ).status,
        ).toBe(404);
      } finally {
        await db.location.delete({ where: { id: secondLocation.id } });
      }
      const inactiveInstructorBody = await input();
      await db.instructorProfile.update({
        where: { id: state.instructorId },
        data: { status: "INACTIVE" },
      });
      try {
        expect((await book(inactiveInstructorBody)).status).toBe(404);
      } finally {
        await db.instructorProfile.update({
          where: { id: state.instructorId },
          data: { status: "ACTIVE" },
        });
      }
    });
    it("honors service branch availability", async () => {
      const body = await input();
      await db.offering.update({
        where: { id: offering },
        data: { isAllLocations: false },
      });
      try {
        expect((await book(body)).status).toBe(404);
        await db.offeringLocationAvailability.create({
          data: {
            organizationId: state.organizationId,
            offeringId: offering,
            locationId: location,
          },
        });
        expect((await book()).status).toBe(200);
      } finally {
        await db.offeringLocationAvailability.deleteMany({
          where: { offeringId: offering },
        });
        await db.offering.update({
          where: { id: offering },
          data: { isAllLocations: true },
        });
      }
    });
    it("rechecks revoked portal access before replay and does not reactivate it", async () => {
      const body = (await input()),
        key = randomUUID();
      expect((await book(body, key)).status).toBe(200);
      await db.customerPortalAccess.updateMany({
        where: { organizationId: state.organizationId },
        data: { status: "REVOKED" },
      });
      try {
        expect((await book(body, key)).status).toBe(403);
        expect(
          (
            await request(
              `/api/customer/appointment-services?organizationId=${state.organizationId}`,
            )
          ).status,
        ).toBe(403);
        expect(
          await db.customerPortalAccess.count({
            where: { organizationId: state.organizationId, status: "ACTIVE" },
          }),
        ).toBe(0);
      } finally {
        await db.customerPortalAccess.updateMany({
          where: { organizationId: state.organizationId },
          data: { status: "ACTIVE" },
        });
      }
    });
    it("enforces dependent relationship dates inside the booking transaction", async () => {
      expect((await book({ ...(await input()), participantId: child })).status).toBe(
        200,
      );
      await db.customerRelationship.update({
        where: { id: relationship },
        data: { endDate: new Date(Date.now() - 1) },
      });
      try {
        expect((await book({ ...(await input()), participantId: child })).status).toBe(
          403,
        );
      } finally {
        await db.customerRelationship.update({
          where: { id: relationship },
          data: { endDate: null },
        });
      }
    });
    it("blocks disabled users, archived participants and feature-disabled booking", async () => {
      const disabledUserBody = await input();
      await db.user.update({
        where: { id: state.userId },
        data: { disabledAt: new Date() },
      });
      try {
        expect((await book(disabledUserBody)).status).toBe(403);
      } finally {
        await db.user.update({
          where: { id: state.userId },
          data: { disabledAt: null },
        });
      }
      await db.customerProfile.update({
        where: { id: child },
        data: { status: "ARCHIVED" },
      });
      try {
        expect((await book({ ...(await input()), participantId: child })).status).toBe(
          403,
        );
      } finally {
        await db.customerProfile.update({
          where: { id: child },
          data: { status: "ACTIVE" },
        });
      }
      const disabledFeatureBody = await input();
      await db.featureFlag.create({
        data: {
          organizationId: state.organizationId,
          key: "feature_appointments_enabled",
          enabled: false,
        },
      });
      try {
        expect((await book(disabledFeatureBody)).status).toBe(403);
      } finally {
        await db.featureFlag.deleteMany({
          where: { organizationId: state.organizationId },
        });
      }
    });
    it("validates malformed times, inconsistent selectors, keys and Origin", async () => {
      expect((await request("/api/customer/book", (await input()))).status).toBe(400);
      for (const change of [
        { startAt: "not-a-date" },
        { endAt: new Date(Date.now() - 1000).toISOString() },
        { durationMinutes: 15 },
        { classScheduleId: state.scheduleId },
        { teacherId: instructor2, instructorProfileId: state.instructorId },
      ])
        expect((await book({ ...(await input()), ...change })).status).toBe(400);
      expect(
        (
          await request("/api/customer/book", (await input()), {
            key: randomUUID(),
            origin: "https://foreign.example.invalid",
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await request("/api/portal/bookings/appointments", (await dto()), {
            key: randomUUID(),
            origin: "https://foreign.example.invalid",
          })
        ).status,
      ).toBe(403);
    });
    it("returns actual catalog prices and hides unavailable instructors instead of a zero-price fallback", async () => {
      const response = await request(
        `/api/customer/appointment-services?organizationId=${state.organizationId}`,
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toContain("no-store");
      const result = await response.json();
      expect(
        result.services.find((row: { id: string }) => row.id === offering),
      ).toMatchObject({
        priceAmount: "125.2500",
        currency: "AUD",
        bookable: true,
        timezone: "Asia/Ho_Chi_Minh",
      });
      await db.offeringPrice.update({
        where: { id: price },
        data: { deletedAt: new Date() },
      });
      await db.instructorProfile.update({
        where: { id: instructor2 },
        data: { status: "INACTIVE" },
      });
      try {
        const missing = await (
          await request(
            `/api/customer/appointment-services?organizationId=${state.organizationId}`,
          )
        ).json();
        expect(
          missing.services.find((row: { id: string }) => row.id === offering),
        ).toMatchObject({ priceAmount: null, bookable: false });
        expect(
          missing.teachers.map((row: { id: string }) => row.id),
        ).not.toContain(instructor2);
        expect(
          (
            await request(
              `/api/customer/appointment-services?organizationId=${foreign.state.organizationId}`,
              undefined,
              { org: foreign.state.organizationId },
            )
          ).status,
        ).toBe(403);
      } finally {
        await db.offeringPrice.update({
          where: { id: price },
          data: { deletedAt: null },
        });
        await db.instructorProfile.update({
          where: { id: instructor2 },
          data: { status: "ACTIVE" },
        });
      }
    });
    it("enforces email opt-out at Worker dispatch without calling the provider", async () => {
      const result = await (await book()).json();
      const delivery = await db.notificationDelivery.findFirstOrThrow({
        where: {
          organizationId: state.organizationId,
          channel: "EMAIL",
          notification: {
            sourceEventId: result.bookingId,
            recipientUserId: state.userId,
          },
        },
      });
      const preference = await db.userNotificationPreference.create({
        data: {
          organizationId: state.organizationId,
          userId: state.userId,
          notificationType: "TRANSACTIONAL",
          channel: "EMAIL",
          enabled: false,
        },
      });
      try {
        const adapter = new ResendEmailAdapter(
          "isolated-test-key",
          false,
          (_url, init) => fetch(`${base}/provider`, init),
        );
        expect(
          await processNotificationDeliveryJob(
            {
              data: {
                organizationId: state.organizationId,
                deliveryId: delivery.id,
              },
            } as Parameters<typeof processNotificationDeliveryJob>[0],
            { EMAIL: adapter },
          ),
        ).toMatchObject({ outcome: "skipped" });
        expect(providerCalls).toHaveLength(0);
        expect(
          await db.notificationDelivery.findUnique({
            where: { id: delivery.id },
          }),
        ).toMatchObject({
          status: "SKIPPED",
          sentAt: null,
          providerMessageId: null,
        });
      } finally {
        await db.userNotificationPreference.delete({
          where: { id: preference.id },
        });
      }
    });
    it.each(["appointments", "notification_deliveries", "outbox_events"])(
      "rolls all writes back when %s fails",
      async (table) => {
        await owner.$executeRawUnsafe(
          `CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${state.organizationId}' THEN RAISE EXCEPTION 'STUVIN isolated appointment failure'; END IF; RETURN NEW; END $$`,
        );
        await owner.$executeRawUnsafe(
          `CREATE TRIGGER ${fault} BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION ${fault}()`,
        );
        try {
          expect((await book()).status).toBe(500);
          for (const count of [
            await db.appointment.count({
              where: { organizationId: state.organizationId },
            }),
            await db.notification.count({
              where: { organizationId: state.organizationId },
            }),
            await db.notificationDelivery.count({
              where: { organizationId: state.organizationId },
            }),
            await db.outboxEvent.count({
              where: { organizationId: state.organizationId },
            }),
          ])
            expect(count).toBe(0);
        } finally {
          await clearFault();
        }
      },
    );
    it("persists a portal hold, validates hold TTL and returns its current status on replay", async () => {
      const data = (await dto()),
        key = data.idempotencyKey;
      const first = await request("/api/portal/bookings/appointments", data, {
        key,
      });
      expect(first.status).toBe(201);
      const { data: held } = await first.json();
      expect(held.status).toBe("HELD");
      expect(new Date(held.holdExpiresAt).getTime()).toBeGreaterThan(
        Date.now(),
      );
      await owner.appointment.update({
        where: { id: held.id },
        data: { status: "CANCELLED", cancelledAt: new Date() },
      });
      const replay = await request("/api/portal/bookings/appointments", data, {
        key,
      });
      expect(replay.status).toBe(201);
      expect((await replay.json()).data.status).toBe("CANCELLED");
      expect(
        (
          await request(
            "/api/portal/bookings/appointments",
            { ...(await dto()), holdDurationSeconds: 86400 },
            {},
          )
        ).status,
      ).toBe(400);
    });
    async function createdAppointment() {
      const response = await book();
      expect(response.status).toBe(200);
      return (await response.json()).bookingId as string;
    }
    async function cancelAppointment(
      id: string,
      reason?: string,
      key = randomUUID(),
    ) {
      return request(
        "/api/customer/cancel",
        { appointmentId: id, ...(reason ? { reason } : {}) },
        { key },
      );
    }
    it("cancels through the actual SDK with a timestamp, one event and pending deliveries, without a refund claim", async () => {
      const id = await createdAppointment();
      const result = await client.portal.cancelBooking(id, {
        type: "APPOINTMENT",
        idempotencyKey: randomUUID(),
      });
      expect(result.success).toBe(true);
      expect(result.message).not.toContain("hoàn lại");
      expect(await db.appointment.findUnique({ where: { id } })).toMatchObject({
        status: "CANCELLED",
        version: 2,
        cancelledAt: expect.any(Date),
      });
      const notifications = await db.notification.findMany({
        where: {
          organizationId: state.organizationId,
          sourceEventType: "appointment.cancelled",
          sourceEventId: id,
        },
        include: { deliveries: true },
      });
      expect(notifications.map((row) => row.recipientUserId).sort()).toEqual(
        [state.userId, state.staffId].sort(),
      );
      expect(
        notifications.every(
          (row) =>
            row.deliveries.length === 2 &&
            row.deliveries.every(
              (delivery) =>
                delivery.status === "PENDING" &&
                !delivery.providerMessageId &&
                !delivery.sentAt,
            ),
        ),
      ).toBe(true);
      expect(
        await db.outboxEvent.count({
          where: {
            organizationId: state.organizationId,
            eventType: "appointment.cancelled",
          },
        }),
      ).toBe(1);
      expect(providerCalls).toHaveLength(0);
    });
    it("serializes repeated cancellation requests and returns the same stored timestamp", async () => {
      const id = await createdAppointment(),
        key = randomUUID();
      const responses = await Promise.all(
        Array.from({ length: 12 }, () =>
          cancelAppointment(id, "STUVIN cancellation", key),
        ),
      );
      expect(responses.map((response) => response.status)).toEqual(
        Array(12).fill(200),
      );
      const data = await Promise.all(
        responses.map((response) => response.json()),
      );
      expect(new Set(data.map((row) => row.cancelledAt)).size).toBe(1);
      expect(await db.appointment.findUnique({ where: { id } })).toMatchObject({
        status: "CANCELLED",
        version: 2,
      });
      expect(
        await db.outboxEvent.count({
          where: {
            organizationId: state.organizationId,
            eventType: "portal.appointment_cancel_command",
          },
        }),
      ).toBe(1);
      expect(
        await db.notification.count({
          where: {
            organizationId: state.organizationId,
            sourceEventType: "appointment.cancelled",
          },
        }),
      ).toBe(2);
    });
    it("does not duplicate a cancellation when callers use different intent keys", async () => {
      const id = await createdAppointment();
      const responses = await Promise.all(
        Array.from({ length: 8 }, () => cancelAppointment(id)),
      );
      expect(responses.every((response) => response.status === 200)).toBe(true);
      expect(await db.appointment.findUnique({ where: { id } })).toMatchObject({
        status: "CANCELLED",
        version: 2,
      });
      expect(
        await db.outboxEvent.count({
          where: {
            organizationId: state.organizationId,
            eventType: "appointment.cancelled",
          },
        }),
      ).toBe(1);
      expect(
        await db.notificationDelivery.count({
          where: {
            organizationId: state.organizationId,
            notification: { sourceEventType: "appointment.cancelled" },
          },
        }),
      ).toBe(4);
    });
    it("binds cancellation intents to the booking and reason across lost-response retries", async () => {
      const id = await createdAppointment(),
        other = await createdAppointment(),
        key = randomUUID();
      expect((await cancelAppointment(id, "Original reason", key)).status).toBe(
        200,
      );
      expect((await cancelAppointment(id, "Changed reason", key)).status).toBe(
        409,
      );
      expect(
        (await cancelAppointment(other, "Original reason", key)).status,
      ).toBe(409);
      expect(
        await db.appointment.findUnique({ where: { id: other } }),
      ).toMatchObject({ status: "REQUESTED", version: 1 });
      expect(await db.appointment.findUnique({ where: { id } })).toMatchObject({
        cancellationReason: "Original reason",
      });
    });
    it("uses the same authority and transaction for Portal cancellation without staff RBAC membership", async () => {
      const id = await createdAppointment();
      expect(
        await db.membership.count({
          where: { organizationId: state.organizationId, userId: state.userId },
        }),
      ).toBe(0);
      const response = await request(
        "/api/portal/bookings/cancel",
        {
          customerProfileId: state.customerId,
          bookingType: "APPOINTMENT",
          bookingId: id,
          reason: "Portal request",
        },
        { key: randomUUID() },
      );
      expect(response.status).toBe(200);
      expect((await response.json()).data).toMatchObject({
        id,
        status: "CANCELLED",
        cancellationReason: "Portal request",
      });
    });
    it("does not authorize the buyer after their guardian relationship has expired", async () => {
      const response = await book({ ...(await input()), participantId: child });
      expect(response.status).toBe(200);
      const id = (await response.json()).bookingId;
      await db.customerRelationship.update({
        where: { id: relationship },
        data: { endDate: new Date(Date.now() - 1) },
      });
      try {
        expect((await cancelAppointment(id)).status).toBe(403);
        expect(
          await db.appointment.findUnique({ where: { id } }),
        ).toMatchObject({ status: "REQUESTED" });
      } finally {
        await db.customerRelationship.update({
          where: { id: relationship },
          data: { endDate: null },
        });
      }
    });
    it("allows an effective guardian to cancel a dependent appointment", async () => {
      const response = await book({ ...(await input()), participantId: child });
      expect(response.status).toBe(200);
      const id = (await response.json()).bookingId;
      expect((await cancelAppointment(id)).status).toBe(200);
      expect(await db.appointment.findUnique({ where: { id } })).toMatchObject({
        status: "CANCELLED",
      });
    });
    it.each(["SPOUSE", "future", "deleted"])(
      "rejects a %s guardian relationship during cancellation",
      async (kind) => {
        const response = await book({ ...(await input()), participantId: child });
        expect(response.status).toBe(200);
        const id = (await response.json()).bookingId;
        await db.customerRelationship.update({
          where: { id: relationship },
          data:
            kind === "SPOUSE"
              ? { relationshipType: "SPOUSE" }
              : kind === "future"
                ? { effectiveDate: new Date(Date.now() + 86400000) }
                : { deletedAt: new Date() },
        });
        try {
          expect((await cancelAppointment(id)).status).toBe(403);
        } finally {
          await db.customerRelationship.update({
            where: { id: relationship },
            data: {
              relationshipType: "GUARDIAN",
              effectiveDate: new Date(Date.now() - 86400000),
              deletedAt: null,
            },
          });
        }
      },
    );
    it.each(["REVOKED", "SUSPENDED", "deleted"])(
      "rejects a %s portal even when the appointment was already cancelled",
      async (status) => {
        const id = await createdAppointment(),
          key = randomUUID();
        expect((await cancelAppointment(id, undefined, key)).status).toBe(200);
        await db.customerPortalAccess.updateMany({
          where: { organizationId: state.organizationId, userId: state.userId },
          data:
            status === "deleted"
              ? { deletedAt: new Date() }
              : { status: status as "REVOKED" | "SUSPENDED" },
        });
        try {
          expect((await cancelAppointment(id, undefined, key)).status).toBe(
            403,
          );
        } finally {
          await db.customerPortalAccess.updateMany({
            where: {
              organizationId: state.organizationId,
              userId: state.userId,
            },
            data: { status: "ACTIVE", deletedAt: null },
          });
        }
      },
    );
    it.each(["COMPLETED", "DECLINED", "NO_SHOW", "EXPIRED"])(
      "keeps terminal %s appointments unchanged",
      async (status) => {
        const id = await createdAppointment();
        await owner.appointment.update({
          where: { id },
          data: {
            status: status as "COMPLETED" | "DECLINED" | "NO_SHOW" | "EXPIRED",
          },
        });
        expect((await cancelAppointment(id)).status).toBe(409);
        expect(
          await db.notification.count({
            where: {
              organizationId: state.organizationId,
              sourceEventType: "appointment.cancelled",
            },
          }),
        ).toBe(0);
      },
    );
    it("rejects cancellation of a past appointment and an expired hold", async () => {
      const id = await createdAppointment();
      const past = new Date(Date.now() - 1000);
      await owner.appointment.update({
        where: { id },
        data: { startAt: past, endAt: new Date(past.getTime() + 3600000) },
      });
      expect((await cancelAppointment(id)).status).toBe(409);
      const future = timing();
      await owner.appointment.update({
        where: { id },
        data: {
          startAt: future.start,
          endAt: future.end,
          status: "HELD",
          holdExpiresAt: new Date(Date.now() - 1000),
        },
      });
      expect((await cancelAppointment(id)).status).toBe(409);
      expect(await db.appointment.findUnique({ where: { id } })).toMatchObject({
        status: "HELD",
        version: 1,
      });
    });
    it("rejects cross-user, mismatched selector and cross-origin cancellation without changing the booking", async () => {
      const id = await createdAppointment();
      expect(
        (
          await request(
            "/api/customer/cancel",
            { appointmentId: id },
            { key: randomUUID(), cookie: foreign.state.cookie },
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await request(
            "/api/customer/cancel",
            { appointmentId: id, organizationId: foreign.state.organizationId },
            { key: randomUUID() },
          )
        ).status,
      ).toBe(400);
      expect(
        (
          await request(
            "/api/customer/cancel",
            { appointmentId: id },
            { key: randomUUID(), origin: "https://attacker.example" },
          )
        ).status,
      ).toBe(403);
      expect(await db.appointment.findUnique({ where: { id } })).toMatchObject({
        status: "REQUESTED",
      });
    });
    it("validates cancellation intent, XOR identifiers and length without successful empty responses", async () => {
      const id = await createdAppointment();
      for (const body of [
        { appointmentId: id },
        { appointmentId: id, enrollmentId: "other" },
        { appointmentId: id, idempotencyKey: "body-mismatch" },
        { appointmentId: id, reason: "x".repeat(256) },
      ]) {
        const response = await request(
          "/api/customer/cancel",
          body,
          "idempotencyKey" in body || "reason" in body || "enrollmentId" in body
            ? { key: randomUUID() }
            : {},
        );
        expect(response.status).toBe(400);
        expect(response.headers.get("cache-control")).toContain("no-store");
      }
      expect(await db.appointment.findUnique({ where: { id } })).toMatchObject({
        status: "REQUESTED",
      });
    });
    it.each(["appointments", "notification_deliveries", "outbox_events"])(
      "rolls cancellation and notification commands back when %s rejects the write",
      async (table) => {
        const id = await createdAppointment();
        await owner.$executeRawUnsafe(
          `CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${state.organizationId}' THEN RAISE EXCEPTION 'STUVIN isolated cancellation failure'; END IF; RETURN NEW; END $$`,
        );
        await owner.$executeRawUnsafe(
          `CREATE TRIGGER ${fault} BEFORE ${table === "appointments" ? "UPDATE" : "INSERT"} ON ${table} FOR EACH ROW EXECUTE FUNCTION ${fault}()`,
        );
        try {
          expect((await cancelAppointment(id)).status).toBe(500);
          expect(
            await db.appointment.findUnique({ where: { id } }),
          ).toMatchObject({
            status: "REQUESTED",
            version: 1,
            cancelledAt: null,
          });
          expect(
            await db.notification.count({
              where: {
                organizationId: state.organizationId,
                sourceEventType: "appointment.cancelled",
              },
            }),
          ).toBe(0);
          expect(
            await db.outboxEvent.count({
              where: {
                organizationId: state.organizationId,
                eventType: {
                  in: [
                    "appointment.cancelled",
                    "portal.appointment_cancel_command",
                  ],
                },
              },
            }),
          ).toBe(0);
        } finally {
          await clearFault();
        }
      },
    );
    it.each(["profile", "studio", "flag", "user"])(
      "rejects cancellation after %s authority is disabled",
      async (kind) => {
        const id = await createdAppointment();
        if (kind === "profile")
          await db.customerProfile.update({
            where: { id: state.customerId },
            data: { status: "ARCHIVED" },
          });
        if (kind === "studio")
          await db.organization.update({
            where: { id: state.organizationId },
            data: { deletedAt: new Date() },
          });
        if (kind === "flag")
          await db.featureFlag.update({
            where: {
              organizationId_key: {
                organizationId: state.organizationId,
                key: "feature_customer_portal_enabled",
              },
            },
            data: { enabled: false },
          });
        if (kind === "user")
          await db.user.update({
            where: { id: state.userId },
            data: { disabledAt: new Date() },
          });
        try {
          expect((await cancelAppointment(id)).status).toBe(403);
        } finally {
          await db.customerProfile.update({
            where: { id: state.customerId },
            data: { status: "ACTIVE" },
          });
          await db.organization.update({
            where: { id: state.organizationId },
            data: { deletedAt: null },
          });
          await db.featureFlag.update({
            where: {
              organizationId_key: {
                organizationId: state.organizationId,
                key: "feature_customer_portal_enabled",
              },
            },
            data: { enabled: true },
          });
          await db.user.update({
            where: { id: state.userId },
            data: { disabledAt: null },
          });
        }
        expect(
          await db.appointment.findUnique({ where: { id } }),
        ).toMatchObject({ status: "REQUESTED", version: 1 });
      },
    );
    const staffService = new AppointmentService(
      createTenantDb(state.organizationId, prisma),
    );
    // The organization ID is allocated by customerFixture synchronously, before setup runs.
    const staffCtx = () => ({
      organizationId: state.organizationId,
      userId: state.staffId,
      sessionId: staffSessionId,
      permissions: staffPermissions,
    });
    async function waitForLockCount(minimum: number) {
      for (let attempt = 0; attempt < 40; attempt++) {
        const [result] = await owner.$queryRaw<
          Array<{ count: bigint }>
        >`SELECT count(*)::bigint AS count FROM pg_stat_activity WHERE datname=current_database() AND usename='stuvin_app' AND wait_event_type='Lock'`;
        if (Number(result?.count) >= minimum) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error("STUVIN expected PostgreSQL lock wait was not observed");
    }
    async function withCancellationGate(
      run: (release: () => void) => Promise<void>,
    ) {
      const key = `${fault}:cancel_gate`;
      await owner.$executeRawUnsafe(
        `CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${state.organizationId}' AND NEW.status='CANCELLED' THEN PERFORM pg_advisory_xact_lock(hashtext('${key}')); END IF; RETURN NEW; END $$`,
      );
      await owner.$executeRawUnsafe(
        `CREATE TRIGGER ${fault} BEFORE UPDATE ON appointments FOR EACH ROW EXECUTE FUNCTION ${fault}()`,
      );
      let ready!: () => void, release!: () => void;
      const readyPromise = new Promise<void>((resolve) => {
        ready = resolve;
      });
      const releasePromise = new Promise<void>((resolve) => {
        release = resolve;
      });
      const blocker = owner.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
          ready();
          await releasePromise;
        },
        { timeout: 5000 },
      );
      try {
        await readyPromise;
        await run(release);
      } finally {
        release();
        await blocker;
        await clearFault();
      }
    }
    it("keeps an in-flight staff confirmation from overwriting a committed customer cancellation", async () => {
      const id = await createdAppointment();
      let cancelling: Promise<Response> | undefined,
        confirming: Promise<{ ok: boolean; code?: unknown }> | undefined;
      await withCancellationGate(async (release) => {
        try {
          cancelling = cancelAppointment(id);
          await waitForLockCount(1);
          confirming = staffService.confirmAppointment(staffCtx(), id).then(
            () => ({ ok: true }),
            (error) => ({ ok: false, code: error.code }),
          );
          await waitForLockCount(2);
          release();
          expect((await cancelling).status).toBe(200);
          expect(await confirming).toMatchObject({ ok: false, code: "P2025" });
        } finally {
          release();
          await Promise.allSettled([cancelling, confirming]);
        }
      });
      expect(await db.appointment.findUnique({ where: { id } })).toMatchObject({
        status: "CANCELLED",
        version: 2,
      });
      expect(
        await db.outboxEvent.count({
          where: {
            organizationId: state.organizationId,
            eventType: "appointment.confirmed",
          },
        }),
      ).toBe(0);
    });
    it("does not let a hold-expiry scan overwrite a cancellation that already owns the row", async () => {
      const id = await createdAppointment();
      await owner.appointment.update({
        where: { id },
        data: { status: "HELD", holdExpiresAt: new Date(Date.now() + 600) },
      });
      let cancelling: Promise<Response> | undefined,
        expiring: Promise<number> | undefined;
      await withCancellationGate(async (release) => {
        try {
          cancelling = cancelAppointment(id);
          await waitForLockCount(1);
          await new Promise((resolve) => setTimeout(resolve, 650));
          expiring = staffService.expireHolds(staffCtx());
          await waitForLockCount(2);
          release();
          expect((await cancelling).status).toBe(200);
          expect(await expiring).toBe(0);
        } finally {
          release();
          await Promise.allSettled([cancelling, expiring]);
        }
      });
      expect(await db.appointment.findUnique({ where: { id } })).toMatchObject({
        status: "CANCELLED",
        version: 2,
      });
      expect(
        await db.outboxEvent.count({
          where: {
            organizationId: state.organizationId,
            eventType: "appointment.expired",
          },
        }),
      ).toBe(0);
    });
    it("rechecks a portal revocation that commits while cancellation waits on its authority lock", async () => {
      const id = await createdAppointment();
      let ready!: () => void,
        release!: () => void,
        cancelling: Promise<Response> | undefined;
      const readyPromise = new Promise<void>((resolve) => {
        ready = resolve;
      });
      const releasePromise = new Promise<void>((resolve) => {
        release = resolve;
      });
      const revoking = owner.$transaction(
        async (tx) => {
          await tx.customerPortalAccess.updateMany({
            where: {
              organizationId: state.organizationId,
              userId: state.userId,
            },
            data: { status: "REVOKED" },
          });
          ready();
          await releasePromise;
        },
        { timeout: 5000 },
      );
      try {
        await readyPromise;
        cancelling = cancelAppointment(id);
        await waitForLockCount(1);
        release();
        await revoking;
        expect((await cancelling).status).toBe(403);
        expect(
          await db.appointment.findUnique({ where: { id } }),
        ).toMatchObject({ status: "REQUESTED", version: 1, cancelledAt: null });
        expect(
          await db.notification.count({
            where: {
              organizationId: state.organizationId,
              sourceEventType: "appointment.cancelled",
            },
          }),
        ).toBe(0);
      } finally {
        release();
        await Promise.allSettled([revoking, cancelling]);
        await db.customerPortalAccess.updateMany({
          where: { organizationId: state.organizationId, userId: state.userId },
          data: { status: "ACTIVE" },
        });
      }
    });
    it("delivers the committed cancellation through the real Worker HTTP adapter only once", async () => {
      const id = await createdAppointment();
      expect((await cancelAppointment(id)).status).toBe(200);
      const delivery = await db.notificationDelivery.findFirstOrThrow({
        where: {
          organizationId: state.organizationId,
          channel: "EMAIL",
          notification: {
            sourceEventType: "appointment.cancelled",
            sourceEventId: id,
            recipientUserId: state.userId,
          },
        },
      });
      const adapter = new ResendEmailAdapter(
        "isolated-test-key",
        false,
        (_url, init) => fetch(`${base}/provider`, init),
      );
      const job = {
        data: { organizationId: state.organizationId, deliveryId: delivery.id },
      } as Parameters<typeof processNotificationDeliveryJob>[0];
      expect(
        await processNotificationDeliveryJob(job, { EMAIL: adapter }),
      ).toMatchObject({ outcome: "sent" });
      expect(
        await processNotificationDeliveryJob(job, { EMAIL: adapter }),
      ).toMatchObject({ outcome: "already_processed" });
      expect(providerCalls).toHaveLength(1);
      expect(providerCalls[0]!.html).toContain("&lt;b&gt;Service&lt;/b&gt;");
      expect(
        await db.notificationDelivery.findUnique({
          where: { id: delivery.id },
        }),
      ).toMatchObject({ status: "SENT", providerMessageId: "accepted_1" });
    });
    it("sends a committed pending email through the existing Worker and real HTTP provider adapter exactly once", async () => {
      const result = await (await book()).json();
      const delivery = await db.notificationDelivery.findFirstOrThrow({
        where: {
          organizationId: state.organizationId,
          channel: "EMAIL",
          notification: {
            sourceEventId: result.bookingId,
            recipientUserId: state.userId,
          },
        },
      });
      const adapter = new ResendEmailAdapter(
        "isolated-test-key",
        false,
        (_url, init) => fetch(`${base}/provider`, init),
      );
      const job = {
        data: { organizationId: state.organizationId, deliveryId: delivery.id },
      } as Parameters<typeof processNotificationDeliveryJob>[0];
      expect(
        await processNotificationDeliveryJob(job, { EMAIL: adapter }),
      ).toMatchObject({ outcome: "sent" });
      expect(
        await processNotificationDeliveryJob(job, { EMAIL: adapter }),
      ).toMatchObject({ outcome: "already_processed" });
      expect(providerCalls).toHaveLength(1);
      expect(providerCalls[0]!.html).toContain("&lt;b&gt;Service&lt;/b&gt;");
      expect(providerCalls[0]!.key).toMatch(/^[a-f0-9]{64}$/);
      expect(
        await db.notificationDelivery.findUnique({
          where: { id: delivery.id },
        }),
      ).toMatchObject({ status: "SENT", providerMessageId: "accepted_1" });
    });
  },
);
