import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeAll, afterAll, beforeEach, describe, expect } from "vitest";
import { drainedTest } from "./helpers/drained-test";
import { platformPrisma as db } from "@stuvin/db";
import { EmailReceiptService } from "@stuvin/notification";
import { createEmailReceiptRoute } from "../lib/email-receipt-route";
import { resendFailedEmail } from "../lib/email-delivery-service";
import { emailDeliveryFixture } from "./helpers/email-delivery-fixture";
import { isolatedCustomerFixtureEnabled } from "./helpers/customer-fixture";

describe.skipIf(!isolatedCustomerFixtureEnabled)(
  "Transactional email receipt route with actual PostgreSQL authority",
  () => {
    const { it, drain, afterPending } = drainedTest();
    const fixture = emailDeliveryFixture("signed_receipt_route"),
      prefix = `route_${randomUUID().replaceAll("-", "")}_`;
    const secret = `whsec_${randomBytes(32).toString("base64")}`;
    const service = new EmailReceiptService({ currentSecret: secret }),
      POST = createEmailReceiptRoute(service);
    let sequence = 0;
    const counts = () =>
      db.emailDispatchProviderReceipt.count({
        where: { eventId: { startsWith: prefix } },
      });
    function headers(raw: Uint8Array, id = `${prefix}${sequence++}`) {
      const timestamp = String(Math.floor(Date.now() / 1000));
      const signature = `v1,${createHmac(
        "sha256",
        Buffer.from(secret.slice(6), "base64"),
      )
        .update(`${id}.${timestamp}.`)
        .update(raw)
        .digest("base64")}`;
      return {
        "svix-id": id,
        "svix-timestamp": timestamp,
        "svix-signature": signature,
        "content-type": "application/json",
      };
    }
    function request(
      raw: Uint8Array,
      extras: Record<string, string> = {},
      query = "",
    ) {
      return new NextRequest(
        `http://localhost:4000/api/webhooks/email/delivery${query}`,
        {
          method: "POST",
          headers: { ...headers(raw), ...extras },
          body: Buffer.from(raw),
        },
      );
    }
    async function command(organizationId = fixture.org) {
      const scope = { kind: "TENANT" as const, organizationId };
      const item = await fixture.runtime.journal.enqueue(scope, {
        commandKey: randomUUID(),
        purpose: "receipt_route_fixture",
        payload: {
          from: fixture.runtime.sender,
          to: fixture.recipient,
          subject: "STUVIN signed receipt route",
          text: "Explicit isolated fixture content",
        },
        expiresAt: new Date(Date.now() + 3600_000),
      });
      if (!fixture.runtime.transport)
        throw new Error("Actual loopback transport fixture is required");
      await fixture.runtime.journal.dispatch(
        scope,
        item.id,
        fixture.runtime.transport,
      );
      return db.emailDispatch.findUniqueOrThrow({ where: { id: item.id } });
    }
    function event(row: Awaited<ReturnType<typeof command>>) {
      return {
        type: "email.delivered",
        created_at: new Date().toISOString(),
        data: {
          email_id: row.providerMessageId,
          created_at: row.firstAttemptAt!.toISOString(),
          to: [fixture.recipient],
          tags: { stuvin_journal: row.deliveryKey },
        },
      };
    }
    beforeAll(() => afterPending(() => fixture.setup()));
    beforeEach(() => afterPending(async () => {
      await db.emailDispatchProviderReceipt.deleteMany({
        where: { eventId: { startsWith: prefix } },
      });
      await db.emailDispatch.deleteMany({
        where: { organizationId: { in: [fixture.org, fixture.enOrg] } },
      });
    }));
    afterAll(async () => {
      await drain();
      await db.emailDispatchProviderReceipt.deleteMany({
        where: { eventId: { startsWith: prefix } },
      });
      await fixture.cleanup();
    });
    it("accepts an authentic receipt independently of forged browser tenant headers, without exposing metadata", async () => {
      const item = await command(),
        other = await command(fixture.enOrg),
        raw = Buffer.from(JSON.stringify(event(item)));
      const response = await POST(
        request(raw, {
          origin: "https://another.example.invalid",
          "x-tenant-slug": fixture.enOrg,
          "x-organization-id": fixture.enOrg,
        }),
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toContain("no-store");
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(await response.json()).toEqual({
        success: true,
        data: { status: "APPLIED" },
      });
      expect(
        await db.emailDispatch.findUnique({ where: { id: item.id } }),
      ).toMatchObject({ state: "DELIVERED", deliveredAt: expect.any(Date) });
      expect(
        await db.emailDispatch.findUnique({ where: { id: other.id } }),
      ).toMatchObject({ state: "SENT", deliveredAt: null });
      const callsBeforeResume = fixture.wire.length;
      expect(
        await resendFailedEmail(
          item.id,
          { kind: "TENANT", organizationId: fixture.org },
          randomUUID(),
          fixture.runtime,
        ),
      ).toMatchObject({
        status: "DELIVERED",
        success: true,
        deliveryConfirmed: true,
      });
      expect(fixture.wire).toHaveLength(callsBeforeResume);
    });
    it("rejects missing/invalid signatures before any receipt write", async () => {
      const raw = Buffer.from('{"type":"email.delivered"}');
      for (const signature of ["", "v1,invalid"]) {
        const response = await POST(
          request(raw, { "svix-signature": signature }),
        );
        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({
          error: "EMAIL_RECEIPT_SIGNATURE_INVALID",
        });
      }
      expect(await counts()).toBe(0);
    });
    it("fails closed without a purpose-specific signing secret", async () => {
      const handler = createEmailReceiptRoute(
        new EmailReceiptService({ currentSecret: "" }),
      );
      const response = await handler(request(Buffer.from("{}")));
      expect(response.status).toBe(503);
      expect(response.headers.get("retry-after")).toBe("30");
      expect(await counts()).toBe(0);
    });
    it("acknowledges a durably stored unmatched receipt without claiming delivery", async () => {
      const raw = Buffer.from(
        JSON.stringify({
          type: "email.delivered",
          created_at: new Date().toISOString(),
          data: {
            email_id: `unknown_${prefix}`,
            created_at: new Date().toISOString(),
            to: [fixture.recipient],
          },
        }),
      );
      const response = await POST(request(raw));
      expect(response.status).toBe(202);
      expect(response.headers.get("retry-after")).toBeNull();
      expect(await response.json()).toEqual({
        success: true,
        data: { status: "UNMATCHED" },
      });
      expect(await counts()).toBe(1);
      expect(
        await db.emailDispatchProviderReceipt.findFirst({
          where: { eventId: { startsWith: prefix } },
        }),
      ).toMatchObject({
        status: "RECEIVED",
        dispatchId: null,
        processedAt: null,
      });
    });
    it("rejects malformed signed JSON, invalid UTF-8 and multiple recipients without storing raw data", async () => {
      const item = await command(),
        multiple = event(item);
      multiple.data.to.push("another@example.invalid");
      for (const raw of [
        Buffer.from("{"),
        Buffer.from([0xff, 0xfe]),
        Buffer.from(JSON.stringify(multiple)),
      ]) {
        const response = await POST(request(raw));
        expect(response.status).toBe(400);
      }
      expect(await counts()).toBe(0);
      expect(
        await db.emailDispatch.findUnique({ where: { id: item.id } }),
      ).toMatchObject({ state: "SENT" });
    });
    it("ignores event types outside the delivery contract and rejects query selectors", async () => {
      const raw = Buffer.from(
        JSON.stringify({
          type: "email.opened",
          created_at: new Date().toISOString(),
          data: {},
        }),
      );
      const ignored = await POST(request(raw));
      expect(ignored.status).toBe(200);
      expect(await ignored.json()).toEqual({
        success: true,
        data: { status: "IGNORED" },
      });
      expect(
        (await POST(request(raw, {}, "?organizationId=foreign"))).status,
      ).toBe(400);
      expect(await counts()).toBe(0);
    });
    it("leaves Marketing receipts to their own webhook on a shared provider account", async () => {
      const item = await command(),
        original = event(item);
      const raw = Buffer.from(
        JSON.stringify({
          ...original,
          data: {
            ...original.data,
            tags: { stuvin_delivery: `marketing-${randomUUID()}` },
          },
        }),
      );
      const response = await POST(request(raw));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        success: true,
        data: { status: "IGNORED" },
      });
      expect(await counts()).toBe(0);
      expect(
        await db.emailDispatch.findUnique({ where: { id: item.id } }),
      ).toMatchObject({ state: "SENT", deliveredAt: null });
    });
    it("enforces the actual byte limit despite a false Content-Length header", async () => {
      const response = await POST(
        request(Buffer.alloc(262145, 65), { "content-length": "1" }),
      );
      expect(response.status).toBe(413);
      expect(await counts()).toBe(0);
    });
    it("bounds chunked request streams before signature verification", async () => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(200000));
          controller.enqueue(new Uint8Array(80000));
          controller.close();
        },
      });
      const init: RequestInit & { duplex: "half" } = {
        method: "POST",
        body,
        duplex: "half",
        headers: { "content-type": "application/json" },
      };
      const response = await POST(
        new NextRequest(
          new Request(
            "http://localhost:4000/api/webhooks/email/delivery",
            init,
          ),
        ),
      );
      expect(response.status).toBe(413);
      expect(await counts()).toBe(0);
    });
  },
);
