import { randomUUID, randomBytes, createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { auth, hashPassword } from "@stuvin/auth";
import { platformPrisma as db } from "@stuvin/db";
import { createEmailDeliveryRoutes } from "../lib/email-delivery-api";
import { createEmailJournalInspectionRoutes } from "../lib/email-journal-inspection-api";
import {
  EmailReceiptService,
  EmailProviderVerification,
  ResendEmailLookup,
} from "@stuvin/notification";
import { sendEmailWithDeliveryLog } from "../lib/email-delivery-service";
import { emailDeliveryFixture } from "./helpers/email-delivery-fixture";
import { isolatedCustomerFixtureEnabled } from "./helpers/customer-fixture";

const { requestScope } = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  return { requestScope: new AsyncLocalStorage<Headers>() };
});
// Only emulate Next request-local headers. Auth, permission lookup, service, HTTP and DB are real.
vi.mock("next/headers", () => ({
  headers: async () => requestScope.getStore() ?? new Headers(),
}));

describe.skipIf(!isolatedCustomerFixtureEnabled)(
  "STUVIN Inbox email journal HTTP tenant and delivery authority",
  () => {
    const fixture = emailDeliveryFixture("inbox"),
      inspectionEventPrefix = `msg_inspection_${randomUUID().replaceAll("-", "")}_`,
      readonlyUser = `email_helper_readonly_${randomUUID().replaceAll("-", "")}`;
    const routes = createEmailDeliveryRoutes(fixture.runtime),
      inspection = createEmailJournalInspectionRoutes({
        keys: fixture.runtime.keys,
        verifier: new EmailProviderVerification(
          new ResendEmailLookup(
            "explicit-api-lookup-loopback",
            fixture.lookupFetch,
          ),
        ),
      }),
      password = `STUVIN-${randomUUID()}`;
    let server: Server | undefined,
      base = "",
      cookie = "",
      limitedCookie = "";
    const body = {
      action: "SEND",
      recipientEmail: fixture.recipient,
      subject: "STUVIN journal API",
      bodyHtml: "<p>Private body</p>",
    };
    const post = (
      payload: unknown,
      key: string = randomUUID(),
      origin = "http://localhost:4000",
      actorCookie = cookie,
      extra: Record<string, string> = {},
    ) =>
      fetch(`${base}/api/inbox/delivery-logs`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin,
          cookie: actorCookie,
          ...(key ? { "idempotency-key": key } : {}),
          ...extra,
        },
        body: JSON.stringify(payload),
      });
    beforeAll(async () => {
      await fixture.setup();
      await db.user.update({
        where: { id: fixture.user },
        data: { emailVerified: true },
      });
      await db.user.create({
        data: {
          id: readonlyUser,
          email: `${readonlyUser}@example.invalid`,
          emailVerified: true,
          name: "STUVIN restricted member",
        },
      });
      const hash = await hashPassword(password);
      for (const id of [fixture.user, readonlyUser]) {
        await db.account.create({
          data: {
            userId: id,
            accountId: id,
            providerId: "credential",
            password: hash,
          },
        });
        await db.membership.create({
          data: {
            organizationId: fixture.org,
            userId: id,
            role: id === fixture.user ? "ADMIN" : "INSTRUCTOR",
          },
        });
      }
      server = createServer(async (incoming, outgoing) => {
        try {
          let raw = "";
          for await (const chunk of incoming) raw += chunk.toString();
          const headers = new Headers();
          for (const [key, value] of Object.entries(incoming.headers))
            if (value)
              headers.set(key, Array.isArray(value) ? value.join(", ") : value);
          // Emulate a trusted domain resolution, never a client-selected tenant.
          headers.set("host", "localhost:4000");
          headers.set("x-org-id", fixture.org);
          const request = new NextRequest(
            `http://localhost:4000${incoming.url}`,
            {
              method: incoming.method ?? "GET",
              headers,
              ...(raw ? { body: raw } : {}),
            },
          );
          const response = await requestScope.run(headers, () =>
            incoming.url?.startsWith("/api/auth/")
              ? auth.handler(request)
              : incoming.url?.match(/\/email-journal\/[^/]+\/(verify|resolve)$/)
                ? (incoming.url.endsWith("/verify")
                    ? inspection.VERIFY
                    : inspection.APPLY)(
                    request,
                    new URL(request.url).pathname.split("/").at(-2)!,
                  )
                : incoming.url?.startsWith("/api/inbox/email-journal/")
                  ? inspection.DETAIL(
                      request,
                      decodeURIComponent(
                        new URL(request.url).pathname.split("/").at(-1)!,
                      ),
                    )
                  : incoming.url?.startsWith("/api/inbox/email-journal")
                    ? inspection.LIST(request)
                    : request.method === "GET"
                      ? routes.GET(request)
                      : routes.POST(request),
          );
          outgoing.statusCode = response.status;
          response.headers.forEach((value, key) => {
            if (key !== "set-cookie") outgoing.setHeader(key, value);
          });
          outgoing.setHeader("set-cookie", response.headers.getSetCookie());
          outgoing.end(await response.text());
        } catch {
          outgoing.statusCode = 500;
          outgoing.end("{}");
        }
      });
      await new Promise<void>((resolve) =>
        server!.listen(0, "127.0.0.1", resolve),
      );
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("No email API fixture address");
      base = `http://127.0.0.1:${address.port}`;
      for (const id of [fixture.user, readonlyUser]) {
        const response = await fetch(`${base}/api/auth/sign-in/email`, {
          method: "POST",
          headers: {
            origin: "http://localhost:4000",
            "content-type": "application/json",
          },
          body: JSON.stringify({ email: `${id}@example.invalid`, password }),
        });
        expect(response.status).toBe(200);
        const jar = response.headers
          .getSetCookie()
          .map((row) => row.split(";")[0])
          .join("; ");
        expect(jar).toContain("session_token=");
        if (id === fixture.user) cookie = jar;
        else limitedCookie = jar;
      }
    });
    afterAll(async () => {
      if (server) {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
      await db.user.deleteMany({ where: { id: readonlyUser } });
      await db.emailDispatchProviderReceipt.deleteMany({
        where: { eventId: { startsWith: inspectionEventPrefix } },
      });
      await fixture.cleanup();
    });
    it("rejects tenant query/header/body selectors without reading or sending other tenant content", async () => {
      const before = fixture.wire.length;
      const query = await fetch(
        `${base}/api/inbox/delivery-logs?organizationId=${fixture.enOrg}`,
        { headers: { cookie } },
      );
      expect(query.status).toBe(400);
      expect(
        (
          await post(body, randomUUID(), "http://localhost:4000", cookie, {
            "x-organization-id": fixture.enOrg,
          })
        ).status,
      ).toBe(400);
      expect(
        (await post({ ...body, organizationId: fixture.enOrg })).status,
      ).toBe(400);
      expect(fixture.wire).toHaveLength(before);
    });
    it("requires actual read/manage permission and rejects unauthenticated requests", async () => {
      expect((await fetch(`${base}/api/inbox/delivery-logs`)).status).toBe(401);
      expect(
        (
          await fetch(`${base}/api/inbox/delivery-logs`, {
            headers: { cookie: limitedCookie },
          })
        ).status,
      ).toBe(403);
      expect(
        (await post(body, randomUUID(), "http://localhost:4000", limitedCookie))
          .status,
      ).toBe(403);
    });
    it("keeps Origin, command key, strict schema and payload bounds before enqueue", async () => {
      const before = fixture.wire.length;
      expect(
        (await post(body, randomUUID(), "https://untrusted.example.invalid"))
          .status,
      ).toBe(403);
      expect((await post(body, "")).status).toBe(400);
      expect(
        (await post({ ...body, recipientEmail: "not-email" })).status,
      ).toBe(400);
      expect(
        (await post({ ...body, bodyHtml: "x".repeat(200_000) })).status,
      ).toBe(413);
      expect(fixture.wire).toHaveLength(before);
    });
    it("serializes twelve real API requests and returns one journal/provider call; changed content conflicts", async () => {
      const key = randomUUID(),
        responses = await Promise.all(
          Array.from({ length: 12 }, () => post(body, key)),
        );
      expect(
        responses.every((response) => [200, 202].includes(response.status)),
      ).toBe(true);
      const receipts = await Promise.all(
        responses.map((response) => response.json()),
      );
      const ids = new Set(receipts.map((receipt) => receipt.logId));
      expect(ids.size).toBe(1);
      const id = receipts[0].logId;
      expect(
        fixture.wire.filter((row) => row.key === `email/${id}`),
      ).toHaveLength(1);
      expect(
        await db.emailDispatch.findUniqueOrThrow({ where: { id } }),
      ).toMatchObject({
        organizationId: fixture.org,
        state: "SENT",
        deliveredAt: null,
      });
      expect(
        (await post({ ...body, subject: "Changed payload" }, key)).status,
      ).toBe(409);
    });
    it("cannot resend a journal owned by another studio or an account", async () => {
      const foreign = await sendEmailWithDeliveryLog(
        {
          authority: { kind: "TENANT", organizationId: fixture.enOrg },
          commandKey: "foreign",
          purpose: "inbox_email",
          recipientEmail: fixture.recipient,
          subject: "Foreign",
          bodyText: "Private",
        },
        fixture.runtime,
      );
      const account = await sendEmailWithDeliveryLog(
        {
          authority: { kind: "ACCOUNT", userId: fixture.user },
          commandKey: "account",
          purpose: "inbox_email",
          recipientEmail: fixture.recipient,
          subject: "Account",
          bodyText: "Private",
        },
        fixture.runtime,
      );
      const before = fixture.wire.length;
      for (const logId of [foreign.logId, account.logId])
        expect((await post({ action: "RESEND", logId })).status).toBe(404);
      expect(fixture.wire).toHaveLength(before);
    });
    it("retains a legacy row as unverified history and refuses to reconstruct its email", async () => {
      const legacy = await db.emailDeliveryLog.create({
        data: {
          organizationId: fixture.org,
          recipientEmail: fixture.recipient,
          subject: "Old log",
          status: "DELIVERED",
        },
      });
      const before = fixture.wire.length,
        response = await post({ action: "RESEND", logId: legacy.id });
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        code: "LEGACY_EMAIL_PAYLOAD_RECONCILIATION_REQUIRED",
      });
      expect(fixture.wire).toHaveLength(before);
      const listed = await fetch(`${base}/api/inbox/delivery-logs`, {
        headers: { cookie },
      });
      expect(listed.status).toBe(200);
      expect(listed.headers.get("cache-control")).toBe("private, no-store");
      const data = await listed.json(),
        row = data.logs.find((item: { id: string }) => item.id === legacy.id);
      expect(row).toMatchObject({
        source: "LEGACY",
        status: "LEGACY_UNVERIFIED",
        canRetry: false,
        deliveredAt: null,
      });
      expect(
        data.logs.some(
          (item: { subject: string }) =>
            item.subject === "Foreign" || item.subject === "Account",
        ),
      ).toBe(false);
      expect(JSON.stringify(data)).not.toContain("Private body");
      expect(JSON.stringify(data)).not.toContain("payloadCiphertext");
    });
    it("retries a definite rejection once for the same retry command, preserving the original provider key", async () => {
      fixture.setMode("reject");
      const failed = await post({ ...body, subject: "Retry original" }),
        receipt = await failed.json();
      expect(failed.status).toBe(502);
      expect(receipt.status).toBe("REJECTED");
      fixture.setMode("accept");
      const key = randomUUID();
      const replies = await Promise.all(
        Array.from({ length: 12 }, () =>
          post({ action: "RESEND", logId: receipt.logId }, key),
        ),
      );
      expect(
        replies.every((response) => [200, 202].includes(response.status)),
      ).toBe(true);
      const second = await post(
        { action: "RESEND", logId: receipt.logId },
        key,
      );
      expect(second.status).toBe(200);
      expect(await second.json()).toMatchObject({
        status: "SENT",
        deliveryConfirmed: false,
        logId: receipt.logId,
      });
      const wire = fixture.wire.filter(
        (row) => row.key === `email/${receipt.logId}`,
      );
      expect(wire).toHaveLength(2);
      expect(wire[0]?.body).toEqual(wire[1]?.body);
    });
    it("does not resend an UNKNOWN outcome after the provider loses the response", async () => {
      fixture.setMode("drop");
      const unknown = await post({ ...body, subject: "Unknown response" }),
        receipt = await unknown.json();
      expect(unknown.status).toBe(409);
      expect(receipt.status).toBe("UNKNOWN");
      fixture.setMode("accept");
      expect(
        (await post({ action: "RESEND", logId: receipt.logId })).status,
      ).toBe(409);
      expect(
        fixture.wire.filter((row) => row.key === `email/${receipt.logId}`),
      ).toHaveLength(1);
    });
    const inspect = (
      path = "",
      actorCookie = cookie,
      extra: Record<string, string> = {},
    ) =>
      fetch(`${base}/api/inbox/email-journal${path}`, {
        headers: { cookie: actorCookie, ...extra },
      });
    const enqueueInspection = (
      subject: string,
      authority = { kind: "TENANT" as const, organizationId: fixture.org },
    ) =>
      fixture.runtime.journal.enqueue(authority, {
        commandKey: randomUUID(),
        purpose: "inbox_email",
        expiresAt: new Date(Date.now() + 3600000),
        payload: {
          from: fixture.runtime.sender,
          to: fixture.recipient,
          subject,
          text: "Private inspection body",
        },
      });
    const mutation = (
      id: string,
      action: "verify" | "resolve",
      payload: unknown = {},
      actorCookie = cookie,
      origin = "http://localhost:4000",
      extra: Record<string, string> = {},
    ) =>
      fetch(`${base}/api/inbox/email-journal/${id}/${action}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: actorCookie,
          origin,
          ...extra,
        },
        body: JSON.stringify(payload),
      });
    it("verifies through provider HTTP and applies a scoped, audited result without sending again", async () => {
      const row = await enqueueInspection("STUVIN provider API verification");
      await fixture.runtime.journal.dispatch(
        { kind: "TENANT", organizationId: fixture.org },
        row.id,
        fixture.runtime.transport!,
      );
      const sends = fixture.wire.length,
        response = await mutation(row.id, "verify");
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toContain("no-store");
      const { verification } = await response.json();
      expect(verification).toMatchObject({
        outcome: "VERIFIED",
        proposedState: "DELIVERED",
      });
      const detail = await (await inspect(`/${row.id}`)).json();
      expect(detail.verifications).toHaveLength(1);
      expect(JSON.stringify(detail)).not.toContain("snapshotHash");
      expect(JSON.stringify(detail)).not.toContain("Private provider lookup");
      expect(
        (await mutation(row.id, "resolve", { verificationId: verification.id }))
          .status,
      ).toBe(200);
      expect(
        (await mutation(row.id, "resolve", { verificationId: verification.id }))
          .status,
      ).toBe(200);
      const after = await (await inspect(`/${row.id}`)).json();
      expect(after.item).toMatchObject({
        status: "DELIVERED",
        deliveredAt: null,
        deliveryConfirmedAt: expect.any(String),
        needsAttention: false,
      });
      expect(after.verifications[0].appliedAt).toEqual(expect.any(String));
      expect(fixture.wire).toHaveLength(sends);
      expect(
        await db.auditLogBusiness.count({
          where: {
            organizationId: fixture.org,
            entityId: row.id,
            action: "email.provider_verified",
          },
        }),
      ).toBe(1);
    });
    it("denies provider mutations without session/permission/origin and rejects selectors or arbitrary state", async () => {
      const row = await enqueueInspection("STUVIN verification authorization"),
        before = fixture.lookups.length;
      expect((await mutation(row.id, "verify", {}, "")).status).toBe(401);
      expect((await mutation(row.id, "verify", {}, limitedCookie)).status).toBe(
        403,
      );
      expect(
        (
          await mutation(
            row.id,
            "verify",
            {},
            cookie,
            "https://foreign.invalid",
          )
        ).status,
      ).toBe(403);
      expect(
        (await mutation(row.id, "verify", { organizationId: fixture.enOrg }))
          .status,
      ).toBe(400);
      expect(
        (
          await mutation(row.id, "resolve", {
            verificationId: "missing",
            state: "DELIVERED",
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await mutation(
            row.id,
            "verify",
            {},
            cookie,
            "http://localhost:4000",
            { "x-organization-id": fixture.enOrg },
          )
        ).status,
      ).toBe(400);
      expect(
        (
          await mutation(row.id, "verify", {
            providerMessageId: "x".repeat(5000),
          })
        ).status,
      ).toBe(413);
      const foreign = await enqueueInspection("STUVIN foreign provider proof", {
        kind: "TENANT",
        organizationId: fixture.enOrg,
      });
      expect((await mutation(foreign.id, "verify")).status).toBe(404);
      expect(
        (await mutation(foreign.id, "resolve", { verificationId: "missing" }))
          .status,
      ).toBe(404);
      expect(fixture.lookups).toHaveLength(before);
      expect(
        await db.emailDispatchVerification.count({
          where: { dispatchId: row.id },
        }),
      ).toBe(0);
    });
    it("returns a stale-proof conflict when a signed contradictory receipt arrives after checking provider", async () => {
      const row = await enqueueInspection("STUVIN stale provider proof");
      await fixture.runtime.journal.dispatch(
        { kind: "TENANT", organizationId: fixture.org },
        row.id,
        fixture.runtime.transport!,
      );
      const response = await mutation(row.id, "verify"),
        { verification } = await response.json(),
        stored = await db.emailDispatch.findUniqueOrThrow({
          where: { id: row.id },
        }),
        secret = randomBytes(32),
        eventId = `${inspectionEventPrefix}provider_stale`,
        time = String(Math.floor(Date.now() / 1000));
      const raw = Buffer.from(
        JSON.stringify({
          type: "email.delivered",
          created_at: new Date().toISOString(),
          data: {
            email_id: stored.providerMessageId,
            created_at: stored.firstAttemptAt!.toISOString(),
            to: ["wrong@example.invalid"],
            tags: { stuvin_journal: stored.deliveryKey },
          },
        }),
      );
      await expect(
        new EmailReceiptService({
          currentSecret: `whsec_${secret.toString("base64")}`,
        }).handle(raw, {
          id: eventId,
          timestamp: time,
          signature: `v1,${createHmac("sha256", secret).update(`${eventId}.${time}.`).update(raw).digest("base64")}`,
        }),
      ).rejects.toMatchObject({ code: "EMAIL_RECEIPT_CORRELATION_CONFLICT" });
      const applied = await mutation(row.id, "resolve", {
        verificationId: verification.id,
      });
      expect(applied.status).toBe(409);
      expect(await applied.json()).toMatchObject({
        code: "EMAIL_VERIFICATION_STALE",
      });
      expect(
        (
          await db.emailDispatchProviderReceipt.findFirstOrThrow({
            where: { dispatchId: row.id },
          })
        ).status,
      ).toBe("CONFLICT");
    });
    it("places a provider contradiction in attention and removes it only after a new verified confirmation", async () => {
      const row = await enqueueInspection("STUVIN provider attention queue");
      await fixture.runtime.journal.dispatch(
        { kind: "TENANT", organizationId: fixture.org },
        row.id,
        fixture.runtime.transport!,
      );
      try {
        fixture.setLookupEvent("unsupported_new_event");
        const response = await mutation(row.id, "verify");
        expect((await response.json()).verification.outcome).toBe("CONFLICT");
        const flagged = await (await inspect("?filter=ATTENTION")).json();
        expect(flagged.items).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              id: row.id,
              needsAttention: true,
              errorCode: "EMAIL_PROVIDER_VERIFICATION_CONFLICT",
            }),
          ]),
        );
        fixture.setLookupEvent("delivered");
        const proof = await (await mutation(row.id, "verify")).json();
        expect(
          (
            await mutation(row.id, "resolve", {
              verificationId: proof.verification.id,
            })
          ).status,
        ).toBe(200);
        const closed = await (await inspect("?filter=ATTENTION")).json();
        expect(
          closed.items.some((item: { id: string }) => item.id === row.id),
        ).toBe(false);
      } finally {
        fixture.setLookupEvent("delivered");
      }
    });
    it("paginates tied provider verification timestamps independently of attempts and receipts", async () => {
      const row = await enqueueInspection("STUVIN paged provider proof");
      await fixture.runtime.journal.dispatch(
        { kind: "TENANT", organizationId: fixture.org },
        row.id,
        fixture.runtime.transport!,
      );
      const response = await mutation(row.id, "verify"),
        { verification } = await response.json(),
        proof = await db.emailDispatchVerification.findUniqueOrThrow({
          where: { id: verification.id },
        });
      if (!Array.isArray(proof.evidence))
        throw new Error("Expected actual provider proof array");
      // Explicit history fixtures retain the real lookup data and a tied timestamp for cursor ordering.
      await db.emailDispatchVerification.createMany({
        data: Array.from({ length: 29 }, () => ({
          ...proof,
          id: randomUUID(),
          evidence: proof.evidence as Exclude<typeof proof.evidence, null>,
        })),
      });
      const first = await (await inspect(`/${row.id}`)).json();
      expect(first.verifications).toHaveLength(25);
      expect(first.nextVerification).toEqual(expect.any(String));
      const second = await (
        await inspect(
          `/${row.id}?verificationCursor=${encodeURIComponent(first.nextVerification)}`,
        )
      ).json();
      expect(second.verifications).toHaveLength(5);
      expect(second.nextVerification).toBeNull();
      expect(
        new Set(
          [...first.verifications, ...second.verifications].map(
            (value: { id: string }) => value.id,
          ),
        ).size,
      ).toBe(30);
      expect(second.attempts).toHaveLength(first.attempts.length);
    });
    it("inspection requires read/reconcile permissions and rejects selectors, duplicate parameters and malformed cursors", async () => {
      expect((await inspect("", "")).status).toBe(401);
      expect((await inspect("/missing", "")).status).toBe(401);
      expect((await inspect("", limitedCookie)).status).toBe(403);
      for (const suffix of [
        "?organizationId=other",
        "?userId=other",
        "?filter=OTHER",
        "?filter=ALL&filter=UNKNOWN",
        "?cursor=bad!",
        "?cursor=e30",
      ]) {
        expect((await inspect(suffix)).status).toBe(400);
      }
      expect(
        (await inspect("", cookie, { "x-organization-id": fixture.enOrg }))
          .status,
      ).toBe(400);
      expect((await inspect("/missing?dispatchId=other")).status).toBe(400);
    });
    it("paginates tied creation timestamps without duplicates or another authority entering the results", async () => {
      const created: string[] = [];
      for (let index = 0; index < 30; index++)
        created.push((await enqueueInspection(`STUVIN page ${index}`)).id);
      await db.emailDispatch.updateMany({
        where: { id: { in: created } },
        data: { createdAt: new Date(Date.now() + 1000) },
      });
      const seen: string[] = [];
      let next: string | null = null;
      for (let page = 0; page < 10; page++) {
        const response = await inspect(
          `?filter=PENDING${next ? `&cursor=${encodeURIComponent(next)}` : ""}`,
        );
        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toBe("private, no-store");
        const value = await response.json();
        expect(value.canInspect).toBe(true);
        expect(value.items.length).toBeLessThanOrEqual(25);
        seen.push(...value.items.map((row: { id: string }) => row.id));
        next = value.nextCursor;
        if (!next) break;
      }
      expect(next).toBeNull();
      expect(seen.slice(0, 30)).toEqual([...created].sort().reverse());
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen.length).toBe(
        await db.emailDispatch.count({
          where: {
            scope: "TENANT",
            organizationId: fixture.org,
            state: "PENDING",
          },
        }),
      );
      expect(
        await db.emailDispatch.count({
          where: {
            id: { in: seen },
            NOT: { scope: "TENANT", organizationId: fixture.org },
          },
        }),
      ).toBe(0);
    });
    it("allows a reader to list metadata but requires reconcile permission for evidence and redacts previews without keys", async () => {
      const entry = await enqueueInspection("STUVIN reader preview");
      await db.organization.update({
        where: { id: fixture.org },
        data: {
          settings: {
            customRoles: [{ id: "email_reader", permissions: ["inbox.read"] }],
          },
        },
      });
      await db.membership.updateMany({
        where: { organizationId: fixture.org, userId: readonlyUser },
        data: { customRoleId: "email_reader" },
      });
      try {
        const response = await inspect("", limitedCookie);
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ canInspect: false });
        expect((await inspect(`/${entry.id}`, limitedCookie)).status).toBe(403);
        expect(
          (await mutation(entry.id, "verify", {}, limitedCookie)).status,
        ).toBe(403);
        expect(
          (
            await mutation(
              entry.id,
              "resolve",
              { verificationId: "missing" },
              limitedCookie,
            )
          ).status,
        ).toBe(403);
        const responseWithoutKeys = await requestScope.run(
          new Headers({ cookie, "x-org-id": fixture.org }),
          () =>
            createEmailJournalInspectionRoutes().LIST(
              new NextRequest("http://localhost:4000/api/inbox/email-journal"),
            ),
        );
        expect(responseWithoutKeys.status).toBe(200);
        const data = await responseWithoutKeys.json();
        expect(
          data.items.every(
            (row: {
              recipientEmail: unknown;
              subject: unknown;
              payloadAvailable: boolean;
            }) =>
              row.recipientEmail === null &&
              row.subject === null &&
              !row.payloadAvailable,
          ),
        ).toBe(true);
        expect(JSON.stringify(data)).not.toContain("Private inspection body");
      } finally {
        await db.membership.updateMany({
          where: { organizationId: fixture.org, userId: readonlyUser },
          data: { customRoleId: null },
        });
        await db.organization.update({
          where: { id: fixture.org },
          data: { settings: {} },
        });
      }
    });
    it("inspects actual send attempts and signed receipts with independent bounded pagination and conflict visibility", async () => {
      const entry = await enqueueInspection("STUVIN evidence review");
      fixture.setMode("reject");
      await fixture.runtime.journal.dispatch(
        { kind: "TENANT", organizationId: fixture.org },
        entry.id,
        fixture.runtime.transport!,
      );
      for (let index = 0; index < 25; index++)
        await fixture.runtime.journal.retryRejected(
          { kind: "TENANT", organizationId: fixture.org },
          entry.id,
          fixture.runtime.transport!,
          randomUUID(),
        );
      fixture.setMode("accept");
      await fixture.runtime.journal.retryRejected(
        { kind: "TENANT", organizationId: fixture.org },
        entry.id,
        fixture.runtime.transport!,
        randomUUID(),
      );
      const persisted = await db.emailDispatch.findUniqueOrThrow({
        where: { id: entry.id },
      });
      const secret = randomBytes(32),
        service = new EmailReceiptService({
          currentSecret: `whsec_${secret.toString("base64")}`,
        });
      for (let index = 0; index < 28; index++) {
        const raw = Buffer.from(
          JSON.stringify({
            type: "email.sent",
            created_at: new Date(Date.now() + index).toISOString(),
            data: {
              email_id: persisted.providerMessageId,
              created_at: persisted.firstAttemptAt!.toISOString(),
              to: [index === 27 ? "wrong@example.invalid" : fixture.recipient],
              tags: { stuvin_journal: persisted.deliveryKey },
            },
          }),
        );
        const id = `${inspectionEventPrefix}${index}`,
          timestamp = String(Math.floor(Date.now() / 1000));
        const operation = service.handle(raw, {
          id,
          timestamp,
          signature: `v1,${createHmac("sha256", secret).update(`${id}.${timestamp}.`).update(raw).digest("base64")}`,
        });
        if (index === 27)
          await expect(operation).rejects.toMatchObject({ status: 409 });
        else
          await expect(operation).resolves.toMatchObject({ status: "APPLIED" });
      }
      const response = await inspect(`/${entry.id}`);
      expect(response.status).toBe(200);
      const value = await response.json();
      expect(value.item).toMatchObject({
        id: entry.id,
        status: "SENT",
        deliveredAt: null,
        needsAttention: true,
        attemptCount: 27,
      });
      expect(value.attempts).toHaveLength(25);
      expect(value.receipts).toHaveLength(25);
      expect(
        value.receipts.some(
          (event: { status: string }) => event.status === "CONFLICT",
        ),
      ).toBe(true);
      const secondAttempts = await (
        await inspect(`/${entry.id}?attemptAfter=${value.nextAttempt}`)
      ).json();
      const secondReceipts = await (
        await inspect(
          `/${entry.id}?receiptCursor=${encodeURIComponent(value.nextReceipt)}`,
        )
      ).json();
      expect(secondAttempts.attempts).toHaveLength(2);
      expect(secondAttempts.nextAttempt).toBeNull();
      expect(secondReceipts.receipts).toHaveLength(3);
      expect(secondReceipts.nextReceipt).toBeNull();
      expect(
        new Set(
          [...value.attempts, ...secondAttempts.attempts].map((row) => row.id),
        ).size,
      ).toBe(27);
      expect(
        new Set(
          [...value.receipts, ...secondReceipts.receipts].map((row) => row.id),
        ).size,
      ).toBe(28);
      const attention = await (await inspect("?filter=ATTENTION")).json();
      expect(
        attention.items.some((row: { id: string }) => row.id === entry.id),
      ).toBe(true);
      for (const forbidden of [
        "Private inspection body",
        "payloadCiphertext",
        "payloadHash",
        "payloadKeyId",
        "recipientHash",
        "bodyHash",
        "leaseToken",
        "deliveryKey",
        "commandKey",
      ])
        expect(JSON.stringify(value)).not.toContain(forbidden);
      const calls = fixture.wire.filter(
        (row) => row.key === `email/${entry.id}`,
      ).length;
      await inspect(`/${entry.id}`);
      expect(
        fixture.wire.filter((row) => row.key === `email/${entry.id}`),
      ).toHaveLength(calls);
    });
    it("never exposes another studio or an account-owned journal through detail IDs", async () => {
      const foreign = await enqueueInspection("Foreign inspection", {
        kind: "TENANT",
        organizationId: fixture.enOrg,
      });
      const account = await fixture.runtime.journal.enqueue(
        { kind: "ACCOUNT", userId: fixture.user },
        {
          commandKey: randomUUID(),
          purpose: "inbox_email",
          expiresAt: new Date(Date.now() + 3600000),
          payload: {
            from: fixture.runtime.sender,
            to: fixture.recipient,
            subject: "Account inspection",
            text: "Private account body",
          },
        },
      );
      for (const id of [foreign.id, account.id])
        expect((await inspect(`/${id}`)).status).toBe(404);
      expect((await inspect(`/missing?attemptAfter=0`)).status).toBe(400);
      const listed = await (await inspect()).json();
      expect(
        listed.items.some((row: { id: string }) =>
          [foreign.id, account.id].includes(row.id),
        ),
      ).toBe(false);
    });
  },
);
