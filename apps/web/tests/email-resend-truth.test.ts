import { beforeAll, afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { platformPrisma as db } from "@stuvin/db";
import {
  sendEmailWithDeliveryLog,
  resendFailedEmail,
  createEmailDeliveryRuntime,
} from "../lib/email-delivery-service";
import { emailDeliveryFixture } from "./helpers/email-delivery-fixture";
import { isolatedCustomerFixtureEnabled } from "./helpers/customer-fixture";

// Actual HTTP + PostgreSQL. The provider is a declared loopback fixture.
describe.skipIf(!isolatedCustomerFixtureEnabled)(
  "STUVIN email retry delivery truth",
  () => {
    const fixture = emailDeliveryFixture("retry"),
      authority = { kind: "TENANT" as const, organizationId: fixture.org };
    const command = (key: string) => ({
      authority,
      commandKey: key,
      purpose: "retry_gate",
      recipientEmail: fixture.recipient,
      subject: "STUVIN original receipt",
      bodyHtml: "<p>Original content</p>",
      bodyText: "Original content",
    });
    beforeAll(() => fixture.setup());
    afterAll(() => fixture.cleanup());
    afterEach(() => fixture.setMode("accept"));
    it("actually calls the provider on a definite-rejection retry, preserving payload and provider key", async () => {
      fixture.setMode("reject");
      const first = await sendEmailWithDeliveryLog(
        command("retry-success"),
        fixture.runtime,
      );
      expect(first.status).toBe("REJECTED");
      fixture.setMode("accept");
      const receipt = await resendFailedEmail(
        first.logId,
        authority,
        "retry-request",
        fixture.runtime,
      );
      expect(receipt).toMatchObject({
        success: true,
        status: "SENT",
        deliveryConfirmed: false,
        logId: first.logId,
      });
      const calls = fixture.wire.filter(
        (row) => row.key === `email/${first.logId}`,
      );
      expect(calls).toHaveLength(2);
      expect(calls[0]?.body).toEqual(calls[1]?.body);
      expect(calls.every((row) => row.committed)).toBe(true);
      expect(
        await db.emailDispatchAttempt.findMany({
          where: { dispatchId: first.logId },
          orderBy: { number: "asc" },
        }),
      ).toMatchObject([
        { state: "REJECTED", number: 1 },
        { state: "SENT", number: 2, commandKey: "retry-request" },
      ]);
      await resendFailedEmail(
        first.logId,
        authority,
        "retry-request",
        fixture.runtime,
      );
      expect(
        fixture.wire.filter((row) => row.key === `email/${first.logId}`),
      ).toHaveLength(2);
      expect(
        (
          await db.emailDispatch.findUniqueOrThrow({
            where: { id: first.logId },
          })
        ).deliveredAt,
      ).toBeNull();
    });
    it("records a real repeated HTTP rejection without marking either attempt delivered", async () => {
      fixture.setMode("reject");
      const first = await sendEmailWithDeliveryLog(
        command("retry-rejected"),
        fixture.runtime,
      );
      const receipt = await resendFailedEmail(
        first.logId,
        authority,
        "retry-rejected-request",
        fixture.runtime,
      );
      expect(receipt).toMatchObject({
        success: false,
        status: "REJECTED",
        deliveryConfirmed: false,
        errorCode: "PROVIDER_HTTP_422",
      });
      expect(
        await db.emailDispatchAttempt.count({
          where: { dispatchId: first.logId, state: "REJECTED" },
        }),
      ).toBe(2);
      expect(
        (
          await db.emailDispatch.findUniqueOrThrow({
            where: { id: first.logId },
          })
        ).deliveredAt,
      ).toBeNull();
    });
    it("records network loss as UNKNOWN and refuses resend instead of treating uncertainty as failure", async () => {
      fixture.setMode("drop");
      const first = await sendEmailWithDeliveryLog(
        command("retry-unknown"),
        fixture.runtime,
      );
      expect(first).toMatchObject({
        success: false,
        status: "UNKNOWN",
        deliveryConfirmed: false,
      });
      await expect(
        resendFailedEmail(
          first.logId,
          authority,
          "retry-unknown-request",
          fixture.runtime,
        ),
      ).rejects.toMatchObject({ code: "EMAIL_RETRY_NOT_ALLOWED" });
      expect(
        fixture.wire.filter((row) => row.key === `email/${first.logId}`),
      ).toHaveLength(1);
    });
    it("does not synthesize a legacy email body from its subject", async () => {
      const legacy = await db.emailDeliveryLog.create({
        data: {
          organizationId: fixture.org,
          recipientEmail: fixture.recipient,
          subject: "Historical subject only",
          status: "FAILED",
        },
      });
      const before = fixture.wire.length;
      await expect(
        resendFailedEmail(
          legacy.id,
          authority,
          "legacy-retry",
          fixture.runtime,
        ),
      ).rejects.toMatchObject({
        code: "LEGACY_EMAIL_PAYLOAD_RECONCILIATION_REQUIRED",
      });
      expect(fixture.wire).toHaveLength(before);
      expect(
        (
          await db.emailDeliveryLog.findUniqueOrThrow({
            where: { id: legacy.id },
          })
        ).status,
      ).toBe("FAILED");
    });
    it("truthfully queues without an attempt when no provider is configured", async () => {
      const runtime = { ...fixture.runtime, transport: null };
      const receipt = await sendEmailWithDeliveryLog(
        command("provider-missing"),
        runtime,
      );
      expect(receipt).toMatchObject({
        success: false,
        status: "PENDING",
        queued: true,
        deliveryConfirmed: false,
        providerMessageId: null,
      });
      expect(
        await db.emailDispatchAttempt.count({
          where: { dispatchId: receipt.logId },
        }),
      ).toBe(0);
      const resumed = await resendFailedEmail(
        receipt.logId,
        authority,
        "resume-original",
        {
          ...fixture.runtime,
          sender: "STUVIN <changed-sender@example.invalid>",
        },
      );
      expect(resumed.status).toBe("SENT");
      expect(
        fixture.wire.find((row) => row.key === `email/${receipt.logId}`)?.body,
      ).toMatchObject({
        from: fixture.runtime.sender,
        html: "<p>Original content</p>",
      });
    });
    it("rejects an unsupported provider before binding a command to Resend", () => {
      vi.stubEnv(
        "EMAIL_PAYLOAD_ENCRYPTION_KEY_ID",
        fixture.runtime.keys.currentId,
      );
      vi.stubEnv(
        "EMAIL_PAYLOAD_ENCRYPTION_KEY",
        fixture.runtime.keys.keys[fixture.runtime.keys.currentId]!,
      );
      vi.stubEnv("EMAIL_PAYLOAD_PREVIOUS_KEYS", "");
      vi.stubEnv("EMAIL_FROM", fixture.runtime.sender);
      vi.stubEnv("EMAIL_PROVIDER", "brevo");
      try {
        expect(() => createEmailDeliveryRuntime()).toThrow(
          "EMAIL_PROVIDER_UNSUPPORTED",
        );
      } finally {
        vi.unstubAllEnvs();
      }
    });
  },
);
