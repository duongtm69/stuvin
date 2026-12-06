import { createServer, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import {
  beforeAll,
  beforeEach,
  afterAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { NextRequest } from "next/server";
import { PrismaClient, prisma, withTenantContext } from "@stuvin/db";
import { CreditService } from "@stuvin/credit";
import { PortalBookingService } from "@stuvin/portal";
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
vi.mock("@/lib/tenant", () => ({
  requireTenant: async () => ({
    organizationId: context.getStore()?.get("x-tenant-id") ?? "",
  }),
}));
import { POST as customerCancel } from "../app/api/customer/cancel/route";
import { POST as portalCancel } from "../app/api/portal/bookings/cancel/route";

describe.skipIf(!isolatedCustomerFixtureEnabled)(
  "Class and Private Class cancellation through real SDK/HTTP/Auth/PostgreSQL app role",
  () => {
    const fixture = customerFixture(),
      foreign = customerFixture(),
      state = fixture.state,
      db = state.db;
    const owner = new PrismaClient({
      datasourceUrl: process.env.DATABASE_URL ?? "",
    });
    const suffix = randomUUID().replaceAll("-", ""),
      fault = `class_cancel_fault_${suffix}`;
    let server: Server | undefined,
      base = "",
      client: ApiClient,
      setupPromise: Promise<void> | undefined;
    let child = "",
      waiter = "",
      waiterUser = "",
      peer = "",
      pass = "",
      entitlement = "",
      waiterEntitlement = "",
      relationship = "",
      booking = "";
    const scope = { organizationId: state.organizationId };
    const ctx = () => ({
      ...scope,
      userId: state.userId,
      permissions: ["customer_portal.access", "customer_booking.cancel"],
    });
    async function request(
      body: unknown,
      key: string | null = randomUUID(),
      cookie = state.cookie,
      origin = "stuvin://",
      portal = false,
    ) {
      return fetch(
        `${base}${portal ? "/api/portal/bookings/cancel" : "/api/customer/cancel"}`,
        {
          method: "POST",
          headers: {
            Cookie: cookie,
            Origin: origin,
            "x-tenant-id": state.organizationId,
            "Content-Type": "application/json",
            ...(key ? { "Idempotency-Key": key } : {}),
          },
          body: JSON.stringify(body),
        },
      );
    }
    const cancel = (id = booking, key = randomUUID(), reason?: string) =>
      request({ enrollmentId: id, ...(reason ? { reason } : {}) }, key);
    const clearFault = async () => {
      for (const table of [
        "enrollments",
        "credit_ledger_entries",
        "notifications",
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
      await db.organization.update({
        where: { id: state.organizationId },
        data: { timezone: "Australia/Sydney", currency: "AUD" },
      });
      pass = (
        await db.offering.create({
          data: {
            ...scope,
            name: "STUVIN Cancellation Credit",
            type: "CREDIT_PACK",
            status: "ACTIVE",
          },
        })
      ).id;
      child = (
        await db.customerProfile.create({
          data: { ...scope, fullName: "STUVIN Cancellation Child" },
        })
      ).id;
      peer = (
        await db.customerProfile.create({
          data: { ...scope, fullName: "STUVIN Ineligible Waiter" },
        })
      ).id;
      waiterUser = `class_waiter_${suffix}`;
      await db.user.create({
        data: {
          id: waiterUser,
          name: "STUVIN Waiter",
          email: `${waiterUser}@example.invalid`,
        },
      });
      waiter = (
        await db.customerProfile.create({
          data: {
            ...scope,
            userId: waiterUser,
            fullName: "STUVIN Eligible Waiter",
          },
        })
      ).id;
      await db.customerPortalAccess.create({
        data: { ...scope, userId: waiterUser, customerProfileId: waiter },
      });
      relationship = (
        await db.customerRelationship.create({
          data: {
            ...scope,
            customerId: state.customerId,
            relatedCustomerId: child,
            relationshipType: "GUARDIAN",
            effectiveDate: new Date(Date.now() - 86400000),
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
      waiterEntitlement = (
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
      server = createServer(async (incoming, outgoing) => {
        const headers = new Headers();
        for (const [key, value] of Object.entries(incoming.headers))
          if (value)
            headers.set(key, Array.isArray(value) ? value.join(", ") : value);
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
          const req = new NextRequest(`${base}${incoming.url}`, {
            method: incoming.method ?? "POST",
            headers,
            body: Buffer.concat(chunks).toString(),
          });
          const result = await context.run(headers, () =>
            incoming.url === "/api/portal/bookings/cancel"
              ? portalCancel(req)
              : customerCancel(req),
          );
          outgoing.writeHead(result.status, Object.fromEntries(result.headers));
          outgoing.end(Buffer.from(await result.arrayBuffer()));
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
        throw new Error("STUVIN missing HTTP test server");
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
      await db.notificationDelivery.deleteMany({ where: scope });
      await db.notification.deleteMany({ where: scope });
      await db.outboxEvent.deleteMany({ where: scope });
      await db.creditLedgerEntry.deleteMany({ where: scope });
      await db.onlineCheckoutSession.deleteMany({ where: scope });
      await db.enrollment.deleteMany({ where: scope });
      await db.entitlement.update({
        where: { id: entitlement },
        data: {
          remainingCredits: 10,
          initialCredits: 10,
          version: 1,
          status: "ACTIVE",
          deletedAt: null,
        },
      });
      await db.entitlement.update({
        where: { id: waiterEntitlement },
        data: {
          remainingCredits: 5,
          initialCredits: 5,
          version: 1,
          status: "ACTIVE",
          validUntil: null,
          validFrom: null,
          deletedAt: null,
        },
      });
      await db.customerPortalAccess.updateMany({
        where: scope,
        data: { status: "ACTIVE", deletedAt: null },
      });
      await db.customerRelationship.update({
        where: { id: relationship },
        data: {
          relationshipType: "GUARDIAN",
          status: "ACTIVE",
          endDate: null,
          effectiveDate: new Date(Date.now() - 86400000),
          deletedAt: null,
        },
      });
      const start = new Date(Date.now() + 48 * 3600000),
        end = new Date(start.getTime() + 3600000);
      await db.classSchedule.update({
        where: { id: state.scheduleId },
        data: {
          startAt: start,
          endAt: end,
          status: "SCHEDULED",
          deletedAt: null,
          cancellationCutoffHours: 2,
          enableWaitlist: true,
          classType: "PRIVATE_CLASS",
          isPrivate: true,
          maxCapacity: 1,
          enrollmentFeeAmount: 100,
          enrollmentFeeCurrency: "AUD",
          offeringId: null,
        },
      });
      await db.classSession.update({
        where: { id: state.sessionId },
        data: {
          startsAt: start,
          endsAt: end,
          status: "SCHEDULED",
          deletedAt: null,
        },
      });
      await db.featureFlag.upsert({
        where: {
          organizationId_key: {
            ...scope,
            key: "feature_customer_portal_enabled",
          },
        },
        create: {
          ...scope,
          key: "feature_customer_portal_enabled",
          enabled: true,
        },
        update: { enabled: true },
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
    });
    afterAll(async () => {
      await setupPromise?.catch(() => {});
      if (server) {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
      await clearFault();
      await db.notificationDelivery.deleteMany({ where: scope });
      await db.notification.deleteMany({ where: scope });
      await db.outboxEvent.deleteMany({ where: scope });
      await db.creditLedgerEntry.deleteMany({ where: scope });
      await db.onlineCheckoutSession.deleteMany({ where: scope });
      await db.enrollment.deleteMany({ where: scope });
      await db.entitlement.deleteMany({ where: scope });
      await db.offering.deleteMany({ where: { id: pass } });
      await db.customerRelationship.deleteMany({ where: scope });
      await db.featureFlag.deleteMany({ where: scope });
      await fixture.cleanup();
      await foreign.cleanup();
      await db.user.deleteMany({ where: { id: waiterUser } });
      await owner.$disconnect();
    });
    async function debit(id = booking) {
      const session = await db.classSession.findUniqueOrThrow({
        where: { id: state.sessionId },
      });
      return withTenantContext(state.organizationId, (tx) =>
        CreditService.consumeCreditForBooking(tx, {
          ...scope,
          customerId: state.customerId,
          bookingId: id,
          entitlementId: entitlement,
          idempotencyKey: `actual_debit_${id}`,
          sessionStartTime: session.startsAt,
          sessionEndTime: session.endsAt,
        }),
      );
    }
    const waiting = (profile = waiter, position = 1) =>
      db.enrollment.create({
        data: {
          ...scope,
          classScheduleId: state.scheduleId,
          classSessionId: state.sessionId,
          customerProfileId: profile,
          status: "WAITLISTED",
          waitlistPosition: position,
        },
      });
    it("does not mint credit for an unbacked enrollment even when an entitlement is linked", async () => {
      expect(
        (
          await client.portal.cancelBooking(booking, {
            idempotencyKey: randomUUID(),
          })
        ).success,
      ).toBe(true);
      expect(
        await db.enrollment.findUnique({ where: { id: booking } }),
      ).toMatchObject({ status: "CANCELLED_EARLY", refundedCredit: false });
      expect(
        await db.entitlement.findUnique({ where: { id: entitlement } }),
      ).toMatchObject({ remainingCredits: 10, version: 1 });
      expect(await db.creditLedgerEntry.count({ where: scope })).toBe(0);
    });
    it("restores only the actual debit to its original owner and returns an idempotent stored result", async () => {
      await db.enrollment.update({
        where: { id: booking },
        data: { customerProfileId: child },
      });
      await debit();
      const response = await cancel();
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        creditRestored: true,
        status: "CANCELLED_EARLY",
      });
      expect(
        await db.entitlement.findUnique({ where: { id: entitlement } }),
      ).toMatchObject({ remainingCredits: 10, version: 3 });
      const ledger = await db.creditLedgerEntry.findMany({
        where: { ...scope, type: "CREDIT_RESTORED" },
      });
      expect(ledger).toHaveLength(1);
      expect(ledger[0]).toMatchObject({
        customerId: state.customerId,
        sourceId: booking,
        amount: 1,
        entitlementId: entitlement,
      });
      expect((await cancel()).status).toBe(200);
      expect(
        await db.creditLedgerEntry.count({
          where: { ...scope, type: "CREDIT_RESTORED" },
        }),
      ).toBe(1);
    });
    it("serializes twelve cancellations without duplicate credits, delivery commands or transition timestamps", async () => {
      await debit();
      const key = randomUUID();
      const responses = await Promise.all(
        Array.from({ length: 12 }, () => cancel(booking, key)),
      );
      expect(responses.every((row) => row.status === 200)).toBe(true);
      const data = await Promise.all(responses.map((row) => row.json()));
      expect(new Set(data.map((row) => row.cancelledAt)).size).toBe(1);
      expect(
        await db.creditLedgerEntry.count({
          where: { ...scope, type: "CREDIT_RESTORED" },
        }),
      ).toBe(1);
      expect(
        await db.outboxEvent.count({
          where: { ...scope, eventType: "enrollment.cancelled" },
        }),
      ).toBe(1);
      expect(await db.notificationDelivery.count({ where: scope })).toBe(2);
    });
    it("uses the same policy through Portal domain and HTTP without a staff membership", async () => {
      await debit();
      const response = await request(
        {
          customerProfileId: state.customerId,
          bookingType: "CLASS_ENROLLMENT",
          bookingId: booking,
        },
        randomUUID(),
        state.cookie,
        "stuvin://",
        true,
      );
      expect(response.status).toBe(200);
      expect((await response.json()).data).toMatchObject({
        id: booking,
        status: "CANCELLED_EARLY",
        refundedCredit: true,
      });
      expect(
        await db.membership.count({
          where: { ...scope, userId: state.userId },
        }),
      ).toBe(0);
    });
    it("keeps the debit for a late cancellation and applies occurrence time instead of series time", async () => {
      const start = new Date(Date.now() + 3600000);
      await db.classSession.update({
        where: { id: state.sessionId },
        data: { startsAt: start, endsAt: new Date(start.getTime() + 3600000) },
      });
      await debit();
      const response = await cancel();
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        status: "CANCELLED_LATE",
        creditRestored: false,
      });
      expect(
        await db.entitlement.findUnique({ where: { id: entitlement } }),
      ).toMatchObject({ remainingCredits: 9 });
    });
    it("binds a cancellation intent to the enrollment and reason", async () => {
      const key = randomUUID();
      expect((await cancel(booking, key, "First reason")).status).toBe(200);
      expect((await cancel(booking, key, "Changed reason")).status).toBe(409);
      expect(
        await db.enrollment.findUnique({ where: { id: booking } }),
      ).toMatchObject({ cancelReason: "First reason" });
    });
    it("promotes an authorized waiter and debits their eligible pass atomically without changing Private Class capacity", async () => {
      const candidate = await waiting();
      await debit();
      const response = await cancel();
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        waitlistPromoted: true,
        creditRestored: true,
      });
      expect(
        await db.enrollment.findUnique({ where: { id: candidate.id } }),
      ).toMatchObject({
        status: "BOOKED",
        entitlementId: waiterEntitlement,
        waitlistPosition: null,
      });
      expect(
        await db.entitlement.findUnique({ where: { id: waiterEntitlement } }),
      ).toMatchObject({ remainingCredits: 4 });
      expect(
        await db.classSchedule.findUnique({ where: { id: state.scheduleId } }),
      ).toMatchObject({ maxCapacity: 1, isPrivate: true });
      expect(
        await db.notificationDelivery.count({
          where: {
            ...scope,
            notification: { sourceEventType: "waitlist.promoted" },
            status: "PENDING",
            providerMessageId: null,
          },
        }),
      ).toBe(2);
    });
    it("skips an unauthorized head and promotes the next eligible waiter, retaining FIFO positions", async () => {
      const head = await waiting(peer, 1),
        eligible = await waiting(waiter, 2);
      expect((await cancel()).status).toBe(200);
      expect(
        await db.enrollment.findUnique({ where: { id: head.id } }),
      ).toMatchObject({ status: "WAITLISTED", waitlistPosition: 1 });
      expect(
        await db.enrollment.findUnique({ where: { id: eligible.id } }),
      ).toMatchObject({ status: "BOOKED" });
    });
    it.each(["expired", "future", "zero", "paused", "deleted"])(
      "does not promote using a %s entitlement",
      async (kind) => {
        const candidate = await waiting();
        await db.entitlement.update({
          where: { id: waiterEntitlement },
          data:
            kind === "expired"
              ? { validUntil: new Date() }
              : kind === "future"
                ? { validFrom: new Date(Date.now() + 72 * 3600000) }
                : kind === "zero"
                  ? { remainingCredits: 0 }
                  : kind === "paused"
                    ? { status: "PAUSED" }
                    : { deletedAt: new Date() },
        });
        expect((await cancel()).status).toBe(200);
        expect(
          await db.enrollment.findUnique({ where: { id: candidate.id } }),
        ).toMatchObject({ status: "WAITLISTED" });
      },
    );
    it("honors a live checkout hold when deciding whether the freed seat can be promoted", async () => {
      const candidate = await waiting();
      await db.onlineCheckoutSession.create({
        data: {
          ...scope,
          userId: state.userId,
          customerProfileId: state.customerId,
          sessionType: "CLASS_ENROLLMENT",
          itemSnapshot: {
            classScheduleId: state.scheduleId,
            classSessionId: state.sessionId,
          },
          status: "HELD",
          classScheduleId: state.scheduleId,
          classSessionId: state.sessionId,
          holdExpiresAt: new Date(Date.now() + 600000),
          currency: "AUD",
          totalAmount: 100,
          idempotencyKey: `hold_${randomUUID()}`,
        },
      });
      expect((await cancel()).status).toBe(200);
      expect(
        await db.enrollment.findUnique({ where: { id: candidate.id } }),
      ).toMatchObject({ status: "WAITLISTED" });
    });
    it("never promotes or refunds when cancelling a waiting place that consumed no seat or credit", async () => {
      const candidate = await waiting();
      await db.enrollment.update({
        where: { id: booking },
        data: { status: "WAITLISTED", waitlistPosition: 2 },
      });
      expect((await cancel()).status).toBe(200);
      expect(
        await db.enrollment.findUnique({ where: { id: candidate.id } }),
      ).toMatchObject({ status: "WAITLISTED", waitlistPosition: 1 });
      expect(await db.creditLedgerEntry.count({ where: scope })).toBe(0);
    });
    it.each(["REVOKED", "SUSPENDED", "deleted", "relationship"])(
      "rejects cancellation after %s authority changes",
      async (kind) => {
        if (kind === "relationship") {
          await db.enrollment.update({
            where: { id: booking },
            data: { customerProfileId: child },
          });
          await db.customerRelationship.update({
            where: { id: relationship },
            data: { endDate: new Date(Date.now() - 1) },
          });
        } else
          await db.customerPortalAccess.updateMany({
            where: { ...scope, userId: state.userId },
            data:
              kind === "deleted"
                ? { deletedAt: new Date() }
                : { status: kind as "REVOKED" | "SUSPENDED" },
          });
        expect((await cancel()).status).toBe(403);
        expect(
          await db.enrollment.findUnique({ where: { id: booking } }),
        ).toMatchObject({ status: "BOOKED", cancelledAt: null });
      },
    );
    it.each(["ATTENDED", "NO_SHOW", "COMPLETED"])(
      "does not change a terminal %s enrollment",
      async (status) => {
        await db.enrollment.update({
          where: { id: booking },
          data: { status: status as "ATTENDED" | "NO_SHOW" | "COMPLETED" },
        });
        expect((await cancel()).status).toBe(409);
      },
    );
    it("rejects a started class and rejects a missing cancellation policy instead of guessing a cutoff", async () => {
      await db.classSession.update({
        where: { id: state.sessionId },
        data: { startsAt: new Date(Date.now() - 1000) },
      });
      expect((await cancel()).status).toBe(409);
      await db.classSession.update({
        where: { id: state.sessionId },
        data: { startsAt: new Date(Date.now() + 86400000) },
      });
      await db.classSchedule.update({
        where: { id: state.scheduleId },
        data: { cancellationCutoffHours: null },
      });
      expect((await cancel()).status).toBe(409);
    });
    it("accepts an explicitly configured zero-price place without debiting a waiter", async () => {
      const candidate = await waiting();
      await db.entitlement.update({
        where: { id: waiterEntitlement },
        data: { remainingCredits: 0 },
      });
      await db.classSchedule.update({
        where: { id: state.scheduleId },
        data: { enrollmentFeeAmount: 0 },
      });
      expect((await cancel()).status).toBe(200);
      expect(
        await db.enrollment.findUnique({ where: { id: candidate.id } }),
      ).toMatchObject({
        status: "BOOKED",
        entitlementId: null,
        enrollmentFeeAmountSnapshot: expect.anything(),
        enrollmentFeeCurrencySnapshot: "AUD",
      });
      expect(await db.creditLedgerEntry.count({ where: scope })).toBe(0);
    });
    it("validates key, XOR identifiers, selector and origin and returns no-store on failure", async () => {
      expect((await request({ enrollmentId: booking }, null)).status).toBe(400);
      expect(
        (await request({ enrollmentId: booking, appointmentId: "other" }))
          .status,
      ).toBe(400);
      expect(
        (
          await request({
            enrollmentId: booking,
            organizationId: foreign.state.organizationId,
          })
        ).status,
      ).toBe(400);
      const response = await request(
        { enrollmentId: booking },
        randomUUID(),
        state.cookie,
        "https://attacker.example",
      );
      expect(response.status).toBe(403);
      expect(response.headers.get("cache-control")).toContain("no-store");
      expect(
        (
          await request(
            { enrollmentId: booking },
            randomUUID(),
            foreign.state.cookie,
          )
        ).status,
      ).toBe(403);
    });
    it.each([
      "credit_ledger_entries",
      "enrollments",
      "notifications",
      "notification_deliveries",
      "outbox_events",
    ])(
      "rolls cancellation, refund and promotion back if %s fails",
      async (table) => {
        await debit();
        const candidate = await waiting();
        await owner.$executeRawUnsafe(
          `CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${state.organizationId}' THEN RAISE EXCEPTION 'STUVIN isolated class cancellation failure'; END IF; RETURN NEW; END $$`,
        );
        await owner.$executeRawUnsafe(
          `CREATE TRIGGER ${fault} BEFORE ${table === "enrollments" ? "UPDATE" : "INSERT"} ON ${table} FOR EACH ROW EXECUTE FUNCTION ${fault}()`,
        );
        try {
          expect((await cancel()).status).toBe(500);
          expect(
            await db.enrollment.findUnique({ where: { id: booking } }),
          ).toMatchObject({
            status: "BOOKED",
            cancelledAt: null,
            refundedCredit: false,
          });
          expect(
            await db.enrollment.findUnique({ where: { id: candidate.id } }),
          ).toMatchObject({ status: "WAITLISTED" });
          expect(
            await db.entitlement.findUnique({ where: { id: entitlement } }),
          ).toMatchObject({ remainingCredits: 9 });
          expect(
            await db.entitlement.findUnique({
              where: { id: waiterEntitlement },
            }),
          ).toMatchObject({ remainingCredits: 5 });
          expect(await db.notification.count({ where: scope })).toBe(0);
          expect(await db.outboxEvent.count({ where: scope })).toBe(0);
        } finally {
          await clearFault();
        }
      },
    );
    it("does not consume a valid pass for a class explicitly configured as free", async () => {
      const candidate = await waiting();
      await db.classSchedule.update({
        where: { id: state.scheduleId },
        data: { enrollmentFeeAmount: 0 },
      });
      expect((await cancel()).status).toBe(200);
      expect(
        await db.enrollment.findUnique({ where: { id: candidate.id } }),
      ).toMatchObject({ status: "BOOKED", entitlementId: null });
      expect(
        await db.entitlement.findUnique({ where: { id: waiterEntitlement } }),
      ).toMatchObject({ remainingCredits: 5 });
    });
    it("keeps an unlimited pass unlimited when promoting a waiter", async () => {
      const candidate = await waiting();
      await db.entitlement.update({
        where: { id: waiterEntitlement },
        data: { initialCredits: null, remainingCredits: null },
      });
      expect((await cancel()).status).toBe(200);
      expect(
        await db.enrollment.findUnique({ where: { id: candidate.id } }),
      ).toMatchObject({ status: "BOOKED", entitlementId: waiterEntitlement });
      expect(
        await db.entitlement.findUnique({ where: { id: waiterEntitlement } }),
      ).toMatchObject({ remainingCredits: null });
      expect(
        await db.creditLedgerEntry.count({
          where: { ...scope, sourceId: candidate.id },
        }),
      ).toBe(0);
    });
    it("does not promote a revoked portal or spend an expired guardian relationship credit", async () => {
      const candidate = await waiting(child);
      await db.customerRelationship.update({
        where: { id: relationship },
        data: { endDate: new Date(Date.now() - 1) },
      });
      expect((await cancel()).status).toBe(200);
      expect(
        await db.enrollment.findUnique({ where: { id: candidate.id } }),
      ).toMatchObject({ status: "WAITLISTED" });
      expect(
        await db.entitlement.findUnique({ where: { id: entitlement } }),
      ).toMatchObject({ remainingCredits: 10 });
    });
    it("requires a waiver before promoting when the studio requires it", async () => {
      const candidate = await waiting();
      await db.organization.update({
        where: { id: state.organizationId },
        data: {
          settings: {
            waivers: {
              required: true,
              GENERAL: { version: "STUVIN_required_v1" },
            },
          },
        },
      });
      try {
        expect((await cancel()).status).toBe(200);
        expect(
          await db.enrollment.findUnique({ where: { id: candidate.id } }),
        ).toMatchObject({ status: "WAITLISTED" });
      } finally {
        await db.organization.update({
          where: { id: state.organizationId },
          data: { settings: {} },
        });
      }
    });
    it("does not consume a pass scoped to a different class offering", async () => {
      const candidate = await waiting();
      await db.classSchedule.update({
        where: { id: state.scheduleId },
        data: {
          offeringId: (
            await db.offering.create({
              data: {
                ...scope,
                name: "STUVIN Different Class",
                type: "CLASS",
                status: "ACTIVE",
              },
            })
          ).id,
        },
      });
      try {
        expect((await cancel()).status).toBe(200);
        expect(
          await db.enrollment.findUnique({ where: { id: candidate.id } }),
        ).toMatchObject({ status: "WAITLISTED" });
      } finally {
        const schedule = await db.classSchedule.findUniqueOrThrow({
          where: { id: state.scheduleId },
        });
        await db.classSchedule.update({
          where: { id: state.scheduleId },
          data: { offeringId: null },
        });
        await db.offering.delete({ where: { id: schedule.offeringId! } });
      }
    });
    it("preserves configurable Private Class capacity greater than one and promotes only the newly freed place", async () => {
      await db.classSchedule.update({
        where: { id: state.scheduleId },
        data: { maxCapacity: 3 },
      });
      await db.enrollment.createMany({
        data: [child, peer].map((customerProfileId) => ({
          ...scope,
          classScheduleId: state.scheduleId,
          classSessionId: state.sessionId,
          customerProfileId,
          status: "BOOKED" as const,
        })),
      });
      const candidate = await waiting();
      expect((await cancel()).status).toBe(200);
      expect(
        await db.enrollment.findUnique({ where: { id: candidate.id } }),
      ).toMatchObject({ status: "BOOKED" });
      expect(
        await db.enrollment.count({
          where: {
            ...scope,
            classSessionId: state.sessionId,
            status: "BOOKED",
          },
        }),
      ).toBe(3);
      expect(
        await db.classSchedule.findUnique({ where: { id: state.scheduleId } }),
      ).toMatchObject({ maxCapacity: 3 });
    });
    it("leaves waiters in another occurrence untouched", async () => {
      const original = await db.classSession.findUniqueOrThrow({
        where: { id: state.sessionId },
      });
      const other = await db.classSession.create({
        data: {
          ...scope,
          classScheduleId: state.scheduleId,
          startsAt: new Date(original.startsAt.getTime() + 86400000),
          endsAt: new Date(original.endsAt.getTime() + 86400000),
        },
      });
      const candidate = await db.enrollment.create({
        data: {
          ...scope,
          classScheduleId: state.scheduleId,
          classSessionId: other.id,
          customerProfileId: waiter,
          status: "WAITLISTED",
          waitlistPosition: 1,
        },
      });
      expect((await cancel()).status).toBe(200);
      expect(
        await db.enrollment.findUnique({ where: { id: candidate.id } }),
      ).toMatchObject({ status: "WAITLISTED" });
    });
    it("rechecks the class start time after waiting for the original credit balance lock", async () => {
      await debit();
      let ready!: () => void,
        release!: () => void,
        pending: Promise<Response> | undefined;
      const readyPromise = new Promise<void>((resolve) => {
        ready = resolve;
      });
      const releasePromise = new Promise<void>((resolve) => {
        release = resolve;
      });
      const start = new Date(Date.now() + 900);
      await db.classSession.update({
        where: { id: state.sessionId },
        data: { startsAt: start, endsAt: new Date(start.getTime() + 3600000) },
      });
      const blocker = owner.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM entitlements WHERE id=${entitlement} FOR UPDATE`;
          ready();
          await releasePromise;
        },
        { timeout: 5000 },
      );
      try {
        await readyPromise;
        pending = cancel();
        let observed = false;
        for (let attempt = 0; attempt < 40; attempt++) {
          const [row] = await owner.$queryRaw<
            Array<{ count: bigint }>
          >`SELECT count(*)::bigint AS count FROM pg_stat_activity WHERE datname=current_database() AND usename='stuvin_app' AND wait_event_type='Lock'`;
          if (Number(row?.count) > 0) {
            observed = true;
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        expect(observed).toBe(true);
        await new Promise((resolve) =>
          setTimeout(resolve, Math.max(0, start.getTime() - Date.now() + 20)),
        );
        release();
        await blocker;
        expect((await pending).status).toBe(409);
        expect(
          await db.enrollment.findUnique({ where: { id: booking } }),
        ).toMatchObject({ status: "BOOKED", refundedCredit: false });
        expect(
          await db.entitlement.findUnique({ where: { id: entitlement } }),
        ).toMatchObject({ remainingCredits: 9 });
      } finally {
        release();
        await Promise.allSettled([blocker, pending]);
      }
    });
    it("uses the Portal domain without requiring an idempotency key for trusted internal retry compatibility", async () => {
      const result = await new PortalBookingService().cancelBooking(ctx(), {
        bookingType: "CLASS_ENROLLMENT",
        bookingId: booking,
        customerProfileId: state.customerId,
      });
      expect(result.status).toBe("CANCELLED_EARLY");
      const replay = await new PortalBookingService().cancelBooking(ctx(), {
        bookingType: "CLASS_ENROLLMENT",
        bookingId: booking,
        customerProfileId: state.customerId,
      });
      expect(replay.cancelledAt).toEqual(result.cancelledAt);
    });
  },
);
